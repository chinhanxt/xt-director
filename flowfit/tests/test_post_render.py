"""Hậu kỳ (#16): POST /api/post/render ghép clip + âm thanh thành MP4, GET trả tiến độ; clip gốc không đổi."""
import hashlib
import importlib.util
import json
import subprocess
import sys
import time
import types
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]


def clip(path: Path, seconds: float, color: str = 'gray', audio: bool = True, size: str = '180x320'):
    """Hình màu 24 fps; tiếng giả là sine 220 Hz −12 dB (như giọng nói)."""
    sound = ['-f', 'lavfi', '-i', f'sine=frequency=220:sample_rate=48000:duration={seconds}', '-af', 'volume=-12dB',
             '-c:a', 'aac'] if audio else []
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'color=c={color}:s={size}:r=24:d={seconds}',
                    *sound, '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(path)], check=True)


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def audio_streams(path: Path) -> list:
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type',
                          '-of', 'json', str(path)], capture_output=True, text=True, check=True).stdout
    return json.loads(out)['streams']


@pytest.fixture
def server(monkeypatch, tmp_path):
    monkeypatch.setenv('KOL_DATA_DIR', str(tmp_path / 'data'))
    monkeypatch.syspath_prepend(str(ROOT))
    spec = importlib.util.spec_from_file_location('flowfit_server_post_test', ROOT / 'server.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def post(server, tmp_path):
    import post_render
    app = FastAPI()
    app.include_router(post_render.create_router(server.DATA, server.assemble, server.probe_duration, server.rel,
                                                 server.absf))
    with TestClient(app) as client:
        yield client, server


def wait(client, job_id: str, timeout: float = 120) -> dict:
    end = time.time() + timeout
    while time.time() < end:
        job = client.get(f'/api/post/render/{job_id}').json()
        if job['status'] in ('done', 'failed'):
            return job
        time.sleep(0.3)
    raise AssertionError(f'job {job_id} chưa xong sau {timeout}s')


def test_server_exposes_post_render_routes(server):
    paths = server.app.openapi()['paths']
    assert 'post' in paths['/api/post/render'] and 'get' in paths['/api/post/render/{job_id}']


def test_three_clips_trimmed_and_faded_have_formula_length(post, tmp_path):
    client, server = post
    clips = [tmp_path / 'a.mp4', tmp_path / 'b.mp4', tmp_path / 'c.mp4']
    for path, seconds, color in zip(clips, (2.0, 2.5, 3.0), ('red', 'green', 'blue')):
        clip(path, seconds, color)
    body = {'clips': [{'path': str(clips[0]), 'trim_start': 0.2, 'trim_end': 0.3},
                      {'path': str(clips[1]), 'trim_start': 0.5, 'join': 'fade'},
                      {'path': str(clips[2]), 'trim_end': 0.4, 'join': 'fade'}]}
    started = client.post('/api/post/render', json=body)
    assert started.status_code == 200, started.text
    job = wait(client, started.json()['id'])
    assert job['status'] == 'done', job
    assert job['progress'] == 1.0 and job['file'].startswith('/files/')
    out = server.absf(job['file'])
    expected = (2.0 + 2.5 + 3.0) - (0.2 + 0.3 + 0.5 + 0.4) - 2 * 0.25  # 5.6 s
    assert abs(server.probe_duration(out) - expected) <= 0.1


def test_clips_of_different_sizes_fade_and_cut_into_one_size(post, tmp_path):
    """Muse trả clip lúc 2160×3840, lúc 672×1216: xfade / concat phải đưa về cùng cỡ (cỡ clip đầu), không lỗi."""
    client, server = post
    clips = [tmp_path / 'a.mp4', tmp_path / 'b.mp4', tmp_path / 'c.mp4']
    for path, color, size in zip(clips, ('red', 'green', 'blue'), ('180x320', '112x204', '360x640')):
        clip(path, 2.0, color, size=size)
    body = {'clips': [{'path': str(clips[0])}, {'path': str(clips[1]), 'join': 'fade'},
                      {'path': str(clips[2]), 'join': 'cut'}]}
    job = wait(client, client.post('/api/post/render', json=body).json()['id'])
    assert job['status'] == 'done', job
    out = server.absf(job['file'])
    size = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                           '-of', 'csv=p=0', str(out)], capture_output=True, text=True, check=True).stdout.strip()
    assert size == '180,320'
    assert abs(server.probe_duration(out) - (6.0 - 0.25)) <= 0.1


def test_music_bed_gives_audio_at_minus_14_lufs_and_keeps_sources(post, tmp_path):
    client, server = post
    import audio_bed
    clips = [tmp_path / 'a.mp4', tmp_path / 'b.mp4']
    clip(clips[0], 2.0, 'red')
    clip(clips[1], 2.0, 'blue', audio=False)
    before = [sha(p) for p in clips]
    body = {'clips': [{'path': str(clips[0]), 'trim_end': 0.5}, {'path': str(clips[1]), 'trim_start': 0.3}],
            'audio': {'music': 'music-cozy-acoustic', 'volume_db': -3, 'duck': False, 'whoosh': True}}
    job = wait(client, client.post('/api/post/render', json=body).json()['id'])
    assert job['status'] == 'done', job
    out = server.absf(job['file'])
    assert len(audio_streams(out)) == 1
    lufs = audio_bed.loudness(out)['lufs']
    assert lufs is not None and abs(lufs - (-14.0)) <= 1.0
    assert job['audio']['music'] == 'music-cozy-acoustic' and [c['role'] for c in job['audio']['sfx']] == ['transition']
    assert [sha(p) for p in clips] == before


def test_voice_lock_revoices_trimmed_copies_with_chosen_voice(post, tmp_path, monkeypatch):
    client, server = post
    calls = []

    def unify(paths, texts, folder, voice=None):
        calls.append(([(p, p.is_file()) for p in paths], voice))
        return list(paths)

    monkeypatch.setitem(sys.modules, 'voice_unify', types.SimpleNamespace(unify=unify))
    src = tmp_path / 'a.mp4'
    clip(src, 1.5)
    body = {'clips': [{'path': str(src)}], 'audio': {'voice_lock': True, 'voice': 'Chị gái'}}
    job = wait(client, client.post('/api/post/render', json=body).json()['id'])
    assert job['status'] == 'done', job
    (paths, voice), = calls
    assert voice == 'Chị gái' and paths[0][0] != src and paths[0][1]


def test_hand_placed_sfx_no_auto_whoosh_and_loudness_report_in_job(post, tmp_path):
    """#90 B1/B13: SFX đặt tay qua audio.items, không whoosh ở chỗ nối, kết quả job có báo cáo loudness."""
    client, server = post
    import audio_bed
    clips = [tmp_path / 'a.mp4', tmp_path / 'b.mp4']
    clip(clips[0], 2.0, 'red')
    clip(clips[1], 2.0, 'blue')
    body = {'clips': [{'path': str(clips[0])}, {'path': str(clips[1])}],
            'audio': {'items': [{'src': 'pop-1', 't0': 1.0, 'kind': 'sfx', 'volume_db': 6}], 'voice_chain': True}}
    job = wait(client, client.post('/api/post/render', json=body).json()['id'])
    assert job['status'] == 'done', job
    out = server.absf(job['file'])
    assert job['audio']['sfx'] == [] and job['audio']['music'] is None
    rep = job['audio']['loudness']
    assert set(rep) >= {'lufs', 'true_peak', 'lra', 'music_vs_voice_db'}
    assert abs(rep['lufs'] + 14) <= 1.0 and rep['true_peak'] <= -1.0
    lr = audio_bed.read(out, 2)
    assert lr.shape[1] == 2


def test_level_voices_brings_clips_to_same_loudness(post, tmp_path):
    """#90 B10: clip nhỏ hơn 12 dB được cân về cùng độ to với clip kia."""
    client, server = post
    import audio_bed
    loud, quiet = tmp_path / 'a.mp4', tmp_path / 'b.mp4'
    clip(loud, 2.0, 'red')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=180x320:r=24:d=2', '-f', 'lavfi',
                    '-i', 'sine=frequency=220:sample_rate=48000:duration=2', '-af', 'volume=-24dB', '-c:a', 'aac',
                    '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(quiet)], check=True)
    body = {'clips': [{'path': str(loud)}, {'path': str(quiet)}], 'audio': {'level_voices': True}}
    job = wait(client, client.post('/api/post/render', json=body).json()['id'])
    assert job['status'] == 'done', job
    x = audio_bed.read(server.absf(job['file']))
    a, b = audio_bed.db(x[int(0.3 * 48000):int(1.7 * 48000)]), audio_bed.db(x[int(2.3 * 48000):int(3.7 * 48000)])
    assert abs(a - b) <= 1.0, (a, b)


def test_bad_requests_are_refused(post, tmp_path):
    client, _ = post
    src = tmp_path / 'a.mp4'
    clip(src, 1.0)
    assert client.post('/api/post/render', json={'clips': []}).status_code == 422
    assert client.post('/api/post/render', json={'clips': [{'path': str(tmp_path / 'none.mp4')}]}).status_code == 400
    too_much = {'clips': [{'path': str(src), 'trim_start': 0.6, 'trim_end': 0.5}]}
    assert client.post('/api/post/render', json=too_much).status_code == 400
    unknown = {'clips': [{'path': str(src)}], 'audio': {'music': 'khong-co'}}
    assert client.post('/api/post/render', json=unknown).status_code == 400
    assert client.get('/api/post/render/khong-co').status_code == 404


def test_options_list_music_and_voices_with_previews(post, tmp_path, monkeypatch):
    client, _ = post
    import base64
    voices = tmp_path / 'saved_voices'
    voices.mkdir()
    (voices / 'Chị gái.json').write_text(json.dumps({'audio_b64': base64.b64encode(b'RIFFwav').decode()}))
    monkeypatch.setitem(sys.modules, 'voice_unify', types.SimpleNamespace(
        saved_voices=lambda: ['Chị gái'], VOICE_CLONE_DIR=tmp_path))
    opts = client.get('/api/post/options').json()
    cozy = next(m for m in opts['music'] if m['id'] == 'music-cozy-acoustic')
    assert cozy['name'] == 'Cozy Acoustic' and cozy['duration'] > 0
    assert all(m['id'].startswith('music-') for m in opts['music'])
    assert opts['voices'] == ['Chị gái']
    song = client.get('/api/post/music/music-cozy-acoustic')
    assert song.status_code == 200 and song.headers['content-type'].startswith('audio/') and len(song.content) > 1000
    assert client.get('/api/post/music/khong-co').status_code == 404
    voice = client.get('/api/post/voice/Chị gái')
    assert voice.status_code == 200 and voice.content == b'RIFFwav'
    assert client.get('/api/post/voice/..%2Fx').status_code == 404


SAMPLE = Path(__file__).with_name('fixtures') / 'vi_speech.ogg'


def whisper_ready() -> bool:
    sys.path.insert(0, str(ROOT))
    import whisper_asr
    try:
        return whisper_asr.pick_model()[1]
    except ImportError:
        return False


@pytest.mark.slow
@pytest.mark.skipif(not whisper_ready(), reason='chưa có faster-whisper hoặc model Whisper trong cache')
def test_duck_with_real_whisper_puts_speech_spans_in_mix_plan(post, tmp_path):
    client, _server = post
    src = tmp_path / 'noi.mp4'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=180x320:r=24:d=5', '-i', str(SAMPLE),
                    '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(src)], check=True)
    body = {'clips': [{'path': str(src)}], 'audio': {'music': 'music-cozy-acoustic', 'duck': True}}
    job = wait(client, client.post('/api/post/render', json=body).json()['id'], timeout=300)
    assert job['status'] == 'done', job
    assert job['notes'] == []
    assert job['audio']['duck_db'] > 0
    (start, end), *_ = job['audio']['speech']
    assert 0.3 <= start < end <= 5.0


def test_whisper_error_is_logged_not_swallowed(post, tmp_path, monkeypatch):
    client, _server = post
    monkeypatch.setenv('FLOWFIT_ASR_MODEL', '/khong/co/model')
    monkeypatch.setenv('HF_HUB_OFFLINE', '1')
    src = tmp_path / 'a.mp4'
    clip(src, 1.5)
    body = {'clips': [{'path': str(src)}], 'audio': {'music': 'music-cozy-acoustic', 'duck': True}}
    job = wait(client, client.post('/api/post/render', json=body).json()['id'])
    assert job['status'] == 'done', job
    assert job['audio']['speech'] == []
    assert any('Whisper' in note for note in job['notes']), job['notes']
