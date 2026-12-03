"""Lõi bản dựng Hậu kỳ (#76): edit.json, bộ thao tác, hoàn tác, SSE, job render nền, CLI."""
import importlib.util
import json
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]


def clip(path: Path, seconds: float, color: str = 'gray'):
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'color=c={color}:s=180x320:r=24:d={seconds}',
                    '-f', 'lavfi', '-i', f'sine=frequency=220:sample_rate=48000:duration={seconds}', '-shortest',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(path)], check=True)


@pytest.fixture
def server(monkeypatch, tmp_path):
    monkeypatch.setenv('KOL_DATA_DIR', str(tmp_path / 'data'))
    monkeypatch.syspath_prepend(str(ROOT))
    spec = importlib.util.spec_from_file_location('flowfit_server_edit_test', ROOT / 'server.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def make_app(server) -> FastAPI:
    import post_render
    app = FastAPI()
    app.include_router(post_render.create_router(server.DATA, server.assemble, server.probe_duration, server.rel,
                                                 server.absf))
    return app


@pytest.fixture
def api(server):
    with TestClient(make_app(server)) as client:
        yield client, server


@pytest.fixture
def clips(tmp_path):
    paths = [tmp_path / 'a.mp4', tmp_path / 'b.mp4']
    clip(paths[0], 2.0, 'red')
    clip(paths[1], 3.0, 'blue')
    return paths


def new_edit(client) -> str:
    r = client.post('/api/post/edits', json={'clips': []})
    assert r.status_code == 200, r.text
    assert r.json()['rev'] == 0
    return r.json()['id']


def six_ops(a: Path, b: Path) -> list[dict]:
    return [
        {'op': 'clip.add', 'src': str(a)},
        {'op': 'clip.add', 'src': str(b)},
        {'op': 'clip.trim', 'index': 1, 'in': 0.5, 'out': 2.5},
        {'op': 'join.set', 'index': 0, 'type': 'fade'},
        {'op': 'caption.set', 'captions': [{'t0': 0, 't1': 1.2, 'text': 'Xin chào',
                                            'words': [{'w': 'Xin', 't0': 0, 't1': 0.5},
                                                      {'w': 'chào', 't0': 0.5, 't1': 1.2}]}]},
        {'op': 'text.add', 't0': 0, 't1': 2, 'text': 'Giảm 50%', 'pos': 'top'},
    ]


def test_server_exposes_edit_routes(server):
    paths = server.app.openapi()['paths']
    for p in ('/api/post/edits', '/api/post/edits/{edit_id}', '/api/post/edits/{edit_id}/ops',
              '/api/post/edits/{edit_id}/stream', '/api/post/edits/{edit_id}/render', '/api/post/jobs'):
        assert p in paths, p


def test_six_ops_build_edit_and_two_undos_return_state_after_op_four(api, clips):
    client, server = api
    a, b = clips
    eid = new_edit(client)
    ops = six_ops(a, b)
    states = []
    for op in ops:
        r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [op], 'by': 'test'})
        assert r.status_code == 200, r.text
        states.append(r.json())
    edit = states[-1]
    assert edit['rev'] == 6
    assert [c['src'] for c in edit['clips']] == [str(a), str(b)]
    assert edit['clips'][0]['in'] == 0 and abs(edit['clips'][0]['out'] - 2.0) < 0.1
    assert (edit['clips'][1]['in'], edit['clips'][1]['out']) == (0.5, 2.5)
    assert edit['joins'] == [{'type': 'fade'}]
    assert edit['captions'][0]['text'] == 'Xin chào' and edit['captions'][0]['words'][1]['w'] == 'chào'
    assert edit['texts'] == [{'t0': 0, 't1': 2, 'text': 'Giảm 50%', 'style': {}, 'pos': 'top', 'track': 'text-1'}]  # #143: chữ nằm trên track chữ đầu

    folder = server.DATA / 'post' / eid
    assert json.loads((folder / 'edit.json').read_text()) == edit
    log = [json.loads(line) for line in (folder / 'ops.jsonl').read_text().splitlines()]
    assert [e['rev'] for e in log] == [1, 2, 3, 4, 5, 6]
    assert [e['op']['op'] for e in log] == [o['op'] for o in ops]
    assert all(e['by'] == 'test' and e['at'] for e in log)

    r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'undo'}, {'op': 'undo'}]})
    assert r.status_code == 200, r.text
    undone = r.json()
    after4 = {k: v for k, v in states[3].items() if k != 'rev'}
    assert {k: v for k, v in undone.items() if k != 'rev'} == after4
    assert undone['rev'] == 8
    assert client.get(f'/api/post/edits/{eid}').json() == undone


def test_undo_in_separate_requests_and_after_restart_returns_state_after_op_four(server, clips):
    a, b = clips
    ops = six_ops(a, b)
    with TestClient(make_app(server)) as client:
        eid = new_edit(client)
        states = [client.post(f'/api/post/edits/{eid}/ops', json={'ops': [op]}).json() for op in ops]
        assert states[-1]['rev'] == 6
        first = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'undo'}]}).json()
        assert {k: v for k, v in first.items() if k != 'rev'} == {k: v for k, v in states[4].items() if k != 'rev'}
    with TestClient(make_app(server)) as client:  # dịch vụ khởi động lại: hoàn tác vẫn phát lại đúng từ ops.jsonl
        second = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'undo'}]}).json()
    assert {k: v for k, v in second.items() if k != 'rev'} == {k: v for k, v in states[3].items() if k != 'rev'}
    assert second['rev'] == 8


def test_bad_ops_are_refused_with_422_and_rev_unchanged(api, clips):
    client, _ = api
    a, _b = clips
    eid = new_edit(client)
    assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'clip.add', 'src': str(a)}]}).json()['rev'] == 1
    bad = [
        [{'op': 'clip.trim', 'index': 0, 'out': 9.0}],  # vượt độ dài clip 2 s
        [{'op': 'clip.trim', 'index': 0, 'in': 1.5, 'out': 1.0}],
        [{'op': 'fx.add', 't0': 0, 't1': 1, 'block': ''}],  # block rỗng
        [{'op': 'clip.remove', 'index': 4}],
        [{'op': 'nhay.mua'}],
        [{'op': 'text.add', 't0': 0, 't1': 1, 'text': 'ok'}, {'op': 'clip.trim', 'index': 0, 'out': 9.0}],
        [{'op': 'undo'}, {'op': 'undo'}],  # chỉ có 1 thao tác để lùi
        [{'op': 'clip.add', 'src': '/khong/co.mp4'}],
        [{'op': 'audio.set', 'music': 'music-khong-co'}],  # không có trong catalog
    ]
    for ops in bad:
        r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': ops})
        assert r.status_code == 422, (ops, r.text)
    edit = client.get(f'/api/post/edits/{eid}').json()
    assert edit['rev'] == 1 and edit['texts'] == []
    assert client.get('/api/post/edits/khong-co').status_code == 404
    assert client.get('/api/post/edits/..%2F..').status_code == 404


def test_other_ops_move_split_remove_update_fx_audio(api, clips):
    client, _ = api
    a, b = clips
    r = client.post('/api/post/edits', json={'clips': [{'src': str(a)}, {'src': str(b), 'in': 1}]})
    assert r.status_code == 200, r.text
    eid = r.json()['id']
    assert r.json()['joins'] == [{'type': 'fade', 'dur': 0.3}]  # #120: không chỉ định = mờ chéo 0,3 s, không cắt cứng
    ops = [
        {'op': 'clip.move', 'index': 1, 'to': 0},
        {'op': 'clip.split', 'index': 0, 't': 2.0},
        {'op': 'text.add', 't0': 0, 't1': 1, 'text': 'A'},
        {'op': 'text.update', 'index': 0, 'text': 'B'},
        {'op': 'fx.add', 't0': 0, 't1': 1, 'block': 'glitch', 'params': {'k': 1}},
        {'op': 'fx.update', 'index': 0, 'params': {'k': 2}},
        {'op': 'audio.set', 'music': 'music-cozy-acoustic', 'volume_db': -3},
        {'op': 'caption.style', 'style': {'font': 'Be Vietnam'}},
    ]
    edit = client.post(f'/api/post/edits/{eid}/ops', json={'ops': ops}).json()
    assert [(c['src'], c['in'], c['out']) for c in edit['clips'][:2]] == [(str(b), 1, 2.0), (str(b), 2.0, edit['clips'][1]['out'])]
    assert abs(edit['clips'][1]['out'] - 3.0) < 0.1
    assert edit['clips'][2]['src'] == str(a) and len(edit['joins']) == 2
    assert edit['texts'][0]['text'] == 'B' and edit['fx'][0]['params'] == {'k': 2}
    assert edit['audio']['music'] == 'music-cozy-acoustic' and edit['audio']['volume_db'] == -3
    assert edit['caption_style'] == {'font': 'Be Vietnam'}
    edit = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [
        {'op': 'clip.remove', 'index': 1}, {'op': 'text.remove', 'index': 0}, {'op': 'fx.remove', 'index': 0}]}).json()
    assert len(edit['clips']) == 2 and len(edit['joins']) == 1 and edit['texts'] == [] and edit['fx'] == []
    assert edit['rev'] == 11


# --- SSE: chạy uvicorn thật vì TestClient gom cả luồng mới trả về ---

def free_port() -> int:
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


@pytest.fixture
def live(server):
    port = free_port()
    srv = uvicorn.Server(uvicorn.Config(make_app(server), host='127.0.0.1', port=port, log_level='warning'))
    thread = threading.Thread(target=srv.run, daemon=True)
    thread.start()
    end = time.time() + 10
    while not srv.started and time.time() < end:
        time.sleep(0.05)
    yield f'http://127.0.0.1:{port}', server
    srv.should_exit = True
    thread.join(5)


def read_events(base: str, eid: str, count: int, last_id: str | None = None) -> list[dict]:
    headers = {'Last-Event-ID': last_id} if last_id else {}
    events, cur = [], {}
    with httpx.stream('GET', f'{base}/api/post/edits/{eid}/stream', headers=headers, timeout=10) as r:
        assert r.headers['content-type'].startswith('text/event-stream')
        for line in r.iter_lines():
            if line.startswith('id: '):
                cur['id'] = line[4:]
            elif line.startswith('event: '):
                cur['event'] = line[7:]
            elif line.startswith('data: '):
                cur['data'] = json.loads(line[6:])
            elif line == '' and cur:
                events.append(cur)
                cur = {}
                if len(events) == count:
                    break
    return events


def test_sse_sends_ops_in_order_and_resumes_from_last_event_id(live, clips):
    base, _ = live
    a, b = clips
    eid = httpx.post(f'{base}/api/post/edits', json={'clips': []}).json()['id']
    ops = six_ops(a, b)
    for op in ops[:3]:
        assert httpx.post(f'{base}/api/post/edits/{eid}/ops', json={'ops': [op]}).status_code == 200
    first = read_events(base, eid, 3)
    assert [e['event'] for e in first] == ['op'] * 3
    assert [e['data']['rev'] for e in first] == [1, 2, 3]
    assert [e['data']['op']['op'] for e in first] == ['clip.add', 'clip.add', 'clip.trim']
    assert first[2]['data']['edit']['clips'][1]['in'] == 0.5
    assert [e['data']['by'] for e in first] == ['agent'] * 3

    for op in ops[3:]:
        assert httpx.post(f'{base}/api/post/edits/{eid}/ops', json={'ops': [op], 'by': 'user'}).status_code == 200
    rest = read_events(base, eid, 3, last_id=first[-1]['id'])
    assert [e['data']['rev'] for e in rest] == [4, 5, 6]
    assert [e['data']['by'] for e in rest] == ['user'] * 3  # sự kiện ghi ai làm: timeline không diễn lại thao tác tay

    # Đang nghe thì nhận ngay sự kiện mới (say / step từ agent)
    got: list = []
    t = threading.Thread(target=lambda: got.extend(read_events(base, eid, 2, last_id=rest[-1]['id'])))
    t.start()
    time.sleep(0.5)
    assert httpx.post(f'{base}/api/post/edits/{eid}/events', json={'type': 'step', 'text': 'Đang chép lời'}).status_code == 200
    assert httpx.post(f'{base}/api/post/edits/{eid}/events', json={'type': 'say', 'text': 'Mình thêm hook'}).status_code == 200
    t.join(10)
    assert [(e['event'], e['data']['text']) for e in got] == [('step', 'Đang chép lời'), ('say', 'Mình thêm hook')]
    assert httpx.post(f'{base}/api/post/edits/{eid}/events', json={'type': 'op', 'text': 'x'}).status_code == 422


# --- Job render nền ---

def wait_jobs(client, ids: list[str], timeout: float = 120) -> dict:
    end = time.time() + timeout
    while time.time() < end:
        jobs = {j['id']: j for j in client.get('/api/post/jobs').json()['jobs']}
        if all(jobs.get(i, {}).get('status') in ('done', 'failed') for i in ids):
            return jobs
        time.sleep(0.3)
    raise AssertionError('job chưa xong')


def test_two_renders_run_one_after_another_and_write_mp4(api, clips):
    client, server = api
    a, b = clips
    eid = client.post('/api/post/edits', json={'clips': [{'src': str(a), 'out': 1.5}, {'src': str(b), 'in': 0.5}]}).json()['id']
    client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'join.set', 'index': 0, 'type': 'fade'}]})
    ids = [client.post(f'/api/post/edits/{eid}/render').json()['id'] for _ in range(2)]
    jobs = wait_jobs(client, ids)
    first, second = jobs[ids[0]], jobs[ids[1]]
    assert first['status'] == second['status'] == 'done', jobs
    assert first['finished'] <= second['started']
    assert first['edit'] == eid and first['rev'] == 1
    out = server.absf(first['file'])
    assert abs(server.probe_duration(out) - (1.5 + 2.5 - 0.25)) <= 0.1
    on_disk = json.loads((out.parent / 'job.json').read_text())
    assert on_disk['status'] == 'done' and on_disk['progress'] == 1.0
    events = [json.loads(line) for line in (server.DATA / 'post' / eid / 'events.jsonl').read_text().splitlines()]
    kinds = [e['event'] for e in events]
    assert kinds.count('done') == 2 and 'render' in kinds
    assert [e['id'] for e in events] == list(range(1, len(events) + 1))
    assert any(e['event'] == 'render' and 0 < e['data']['progress'] < 1 and e['data']['stage'] for e in events)


def test_export_without_overlay_is_1080x1920_like_the_preview_says(api, clips):
    """Bản dựng chỉ có clip + fade (không chữ / hiệu ứng) đi đường ffmpeg: vẫn phải ra 1080×1920 như nhãn xem trước."""
    client, server = api
    a, b = clips
    eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}, {'src': str(b)}]}).json()['id']
    jid = client.post(f'/api/post/edits/{eid}/render').json()['id']
    job = wait_jobs(client, [jid])[jid]
    assert job['status'] == 'done', job
    out = server.absf(job['file'])
    size = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height',
                           '-of', 'csv=p=0', str(out)], capture_output=True, text=True, check=True).stdout.strip()
    assert size == '1080,1920'


def test_render_of_empty_edit_is_refused(api):
    client, _ = api
    eid = new_edit(client)
    assert client.post(f'/api/post/edits/{eid}/render').status_code == 422


def test_restart_marks_unfinished_jobs_interrupted(server, clips):
    a, _ = clips
    with TestClient(make_app(server)) as client:
        eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
    folder = server.DATA / 'post' / eid / 'render-abc123'
    folder.mkdir(parents=True)
    (folder / 'job.json').write_text(json.dumps({'id': 'abc123', 'edit': eid, 'status': 'running', 'created': 1.0}))
    with TestClient(make_app(server)) as client:
        jobs = client.get('/api/post/jobs').json()['jobs']
    assert [(j['id'], j['status']) for j in jobs] == [('abc123', 'interrupted')]


# --- CLI ---

def test_edit_cli_op_undo_show(live, clips):
    base, _ = live
    a, _b = clips
    eid = httpx.post(f'{base}/api/post/edits', json={'clips': []}).json()['id']

    def cli(*args) -> dict:
        r = subprocess.run([sys.executable, str(ROOT / 'edit_cli.py'), '--url', base, eid, *args],
                           capture_output=True, text=True, timeout=30)
        assert r.returncode == 0, r.stderr
        return json.loads(r.stdout)

    assert cli('op', json.dumps({'op': 'clip.add', 'src': str(a)}))['rev'] == 1
    assert cli('op', json.dumps([{'op': 'text.add', 't0': 0, 't1': 1, 'text': 'A'}]))['texts'][0]['text'] == 'A'
    undone = cli('undo')
    assert undone['rev'] == 3 and undone['texts'] == []
    assert cli('show') == undone
    bad = subprocess.run([sys.executable, str(ROOT / 'edit_cli.py'), '--url', base, eid, 'op',
                          json.dumps({'op': 'clip.trim', 'index': 0, 'out': 99})], capture_output=True, text=True)
    assert bad.returncode == 1 and '422' in bad.stderr


def test_trim_mid_speech_is_rejected_with_hint():
    # Chạy thật 28/10: video dừng ở "…môi trường làm" khi còn "việc chuyên nghiệp." (#100)
    import post_edit
    words = [{'w': w, 't0': round(i * 0.3, 2), 't1': round(i * 0.3 + 0.25, 2)} for i, w in
             enumerate('hợp cho môi trường làm việc chuyên nghiệp.'.split())]
    clip = post_edit.Clip(src='/c.mp4', out=10.0)
    op = post_edit.OP.validate_python({'op': 'clip.trim', 'index': 0, 'out': 1.3})  # giữa "làm" (1.2–1.45)
    with pytest.raises(post_edit.OpError) as e:
        post_edit.speech_guard(op, clip, {'/c.mp4': words})
    assert 'nghiệp.' in str(e.value) and '2.5' in str(e.value)  # gợi ý sau chữ cuối câu: 2.35 + 0.15
    ok = post_edit.OP.validate_python({'op': 'clip.trim', 'index': 0, 'out': 2.6})
    post_edit.speech_guard(ok, clip, {'/c.mp4': words})  # sau câu: hợp lệ


def test_export_mp4_leaves_receipt_for_publishing_but_draft_does_not(api, clips):
    """#158: Xuất MP4 ghi biên nhận (sha256, bản dựng, job) + ảnh bìa cạnh file; bản nháp không."""
    from post_plan import digest
    client, server = api
    a, _ = clips
    eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
    final = client.post(f'/api/post/edits/{eid}/render').json()['id']
    draft = client.post(f'/api/post/edits/{eid}/render', json={'draft': True}).json()['id']
    jobs = wait_jobs(client, [final, draft])
    out = server.absf(jobs[final]['file'])
    receipt = json.loads((out.parent / 'receipt.json').read_text())
    assert receipt['sha256'] == digest(out) and receipt['edit'] == eid and receipt['job'] == final
    assert (out.parent / 'cover.jpg').is_file()
    assert not (server.absf(jobs[draft]['file']).parent / 'receipt.json').exists()
