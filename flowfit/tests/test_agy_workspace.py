import asyncio
import importlib
import importlib.util
import json
import os
import stat
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest


def test_empty_mcp_explicitly_disables_inherited_servers(runtime):
    _, workspace, _ = runtime
    with workspace.agy_workspace({}) as (_, gemini):
        assert json.loads((gemini / 'config/mcp_config.json').read_text()) == {'mcpServers': {}}


@pytest.fixture
def runtime(monkeypatch,tmp_path):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    monkeypatch.setattr(Path,'home',classmethod(lambda cls:tmp_path))
    source=tmp_path/'.gemini/antigravity-cli';source.mkdir(parents=True)
    for name in ('antigravity-oauth-token','installation_id','settings.json'):
        (source/name).write_text('fixture')
    return importlib.import_module('director'),importlib.import_module('agy_workspace'),source


@pytest.mark.parametrize('outcome',['success','error','timeout','cancel'])
@pytest.mark.asyncio
async def test_all_runner_exits_remove_owned_state(runtime,monkeypatch,outcome):
    ai,workspace,source=runtime
    roots=[];entered=asyncio.Event();calls=0;killed=[]
    async def communicate():
        nonlocal calls
        calls+=1
        if outcome in ('timeout','cancel') and calls==1:
            entered.set();await asyncio.Event().wait()
        return json.dumps({'status':'SUCCESS' if outcome=='success' else 'ERROR','response':'OK'}).encode(),b''
    async def spawn(*args,**kwargs):
        gemini=Path(args[args.index('--gemini_dir')+1]);work=Path(kwargs['cwd']);roots.append(work)
        assert gemini.is_relative_to(work)
        assert args[args.index('--app_data_dir')+1]=='antigravity-cli'
        token=gemini/'antigravity-cli/antigravity-oauth-token'
        assert token.read_text()=='fixture' and stat.S_IMODE(token.stat().st_mode)==0o600
        session=gemini/'antigravity-cli/conversations/session.db';session.parent.mkdir();session.write_text('temporary session')
        marker=Path.home()/'.config/antigravity-switcher/sessions/123456.pid';marker.parent.mkdir(parents=True,exist_ok=True);marker.write_text('123456')
        assert kwargs.get('env',os.environ).get('HOME')==os.environ.get('HOME')  # HOME của user không bị đổi
        return SimpleNamespace(pid=123456,returncode=None,communicate=communicate)
    monkeypatch.setattr(ai.asyncio,'create_subprocess_exec',spawn)
    monkeypatch.setattr(ai.os,'killpg',lambda pid,sig:killed.append(pid))
    if outcome=='timeout':
        original=asyncio.wait_for
        async def fast(awaitable,timeout):return await original(awaitable,.01)
        monkeypatch.setattr(ai.asyncio,'wait_for',fast)
    mcp={'concat':{'command':'/opt/concat','args':['--mcp','headless'],
                   'env':{'CONCAT_MCP_ROOTS':'/work/job'}}}
    if outcome=='success':assert await ai.run_agy('Fixture',{},'fixture-model',mcp_servers=mcp)=='OK'
    elif outcome=='cancel':
        task=asyncio.create_task(ai.run_agy('Fixture',{},'fixture-model'));await entered.wait();task.cancel()
        with pytest.raises(asyncio.CancelledError):await task
    else:
        with pytest.raises(ai.DirectorError):await ai.run_agy('Fixture',{},'fixture-model')
    assert roots and not roots[0].exists()
    assert not (Path.home()/'.config/antigravity-switcher/sessions/123456.pid').exists()
    assert (source/'antigravity-oauth-token').read_text()=='fixture'
    if outcome in ('timeout','cancel'):assert killed==[123456]


def test_workspace_writes_job_local_mcp_config(runtime):
    _,workspace,_=runtime
    servers={'concat':{'command':'/opt/concat','args':['--mcp','headless'],
                       'env':{'CONCAT_MCP_ROOTS':'/work/job'}}}
    with workspace.agy_workspace(servers) as (root,gemini):
        config=gemini/'config/mcp_config.json'
        assert stat.S_IMODE(config.stat().st_mode)==0o600
        assert json.loads(config.read_text())=={'mcpServers':servers}
        saved=root
    assert not saved.exists()


def test_marker_cleanup_keeps_unowned_files(runtime):
    _,workspace,_=runtime
    path=Path.home()/'.config/antigravity-switcher/sessions/123456.pid';path.parent.mkdir(parents=True)
    path.write_text('another pid');workspace.cleanup_wrapper_marker(123456);assert path.exists()


@pytest.mark.asyncio
async def test_receipt_write_failure_terminates_started_process(runtime, monkeypatch, tmp_path):
    ai, _, _ = runtime
    import post_plan
    roots, killed = [], []
    communicate = AsyncMock(return_value=(b'', b''))
    async def spawn(*args, **kwargs):
        roots.append(Path(args[args.index('--gemini_dir') + 1]).parent)
        return SimpleNamespace(pid=123456, returncode=None, communicate=communicate)
    monkeypatch.setattr(ai.asyncio, 'create_subprocess_exec', spawn)
    monkeypatch.setattr(ai.os, 'killpg', lambda pid, sig: killed.append(pid))
    def fail(*args):
        raise OSError('disk full')
    monkeypatch.setattr(post_plan, 'write_json', fail)
    with pytest.raises(OSError, match='disk full'):
        await ai.run_agy('Fixture', {}, 'fixture', workspace=tmp_path, receipt_path=tmp_path / 'process.json')
    assert killed == [123456] and communicate.await_count == 1
    assert roots and not roots[0].exists()


@pytest.mark.asyncio
async def test_process_receipt_records_actual_cleanup(runtime, monkeypatch, tmp_path):
    ai, _, _ = runtime
    async def spawn(*args, **kwargs):
        return SimpleNamespace(pid=123456, returncode=0,
            communicate=AsyncMock(return_value=(b'{"status":"SUCCESS","response":"OK"}', b'')))
    monkeypatch.setattr(ai.asyncio, 'create_subprocess_exec', spawn)
    receipt = tmp_path / 'process.json'
    assert await ai.run_agy('Fixture', {}, 'fixture', workspace=tmp_path, receipt_path=receipt) == 'OK'
    assert json.loads(receipt.read_text())['cleaned'] is True


def test_remove_tree_tolerates_files_vanishing_mid_cleanup(tmp_path, monkeypatch):
    import shutil
    spec = importlib.util.spec_from_file_location('agy_ws_vanish', Path(__file__).resolve().parents[1] / 'agy_workspace.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    root = tmp_path / 'work'
    (root / 'state').mkdir(parents=True)
    (root / 'state' / 'conversation_summaries.db-shm').write_text('x')
    real_unlink = os.unlink

    def racing_unlink(name, *args, **kwargs):
        if str(name).endswith('.db-shm'):
            real_unlink(name, *args, **kwargs)  # the closing sqlite process removes it first
        return real_unlink(name, *args, **kwargs)

    monkeypatch.setattr(os, 'unlink', racing_unlink)
    module.remove_tree(root)
    assert not root.exists()
