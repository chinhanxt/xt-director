"""Track âm thanh của bản dựng (#143) → mục tiếng cho bộ trộn audio_bed.mix_items (#90).

Bản xuất và tiếng xem trước cùng đi qua post_render.render → mix() ở đây. Mục bám chỗ nối (whoosh cũ) / CTA (chime cũ)
được đặt mốc lúc trộn, như audio_bed.plan. Track tắt tiếng bỏ qua, âm lượng track cộng vào từng mục.
"""
import subprocess
from pathlib import Path

import numpy as np

import audio_bed

ATTACK, RELEASE = audio_bed.ATTACK, audio_bed.RELEASE
UNDER = {'music': audio_bed.MUSIC_UNDER_VOICE_DB, 'sfx': 12.0, 'voice': 0.0}  # mức chuẩn dưới giọng theo loại


def for_render(edit) -> list[dict]:
    """Mục tiếng của bản dựng, đã bỏ track tắt tiếng và cộng âm lượng track; anchor chưa đặt mốc."""
    tracks = {t.id: t for t in edit.tracks if t.kind == 'audio'}
    out = []
    for s in edit.sounds:
        t = tracks.get(s.track)
        if t is None or t.muted:
            continue
        it = s.model_dump(by_alias=True, exclude={'track', 'name', 'dur'})
        it['volume_db'] = s.volume_db + t.volume_db
        out.append(it)
    return out


def needs_speech(items: list[dict]) -> bool:
    return any(it.get('duck') or it.get('anchor') == 'cta' for it in items)


def place(items: list[dict], cuts: list[float], spans: list[tuple[float, float]], duration: float) -> list[dict]:
    """Đặt mốc cho mục có anchor: 'cuts' kết thúc ngay ở mỗi chỗ nối, 'cta' sau câu thoại cuối 0,1 s (cần thoại)."""
    sounds = audio_bed.catalog()
    placed = []
    for src in items:
        anchor = src.get('anchor') or ''
        it = {k: v for k, v in src.items() if k != 'anchor'}
        if it.get('kind') == 'music':
            it |= {'attack': ATTACK, 'release': RELEASE}
        if anchor == 'cuts':
            length = float(sounds.get(it['src'], {}).get('duration_s') or 0)
            placed += [it | {'t0': round(max(0.0, cut - length + 0.03), 3)} for cut in cuts]
        elif anchor == 'cta':
            if spans:
                placed.append(it | {'t0': round(min(duration - 0.6, spans[-1][1] + 0.1), 3)})
        else:
            placed.append(it)
    return placed


def resolve(src: str) -> Path:
    song = audio_bed.catalog().get(src)
    return audio_bed.LIBRARY / song['file'] if song else Path(src).expanduser()


def mix(voice: Path, items: list[dict], duration: float, out: Path, speech: list[tuple[float, float]]) -> dict:
    """Trộn giọng (tiếng đã ghép) + mục tiếng, master −14 LUFS. Dùng audio_bed.mix_items (#90) khi đã có."""
    fn = getattr(audio_bed, 'mix_items', None) or mix_items
    report = fn(str(voice), items, duration, str(out), speech=speech, voice_chain=False)
    return {**report, 'master': {'lufs': report.get('lufs'), 'true_peak': report.get('true_peak')}, 'items': items}


# --- shim tạm (#143), cùng chữ ký audio_bed.mix_items của #90; bỏ khi staging có #90 ---

def mix_items(voice: str | None, items: list[dict], duration: float, out: str, *,
              speech: list[tuple[float, float]] | None = None, voice_chain: bool = True,
              target_lufs: float = -14.0) -> dict:
    SR = audio_bed.SR
    n = int(round(duration * SR))
    v = np.zeros(n, dtype=np.float32)
    if voice:
        got = audio_bed.read(Path(voice))[:n]
        v[:got.size] = got
    spans = [(a, b) for a, b in (speech or []) if b > a]
    voiced = np.concatenate([v[int(a * SR):int(b * SR)] for a, b in spans]) if spans else v
    voice_db = audio_bed.db(voiced)
    ref_db = voice_db if voice_db > audio_bed.SILENT_DB else audio_bed.SILENT_REF_DB
    mixed = v.copy()
    for it in items:
        src = audio_bed.read(resolve(it['src']))
        a = int(float(it.get('in') or 0) * SR)
        b = int(float(it['out']) * SR) if it.get('out') is not None else src.size
        seg = src[a:b]
        t0 = int(round(float(it.get('t0') or 0) * SR))
        room = n - t0
        if seg.size == 0 or room <= 0:
            continue
        sig = np.tile(seg, int(np.ceil(room / seg.size)) + 1)[:room].copy() if it.get('loop') else seg[:room].copy()
        kind = it.get('kind', 'sfx')
        sig *= 10 ** ((ref_db - UNDER.get(kind, 0.0) + float(it.get('volume_db') or 0) - audio_bed.db(seg)) / 20)
        L = sig.size
        fi, fo = min(int(float(it.get('fade_in') or 0) * SR), L), min(int(float(it.get('fade_out') or 0) * SR), L)
        if fi:
            sig[:fi] *= np.linspace(0, 1, fi)
        if fo:
            sig[L - fo:] *= np.linspace(1, 0, fo)
        if it.get('duck') and spans:
            mask = audio_bed.speech_mask(n, spans)[t0:t0 + L]
            sig *= 10 ** (float(it.get('duck_db', -9.0)) * mask / 20)
        mixed[t0:t0 + L] += sig
    dst = Path(out)
    raw = dst.with_suffix('.bed.f32')
    raw.write_bytes(mixed.astype(np.float32).tobytes())
    try:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(voice), '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i',
                        str(raw), '-map', '0:v?', '-map', '1:a', '-c:v', 'copy', '-af', audio_bed.master_filter(raw),
                        '-ac', '2', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', str(dst)],
                       check=True)
    finally:
        raw.unlink(missing_ok=True)
    audio_bed.correct(dst)
    return {**audio_bed.loudness(dst), 'voice_db': round(voice_db, 1)}
