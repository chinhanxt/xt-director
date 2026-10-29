"""#153: chọn video → chép lời trước rồi mới hiện; poster jpg cho lưới Nguồn; Whisper không làm cả máy lag."""
import asyncio
import os
import subprocess
import sys
import threading
import time
import types
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from test_post_edit import clip, make_app, server  # noqa: F401  (fixture server)

ROOT = Path(__file__).resolve().parents[1]


def settle(client, n_calls, seen, ms=4000):
    t = time.time()
    while time.time() - t < ms / 1000:
        tasks = client.portal.call(lambda: [x for x in asyncio.all_tasks() if 'analyze_loop' in repr(x)])
        if len(seen) >= n_calls and not tasks:
            return
        time.sleep(0.02)
    raise AssertionError(f'phân tích chưa xong: {seen}')


def test_poster_is_a_small_cached_jpg_even_when_clip_is_shorter_than_the_frame_time(server, tmp_path):  # noqa: F811
    short = tmp_path / 'ngan.mp4'
    clip(short, 0.5, 'red')
    with TestClient(make_app(server)) as client:
        r = client.get('/api/post/poster', params={'src': str(short)})
        assert r.status_code == 200, r.text
        assert r.headers['content-type'] == 'image/jpeg' and r.content[:2] == b'\xff\xd8'
        assert 'max-age' in r.headers.get('cache-control', '')
        cached = list((server.DATA / 'posters').glob('*.jpg'))
        assert len(cached) == 1
        mtime = cached[0].stat().st_mtime_ns
        assert client.get('/api/post/poster', params={'src': str(short)}).content == r.content
        assert cached[0].stat().st_mtime_ns == mtime  # lần hai lấy từ cache, không chạy ffmpeg lại
        assert client.get('/api/post/poster', params={'src': str(tmp_path / 'khong-co.mp4')}).status_code == 400


def test_analysis_state_running_while_whisper_works_then_done(server, monkeypatch, tmp_path):  # noqa: F811
    import post_analyze
    monkeypatch.setenv('POST_AUTO_ANALYZE', '1')
    gate = threading.Event()
    seen = []

    def analyze(paths, say=lambda t: None):
        seen.append(len(paths))
        assert gate.wait(10)
        return [{'words': [{'w': 'chào', 't0': 0.1, 't1': 0.5}], 'segments': [], 'cuts': []} for _ in paths]
    monkeypatch.setattr(post_analyze, 'analyze', analyze)
    a = tmp_path / 'a.mp4'
    clip(a, 1.0, 'blue')
    with TestClient(make_app(server)) as client:
        eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
        assert client.get(f'/api/post/edits/{eid}/analysis/state').json() == {'done': False, 'running': True,
                                                                              'preview': True}
        # trong lúc chép: poster + file vẫn trả ngay (Whisper chạy ở thread / tiến trình riêng, không chặn event loop)
        t = time.perf_counter()
        assert client.get('/api/post/poster', params={'src': str(a)}).status_code == 200
        assert time.perf_counter() - t < 2.0
        gate.set()
        settle(client, 1, seen)
        s = client.get(f'/api/post/edits/{eid}/analysis/state').json()
        assert (s['done'], s['running']) == (True, False)
        # chép xong: bước dựng xem trước (bản trộn tiếng) chạy, tới khi có file thì preview = True
        for _ in range(200):
            if client.get(f'/api/post/edits/{eid}/analysis/state').json()['preview']:
                break
            time.sleep(0.05)
        assert client.get(f'/api/post/edits/{eid}/analysis/state').json()['preview'] is True
        assert list((server.DATA / 'post' / eid / 'preview-audio').glob('*.m4a'))


def test_second_edit_of_same_file_reuses_transcript_without_whisper(server, monkeypatch, tmp_path):  # noqa: F811
    import post_analyze
    monkeypatch.setenv('POST_AUTO_ANALYZE', '1')
    seen = []

    def analyze(paths, say=lambda t: None):
        seen.append([Path(p).name for p in paths])
        return [{'words': [{'w': Path(p).stem, 't0': 0.1, 't1': 0.5}], 'segments': [], 'cuts': []} for p in paths]
    monkeypatch.setattr(post_analyze, 'analyze', analyze)
    a, b = tmp_path / 'a.mp4', tmp_path / 'b.mp4'
    clip(a, 1.0, 'red')
    clip(b, 1.0, 'green')
    with TestClient(make_app(server)) as client:
        client.post('/api/post/edits', json={'clips': [{'src': str(a)}]})
        settle(client, 1, seen)
        # bản dựng mới cùng file: đã chép (cache theo băm file) → xong ngay, không qua Whisper
        eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
        settle(client, 1, seen)
        assert seen == [['a.mp4']]
        assert client.get(f'/api/post/edits/{eid}/analysis/state').json()['done'] is True
        assert client.get(f'/api/post/edits/{eid}/analysis').json()['clips'][0]['words'][0]['w'] == 'a'
        # thêm clip mới: chỉ clip mới qua Whisper
        client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'clip.add', 'src': str(b)}]})
        settle(client, 2, seen)
        assert seen == [['a.mp4'], ['b.mp4']]


def test_whisper_child_is_niced_and_cpu_threads_are_capped(monkeypatch):
    import whisper_asr
    got = {}

    def run(cmd, **kw):
        got.update(kw)
        return types.SimpleNamespace(returncode=0, stdout='[]', stderr='')
    monkeypatch.setattr(whisper_asr.subprocess, 'run', run)
    monkeypatch.delenv('FLOWFIT_ASR_THREADS', raising=False)
    assert whisper_asr.run([Path('x.mp4')]) == []
    assert callable(got.get('preexec_fn'))
    n = whisper_asr.cpu_threads()
    assert 1 <= n <= 4 and got['env']['OMP_NUM_THREADS'] == str(n)

    made = []

    class Model:
        def __init__(self, name, **kw):
            made.append(kw)

        def transcribe(self, *a, **kw):
            return iter([]), types.SimpleNamespace(language='vi')
    monkeypatch.setitem(sys.modules, 'faster_whisper', types.SimpleNamespace(WhisperModel=Model))
    monkeypatch.setattr(whisper_asr, 'pick_model', lambda: ('small', True))
    whisper_asr.transcribe_on([Path('x.mp4')], 'cpu', 'int8')
    assert made[0]['cpu_threads'] == n


def test_still_clip_with_speech_does_not_fail_analysis(tmp_path):
    """Clip hình tĩnh (vd quay màn hình ảnh) + thoại: auto-editor báo 'Timeline is empty' cho phép đo đứng hình;
    trước #153 cả lượt chép lời lỗi, giờ chỉ không có đề xuất cắt đứng hình."""
    import post_analyze
    still = tmp_path / 'tinh.mp4'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=180x320:r=24:d=3',
                    '-i', str(ROOT / 'tests' / 'fixtures' / 'vi_speech.ogg'), '-t', '3', '-c:v', 'libx264',
                    '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(still)], check=True)
    cuts = post_analyze.detect(still)
    assert all(c['kind'] != 'still' for c in cuts)


def test_strip_is_one_jpg_of_9x16_frames_one_per_second(server, tmp_path):  # noqa: F811
    a = tmp_path / 'a.mp4'
    clip(a, 4.0, 'red')
    with TestClient(make_app(server)) as client:
        r = client.get('/api/post/strip', params={'src': str(a)})
        assert r.status_code == 200, r.text
        out = tmp_path / 'strip.jpg'
        out.write_bytes(r.content)
        size = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0',
                               str(out)], capture_output=True, text=True).stdout.strip()
        assert size == '216,96'  # 4 khung 54×96


def test_preview_mix_of_same_clip_is_reused_by_a_new_edit(server, monkeypatch, tmp_path):  # noqa: F811
    import post_analyze
    monkeypatch.setenv('POST_AUTO_ANALYZE', '1')
    monkeypatch.setattr(post_analyze, 'analyze', lambda paths, say=None: [{'words': [], 'segments': [], 'cuts': []}
                                                                          for _ in paths])
    a = tmp_path / 'a.mp4'
    clip(a, 1.0, 'red')

    def ready(client, eid):
        for _ in range(200):
            s = client.get(f'/api/post/edits/{eid}/analysis/state').json()
            if s['done'] and s['preview']:
                return
            time.sleep(0.05)
        raise AssertionError('chưa có bản trộn')
    with TestClient(make_app(server)) as client:
        e1 = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
        ready(client, e1)
        e2 = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
        ready(client, e2)
        log = (server.DATA / 'post' / e2 / 'events.jsonl').read_text()
        assert '"shared": true' in log  # bản dựng 2 lấy bản trộn của bản 1, không trộn lại
