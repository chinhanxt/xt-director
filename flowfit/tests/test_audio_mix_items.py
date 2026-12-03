"""audio_bed.mix_items (#90): bộ trộn v2 — SFX đặt tay, hạ nhạc đúng đoạn nói, lặp crossfade, stereo, chuỗi giọng,
cân giọng, báo cáo loudness. Tiếng giả sinh bằng ffmpeg (không cần OmniVoice / Whisper)."""
import importlib
import subprocess
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
SR = 48000


@pytest.fixture
def ab(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT))
    return importlib.import_module('audio_bed')


def lavfi(path: Path, graph: str, seconds: float, af: str = '', channels: int = 1):
    """Ghi wav từ nguồn lavfi (graph có thể là amerge của 2 nguồn cho stereo)."""
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', graph, '-t', f'{seconds}',
                    *(['-af', af] if af else []), '-ac', str(channels), '-ar', str(SR), str(path)], check=True)
    return path


def pcm(path: Path, channels: int = 2) -> np.ndarray:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-vn', '-ac', str(channels), '-ar', str(SR),
                          '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, channels)


def rms_db(x: np.ndarray) -> float:
    return 20 * np.log10(max(float(np.sqrt(np.mean(np.square(x)))), 1e-9))


def onset(x: np.ndarray, after: float, thresh: float = 0.05) -> float:
    a = int(after * SR)
    hit = np.flatnonzero(np.abs(x[a:]) > thresh)
    return (a + hit[0]) / SR


def voice_file(tmp_path: Path, spans, seconds: float, name='voice.wav') -> Path:
    """Giọng giả: sine 220 Hz chỉ kêu trong các đoạn nói."""
    on = '+'.join(f'between(t,{a},{b})' for a, b in spans)
    return lavfi(tmp_path / name, f'sine=frequency=220:sample_rate={SR}', seconds, f"volume='{on}':eval=frame,volume=-12dB")


def test_two_hand_placed_sfx_land_within_20ms(ab, tmp_path):
    burst = lavfi(tmp_path / 'pop.wav', f'sine=frequency=1000:sample_rate={SR}', 0.08)
    items = [{'src': str(burst), 't0': 1.234, 'kind': 'sfx'}, {'src': str(burst), 't0': 3.5, 'kind': 'sfx'}]
    out = tmp_path / 'sfx.wav'
    ab.mix_items(None, items, 5.0, str(out), voice_chain=False)
    mono = pcm(out).mean(axis=1)
    assert abs(onset(mono, 0.0) - 1.234) <= 0.02
    assert abs(onset(mono, 2.0) - 3.5) <= 0.02


def test_catalog_id_is_a_valid_src(ab, tmp_path):
    out = tmp_path / 'id.wav'
    ab.mix_items(None, [{'src': 'whoosh-soft', 't0': 0.5}], 2.0, str(out), voice_chain=False)
    mono = pcm(out).mean(axis=1)
    assert rms_db(mono[:int(0.45 * SR)]) < -80 and rms_db(mono[int(0.5 * SR):int(1.2 * SR)]) > -40


def test_plan_puts_whoosh_only_at_marked_cuts_with_chosen_ids(ab):
    sounds = ab.catalog()
    d = ab.plan(9.0, cuts=[3.0, 6.0], spans=[(0.5, 8.0)], sounds=sounds, music=None, whoosh_at=[1],
                whoosh_id='whoosh-soft', chime_id='success-2')
    whooshes = [c for c in d['sfx'] if c['role'] == 'transition']
    assert [c['id'] for c in whooshes] == ['whoosh-soft'] and 3.0 < whooshes[0]['at'] < 6.0
    assert [c['id'] for c in d['sfx'] if c['role'] == 'cta'] == ['success-2']
    none = ab.plan(9.0, cuts=[3.0, 6.0], spans=[], sounds=sounds, music=None, whoosh_at=[])
    assert none['sfx'] == []


def test_music_ducks_only_during_speech(ab, tmp_path):
    music = lavfi(tmp_path / 'm.wav', f'anoisesrc=color=pink:sample_rate={SR}:seed=3', 10.0, 'volume=-10dB')
    speech = [(2.0, 4.0), (6.0, 8.0)]
    out = tmp_path / 'duck.wav'
    ab.mix_items(None, [{'src': str(music), 't0': 0, 'kind': 'music', 'duck': True, 'duck_db': -12,
                         'attack': 0.15, 'release': 0.4}], 10.0, str(out), speech=speech, voice_chain=False)
    mono = pcm(out).mean(axis=1)
    inside = np.concatenate([mono[int(a * SR):int(b * SR)] for a, b in speech])
    outside = np.concatenate([mono[int(a * SR):int(b * SR)] for a, b in [(0.3, 1.8), (4.5, 5.8), (8.5, 9.7)]])
    assert rms_db(outside) - rms_db(inside) >= 12 - 2


def test_short_music_loops_without_gap_or_jump(ab, tmp_path):
    # 10 s nhạc có đuôi im 0,4 s (như file loop thật) → video 25 s: chỗ nối không được im hay nhảy biên độ
    music = lavfi(tmp_path / 'loop.wav', f'anoisesrc=color=pink:sample_rate={SR}:seed=7', 10.0,
                  "volume='lt(t,9.6)':eval=frame,volume=-10dB")
    out = tmp_path / 'looped.wav'
    ab.mix_items(None, [{'src': str(music), 't0': 0, 'kind': 'music', 'loop': True}], 25.0, str(out), voice_chain=False)
    mono = pcm(out).mean(axis=1)
    assert mono.size == 25 * SR
    win = int(0.05 * SR)
    levels = np.array([rms_db(mono[i:i + win]) for i in range(int(0.5 * SR), mono.size - int(0.5 * SR) - win, win)])
    med = float(np.median(levels))
    assert levels.min() > med - 4, levels.min() - med  # không có chỗ im
    src = pcm(music, 1)[:int(9.5 * SR), 0]
    natural = np.abs(np.diff([rms_db(src[i:i + win]) for i in range(0, src.size - win, win)])).max()
    assert np.abs(np.diff(levels)).max() <= natural + 1  # chỗ nối không nhảy hơn biến động tự nhiên của nhạc


def test_loop_fade_in_out_and_music_in_point(ab, tmp_path):
    music = lavfi(tmp_path / 'm.wav', f'anoisesrc=color=pink:sample_rate={SR}:seed=5', 8.0, 'volume=-10dB')
    out = tmp_path / 'f.wav'
    ab.mix_items(None, [{'src': str(music), 't0': 1.0, 'in': 2.0, 'out': 6.0, 'fade_in': 0.5, 'fade_out': 1.0,
                         'kind': 'music'}], 7.0, str(out), voice_chain=False)
    mono = pcm(out).mean(axis=1)
    assert rms_db(mono[:int(0.95 * SR)]) < -80  # trước t0 im
    assert rms_db(mono[int(5.05 * SR):]) < -80  # hết 4 s nguồn (2..6) là im
    assert rms_db(mono[int(1.0 * SR):int(1.1 * SR)]) < rms_db(mono[int(2.0 * SR):int(3.0 * SR)]) - 6  # đang fade vào
    assert rms_db(mono[int(4.85 * SR):int(5.0 * SR)]) < rms_db(mono[int(2.0 * SR):int(3.0 * SR)]) - 6  # fade ra


def test_phrase_end_stops_at_quiet_point_within_one_second(ab, tmp_path):
    # nhạc có khoảng lặng ở 8,4–8,7 s; video 9 s → kết ở chỗ lặng, không cắt giữa câu
    music = lavfi(tmp_path / 'p.wav', f'anoisesrc=color=pink:sample_rate={SR}:seed=9', 12.0,
                  "volume='1-between(t,8.4,8.7)':eval=frame,volume=-10dB")
    out = tmp_path / 'p_out.wav'
    ab.mix_items(None, [{'src': str(music), 't0': 0, 'kind': 'music', 'fade_out': 0.5, 'end': 'phrase'}], 9.0,
                 str(out), voice_chain=False)
    mono = pcm(out).mean(axis=1)
    assert rms_db(mono[int(8.75 * SR):]) < -80


def test_export_is_stereo_minus_14_lufs_and_reports(ab, tmp_path):
    voice = voice_file(tmp_path, [(0.5, 3.0), (4.0, 7.5)], 8.0)
    stereo = tmp_path / 'st.wav'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'sine=frequency=440:sample_rate={SR}',
                    '-f', 'lavfi', '-i', f'anoisesrc=color=brown:sample_rate={SR}:seed=1', '-filter_complex',
                    '[0][1]amerge=inputs=2', '-t', '8', '-ac', '2', str(stereo)], check=True)
    out = tmp_path / 'final.m4a'
    report = ab.mix_items(str(voice), [{'src': str(stereo), 't0': 0, 'kind': 'music', 'loop': True, 'duck': True}],
                          8.0, str(out), speech=[(0.5, 3.0), (4.0, 7.5)])
    lr = pcm(out)
    gap = lr[int(3.2 * SR):int(3.8 * SR)]  # lúc nghỉ chỉ còn nhạc: hai kênh khác nhau (nhạc giữ stereo)
    assert lr.shape[1] == 2 and abs(np.corrcoef(gap[:, 0], gap[:, 1])[0, 1]) < 0.5
    talk = lr[int(1.0 * SR):int(2.5 * SR)]  # lúc nói giọng ở giữa: hai kênh gần như trùng
    assert np.corrcoef(talk[:, 0], talk[:, 1])[0, 1] > 0.95
    measured = ab.loudness(out)
    assert abs(measured['lufs'] - (-14.0)) <= 1.0 and measured['true_peak'] <= -1.0
    assert set(report) >= {'lufs', 'true_peak', 'lra', 'music_vs_voice_db'}
    assert report['lufs'] == measured['lufs'] and report['lra'] is not None
    assert -22 < report["music_vs_voice_db"] < -14  # #143: nhạc 12 dB + hạ 6 dB dưới giọng lúc nói (mức cũ 18 + 12)


def test_voice_chain_cuts_rumble_below_80hz(ab, tmp_path):
    voice = lavfi(tmp_path / 'hum.wav', f'sine=frequency=50:sample_rate={SR}', 4.0,
                  f'volume=-12dB')
    tone = lavfi(tmp_path / 'tone.wav', f'sine=frequency=1000:sample_rate={SR}', 4.0, 'volume=-12dB')
    both = tmp_path / 'both.wav'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(voice), '-i', str(tone), '-filter_complex',
                    'amix=inputs=2:normalize=0', str(both)], check=True)

    def low_share(chain: bool) -> float:
        out = tmp_path / f'v{int(chain)}.wav'
        ab.mix_items(str(both), [], 4.0, str(out), voice_chain=chain)
        x = pcm(out).mean(axis=1)[SR:3 * SR]
        spec = np.abs(np.fft.rfft(x)) ** 2
        f = np.fft.rfftfreq(x.size, 1 / SR)
        return 10 * np.log10(spec[f < 80].sum() / spec.sum())

    assert low_share(True) < low_share(False) - 10


def test_voice_items_are_leveled_to_the_same_loudness(ab, tmp_path):
    loud = voice_file(tmp_path, [(0.0, 2.0)], 2.0, 'loud.wav')
    quiet = lavfi(tmp_path / 'quiet.wav', f'sine=frequency=220:sample_rate={SR}', 2.0, 'volume=-30dB')
    out = tmp_path / 'lv.wav'
    ab.mix_items(None, [{'src': str(loud), 't0': 0, 'kind': 'voice'}, {'src': str(quiet), 't0': 3, 'kind': 'voice'},
                        {'src': str(quiet), 't0': 6, 'kind': 'voice', 'volume_db': -6}], 8.0, str(out),
                 voice_chain=False)
    mono = pcm(out).mean(axis=1)
    a, b, c = (rms_db(mono[int(s * SR):int((s + 1.5) * SR)]) for s in (0.2, 3.2, 6.2))
    assert abs(a - b) <= 1.0 and abs((a - c) - 6) <= 1.0


def test_legacy_mix_goes_through_mix_items(ab, tmp_path, monkeypatch):
    voice = voice_file(tmp_path, [(0.5, 3.0)], 4.0, 'v.wav')
    seen = {}
    real = ab.mix_items

    def spy(voice_path, items, duration, out, **kw):
        seen.update(items=items, duration=duration, kw=kw)
        return real(voice_path, items, duration, out, **kw)

    monkeypatch.setattr(ab, 'mix_items', spy)
    decision = ab.mix(voice, tmp_path / 'legacy.m4a', cuts=[2.0], spans=[(0.5, 3.0)], music='music-lofi-chill-loop')
    kinds = [i['kind'] for i in seen['items']]
    assert kinds == ['music', 'sfx', 'sfx'] and seen['kw']['voice_chain'] is False
    assert abs(seen['duration'] - 4.0) < 0.05
    assert decision['music'] == 'music-lofi-chill-loop' and abs(decision['master']['lufs'] + 14) <= 1.0
    assert decision['loudness']['lra'] is not None


def test_library_cues_become_sfx_items_with_gain(ab, tmp_path, monkeypatch):
    """#141 cues {id, at, gain_db} đi qua mix_items thành mục SFX volume_db = gain_db."""
    voice = voice_file(tmp_path, [(0.5, 3.0)], 4.0, 'v.wav')
    seen = {}
    real = ab.mix_items

    def spy(voice_path, items, duration, out, **kw):
        seen['items'] = items
        return real(voice_path, items, duration, out, **kw)

    monkeypatch.setattr(ab, 'mix_items', spy)
    ab.mix(voice, tmp_path / 'cue.m4a', cuts=[], spans=[], music=None, whoosh=False, chime=False,
           cues=[{'id': 'pop-1', 'at': 1.5, 'gain_db': -6}, {'id': 'khong-co', 'at': 1.0}])
    assert [(i['src'], i['t0'], i['kind'], i['volume_db']) for i in seen['items']] == [('pop-1', 1.5, 'sfx', -6.0)]
