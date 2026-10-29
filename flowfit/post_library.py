"""Thư viện Hậu kỳ (#108, #109): `skills/post/library.json` → ops, cho agent trả `use: [{item, at, params?}]`.

`resolve()` điền chỗ trống giống hệt `desktop/assets/post-library.js` resolve() (cùng fixture
`tests/fixtures/library-resolve.json` ở cả hai bên); `expand()` làm như `run()` của UI khi thả một ô:
mốc thả kẹp trước cuối video, chỗ nối gần nhất, thả kiểu phụ đề khi chưa có phụ đề thì tạo phụ đề kiểu đó.
"""
import json
import re
from functools import lru_cache
from pathlib import Path

from post_edit import OpError

LIBRARY = Path(__file__).resolve().parent / 'skills' / 'post' / 'library.json'
FPS = 24
XFADE = 0.25
SLOT = re.compile(r'^\$(t0|t1|end)([+-]\d+(?:\.\d+)?)?$')


@lru_cache(maxsize=1)
def base() -> dict:
    return json.loads(LIBRARY.read_text())


def library() -> dict:
    """library.json + phong cách học từ Video mẫu (#159, tab Phong cách, đọc lại mỗi lần vì học xong là có)."""
    import style_skill
    lib = base()
    learned = [style_skill.item(s) for s in style_skill.all_styles()]
    return {**lib, 'items': [*lib['items'], *learned]} if learned else lib


def find(key: str) -> dict | None:
    """Mục theo id; không có thì theo kiểu phụ đề ("K01" → phu-de-k01); "mau-<id>" = phong cách học từ Video mẫu."""
    items = base()['items']
    hit = next((it for it in items if it['id'] == key), None)
    hit = hit or next((it for it in items if str(it.get('style', '')).upper() == str(key).upper()), None)
    if hit is None and isinstance(key, str) and key.startswith('mau-'):
        import style_skill
        style = style_skill.load(key)
        hit = style_skill.item(style) if style else None
    return hit


def resolve(item: dict, ctx: dict) -> list[dict]:
    """Điền $t0 / $t1 / $end±k / $join / $style / $scale*k / $merge / $each. ctx: {t0, end, join, joins?, style,
    caption_style}; `"index": "$each"` (kiểu edit #141) = một thao tác cho mỗi chỗ nối, `type` là danh sách quay vòng."""
    t0, end = ctx['t0'], ctx['end']
    dur = item.get('dur', 2)
    cs = ctx.get('caption_style') or {}

    def val(v):
        if isinstance(v, str):
            m = SLOT.match(v)
            if m:
                base = {'t0': t0, 't1': t0 + dur, 'end': end}[m.group(1)]
                return round(max(0.0, base + float(m.group(2) or 0)), 3)
            if v == '$join':
                return ctx['join']
            if v == '$style':
                return ctx['style']
            if v.startswith('$scale*'):
                return round(float(cs.get('scale') or 1) * float(v[7:]), 3)
        if isinstance(v, dict):
            out = {k: val(x) for k, x in v.items() if k != '$merge'}
            return {**cs, **out} if v.get('$merge') else out
        if isinstance(v, list):
            return [val(x) for x in v]
        return v

    ops = []
    for raw in item['ops']:
        if raw.get('index') == '$each':
            types = raw['type'] if isinstance(raw['type'], list) else [raw['type']]
            ops += [{**val({k: v for k, v in raw.items() if k not in ('index', 'type')}), 'index': i,
                     'type': types[i % len(types)]} for i in range(int(ctx.get('joins') or 0))]
        else:
            ops.append(val(raw))
    for op in ops:
        if 't0' in op and 't1' in op and end > 0:
            op['t1'] = min(op['t1'], end)
    return ops


def layout(edit) -> tuple[list[float], float]:
    """Mốc bắt đầu từng clip + độ dài video ghép, như post-timeline.js layout()."""
    starts, end = [], 0.0
    for i, c in enumerate(edit.clips):
        join = edit.joins[i - 1].type if i else 'cut'
        d = c.out - c.in_ - (1 / FPS if i and join == 'lien' else 0)
        start = 0.0 if i == 0 else end - (XFADE if join == 'fade' else 0)
        starts.append(start)
        end = start + d
    spans = [x.t1 for x in [*edit.captions, *edit.texts, *edit.fx]]
    return starts, max([end, 0.0, *spans])


def joint_near(starts: list[float], t: float) -> int:
    best, d = -1, float('inf')
    for i in range(1, len(starts)):
        if abs(starts[i] - t) <= d:
            best, d = i - 1, abs(starts[i] - t)
    return best


def expand(use: dict, edit) -> list[dict]:
    """Một mục `use` → ops thô trên bản dựng `edit` (như thả ô vào timeline). Sai → OpError (gửi lại agent sửa)."""
    key = use.get('item') if isinstance(use, dict) else None
    item = find(key) if isinstance(key, str) else None
    if not item or item.get('off'):
        raise OpError(f'use: không có mục thư viện {key!r}')
    if item.get('style_ref'):  # #159 phong cách học từ Video mẫu: nhịp cắt + mục thư viện theo bản dựng thật
        import style_skill
        return style_skill.plan_edit(style_skill.load(item['id']), edit)
    style = str((edit.caption_style or {}).get('style') or 'K01').upper()
    if item['tab'] == 'phu-de' and item.get('style') and not edit.captions:
        # chưa có phụ đề: thả kiểu nào thì tạo phụ đề tự động bằng kiểu đó (như post-library.js run())
        style = item['style']
        item = next(it for it in library()['items'] if it['tab'] == 'phu-de' and it.get('needs') == 'analysis')
    starts, end = layout(edit)
    at = use.get('at')
    if at is None and 'cuối' in str(item.get('group') or '').lower():
        at = max(0.0, end - float(item.get('dur') or 3))  # CTA cuối: bỏ trống at = đặt sát cuối video
    try:
        t0 = float(at or 0)
    except (TypeError, ValueError):
        raise OpError(f'use {key}: at phải là số giây')
    if item.get('dur'):
        t0 = min(t0, max(0.0, end - min(item['dur'], 0.5)))
    t0 = round(max(0.0, t0) * FPS) / FPS
    join = joint_near(starts, t0)
    if item['tab'] == 'chuyen' and join < 0:
        raise OpError(f'use {key}: cần ít nhất 2 clip để đặt chuyển cảnh')
    ops = resolve(item, {'t0': t0, 'end': end, 'join': join, 'joins': max(len(edit.clips) - 1, 0), 'style': style,
                         'caption_style': edit.caption_style})
    params = use.get('params') or {}
    if not isinstance(params, dict):
        raise OpError(f'use {key}: params phải là object')
    for op in ops:
        op.update({k: v for k, v in params.items() if k in op and k != 'op'})
    return ops


@lru_cache(maxsize=1)
def brief() -> str:
    """Danh sách mục thư viện cho prompt agent + bộ điều phối: gọn, một dòng mỗi tab, mỗi mục id + 1–2 cách gọi (#141)."""
    lib = library()
    names = {k: n for k, n, _ in lib['tabs']} | {'nhanh': 'Nhanh'}

    def one(it):
        said = [a for a in it.get('aliases') or [] if a.lower() != it['name'].lower()][:1]
        return f"{it['id']} {it['name']}" + (f" ({said[0]})" if said else '')

    lines = []
    for tab in [t[0] for t in lib['tabs']] + ['nhanh']:
        items = [it for it in lib['items'] if it['tab'] == tab and not it.get('off')]
        kho = [it for it in items if str(it.get('group') or '').startswith('Kho SFX')]  # 92 SFX còn lại: chỉ nêu họ id
        items = [it for it in items if it not in kho]
        if not items:
            continue
        styles = [it for it in items if it.get('style')]
        rest = [one(it) for it in items if not it.get('style')]
        if styles:
            rest.append('kiểu ' + ', '.join(f"{it['style']} {it['name']}" for it in styles)
                        + ' (chưa có phụ đề thì thả kiểu = tạo phụ đề kiểu đó)')
        if kho:
            fams = list(dict.fromkeys(it['preview'].rstrip('0123456789s').rstrip('-').split('-')[0] for it in kho))
            rest.append(f'kho {len(kho)} SFX CC0: sfx-<id catalog> ({", ".join(f + "-*" for f in fams)})')
        lines.append(f'- {names[tab]}: ' + ' · '.join(rest))
    return ('## Thư viện (ưu tiên `use`; chỉ viết `ops` thô cho việc thư viện không có: cắt, xoá, sửa chữ)\n'
            + '\n'.join(lines)
            + '\n`use`: [{"item": "<id hoặc K01…>", "at": <giây thả trên timeline>, "params"?: {"text": "..."}}]'
            ' · params ghi đè trường của thao tác (text, pos, style, music) · chuyển cảnh: at = giây chỗ nối'
            ' · CTA cuối: bỏ trống at (tự đặt sát cuối video), KHÔNG ghi at = 0 · SFX (sfx-*): at = giây phát'
            '\nYêu cầu chung chung ("thêm hiệu ứng", "mượt hơn", "sinh động hơn"): TỰ CHỌN mục hợp mẫu / ngành theo'
            ' _pro-pass.md, làm luôn, `say` nói ngắn đã chọn gì; KHÔNG hỏi lại.')
