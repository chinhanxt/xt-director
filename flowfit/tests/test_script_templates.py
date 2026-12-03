import importlib
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI


@pytest.fixture
def modules(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    return importlib.import_module('script_templates'), importlib.import_module('project_names')


def test_compact_names_preserve_originals(modules):
    _, names = modules
    batch = {'name':'Video thử đồ cho chiếc váy yếm dệt gân ôm dáng theo ảnh sản phẩm với nhân vật trong ảnh',
             'videos':[{'storyboard':{'product_name_vi':'Váy yếm dệt gân ôm dáng','title':'Mặc đẹp mùa hè'}}]}
    original = batch['name']
    assert names.display_name(batch) == 'Váy yếm dệt gân ôm dáng'
    assert batch['name'] == original
    assert names.display_name({'name':original,'auto_name':False,'videos':batch['videos']}) == original
    assert names.display_name({'name':'Manual integration','videos':[]}) == 'Manual integration'
    assert names.display_name({'name':'E2E 19-10 — Jean 2 cảnh 6s','videos':[{'storyboard':{'product_name_vi':'Áo khoác denim'}}]}) == 'Áo khoác denim'
    automatic = {'name':'Tạo video review chiếc váy này với người mẫu của tôi','auto_name':True,'videos':[{},{}]}
    assert len(names.display_name(automatic)) <= 48
    assert names.display_name(automatic).endswith('2 sản phẩm')
    assert names.short_title('Tạo video thử đồ giữ đúng khuôn mặt người mẫu trong ảnh').startswith('thử đồ')
    assert len(names.short_title('rất dài '*100).split()) <= 8


@pytest.mark.asyncio
async def test_generate_validates_and_only_save_persists(modules, monkeypatch, tmp_path):
    scripts,_ = modules
    draft = {'title':'Review váy dệt gân','skill_id':'review','content':'24 giây, khung 9:16, không thoại.\nCảnh 1: Toàn cảnh chiếc váy.\nCảnh 2: Cận chất liệu.'}
    ai = AsyncMock(return_value=draft)
    monkeypatch.setattr(scripts.AI,'ask_json',ai)
    app = FastAPI();app.include_router(scripts.create_router(tmp_path))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url='http://test') as client:
        assert (await client.post('/api/scripts/generate',json={'description':'  '})).status_code==422
        assert (await client.post('/api/scripts/generate',json={'description':'Viết review','skill_id':'missing'})).status_code==400
        ai.assert_not_awaited()
        response = await client.post('/api/scripts/generate',json={'description':'Review váy dệt gân 24 giây','skill_id':'review'})
        assert response.status_code==200
        assert response.json()['content']==draft['content']
        assert (await client.get('/api/scripts')).json()==[]
        assert not (tmp_path/'db.json').exists()
        saved = (await client.post('/api/scripts',json=draft)).json()
        assert saved['id'] and (tmp_path/'script_templates.json').exists()
        assert (await client.get('/api/scripts')).json()[0]['id']==saved['id']
        assert (await client.delete('/api/scripts/'+saved['id'])).status_code==200
        assert (await client.get('/api/scripts')).json()==[]


@pytest.mark.asyncio
async def test_bad_ai_and_failure_do_not_save(modules, monkeypatch, tmp_path):
    scripts,_ = modules
    app = FastAPI();app.include_router(scripts.create_router(tmp_path))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url='http://test') as client:
        monkeypatch.setattr(scripts.AI,'ask_json',AsyncMock(return_value={'title':'ok','skill_id':'missing','content':'bad'}))
        assert (await client.post('/api/scripts/generate',json={'description':'Viết kịch bản'})).status_code==502
        monkeypatch.setattr(scripts.AI,'ask_json',AsyncMock(side_effect=scripts.AI.DirectorError('offline')))
        assert (await client.post('/api/scripts/generate',json={'description':'Viết kịch bản'})).status_code==502
        assert (await client.get('/api/scripts')).json()==[]
        assert not list(tmp_path.iterdir())


@pytest.mark.asyncio
async def test_cancelled_ai_runner_reaps_owned_process_group(modules, monkeypatch, tmp_path):
    import asyncio
    import signal
    from types import SimpleNamespace
    scripts,_ = modules
    monkeypatch.setattr(Path,'home',classmethod(lambda cls:tmp_path))
    entered = asyncio.Event()
    calls = 0
    async def communicate():
        nonlocal calls
        calls += 1
        if calls == 1:
            entered.set()
            await asyncio.Event().wait()
        return b'',b''
    process = SimpleNamespace(pid=123456,returncode=None,communicate=communicate)
    spawn = AsyncMock(return_value=process)
    killed = []
    monkeypatch.setattr(scripts.AI.asyncio,'create_subprocess_exec',spawn)
    monkeypatch.setattr(scripts.AI.os,'killpg',lambda pid,sig:killed.append((pid,sig)))
    task = asyncio.create_task(scripts.AI.run_agy('Write text',{},'fixture-model'))
    await entered.wait();task.cancel()
    with pytest.raises(asyncio.CancelledError): await task
    assert killed==[(123456,signal.SIGKILL)]
    assert spawn.call_args.kwargs['start_new_session'] is True
    assert calls==2
