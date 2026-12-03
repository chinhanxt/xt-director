"""audio_bed (#6): kế hoạch nhạc/SFX và trộn thật lên clip giả do ffmpeg sinh (không cần OmniVoice)."""
import importlib
import json
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def audio_bed(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT))
    return importlib.import_module('audio_bed')


def fake_clip(path: Path, seconds: float = 4.0):
    """Hình màu + giọng giả: sine 220 Hz kêu từ 0.5 s đến 3.0 s, im lặng phần còn lại."""
    subprocess.run(['ffmpeg', '-v', 'error', '-y',
                    '-f', 'lavfi', '-i', f'color=c=gray:s=320x240:r=25:d={seconds}',
                    '-f', 'lavfi', '-i', f'sine=frequency=220:sample_rate=48000:duration={seconds}',
                    '-af', "volume='between(t,0.5,3.0)':eval=frame,volume=-12dB",
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', str(path)], check=True)


def audio_streams(path: Path) -> list:
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type',
                          '-of', 'json', str(path)], capture_output=True, text=True, check=True).stdout
    return json.loads(out)['streams']


def test_library_ships_inside_flowfit(audio_bed):
    assert audio_bed.LIBRARY == ROOT / 'assets/audio/cc0'
    sounds = audio_bed.catalog()
    assert sounds and all((audio_bed.LIBRARY / s['file']).is_file() for s in sounds.values())


def test_plan_picks_music_whoosh_before_cut_and_cta_after_last_line(audio_bed):
    decision = audio_bed.plan(8.0, cuts=[4.0], spans=[(0.5, 3.5), (4.5, 7.0)], sounds=audio_bed.catalog())
    assert decision['music'] == 'music-funky-house'
    assert decision['music_under_voice_db'] == 12.0  # #143: mức mới theo phản hồi người dùng 29/10
    whoosh, cta = decision['sfx']
    assert whoosh['role'] == 'transition' and whoosh['at'] < 4.0
    assert cta['role'] == 'cta' and cta['at'] == 7.1


def test_mix_fake_clip_gives_audio_at_minus_14_lufs(audio_bed, tmp_path):
    src, dst = tmp_path / 'clip.mp4', tmp_path / 'mixed.mp4'
    fake_clip(src)
    decision = audio_bed.mix(src, dst, cuts=[2.0], spans=[(0.5, 3.0)])
    assert dst.is_file() and len(audio_streams(dst)) == 1
    lufs = audio_bed.loudness(dst)['lufs']
    assert lufs is not None and abs(lufs - (-14.0)) <= 1.0
    assert decision['music'] and decision['master']['lufs'] == lufs


def test_plan_follows_post_options(audio_bed):
    sounds = audio_bed.catalog()
    off = audio_bed.plan(8.0, cuts=[4.0], spans=[(0.5, 7.0)], sounds=sounds, music=None, whoosh=False, chime=False, duck=False)
    assert off['music'] is None and off['sfx'] == [] and off['duck_db'] == 0.0
    picked = audio_bed.plan(8.0, cuts=[4.0], spans=[], sounds=sounds, music='music-lofi-tea', chime=True)
    assert picked['music'] == 'music-lofi-tea' and [c['role'] for c in picked['sfx']] == ['transition']
