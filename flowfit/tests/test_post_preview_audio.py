"""Tiếng xem trước Hậu kỳ = bản trộn của bản xuất (#118): hạ nhạc, chime, −14 LUFS, cache theo băm, đường lùi."""
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import post_render  # noqa: E402
from test_post_edit import make_app, server  # noqa: E402,F401  (fixture server)

SR = 48000


def silent_clip(path: Path, seconds: float, color: str, voice: int = 0):
    """Hình màu + track tiếng im lặng (bản trộn chỉ còn nhạc / SFX), hoặc "giọng" sine `voice` Hz −12 dB."""
    sound = f'sine=frequency={voice}:sample_rate={SR}:duration={seconds}' if voice else f'anullsrc=r={SR}:cl=stereo'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'color=c={color}:s=180x320:r=24:d={seconds}',
                    '-f', 'lavfi', '-i', sound, '-t', str(seconds), '-af', 'volume=-12dB', '-c:v', 'libx264',
                    '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(path)], check=True)


def pcm(data: bytes | Path, tmp: Path, af: str = 'anull') -> np.ndarray:
    if isinstance(data, bytes):
        tmp.write_bytes(data)
        data = tmp
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(data), '-af', af, '-ac', '1', '-ar', str(SR), '-f', 'f32le',
                          '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def db(x: np.ndarray, t0: float, t1: float) -> float:
    part = x[int(t0 * SR):int(t1 * SR)]
    return 20 * np.log10(max(float(np.sqrt(np.mean(part ** 2))), 1e-9))


@pytest.fixture
def api(server, monkeypatch):  # noqa: F811
    post_render.SPANS.clear()
    with TestClient(make_app(server)) as client:
        yield client, server


@pytest.fixture
def clips(tmp_path):
    paths = [tmp_path / 'a.mp4', tmp_path / 'b.mp4']
    silent_clip(paths[0], 3.0, 'red')
    silent_clip(paths[1], 3.0, 'blue')
    return paths


def fake_whisper(monkeypatch, spans: list[tuple]):
    """Whisper giả: đoạn nói (start, end) theo thứ tự clip; đếm số lần gọi."""
    import whisper_asr
    calls = []

    def run(paths, timeout=900):
        calls.append(len(paths))
        return [{'start': s, 'end': e} for (s, e), _ in zip(spans, paths)]
    monkeypatch.setattr(whisper_asr, 'run', run)
    return calls


def new_edit(client, clips) -> str:
    r = client.post('/api/post/edits', json={'clips': [{'src': str(c)} for c in clips]})
    assert r.status_code == 200, r.text
    return r.json()['id']


def ops(client, eid: str, *items):
    r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': list(items)})
    assert r.status_code == 200, r.text
    return r.json()


def song() -> str:
    import audio_bed
    return next(k for k in audio_bed.catalog() if k.startswith('music-'))


def mix(client, eid: str):
    r = client.get(f'/api/post/edits/{eid}/preview/audio.m4a')
    assert r.status_code == 200, r.text
    return r


MUSIC_ONLY = ','.join([f'bandreject=f={f}:width_type=h:w=30' for f in (220, 330)] * 4)  # bỏ "giọng", còn nhạc


def test_duck_lowers_music_under_speech_and_matches_export(api, tmp_path, monkeypatch):
    client, server = api
    clips = [tmp_path / 'a.mp4', tmp_path / 'b.mp4']
    for c, color, freq in zip(clips, ('red', 'blue'), (220, 330)):
        silent_clip(c, 3.0, color, voice=freq)
    fake_whisper(monkeypatch, [(0.8, 2.0), (None, None)])
    eid = new_edit(client, clips)
    ops(client, eid, {'op': 'audio.set', 'music': song(), 'duck': True})
    raw = mix(client, eid).content
    ducked = pcm(raw, tmp_path / 'duck.m4a', MUSIC_ONLY)
    ops(client, eid, {'op': 'audio.set', 'duck': False})
    flat = pcm(mix(client, eid).content, tmp_path / 'flat.m4a', MUSIC_ONLY)
    inside = db(ducked, 1.0, 1.8) - db(flat, 1.0, 1.8)  # nhạc trong khoảng thoại (đã trừ khác biệt master)
    outside = db(ducked, 3.0, 4.2) - db(flat, 3.0, 4.2)
    assert outside - inside >= 4.5, (inside, outside)  # #143: hạ 6 dB khi có thoại (mức cũ 9 dB)

    ops(client, eid, {'op': 'audio.set', 'duck': True})
    again = mix(client, eid)
    assert again.content == raw  # cùng băm: bản trộn cũ
    job = client.post(f'/api/post/edits/{eid}/render').json()
    end = time.time() + 120
    while time.time() < end:
        found = next(j for j in client.get('/api/post/jobs').json()['jobs'] if j['id'] == job['id'])
        if found['status'] in ('done', 'failed'):
            break
        time.sleep(0.3)
    assert found['status'] == 'done', found
    export = pcm(server.absf(found['file']), tmp_path / 'x')
    ducked = pcm(raw, tmp_path / 'duck.m4a')
    assert abs(len(export) - len(ducked)) / SR < 0.03
    n = min(len(export), len(ducked)) // 2400 * 2400
    env = lambda x: 20 * np.log10(np.sqrt((x[:n].reshape(-1, 2400) ** 2).mean(axis=1)) + 1e-9)  # noqa: E731
    assert np.abs(env(export) - env(ducked))[2:-2].max() < 0.5  # 50 ms một ô: giống bản xuất


def test_text_ops_hit_cache_audio_ops_remix_and_old_mixes_are_pruned(api, clips, monkeypatch):
    client, server = api
    calls = []
    real = post_render.base_track
    monkeypatch.setattr(post_render, 'base_track', lambda *a, **k: calls.append(1) or real(*a, **k))
    eid = new_edit(client, clips)
    ops(client, eid, {'op': 'text.add', 't0': 0, 't1': 1.5, 'text': 'Hook một', 'pos': 'top'})
    first = mix(client, eid).headers['x-mix-key']
    assert len(calls) == 1
    ops(client, eid, {'op': 'text.update', 'index': 0, 'text': 'Hook hai'})
    assert mix(client, eid).headers['x-mix-key'] == first and len(calls) == 1  # đổi chữ: cache trúng
    html = client.get(f'/api/post/edits/{eid}/preview/').text
    assert f'<audio id="mix" data-start="0"' in html and f'src="audio/{first}.m4a"' in html
    assert html.count(' muted ') >= 2 and 'data-has-audio' not in html  # clip câm, tiếng từ bản trộn
    assert client.get(f'/api/post/edits/{eid}/preview/audio/{first}.m4a').status_code == 200
    for vol in (-3, -6):
        ops(client, eid, {'op': 'audio.set', 'volume_db': vol})
        assert mix(client, eid).headers['x-mix-key'] != first
    assert len(calls) == 3  # đổi âm thanh: trộn lại
    folder = server.DATA / 'post' / eid / 'preview-audio'
    assert len(list(folder.glob('*.m4a'))) == 2 and not list(folder.glob('.*'))  # chỉ giữ 2 bản, không còn thư mục tạm
    assert client.get(f'/api/post/edits/{eid}/preview/audio/{first}.m4a').status_code == 404


def test_chime_rings_at_cta_and_mix_is_minus_14_lufs(api, clips, tmp_path, monkeypatch):
    client, _ = api
    fake_whisper(monkeypatch, [(0.3, 1.0), (0.2, 1.0)])
    eid = new_edit(client, clips)
    edit = ops(client, eid, {'op': 'audio.set', 'chime': True})
    start1 = 3.0 - 0.3  # nối mặc định mờ chéo 0,3 s
    assert edit['joins'][0]['type'] == 'fade'
    cta = start1 + 1.0 + 0.1  # audio_bed.plan: chime sau câu thoại cuối 0,1 s
    x = pcm(mix(client, eid).content, tmp_path / 'chime.m4a')
    assert db(x, cta, cta + 0.3) > -40 and db(x, 0.5, cta - 0.3) < -60, (db(x, cta, cta + 0.3), db(x, 0.5, cta - 0.3))
    import audio_bed
    lufs = audio_bed.loudness(tmp_path / 'chime.m4a')['lufs']
    assert lufs is not None and abs(lufs + 14) <= 1.0, lufs


def test_mix_keeps_old_while_new_one_is_made_and_falls_back_to_clip_audio_on_error(api, clips, monkeypatch):
    client, _ = api
    eid = new_edit(client, clips)
    base = f'/api/post/edits/{eid}/preview/'
    first = mix(client, eid).headers['x-mix-key']
    ops(client, eid, {'op': 'audio.set', 'volume_db': -4})
    assert f'src="audio/{first}.m4a"' in client.get(base).text  # bản mới đang trộn: giữ bản cũ
    second = mix(client, eid).headers['x-mix-key']
    assert second != first and f'src="audio/{second}.m4a"' in client.get(base).text

    def broken(*a, **k):
        raise RuntimeError('ffmpeg hỏng giả')
    monkeypatch.setattr(post_render, 'base_track', broken)
    ops(client, eid, {'op': 'audio.set', 'volume_db': -8})
    r = client.get(base + 'audio.m4a')
    assert r.status_code == 503 and 'ffmpeg hỏng giả' in r.text
    html = client.get(base).text
    assert 'id="mix"' not in html and 'data-has-audio="true"' in html  # lỗi trộn: về tiếng clip như cũ
