"""Phiên agy giữ sẵn (#106): agy giả nói giao thức stream-json, không gọi agy / proxy thật."""
import asyncio
import os
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import agy_session as S  # noqa: E402
import director  # noqa: E402

FAKE = '''#!{python}
"""agy giả. -p: lệnh một lần (run_agy). --input-format stream-json: phiên giữ sẵn."""
import json, os, subprocess, sys, time
log = os.environ['FAKE_AGY_LOG']
def note(line):
    with open(log, 'a') as f:
        f.write(line + '\\n')
if '-p' in sys.argv:
    prompt = sys.argv[sys.argv.index('-p') + 1]
    note('oneshot ' + prompt)
    print(json.dumps({{'status': 'SUCCESS', 'response': 'cu: ' + prompt}}))
    sys.exit(0)
assert '--print=' in sys.argv and sys.argv[sys.argv.index('--agent') + 1] == 'router'
assert os.path.isfile('.agents/agents/router.md')
child = subprocess.Popen(['sleep', '60'])
note(f'session {{os.getpid()}} {{child.pid}}')
print(json.dumps({{'event': 'init'}}), flush=True)
for line in sys.stdin:
    text = json.loads(line)['message']['content']
    note('turn ' + text)
    if text == 'CHET':
        print(json.dumps({{'event': 'agent_response'}}), flush=True)
        os._exit(1)
    if text == 'TREO':
        time.sleep(60)
    status = 'ERROR' if text == 'LOI' else 'SUCCESS'
    print('khong phai json', flush=True)
    print(json.dumps({{'event': 'result', 'result': {{'status': status, 'response': 'phien: ' + text}}}}), flush=True)
child.kill()  # stdin đóng (app chết) thì phiên tự thoát
'''


@pytest.fixture
def fake(tmp_path, monkeypatch):
    agy = tmp_path / 'agy'
    agy.write_text(FAKE.format(python=sys.executable))
    agy.chmod(0o755)
    log = tmp_path / 'log'
    log.write_text('')
    monkeypatch.setattr(director, 'AGY_BIN', str(agy))
    monkeypatch.setenv('FAKE_AGY_LOG', str(log))
    monkeypatch.setenv('CLOUD_CODE_URL', 'http://127.0.0.1:9')  # khác proxy mặc định: agy_env không dò cổng thật
    monkeypatch.setattr(S, '_sessions', {})
    yield lambda: log.read_text().splitlines()


def run(coro):
    async def wrapped():
        try:
            return await coro
        finally:
            await S.close_all()
    return asyncio.run(wrapped())


def gone(pid: int) -> bool:
    try:
        state = Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()[0]
    except FileNotFoundError:
        return True
    return state == 'Z'


def test_three_messages_spawn_one_process(fake):
    async def go():
        await S.warm(['m'])
        return [await S.ask(t, 'm', 10) for t in ('a', 'b', 'c')]
    assert run(go()) == ['phien: a', 'phien: b', 'phien: c']
    lines = fake()
    assert sum(x.startswith('session') for x in lines) == 1
    assert [x for x in lines if x.startswith('turn')] == ['turn ok', 'turn a', 'turn b', 'turn c']  # 'ok' = lượt mồi


@pytest.mark.parametrize('bad', ['CHET', 'LOI'])
def test_broken_turn_falls_back_to_run_agy_and_next_turn_opens_new_session(fake, bad):
    async def go():
        return [await S.ask(t, 'm', 10) for t in ('a', bad, 'b')]
    assert run(go()) == ['phien: a', 'cu: ' + bad, 'phien: b']
    lines = fake()
    assert sum(x.startswith('session') for x in lines) == 2
    assert f'oneshot {bad}' in lines


def test_timeout_falls_back_to_run_agy(fake):
    assert run(S.ask('TREO', 'm', 1)) == 'cu: TREO'


def test_cancel_kills_session_process_group(fake):
    async def go():
        task = asyncio.create_task(S.ask('TREO', 'm', 30))
        while 'turn TREO' not in fake():
            await asyncio.sleep(0.05)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    run(go())
    pids = [int(p) for p in next(x for x in fake() if x.startswith('session')).split()[1:]]
    deadline = time.time() + 3
    while not all(gone(p) for p in pids) and time.time() < deadline:
        time.sleep(0.05)
    assert all(gone(p) for p in pids)  # cả agy lẫn tiến trình con của nó


def test_session_recycles_after_max_turns(fake, monkeypatch):
    monkeypatch.setattr(S, 'MAX_TURNS', 4)  # ok a b c | ok d
    async def go():
        return [await S.ask(t, 'm', 10) for t in ('a', 'b', 'c', 'd')]
    assert run(go()) == ['phien: a', 'phien: b', 'phien: c', 'phien: d']
    assert sum(x.startswith('session') for x in fake()) == 2


def test_disabled_or_with_files_uses_one_shot(fake, monkeypatch, tmp_path):
    import post_agent
    (tmp_path / 'x.png').write_bytes(b'x')
    assert run(post_agent.run_agent('voi file', {'x.png': tmp_path / 'x.png'}, 'm')) == 'cu: voi file'
    monkeypatch.setenv('FLOWFIT_AGY_SESSION', '0')
    assert run(post_agent.run_light('tat', 'm')) == 'cu: tat'
    assert not any(x.startswith('session') for x in fake())


def test_model_id_strips_display_name_from_new_agy_models_output():
    import director
    assert director.model_id('gemini-3.8-flash-medium\tGemini 3.8 Flash (Medium)') == 'gemini-3.8-flash-medium'
    assert director.model_id('gemini-3.8-flash-low') == 'gemini-3.8-flash-low'
    assert director.model_id('') == ''
