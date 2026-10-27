"""Trộn sẵn nhạc nền + SFX vào video đã ghép, bằng code (không để Editor tự xoay xở).

- Nhạc CC0 (flowfit/assets/audio/cc0) đặt thấp hơn giọng ~18 dB, khi có thoại duck thêm ~9 dB
  (bao theo span thoại Whisper, attack 80 ms / release 300 ms — theo motionmaxxing/claude-youtube-editor).
- SFX: whoosh kết thúc đúng điểm nối cảnh, chime/cha-ching ở CTA (cuối câu thoại cuối).
- Master: loudnorm −14 LUFS, true peak −1 dBTP.
"""
import json
import subprocess
from pathlib import Path

import numpy as np

SR = 48000
LIBRARY = Path(__file__).resolve().parent / 'assets/audio/cc0'
MUSIC_UNDER_VOICE_DB = 18.0
DUCK_DB = 9.0
ATTACK, RELEASE = 0.08, 0.30
# Nhạc hợp video bán hàng KOC: tươi, có nhịp, không lấn giọng.
MUSIC_PREFERENCE = ('music-funky-house', 'music-energetic-jazz-funk', 'music-happy-clap-17s', 'music-energetic-22s',
                    'music-cozy-acoustic', 'music-lofi-chill-loop')


def catalog() -> dict:
    data = json.loads((LIBRARY / 'catalog.json').read_text())
    return {s['id']: s for s in data['sounds']}


def read(path: Path) -> np.ndarray:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-vn', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def db(x: np.ndarray) -> float:
    r = float(np.sqrt(np.mean(np.square(x)))) if x.size else 0.0
    return 20 * np.log10(max(r, 1e-9))


def speech_mask(n: int, spans: list[tuple[float, float]]) -> np.ndarray:
    """1 trong lúc nói, 0 ngoài; làm mượt theo attack/release để duck không giật."""
    mask = np.zeros(n, dtype=np.float32)
    for a, b in spans:
        mask[max(0, int((a - ATTACK) * SR)):min(n, int((b + RELEASE) * SR))] = 1.0
    k = max(1, int(0.06 * SR))
    return np.convolve(mask, np.ones(k, dtype=np.float32) / k, mode='same').clip(0, 1)


def music_bed(n: int, music: np.ndarray) -> np.ndarray:
    if music.size == 0:
        return np.zeros(n, dtype=np.float32)
    bed = np.tile(music, int(np.ceil(n / music.size)) + 1)[:n].copy()
    fade_in, fade_out = int(0.3 * SR), int(1.2 * SR)
    bed[:fade_in] *= np.linspace(0, 1, fade_in)
    bed[-fade_out:] *= np.linspace(1, 0, fade_out)
    return bed


def place(track: np.ndarray, clip: np.ndarray, start_s: float, gain_db: float):
    a = int(start_s * SR)
    if a >= track.size or clip.size == 0:
        return
    a0 = max(0, a)
    part = clip[a0 - a:][:track.size - a0]
    track[a0:a0 + part.size] += part * 10 ** (gain_db / 20)


def plan(duration: float, cuts: list[float], spans: list[tuple[float, float]], sounds: dict) -> dict:
    """Quyết định nhạc/SFX — tách riêng để test và để Reviewer đọc được."""
    music_id = next((m for m in MUSIC_PREFERENCE if m in sounds), None)
    sfx = []
    whoosh = 'whoosh-reverse-1s' if 'whoosh-reverse-1s' in sounds else 'whoosh-soft'
    for cut in cuts:
        length = sounds[whoosh]['duration_s']
        sfx.append({'id': whoosh, 'at': round(max(0.0, cut - length + 0.03), 3), 'role': 'transition', 'under_voice_db': 12})
    cta = 'cash-register-cha-ching' if 'cash-register-cha-ching' in sounds else 'success-2'
    if spans:
        sfx.append({'id': cta, 'at': round(min(duration - 0.6, spans[-1][1] + 0.1), 3), 'role': 'cta', 'under_voice_db': 10})
    return {'music': music_id, 'music_under_voice_db': MUSIC_UNDER_VOICE_DB, 'duck_db': DUCK_DB, 'sfx': sfx}


def mix(video: Path, dst: Path, cuts: list[float], spans: list[tuple[float, float]]) -> dict:
    """Ghi dst = video với tiếng đã trộn nhạc/SFX và master. Trả về kế hoạch đã áp dụng (để log/QA)."""
    sounds = catalog()
    voice = read(video)
    n = voice.size
    duration = n / SR
    decision = plan(duration, cuts, spans, sounds)
    speech = np.concatenate([voice[int(a * SR):int(b * SR)] for a, b in spans]) if spans else voice
    voice_db = db(speech)
    out = voice.copy()
    if decision['music']:
        music = read(LIBRARY / sounds[decision['music']]['file'])
        bed = music_bed(n, music)
        base = voice_db - MUSIC_UNDER_VOICE_DB - db(music)
        gain = 10 ** (base / 20) * 10 ** (-DUCK_DB * speech_mask(n, spans) / 20)
        out += bed * gain
    for cue in decision['sfx']:
        clip = read(LIBRARY / sounds[cue['id']]['file'])
        place(out, clip, cue['at'], voice_db - cue['under_voice_db'] - db(clip))
    raw = dst.with_suffix('.bed.f32')
    raw.write_bytes(out.astype(np.float32).tobytes())
    try:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(video), '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', str(raw),
                        '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', master_filter(raw),
                        '-ac', '2', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', str(dst)], check=True)
    finally:
        raw.unlink(missing_ok=True)
    correct(dst)
    decision.update(voice_db=round(voice_db, 1), duration=round(duration, 3), cuts=cuts, spans=spans, master=loudness(dst))
    return decision


def correct(dst: Path, tolerance: float = 0.5):
    """Lượt 2: đo file thật sau AAC/stereo, bù gain còn thiếu (limiter vẫn giữ trần −1 dBTP)."""
    measured = loudness(dst)['lufs']
    if measured is None or abs(TARGET_LUFS - measured) <= tolerance:
        return
    tmp = dst.with_name(dst.stem + '.fix' + dst.suffix)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(dst), '-c:v', 'copy',
                    '-af', f'volume={TARGET_LUFS - measured:.2f}dB,alimiter=limit={10 ** (CEILING / 20):.4f}:level=disabled',
                    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', str(tmp)], check=True)
    tmp.replace(dst)


TARGET_LUFS, CEILING = -14.0, -1.0


def master_filter(raw: Path) -> str:
    """Đo rồi chỉnh gain tuyến tính tới −14 LUFS, limiter chặn −1 dBTP (loudnorm 1 lượt hụt trên clip ngắn)."""
    measured = loudness(raw, raw=True)['lufs'] or TARGET_LUFS
    gain = max(-20.0, min(20.0, TARGET_LUFS - measured))
    return f'volume={gain:.2f}dB,alimiter=limit={10 ** (CEILING / 20):.4f}:level=disabled,aresample=48000'


def loudness(path: Path, raw: bool = False) -> dict:
    src = ['-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', str(path)] if raw else ['-i', str(path)]
    err = subprocess.run(['ffmpeg', '-nostats', *src, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    tail = err[err.rfind('Summary:'):]
    def grab(label):
        for line in tail.splitlines():
            if line.strip().startswith(label):
                try:
                    return float(line.split(':')[1].split()[0])
                except (IndexError, ValueError):
                    return None
    return {'lufs': grab('I:'), 'true_peak': grab('Peak:')}
