"""Trộn sẵn nhạc nền + SFX vào video đã ghép, bằng code (không để Editor tự xoay xở).

Lõi là mix_items (#90): một danh sách mục tiếng {src, t0, in, out, volume_db, fade_in, fade_out, duck, duck_db,
attack, release, loop, kind} trộn stereo lên giọng (giữa), master −14 LUFS / trần −1 dBTP, trả báo cáo loudness.
Xem trước và bản xuất cùng đi qua đây. mix() (đường cũ audio.music / whoosh / chime) chỉ đổi kế hoạch thành mục tiếng:
- Nhạc CC0 (flowfit/assets/audio/cc0) đặt thấp hơn giọng ~12 dB, khi có thoại duck thêm ~6 dB (#143: người dùng 29/10
  không nghe thấy nhạc / SFX ở mức cũ 18 + 9 dB, whoosh 12 / chime 10 dB dưới giọng)
  (theo span thoại Whisper, attack 80 ms / release 300 ms — theo motionmaxxing/claude-youtube-editor).
- SFX: whoosh kết thúc đúng điểm nối cảnh, chime/cha-ching ở CTA (cuối câu thoại cuối), SFX thư viện đặt theo mốc (#141).
"""
import json
import subprocess
from pathlib import Path

import numpy as np

SR = 48000
LIBRARY = Path(__file__).resolve().parent / 'assets/audio/cc0'
# Mức chuẩn (một nguồn chung cho xem trước + bản xuất). #143 (người dùng 29/10): mức cũ 18 / 9 / 12 / 10 dB làm nhạc
# chìm ~27 dB dưới tiếng clip khi nói suốt video, whoosh / chime bị lấp → nâng lên 12 / 6 / 8 / 6 dB.
MUSIC_UNDER_VOICE_DB = 12.0
DUCK_DB = 6.0
ATTACK, RELEASE = 0.08, 0.30
SFX_UNDER_VOICE_DB = 8.0  # SFX thư viện đặt theo mốc (#141), như whoosh
WHOOSH_UNDER_VOICE_DB = 8.0
CTA_UNDER_VOICE_DB = 6.0  # chime / cha-ching ở CTA
# Nhạc hợp video bán hàng KOC: tươi, có nhịp, không lấn giọng.
MUSIC_PREFERENCE = ('music-funky-house', 'music-energetic-jazz-funk', 'music-happy-clap-17s', 'music-energetic-22s',
                    'music-cozy-acoustic', 'music-lofi-chill-loop')


def catalog() -> dict:
    data = json.loads((LIBRARY / 'catalog.json').read_text())
    return {s['id']: s for s in data['sounds']}


def read(path: Path, channels: int = 1, af: str = '') -> np.ndarray:
    """PCM 48 kHz float: mono (n,) hoặc (n, channels). af = chuỗi filter ffmpeg áp trước khi đọc."""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-vn', *(['-af', af] if af else []),
                          '-ac', str(channels), '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).copy()
    return x if channels == 1 else x.reshape(-1, channels)


def db(x: np.ndarray) -> float:
    r = float(np.sqrt(np.mean(np.square(x)))) if x.size else 0.0
    return 20 * np.log10(max(r, 1e-9))


def plan(duration: float, cuts: list[float], spans: list[tuple[float, float]], sounds: dict,
         music: str | None = 'auto', whoosh: bool = True, chime: bool = True, duck: bool = True,
         whoosh_id: str | None = None, chime_id: str | None = None, whoosh_at: list[int] | None = None,
         cues: list[dict] | None = None) -> dict:
    """Quyết định nhạc/SFX — tách riêng để test và để Reviewer đọc được.
    music: 'auto' = bài đầu tiên trong MUSIC_PREFERENCE, id trong catalog = bài đó, None/'' = không nhạc.
    B2: whoosh_id / chime_id chọn tiếng; whoosh_at = chỉ số điểm nối có whoosh (None = mọi chỗ nối như cũ).
    cues: SFX thư viện [{id, at, gain_db}] (#141), dưới giọng SFX_UNDER_VOICE_DB, id lạ thì bỏ."""
    music_id = next((m for m in MUSIC_PREFERENCE if m in sounds), None) if music == 'auto' else (music or None)
    sfx = []
    whoosh_id = whoosh_id if whoosh_id in sounds else ('whoosh-reverse-1s' if 'whoosh-reverse-1s' in sounds else 'whoosh-soft')
    marked = [c for i, c in enumerate(cuts) if whoosh_at is None or i in whoosh_at]
    for cut in marked if whoosh else []:
        length = sounds[whoosh_id]['duration_s']
        sfx.append({'id': whoosh_id, 'at': round(max(0.0, cut - length + 0.03), 3), 'role': 'transition',
                    'under_voice_db': WHOOSH_UNDER_VOICE_DB})
    cta = chime_id if chime_id in sounds else ('cash-register-cha-ching' if 'cash-register-cha-ching' in sounds else 'success-2')
    if spans and chime:
        sfx.append({'id': cta, 'at': round(min(duration - 0.6, spans[-1][1] + 0.1), 3), 'role': 'cta',
                    'under_voice_db': CTA_UNDER_VOICE_DB})
    for c in cues or []:
        if c.get('id') in sounds and 0 <= float(c.get('at', -1)) < duration:
            sfx.append({'id': c['id'], 'at': round(float(c['at']), 3), 'role': 'cue',
                        'under_voice_db': SFX_UNDER_VOICE_DB - float(c.get('gain_db') or 0)})
    return {'music': music_id, 'music_under_voice_db': MUSIC_UNDER_VOICE_DB, 'duck_db': DUCK_DB if duck else 0.0, 'sfx': sfx}


SILENT_DB, SILENT_REF_DB = -60.0, -20.0  # không có thoại: đặt nhạc/SFX theo mức tuyệt đối, master kéo về −14 LUFS
TARGET_LUFS, CEILING = -14.0, -1.0
LIMIT = CEILING - 0.5  # limiter đặt thấp hơn trần 0,5 dB: chừa chỗ cho đỉnh liên mẫu sau AAC
UNDER = {'music': MUSIC_UNDER_VOICE_DB, 'sfx': SFX_UNDER_VOICE_DB, 'voice': 0.0}  # volume_db = 0 nghĩa là mức chuẩn của loại tiếng
LOOP_XFADE = 0.05
# B7 theo skills/post/audio/_base.md: khử ồn → cắt thấp → nén → presence → de-ess
VOICE_CHAIN = ('afftdn=nf=-25,highpass=f=90,highpass=f=90,'
               'acompressor=threshold=-18dB:ratio=3:attack=15:release=120,'
               'equalizer=f=3500:t=q:w=1:g=2.5,deesser')
AUDIO_EXT = {'.m4a': 'aac', '.aac': 'aac', '.wav': 'pcm_s16le', '.flac': 'flac', '.mp3': 'libmp3lame'}


def resolve(src: str) -> Path:
    """id trong catalog hoặc đường dẫn file."""
    song = catalog().get(src)
    return LIBRARY / song['file'] if song else Path(src).expanduser()


def frames_db(x: np.ndarray, win: int) -> np.ndarray:
    m = x if x.ndim == 1 else x.mean(axis=1)
    k = m.size // win
    if k == 0:
        return np.array([db(m)])
    return 10 * np.log10(np.maximum(np.mean(np.square(m[:k * win].reshape(k, win)), axis=1), 1e-18))


def active_db(x: np.ndarray) -> float:
    """Mức RMS phần có tiếng (khung 20 ms trong 30 dB dưới khung to nhất) — để cân giọng giữa các clip."""
    win = int(0.02 * SR)
    f = frames_db(x, win)
    on = f > f.max() - 30
    return 10 * np.log10(max(float(np.mean(10 ** (f[on] / 10))), 1e-18))


def trim_silence(x: np.ndarray, below_db: float = 40.0) -> np.ndarray:
    """Bỏ khoảng lặng đầu / đuôi (khung 10 ms thấp hơn trung vị below_db) để vòng lặp không hở."""
    win = int(0.01 * SR)
    f = frames_db(x, win)
    on = np.flatnonzero(f > np.median(f) - below_db)
    return x[on[0] * win:(on[-1] + 1) * win] if on.size else x


def loop_fill(seg: np.ndarray, n: int, xfade: float = LOOP_XFADE) -> np.ndarray:
    """B11: lặp seg cho đủ n mẫu, mỗi chỗ nối crossfade đẳng công suất (không click, không hụt biên độ)."""
    seg = trim_silence(seg)
    if seg.shape[0] >= n:
        return seg[:n]
    x = max(1, min(int(xfade * SR), seg.shape[0] // 4))
    t = np.linspace(0, np.pi / 2, x, dtype=np.float32)[:, None]
    first = seg.copy()
    first[-x:] *= np.cos(t)
    piece = first.copy()
    piece[:x] *= np.sin(t)
    out = np.zeros((n + seg.shape[0], seg.shape[1]), dtype=np.float32)
    pos = 0
    while pos < n:
        out[pos:pos + seg.shape[0]] += first if pos == 0 else piece
        pos += seg.shape[0] - x
    return out[:n]


def duck_gain(n: int, spans, depth_db: float, attack: float, release: float) -> np.ndarray:
    """B6: hệ số nhân của nhạc — hạ depth_db đúng trong đoạn nói, dốc xuống `attack` giây trước câu, trồi lại
    `release` giây sau câu."""
    m = np.zeros(n, dtype=np.float32)
    for a, b in spans:
        for lo, hi, v0, v1 in ((a - attack, a, 0.0, 1.0), (a, b, 1.0, 1.0), (b, b + release, 1.0, 0.0)):
            i, j = int(round(lo * SR)), int(round(hi * SR))
            if j <= i or j <= 0 or i >= n:
                continue
            vals = np.linspace(v0, v1, j - i, dtype=np.float32)
            i0, j0 = max(i, 0), min(j, n)
            m[i0:j0] = np.maximum(m[i0:j0], vals[i0 - i:j0 - i])
    return (10 ** (depth_db * m / 20)).astype(np.float32)


def phrase_end(x: np.ndarray, within: float = 1.0) -> int:
    """B3: kết nhạc ở chỗ lặng nhất trong `within` giây cuối (khoảng nghỉ / ngay trước phách mạnh)."""
    win = int(0.02 * SR)
    a = max(0, x.shape[0] - int(within * SR))
    f = frames_db(x[a:], win)
    return a + int(np.argmin(f)) * win if f.size > 1 else x.shape[0]


def render_item(it: dict, n: int, ref_db: float, speech) -> tuple[int, np.ndarray]:
    """Một mục tiếng → (mẫu bắt đầu, tín hiệu stereo đã gain / fade / duck)."""
    kind = it.get('kind', 'sfx')
    src = read(resolve(it['src']), 2)
    a = int(float(it.get('in') or 0) * SR)
    b = int(it['out'] * SR) if it.get('out') is not None else src.shape[0]
    seg = src[a:b]
    t0 = int(round(float(it.get('t0') or 0) * SR))
    room = n - max(t0, 0)
    if seg.shape[0] == 0 or room <= 0:
        return t0, np.zeros((0, 2), dtype=np.float32)
    level = active_db(seg) if kind == 'voice' else db(seg.mean(axis=1))
    sig = loop_fill(seg, room) if it.get('loop') else seg[:room].copy()
    if t0 < 0:
        sig, t0 = sig[-t0:], 0
    if it.get('end') == 'phrase' and sig.shape[0] > 2 * SR:
        sig = sig[:phrase_end(sig)]
    sig *= 10 ** ((ref_db - UNDER.get(kind, 0.0) + float(it.get('volume_db') or 0) - level) / 20)
    L = sig.shape[0]
    fi, fo = min(int(float(it.get('fade_in') or 0) * SR), L), min(int(float(it.get('fade_out') or 0) * SR), L)
    if fi:
        sig[:fi] *= np.linspace(0, 1, fi, dtype=np.float32)[:, None]
    if fo:
        sig[L - fo:] *= np.linspace(1, 0, fo, dtype=np.float32)[:, None]
    if it.get('duck') and speech:
        g = duck_gain(n, speech, float(it.get('duck_db', -DUCK_DB)), float(it.get('attack', 0.15)), float(it.get('release', 0.4)))
        sig *= g[t0:t0 + L, None]
    return t0, sig


def mix_items(voice: str | None, items: list[dict], duration: float, out: str, *,
              speech: list[tuple[float, float]] | None = None, voice_chain: bool = True,
              target_lufs: float = TARGET_LUFS) -> dict:
    """Bộ trộn v2 (#90). Giọng (file tiếng/video, có thể None) ở giữa, mục tiếng giữ stereo; mức của mục = mức chuẩn
    theo loại (nhạc 18 dB, SFX 12 dB dưới giọng; voice cân về đúng mức giọng chính — B10) + volume_db.
    speech = mốc nói (Whisper) để đo giọng và hạ nhạc (duck). Ghi out (video của voice được giữ nếu out là video).
    Trả {lufs, true_peak, lra, music_vs_voice_db, voice_db}."""
    n = int(round(duration * SR))
    out = Path(out)
    v = np.zeros(n, dtype=np.float32)
    if voice:
        got = read(Path(voice), 1, VOICE_CHAIN if voice_chain else '')[:n]
        v[:got.size] = got
    spans = [(a, b) for a, b in (speech or []) if b > a]
    voiced = np.concatenate([v[int(a * SR):int(b * SR)] for a, b in spans]) if spans else v
    voice_db = db(voiced)
    ref_db = voice_db if voice_db > SILENT_DB else SILENT_REF_DB
    mix = np.repeat(v[:, None], 2, axis=1)
    music = np.zeros((n, 2), dtype=np.float32)
    voices = mix.copy()
    for it in items:
        t0, sig = render_item(it, n, ref_db, spans)
        part = sig[:n - t0]
        mix[t0:t0 + part.shape[0]] += part
        kind = it.get('kind', 'sfx')
        if kind in ('music', 'voice'):
            (music if kind == 'music' else voices)[t0:t0 + part.shape[0]] += part
    idx = np.concatenate([np.arange(int(a * SR), min(int(b * SR), n)) for a, b in spans]) if spans else slice(None)
    mv = db(music[idx].mean(axis=1)) - db(voices[idx].mean(axis=1))
    music_vs_voice = round(mv, 1) if db(music.mean(axis=1)) > -120 and db(voices.mean(axis=1)) > -120 else None
    raw = out.with_suffix('.bed.f32')
    raw.write_bytes(mix.astype(np.float32).tobytes())
    audio_out = out.suffix.lower() in AUDIO_EXT
    codec = AUDIO_EXT.get(out.suffix.lower(), 'aac')
    video_in = ['-i', str(voice)] if voice and not audio_out else []
    try:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', *video_in, '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', str(raw),
                        *(['-map', '0:v?', '-map', '1:a', '-c:v', 'copy', '-shortest'] if video_in else []),
                        '-af', master_filter(raw, target_lufs), '-ac', '2', '-c:a', codec,
                        *(['-b:a', '192k'] if codec == 'aac' else []), *(['-movflags', '+faststart'] if codec == 'aac' else []),
                        str(out)], check=True)
    finally:
        raw.unlink(missing_ok=True)
    correct(out, target_lufs=target_lufs)
    return {**loudness(out), 'music_vs_voice_db': music_vs_voice, 'voice_db': round(voice_db, 1)}


def legacy_items(decision: dict, volume_db: float = 0.0) -> list[dict]:
    """Kế hoạch của plan() (audio.music / whoosh / chime cũ) → mục tiếng cho mix_items, cùng mức như trước."""
    items = []
    if decision['music']:
        items.append({'src': decision['music'], 't0': 0.0, 'kind': 'music', 'volume_db': volume_db, 'loop': True,
                      'fade_in': 0.3, 'fade_out': 1.2, 'duck': decision['duck_db'] > 0, 'duck_db': -decision['duck_db'],
                      'attack': ATTACK, 'release': RELEASE})
    for cue in decision['sfx']:
        items.append({'src': cue['id'], 't0': cue['at'], 'kind': 'sfx', 'volume_db': UNDER['sfx'] - cue['under_voice_db'],
                      'role': cue['role']})
    return items


def media_duration(path: Path) -> float:
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)],
                         capture_output=True, text=True, check=True).stdout
    return float(out.strip())


def mix(video: Path, dst: Path, cuts: list[float], spans: list[tuple[float, float]], music: str | None = 'auto',
        volume_db: float = 0.0, duck: bool = True, whoosh: bool = True, chime: bool = True, *,
        items: list[dict] | None = None, voice_chain: bool = False, whoosh_id: str | None = None,
        chime_id: str | None = None, whoosh_at: list[int] | None = None,
        cues: list[dict] | None = None) -> dict:
    """Đường cũ: ghi dst = video với tiếng đã trộn nhạc/SFX và master. Trả về kế hoạch đã áp dụng (để log/QA).
    volume_db cộng thêm vào mức nhạc nền (âm = nhỏ hơn); duck=False thì nhạc không tự hạ khi có thoại.
    cues (#141) thành mục SFX volume_db = gain_db; items (mục tiếng đặt tay, B1) cộng thêm vào kế hoạch;
    mọi trường mới mặc định giữ kết quả như trước."""
    sounds = catalog()
    duration = len(read(video)) / SR
    decision = plan(duration, cuts, spans, sounds, music=music, whoosh=whoosh, chime=chime, duck=duck,
                    whoosh_id=whoosh_id, chime_id=chime_id, whoosh_at=whoosh_at, cues=cues)
    report = mix_items(str(video), legacy_items(decision, volume_db) + list(items or []), duration, str(dst),
                       speech=spans, voice_chain=voice_chain)
    decision.update(voice_db=report['voice_db'], volume_db=volume_db, duration=round(duration, 3), cuts=cuts, spans=spans,
                    items=list(items or []), voice_chain=voice_chain, master=report, loudness=report)
    return decision


def correct(dst: Path, tolerance: float = 0.5, target_lufs: float = TARGET_LUFS):
    """Lượt 2: đo file thật sau mã hoá / stereo, bù gain còn thiếu (limiter vẫn giữ trần)."""
    measured = loudness(dst)
    if measured['lufs'] is None or (abs(target_lufs - measured['lufs']) <= tolerance
                                    and (measured['true_peak'] is None or measured['true_peak'] <= CEILING)):
        return
    gain = target_lufs - measured['lufs']
    if abs(gain) <= tolerance:  # đủ to nhưng đỉnh liên mẫu vượt trần: hạ đúng phần vượt (vẫn trong dung sai)
        gain = max(gain - tolerance, min(gain, CEILING - 0.2 - measured['true_peak']))
    codec = AUDIO_EXT.get(dst.suffix.lower(), 'aac')
    tmp = dst.with_name(dst.stem + '.fix' + dst.suffix)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(dst), '-c:v', 'copy',
                    '-af', f'volume={gain:.2f}dB,alimiter=limit={10 ** (LIMIT / 20):.4f}:level=disabled',
                    '-c:a', codec, *(['-b:a', '192k', '-movflags', '+faststart'] if codec == 'aac' else []), str(tmp)],
                   check=True)
    tmp.replace(dst)


def master_filter(raw: Path, target_lufs: float = TARGET_LUFS) -> str:
    """Đo rồi chỉnh gain tuyến tính tới target, limiter chặn trần (loudnorm 1 lượt hụt trên clip ngắn)."""
    measured = loudness(raw, raw=True)['lufs'] or target_lufs
    gain = max(-20.0, min(20.0, target_lufs - measured))
    return f'volume={gain:.2f}dB,alimiter=limit={10 ** (LIMIT / 20):.4f}:level=disabled,aresample=48000'


def loudness(path: Path, raw: bool = False) -> dict:
    """B13: integrated LUFS, true peak (dBTP), LRA (LU) của file (raw = f32 stereo 48 kHz)."""
    src = ['-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', str(path)] if raw else ['-i', str(path)]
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
    return {'lufs': grab('I:'), 'true_peak': grab('Peak:'), 'lra': grab('LRA:')}
