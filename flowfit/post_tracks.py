"""Track âm thanh của bản dựng (#143) → mục tiếng cho bộ trộn audio_bed.mix_items (#90).

Bản xuất và tiếng xem trước cùng đi qua post_render.render → mix() ở đây. Mục bám chỗ nối (whoosh cũ) / CTA (chime cũ)
được đặt mốc lúc trộn, như audio_bed.plan. Mức chuẩn theo loại: audio_bed.UNDER. Track tắt tiếng bỏ qua, âm lượng track cộng vào từng mục.
"""
from pathlib import Path

import audio_bed

ATTACK, RELEASE = audio_bed.ATTACK, audio_bed.RELEASE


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


def mix(voice: Path, items: list[dict], duration: float, out: Path, speech: list[tuple[float, float]],
        voice_chain: bool = False) -> dict:
    """Trộn giọng (tiếng đã ghép) + mục tiếng bằng audio_bed.mix_items (#90), master −14 LUFS."""
    report = audio_bed.mix_items(str(voice), items, duration, str(out), speech=speech, voice_chain=voice_chain)
    return {**report, 'master': {'lufs': report.get('lufs'), 'true_peak': report.get('true_peak')}, 'items': items}
