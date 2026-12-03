import asyncio
import copy
import http.client
import io
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI, HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import reference_download as downloads
import video_references as refs
from post_plan import digest, read_json, write_json
from reference_analysis import copy_snapshot, validate_analysis, write_manifest


@pytest.fixture
def clip(tmp_path):
    path = tmp_path / 'clip.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=160x240:r=24:d=1',
                    '-f', 'lavfi', '-i', 'color=blue:s=160x240:r=24:d=1',
                    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]',
                    '-c:v', 'libx264', '-threads', '1', '-pix_fmt', 'yuv420p', str(path)], check=True)
    return path


@pytest.fixture
def service(tmp_path, monkeypatch):
    instance = refs.VideoReferences(tmp_path / 'data')

    async def analyze(job, folder, evidence, measure=None):
        first = evidence['frames'][0]
        return {'style': {k: 'Có bằng chứng từ frame' for k in ['hook', 'pacing', 'camera', 'type', 'sound']},
                'observations': [{'time': first['time'], 'frame': first['file'], 'finding': 'Frame mở đầu'}],
                'unknowns': ['Không kiểm nghe bằng frame.']}
    monkeypatch.setattr(instance, 'analyze', analyze)
    return instance


def client(service):
    app = FastAPI()
    app.include_router(service.router)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test')


async def ready(service, path, **data):
    async with client(service) as browser:
        response = await browser.post('/api/references', files={'file': ('input.mp4', path.read_bytes(), 'video/mp4')}, data=data)
        assert response.status_code == 200, response.text
        id = response.json()['id']
        await service.tasks[id]
        return service.jobs[id]


@pytest.mark.asyncio
async def test_real_frames_cover_range_and_preserve_cut_cues(service, clip):
    original = digest(clip)
    job = await ready(service, clip)
    assert job['status'] == 'done', job['error']
    analysis = service.context(job['id'])
    assert analysis['source']['sha256'] == original
    assert all(0 <= f['time'] < 2 for f in analysis['frames'])
    assert {'overview', 'hook', 'before-cut', 'after-cut'} <= {f['reason'] for f in analysis['frames']}
    assert max(f['time'] for f in analysis['frames']) > 1.5
    assert analysis['transcript']['source'] == 'none'
    async with client(service) as browser:
        data = (await browser.get('/api/references/' + job['id'])).json()
        assert data['analysis']['frames'][0]['url'].startswith('/files/references/')
        assert (await browser.get('/api/references')).json()[0]['id'] == job['id']
    assert digest(clip) == original


@pytest.mark.asyncio
async def test_window_and_cache_reuse_only_evidence_not_creative_analysis(service, clip, monkeypatch):
    first = await ready(service, clip, start='.5', end='1.6')
    assert first['status'] == 'done', first['error']
    async def no_extraction(*_args):
        pytest.fail('Evidence cache should have avoided extraction')
    monkeypatch.setattr(service, 'extract', no_extraction)
    second = await ready(service, clip, start='.5', end='1.6', focus='Nhịp khác')
    assert second['status'] == 'done'
    assert second['analysis']['source']['id'] != first['id']
    assert second['analysis']['frames'] == first['analysis']['frames']
    assert second['focus'] == 'Nhịp khác'


@pytest.mark.asyncio
async def test_bad_media_is_rejected_without_leaving_upload(service, tmp_path):
    path = tmp_path / 'bad.mp4'
    path.write_text('#EXTM3U\nhttp://127.0.0.1/secret.mp4\n')
    job = await ready(service, path)
    assert job['status'] == 'failed'
    assert not (service.root / job['id'] / 'source.mp4').exists()
    assert job['preview'] is None
    with pytest.raises(HTTPException) as error:
        service.context(job['id'])
    assert error.value.status_code == 409


@pytest.mark.asyncio
async def test_long_video_is_rejected_by_actual_probe(service, tmp_path):
    path = tmp_path / 'long.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=32x32:r=1:d=181',
                    '-c:v', 'libx264', '-threads', '1', str(path)], check=True)
    job = await ready(service, path)
    assert job['status'] == 'failed' and '180' in job['error']


@pytest.mark.asyncio
async def test_invalid_window_and_empty_input_do_not_call_agent(service, clip):
    job = await ready(service, clip, end='10')
    assert job['status'] == 'failed' and 'Khoảng' in job['error']
    async with client(service) as browser:
        empty = await browser.post('/api/references', files={'file': ('empty.mp4', b'', 'video/mp4')})
        assert empty.status_code == 422
        bad = await browser.post('/api/references', files={'file': ('x.mp4', b'x')}, data={'start': 'nan'})
        assert bad.status_code == 422
        duplicate = await browser.post('/api/references', files=[('file', ('a.mp4', b'x')), ('file', ('b.mp4', b'x'))])
        assert duplicate.status_code in (400, 422)


@pytest.mark.asyncio
async def test_streaming_size_limit_and_low_disk_cleanup(service, monkeypatch):
    monkeypatch.setattr(refs, 'MAX_BYTES', 16)
    async with client(service) as browser:
        oversized = await browser.post('/api/references', files={'file': ('too.mp4', b'x' * 17)})
        assert oversized.status_code == 413
        assert not list(service.root.glob('*/source.mp4'))
        monkeypatch.setattr(refs.shutil, 'disk_usage', lambda _path: SimpleNamespace(free=0))
        full = await browser.post('/api/references', files={'file': ('full.mp4', b'x')})
        assert full.status_code == 507


@pytest.mark.asyncio
async def test_chunked_json_cannot_bypass_body_limit(service):
    async def chunks():
        for _ in range(17):
            yield b' ' * 1024
    async with client(service) as browser:
        response = await browser.post('/api/references', content=chunks(), headers={'Content-Type': 'application/json'})
        assert response.status_code == 413
        for value in ('file:///etc/passwd', 'http://user:secret@example.com/a.mp4'):
            response = await browser.post('/api/references', json={'url': value})
            assert response.status_code == 422


@pytest.mark.asyncio
async def test_cancel_before_worker_starts_and_after_restart(service, clip, monkeypatch):
    async def never(_job):
        await asyncio.sleep(60)
    monkeypatch.setattr(service, 'execute', never)
    async with client(service) as browser:
        response = await browser.post('/api/references', files={'file': ('x.mp4', clip.read_bytes())})
        id = response.json()['id']
        result = await service.cancel(id)
        assert result['status'] == 'cancelled'
        assert not (service.root / id / 'source.mp4').exists()
    interrupted = {**service.jobs[id], 'id': 'a' * 12, 'status': 'extracting'}
    (service.root / interrupted['id']).mkdir()
    write_json(service.root / interrupted['id'] / 'job.json', interrupted)
    recovered = refs.VideoReferences(service.root.parent)
    assert recovered.jobs['a' * 12]['status'] == 'failed'


@pytest.mark.asyncio
async def test_native_timeout_kills_process_group(tmp_path):
    marker = tmp_path / 'pids.json'
    code = ('import os,subprocess,time,json; '
            'p=subprocess.Popen(["sleep","30"]); '
            f'open({str(marker)!r},"w").write(json.dumps([os.getpid(),p.pid])); time.sleep(30)')
    with pytest.raises(asyncio.TimeoutError):
        await refs.command(sys.executable, '-c', code, timeout=.3)
    for pid in json.loads(marker.read_text()):
        stat = Path(f'/proc/{pid}/stat')
        assert not stat.exists() or stat.read_text().split()[2] == 'Z'


@pytest.mark.asyncio
async def test_snapshot_survives_original_removal_and_detects_tampering(service, clip, tmp_path):
    job = await ready(service, clip)
    parent = tmp_path / 'parent'
    expected = service.snapshot(job['id'], parent)
    assert not (parent / 'reference-video/source.mp4').exists()
    shutil.rmtree(service.root / job['id'])
    child = tmp_path / 'child'
    assert copy_snapshot(parent / 'reference-video', child) == expected
    assert copy_snapshot(parent / 'reference-video', child) == expected
    frame = parent / 'reference-video' / expected['frames'][0]['file']
    frame.write_bytes(b'changed')
    with pytest.raises(ValueError, match='Frame'):
        copy_snapshot(parent / 'reference-video', tmp_path / 'third')


@pytest.mark.asyncio
async def test_context_detects_consistent_manifest_rewrite(service, clip):
    job = await ready(service, clip)
    folder = service.root / job['id']
    analysis = read_json(folder / 'analysis.json')
    analysis['style']['hook'] = 'Corrupted analysis'
    write_json(folder / 'analysis.json', analysis)
    write_manifest(folder, analysis)
    with pytest.raises(HTTPException) as error:
        service.context(job['id'])
    assert error.value.status_code == 409


@pytest.mark.asyncio
async def test_analysis_rejects_invented_evidence_and_traversal(service, clip):
    job = await ready(service, clip)
    folder = service.root / job['id']
    original = job['analysis']
    for mutation in ['path', 'time', 'frame', 'transcript']:
        analysis = copy.deepcopy(original)
        if mutation == 'path': analysis['frames'][0]['file'] = '../../etc/passwd'
        if mutation == 'time': analysis['observations'][0]['time'] = 1.999
        if mutation == 'frame': analysis['observations'][0]['frame'] = 'frames/999.jpg'
        if mutation == 'transcript': analysis['transcript']['segments'] = [{'start': 0, 'end': 500, 'text': 'Fake'}]
        with pytest.raises(ValueError):
            validate_analysis(analysis, folder)


@pytest.mark.parametrize('url', ['http://127.0.0.1/a', 'https://[::1]/a', 'http://169.254.169.254/a',
    'http://2130706433/a', 'file:///etc/passwd', 'https://user:pass@example.com/a',
    'http://example.com:8080/a', 'https://example.com/a#fragment', 'https://example.com/a\r\nx:y'])
def test_private_and_invalid_url_targets_are_rejected(url):
    with pytest.raises((ValueError, OSError)):
        downloads.public_target(url)


def test_mixed_dns_and_rebinding_cannot_change_pinned_target(monkeypatch):
    def records(*_args, **_kwargs):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('8.8.8.8', 443)),
                (socket.AF_INET, socket.SOCK_STREAM, 6, '', ('127.0.0.1', 443))]
    monkeypatch.setattr(downloads.socket, 'getaddrinfo', records)
    with pytest.raises(ValueError, match='nội bộ'):
        downloads.public_target('https://media.example/a.mp4')
    monkeypatch.setattr(downloads.socket, 'getaddrinfo', lambda *_a, **_k: records()[:1])
    captured = []
    monkeypatch.setattr(downloads.socket, 'create_connection', lambda address, *_a: captured.append(address))
    conn, _ = downloads.connection('https://media.example/a.mp4')
    assert conn.host == 'media.example'
    conn._create_connection(('evil-later-dns', 443), 15)
    assert captured == [('8.8.8.8', 443)]


def test_redirect_to_private_network_is_rechecked(monkeypatch, tmp_path):
    real = downloads.connection
    class Redirect:
        status = 302
        def getheader(self, _name): return 'http://127.0.0.1/secret.mp4'
    class First:
        def request(self, *_a, **_k): pass
        def getresponse(self): return Redirect()
        def close(self): pass
    monkeypatch.setattr(downloads, 'connection', lambda url: (First(), SimpleNamespace(path='/start', query=''))
                        if url == 'https://media.example/start' else real(url))
    with pytest.raises(ValueError, match='nội bộ'):
        downloads.download_direct('https://media.example/start', tmp_path / 'never.mp4')
    assert not (tmp_path / 'never.mp4').exists()


@pytest.mark.parametrize('method,target', [('CONNECT', '127.0.0.1:443'), ('CONNECT', '[::1]:443'),
    ('GET', 'http://169.254.169.254/latest/meta-data/'), ('GET', 'http://127.0.0.1:80/private')])
def test_proxy_blocks_private_http_and_connect(method, target):
    server = downloads.PublicProxy()
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        conn = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=3)
        conn.request(method, target, headers={'Proxy-Authorization': server.auth})
        assert conn.getresponse().status == 403
        conn.close()
    finally:
        server.shutdown(); server.server_close(); thread.join()


def test_proxy_requires_job_token():
    server = downloads.PublicProxy()
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        conn = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=3)
        conn.request('CONNECT', 'example.com:443')
        assert conn.getresponse().status == 407
        conn.close()
    finally:
        server.shutdown(); server.server_close(); thread.join()


def test_guarded_child_disables_network_bypass_external_commands_and_plugins(tmp_path, monkeypatch):
    import reference_captions
    monkeypatch.setattr(reference_captions, 'install', lambda *_args: lambda: None)
    import types
    fake = types.ModuleType('yt_dlp')
    urllib = types.ModuleType('yt_dlp.networking._urllib')
    urllib.UrllibRH = object
    observed = {}
    class FakeYoutubeDL:
        def __init__(self, opts):
            observed.update(opts)
        def __enter__(self): return self
        def __exit__(self, *_a): pass
        def build_request_director(self, handlers):
            assert handlers == [object]
            return 'stdlib-only'
        def download(self, _urls):
            assert self._request_director == 'stdlib-only'
            for address in [('8.8.8.8', 443), ('127.0.0.1', 80)]:
                with socket.socket() as sock:
                    with pytest.raises(OSError, match='proxy'):
                        sock.connect(address)
            with pytest.raises(RuntimeError, match='lệnh ngoài'):
                subprocess.Popen(['echo', 'unsafe'])
            (tmp_path / 'safe.mp4').write_bytes(b'test')
            return 0
    fake.YoutubeDL = FakeYoutubeDL
    monkeypatch.setitem(sys.modules, 'yt_dlp', fake)
    monkeypatch.setitem(sys.modules, 'yt_dlp.networking._urllib', urllib)
    original = (socket.socket.connect, socket.socket.connect_ex, subprocess.Popen.__init__)
    try:
        downloads.guarded_download('https://example.org/v', tmp_path / 'safe.mp4', 12345, 'jobtoken')
        assert os.environ['YTDLP_NO_PLUGINS'] == '1'
        assert observed['cachedir'] is False and observed['cookiefile'] is None
        assert observed['match_filter']({}, incomplete=True) is None
        assert observed['match_filter']({'duration': 200}, incomplete=False)
        assert observed['match_filter']({'duration': 20}, incomplete=False) is None
    finally:
        socket.socket.connect, socket.socket.connect_ex, subprocess.Popen.__init__ = original
        os.environ.pop('YTDLP_NO_PLUGINS', None)


def test_recovery_cleans_only_owned_reference_files(service, tmp_path):
    own = service.root / ('c' * 12); own.mkdir()
    write_json(own / 'job.json', {'id': 'c' * 12, 'status': 'extracting'})
    (own / 'source.mp4').write_bytes(b'incomplete upload')
    outside = tmp_path / 'outside'; outside.mkdir()
    (outside / 'private.txt').write_text('preserve')
    write_json(outside / 'job.json', {'id': 'b' * 12, 'status': 'extracting'})
    (service.root / ('b' * 12)).symlink_to(outside, target_is_directory=True)
    restarted = refs.VideoReferences(service.root.parent)
    assert restarted.jobs['c' * 12]['status'] == 'failed'
    assert not (own / 'source.mp4').exists()  # chưa đọc được video (probed) thì không giữ
    assert 'b' * 12 not in restarted.jobs
    assert (outside / 'private.txt').read_text() == 'preserve'
    with pytest.raises(ValueError, match='symlink'):
        restarted.cleanup({'id': 'b' * 12})


@pytest.fixture
def talking(tmp_path):
    path = tmp_path / 'talking.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=160x240:r=24:d=1',
                    '-f', 'lavfi', '-i', 'color=blue:s=160x240:r=24:d=1', '-f', 'lavfi', '-i', 'sine=f=440:d=2',
                    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-map', '2:a',
                    '-c:v', 'libx264', '-c:a', 'aac', '-threads', '1', '-pix_fmt', 'yuv420p', str(path)], check=True)
    return path


REAL_LOCAL_ASR = refs.VideoReferences.local_asr


@pytest.fixture(autouse=True)
def watch_mode(monkeypatch):
    """Các test dưới kiểm chế độ AI xem video.mp4 (bật bằng AGYXT_REFERENCE_WATCH=1); mặc định #159 là đọc bằng ảnh."""
    monkeypatch.setenv('AGYXT_REFERENCE_WATCH', '1')
SKILL = {'name': 'Nhanh gọn', 'description': 'Cắt nhanh', 'hook': 'Chữ to', 'middle': 'Cắt đều', 'cta': 'Theo dõi',
         'pick_joins': ['noi-whip'], 'pick_hook': 'chu-hook-dap', 'pick_music': 'nhac-funky-house'}


@pytest.fixture(autouse=True)
def no_local_whisper(monkeypatch):
    """Mặc định Whisper local lỗi (như máy chưa cài): các test cũ đi tiếp nhánh AI nghe."""
    async def broken(self, wav):
        raise ValueError('Whisper lỗi: không có model')
    monkeypatch.setattr(refs.VideoReferences, 'local_asr', broken)


def fake_agy(monkeypatch, calls, heard=None, fail_watch=False):
    async def run_agy(prompt, files, model, *, workspace, **_kwargs):
        evidence = read_json(workspace / 'evidence.json')
        video = workspace / 'video.mp4'
        seen = {'prompt': prompt, 'files': sorted(str(p.relative_to(workspace)) for p in workspace.rglob('*')),
                'duration': None}
        if video.is_file():
            out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0',
                                  str(video)], capture_output=True, text=True, check=True).stdout
            seen['duration'] = float(out)
        calls.append(seen)
        if fail_watch and video.exists():
            raise refs.AI.DirectorError('model không đọc được video')
        first = evidence['frames'][0]
        result = {'style': {k: 'Thấy trong video' for k in ['hook', 'pacing', 'camera', 'type', 'sound']},
                  'observations': [{'time': first['time'], 'frame': first['file'], 'finding': 'Máy quay đứng yên'}],
                  'unknowns': []}
        if heard is not None and video.exists():
            result['transcript'] = heard
        if (workspace / 'measure.json').exists():
            result['skill'] = SKILL
        write_json(workspace / 'analysis-result.json', result)
        return ''
    monkeypatch.setattr(refs.AI, 'run_agy', run_agy)


@pytest.mark.asyncio
async def test_analysis_watches_selected_clip_and_uses_heard_speech(tmp_path, talking, monkeypatch):
    calls = []
    heard = {'language': 'vi', 'segments': [{'start': .1, 'end': .9, 'text': 'Chào cả nhà'}]}
    fake_agy(monkeypatch, calls, heard)
    service = refs.VideoReferences(tmp_path / 'data')
    job = await ready(service, talking, start='.5', end='1.6')
    assert job['status'] == 'done', job['error']
    watch = calls[0]
    assert 'video.mp4' in watch['files'] and any(f.startswith('frames/') for f in watch['files'])
    assert abs(watch['duration'] - 1.1) <= .2
    assert 'XEM video.mp4' in watch['prompt'] and 'NGHE' in watch['prompt']
    transcript = service.context(job['id'])['transcript']
    assert transcript['source'] == 'model-listen'
    assert transcript['segments'] == [{'start': .6, 'end': 1.4, 'text': 'Chào cả nhà'}]
    assert not any('chuyển động' in u for u in job['analysis']['unknowns'])


@pytest.mark.asyncio
async def test_native_captions_win_over_heard_speech(tmp_path, talking, monkeypatch):
    import reference_captions
    calls = []
    fake_agy(monkeypatch, calls, {'language': 'vi', 'segments': [{'start': 0, 'end': 1, 'text': 'Nghe nhầm'}]})
    def native(_root, sha, duration, start, end):
        return {'source': 'native-captions', 'language': 'vi',
                'segments': [{'start': start, 'end': end, 'text': 'Phụ đề gốc'}],
                'provenance': {'source_sha256': sha, 'caption_sha256': 'a' * 64, 'format': 'vtt',
                               'automatic': False, 'window': {'start': start, 'end': end}}}
    monkeypatch.setattr(reference_captions, 'load', native)
    service = refs.VideoReferences(tmp_path / 'data')
    job = await ready(service, talking)
    assert job['status'] == 'done', job['error']
    assert len(calls) == 1 and 'video.mp4' in calls[0]['files']
    transcript = job['analysis']['transcript']
    assert transcript['source'] == 'native-captions'
    assert transcript['segments'][0]['text'] == 'Phụ đề gốc'


@pytest.mark.asyncio
async def test_failed_video_watch_fails_job_and_retry_reuses_source(tmp_path, talking, monkeypatch):
    # #159: AI xem video lỗi → failed (không lùi về chỉ nhìn ảnh rồi báo xong); Thử lại dùng lại source.mp4
    calls = []
    fake_agy(monkeypatch, calls, fail_watch=True)
    service = refs.VideoReferences(tmp_path / 'data')
    job = await ready(service, talking)
    assert job['status'] == 'failed' and job['analysis'] is None
    assert len(calls) == 1 and 'video.mp4' in calls[0]['files']
    folder = service.root / job['id']
    assert (folder / 'source.mp4').is_file() and (folder / 'poster.jpg').is_file()
    calls.clear()
    fake_agy(monkeypatch, calls)
    async with client(service) as browser:
        assert (await browser.post(f'/api/references/{job["id"]}/retry')).status_code == 200
        await service.tasks[job['id']]
    assert job['status'] == 'done', job['error']
    assert job['attempts'] == 2 and len(calls) == 1
    assert calls[0]['prompt'] and 'timeline.png' in calls[0]['files'] and 'measure.json' in calls[0]['files']


def test_reference_analysis_imports_without_post_tools():
    root = Path(__file__).resolve().parents[1]
    assert 'post_tools' not in (root / 'reference_analysis.py').read_text()
    subprocess.run([sys.executable, '-c', 'import reference_analysis'], cwd=root, check=True)


def first_frame_color(video):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(video), '-frames:v', '1', '-vf', 'scale=1:1',
                          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout
    return 'red' if raw[0] > raw[2] else 'blue'


@pytest.mark.asyncio
async def test_watched_clip_starts_at_selected_second_not_video_start(tmp_path, talking, monkeypatch):
    # talking.mp4: đỏ 0–1 s, xanh 1–2 s. Chọn 1.2–2 thì video.mp4 phải mở bằng màu xanh.
    seen = []
    async def run_agy(prompt, files, model, *, workspace, **_kwargs):
        video = workspace / 'video.mp4'
        if video.is_file():
            seen.append(first_frame_color(video))
        first = read_json(workspace / 'evidence.json')['frames'][0]
        write_json(workspace / 'analysis-result.json', {
            'style': {k: 'x' for k in ['hook', 'pacing', 'camera', 'type', 'sound']},
            'observations': [{'time': first['time'], 'frame': first['file'], 'finding': 'x'}], 'unknowns': [],
            'skill': SKILL})
        return ''
    monkeypatch.setattr(refs.AI, 'run_agy', run_agy)
    service = refs.VideoReferences(tmp_path / 'data')
    job = await ready(service, talking, start='1.2', end='2')
    assert job['status'] == 'done', job['error']
    assert seen == ['blue']
    assert not (tmp_path / 'data' / job['id'] / 'watcher' / 'video.mp4').exists()


@pytest.mark.asyncio
async def test_invalid_watch_output_fails_job(tmp_path, talking, monkeypatch):
    calls = []
    async def run_agy(prompt, files, model, *, workspace, **_kwargs):
        calls.append((workspace / 'video.mp4').exists())
        first = read_json(workspace / 'evidence.json')['frames'][0]
        result = {'style': {k: 'x' for k in ['hook', 'pacing', 'camera', 'type', 'sound']},
                  'observations': [{'time': first['time'], 'frame': first['file'], 'finding': 'x'}], 'unknowns': []}
        if calls[-1]:
            result['transcript'] = {'segments': [{'start': 0, 'end': 1}]}  # thiếu text: sai schema
        write_json(workspace / 'analysis-result.json', result)
        return ''
    monkeypatch.setattr(refs.AI, 'run_agy', run_agy)
    service = refs.VideoReferences(tmp_path / 'data')
    job = await ready(service, talking)
    assert job['status'] == 'failed'
    assert calls == [True]
    assert job['analysis'] is None


@pytest.mark.asyncio
async def test_heard_segments_are_clamped_to_selected_window(tmp_path, talking, monkeypatch):
    calls = []
    heard = {'language': 'vi', 'segments': [{'start': .2, 'end': 5, 'text': 'Tràn cuối'},
                                            {'start': 3, 'end': 4, 'text': 'Ngoài khoảng'}]}
    fake_agy(monkeypatch, calls, heard)
    service = refs.VideoReferences(tmp_path / 'data')
    job = await ready(service, talking, start='.5', end='1.5')
    assert job['status'] == 'done', job['error']
    assert job['analysis']['transcript']['segments'] == [{'start': .7, 'end': 1.5, 'text': 'Tràn cuối'}]


@pytest.mark.asyncio
async def test_local_whisper_transcribes_window_when_no_native_captions(tmp_path, talking, monkeypatch):
    calls, heard = [], []
    fake_agy(monkeypatch, calls, {'language': 'vi', 'segments': [{'start': 0, 'end': 1, 'text': 'AI nghe nhầm'}]})

    async def whisper(self, wav):
        out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(wav)],
                             capture_output=True, text=True, check=True).stdout
        heard.append(float(out))
        return {'language': 'vi', 'segments': [{'start': .1, 'end': .9, 'text': 'Chào cả nhà'},
                                               {'start': 1.0, 'end': 1.5, 'text': 'cắt ở cuối khoảng'}]}
    monkeypatch.setattr(refs.VideoReferences, 'local_asr', whisper)
    service = refs.VideoReferences(tmp_path / 'data')
    job = await ready(service, talking, start='.5', end='1.6')
    assert job['status'] == 'done', job['error']
    assert len(heard) == 1 and abs(heard[0] - 1.1) <= .1
    transcript = service.context(job['id'])['transcript']
    assert transcript['source'] == 'local-asr' and transcript['language'] == 'vi'
    assert transcript['segments'] == [{'start': .6, 'end': 1.4, 'text': 'Chào cả nhà'},
                                      {'start': 1.5, 'end': 1.6, 'text': 'cắt ở cuối khoảng'}]
    assert 'chép nguyên văn' not in calls[0]['prompt']
    assert not list((tmp_path / 'data').rglob('speech.wav'))


@pytest.mark.asyncio
async def test_whisper_error_falls_back_to_model_listen(tmp_path, talking, monkeypatch):
    calls, tried = [], []
    fake_agy(monkeypatch, calls, {'language': 'vi', 'segments': [{'start': .1, 'end': .9, 'text': 'Chào cả nhà'}]})

    async def broken(self, wav):
        tried.append(wav)
        raise ValueError('Whisper lỗi: ModuleNotFoundError')
    monkeypatch.setattr(refs.VideoReferences, 'local_asr', broken)
    service = refs.VideoReferences(tmp_path / 'data')
    job = await ready(service, talking)
    assert job['status'] == 'done', job['error']
    assert len(tried) == 1
    assert job['analysis']['transcript']['source'] == 'model-listen'


@pytest.mark.asyncio
async def test_real_whisper_process_failure_falls_back_to_model_listen(tmp_path, talking, monkeypatch):
    """whisper_asr.py thật chạy trong tiến trình riêng và chết (model không có): Video mẫu vẫn xong nhờ AI nghe."""
    calls = []
    fake_agy(monkeypatch, calls, {'language': 'vi', 'segments': [{'start': .1, 'end': .9, 'text': 'Chào cả nhà'}]})
    monkeypatch.setattr(refs.VideoReferences, 'local_asr', REAL_LOCAL_ASR)
    monkeypatch.setenv('FLOWFIT_ASR_MODEL', str(tmp_path / 'khong-co-model'))
    monkeypatch.setenv('HF_HUB_OFFLINE', '1')
    service = refs.VideoReferences(tmp_path / 'data')
    job = await ready(service, talking)
    assert job['status'] == 'done', job['error']
    assert job['analysis']['transcript']['source'] == 'model-listen'
    assert not list((tmp_path / 'data').rglob('speech.wav'))
