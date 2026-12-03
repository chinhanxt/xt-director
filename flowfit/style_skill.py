"""Phong cách học từ Video mẫu (#159): số đo (style_measure) + bản nháp của AI → skill dựng `skills/post/styles/<id>.md`
+ mục tab Phong cách (`<id>.json`), rồi `plan()` ra ops thật của Hậu kỳ cho bản dựng của người dùng.

Mọi chỗ skill trỏ tới đều là mục có thật trong `skills/post/library.json` (chọn sai thì bỏ, dùng mặc định theo số đo);
ops sinh ra bằng chính `post_library.resolve()` của các mục đó, nên xem trước = bản xuất như khi kéo thả tay.
"""
import json
import os
import re
import time
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

import post_library

ROOT = Path(__file__).resolve().parent
STYLE_ID = re.compile(r'^mau-[a-f0-9]{12}$')


def styles_dir() -> Path:
    path = Path(os.environ.get('FLOWFIT_STYLES_DIR') or ROOT / 'skills' / 'post' / 'styles')
    path.mkdir(parents=True, exist_ok=True)
    return path


# ---------- bản nháp AI ----------

class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)


class TextLook(Strict):
    role: str = Field(max_length=40)          # hook | nhãn | phụ đề | cta
    pos: str = Field(max_length=20)           # top | center | bottom
    size: str = Field(max_length=40)          # to / vừa / nhỏ, hoặc % chiều cao khung
    color: str = Field(max_length=60)
    font: str = Field(max_length=80)          # font tương tự
    anim: str = Field(max_length=120)         # kiểu hiện


class SkillDraft(Strict):
    """AI viết: mô tả + công thức + chọn id thư viện cho từng chỗ (code kiểm id, sai thì bỏ)."""
    name: str = Field(min_length=1, max_length=40)
    description: str = Field(min_length=1, max_length=800)
    hook: str = Field(min_length=1, max_length=400)
    middle: str = Field(min_length=1, max_length=400)
    cta: str = Field(min_length=1, max_length=400)
    text_looks: list[TextLook] = Field(default_factory=list, max_length=6)
    subtitle: str = Field(default='', max_length=300)
    transitions: str = Field(default='', max_length=300)
    effects: str = Field(default='', max_length=300)
    color: str = Field(default='', max_length=300)
    music: str = Field(default='', max_length=300)
    sfx: str = Field(default='', max_length=300)
    pick_caption: str | None = Field(default=None, max_length=40)
    pick_hook: str | None = Field(default=None, max_length=40)
    hook_text: str = Field(default='', max_length=60)
    pick_label: str | None = Field(default=None, max_length=40)
    label_text: str = Field(default='', max_length=60)
    pick_cta: str | None = Field(default=None, max_length=40)
    cta_text: str = Field(default='', max_length=60)
    pick_joins: list[str] = Field(default_factory=list, max_length=4)
    pick_fx: list[str] = Field(default_factory=list, max_length=3)
    pick_music: str | None = Field(default=None, max_length=40)
    pick_sfx: list[str] = Field(default_factory=list, max_length=3)


def _base_items():
    return [it for it in post_library.base()['items'] if not it.get('off')]


def slots() -> dict[str, list[dict]]:
    """Mục thư viện hợp lệ cho từng chỗ trong skill."""
    items = _base_items()
    chu = lambda g: [it for it in items if it['tab'] == 'chu' and str(it.get('group')) == g]  # noqa: E731
    return {
        'caption': [it for it in items if it['tab'] == 'phu-de' and it.get('style')],
        'hook': chu('Hook'),
        'label': [it for it in items if it['tab'] == 'chu' and it.get('group') in ('Nhãn', 'Chú thích', 'Gạch đầu dòng')],
        'cta': chu('CTA cuối'),
        'joins': [it for it in items if it['tab'] == 'chuyen'],
        'fx': [it for it in items if it['tab'] == 'hieu-ung'],
        'music': [it for it in items if it['tab'] == 'am-thanh' and (it['ops'][0].get('music'))],
        'sfx': [it for it in items if it['tab'] == 'am-thanh' and not it['ops'][0].get('music')
                and not str(it.get('group') or '').startswith('Kho')],
    }


def menu() -> str:
    """Danh sách id cho prompt AI: chỉ được chọn trong đây."""
    lines = []
    for slot, items in slots().items():
        lines.append(f'- pick_{slot}: ' + ' · '.join(f"{it['id']} ({it['name']}{', ' + it['sub'] if it.get('sub') else ''})"
                                                     for it in items))
    return '\n'.join(lines)


def music_bpm() -> dict:
    return json.loads((ROOT / 'skills' / 'post' / 'styles' / '_music_bpm.json').read_text())['bpm']


def remeasure_music():
    import style_measure as M
    out = {it['id']: M.bpm_of(M.onset_env(ROOT / 'assets/audio/cc0' / it['src'], 0, 30))[0] for it in slots()['music']}
    path = ROOT / 'skills' / 'post' / 'styles' / '_music_bpm.json'
    data = json.loads(path.read_text())
    path.write_text(json.dumps({**data, 'bpm': out}, ensure_ascii=False, indent=1))


# ---------- mặc định theo số đo ----------

def defaults(measure: dict, speech: bool) -> dict:
    """Chọn mục thư viện chỉ từ số đo (khi AI không chọn / chọn sai)."""
    fast = measure['avg_shot'] < 2.2
    text = measure.get('text') or []
    top = [m for m in measure['hook']['text'] if m['pos'] == 'top'] or [m for m in text if m['pos'] == 'top']
    lower = [m for m in text if m['pos'] in ('center', 'bottom')]
    end = measure['window']['end']
    tail = [m for m in text if m['t'] >= end - 3.5]
    bpm = measure['music']['bpm']
    pool = [it for it in slots()['music'] if ('vui' in it.get('group', '')) == fast] or slots()['music']
    table = music_bpm()
    music = min(pool, key=lambda it: abs((table.get(it['id']) or 110) - bpm))['id'] if bpm else None
    joins = ['noi-cut'] if fast else ['noi-fade']
    if any(abs(f['t0'] - c) < .2 for f in measure['flashes'] for c in measure['cuts']):
        joins = ['noi-flash']
    return {
        'caption': 'phu-de-k05' if fast and speech else 'phu-de-k08' if lower and not speech else 'phu-de-k01',
        'hook': ('chu-hook-dap' if top[0]['size'] > .06 else 'chu-hook') if top else 'chu-hook',
        'label': ('chu-chu-thich' if lower[0]['pos'] == 'bottom' else 'chu-nhan') if lower else None,
        'cta': 'chu-cta-follow' if tail else 'chu-cta',
        'joins': joins,
        'fx': ['fx-editorial-flash-overlay'] if measure['flashes'] else [],
        'music': music,
        'sfx': [],
    }


def picks(draft: dict | None, measure: dict, speech: bool) -> tuple[dict, list[str]]:
    """Gộp lựa chọn AI với mặc định; id không có trong đúng chỗ của thư viện → bỏ + ghi chú."""
    base, ok = defaults(measure, speech), {k: {it['id'] for it in v} for k, v in slots().items()}
    out, dropped = dict(base), []
    draft = draft or {}
    for slot in ('caption', 'hook', 'label', 'cta', 'music'):
        got = draft.get(f'pick_{slot}')
        if got in ok[slot]:
            out[slot] = got
        elif got:
            dropped.append(got)
    for slot in ('joins', 'fx', 'sfx'):
        got = draft.get(f'pick_{slot}') or []
        good = [x for x in got if x in ok[slot]]
        dropped += [x for x in got if x not in ok[slot]]
        if good:
            out[slot] = list(dict.fromkeys(good))
    if measure['flashes'] and 'fx-editorial-flash-overlay' not in out['fx'] and 'noi-flash' not in out['joins']:
        out['fx'] = ['fx-editorial-flash-overlay', *out['fx']][:3]
    return out, dropped


# ---------- chữ đo được (OCR #173) + font gần nhất ----------

FONTS = {  # bộ font của app (flowfit/assets/fonts) → kiểu hook dùng font đó
    'Anton': ('H03', ('anton', 'condensed', 'hẹp', 'impact', 'bebas', 'oswald', 'league gothic')),
    'Paytone One': ('H04', ('paytone', 'rounded', 'tròn', 'bubble', 'cooper', 'fredoka', 'baloo')),
    'Playfair Display': ('H08', ('playfair', 'serif', 'chân', 'didot', 'bodoni', 'garamond', 'times', 'sang')),
    'Pangolin': (None, ('pangolin', 'viết tay', 'handwrit', 'script', 'comic')),
}


def nearest_font(desc: str) -> str:
    """Font gần nhất trong bộ font của app theo mô tả font của AI; không rõ thì Be Vietnam Pro (font mặc định)."""
    low = (desc or '').lower()
    if 'sans' in low and 'serif' in low:
        low = low.replace('serif', '')
    return next((name for name, (_, words) in FONTS.items() if any(w in low for w in words)), 'Be Vietnam Pro')


def text_roles(measure: dict) -> dict:
    """Dòng chữ OCR → vai: hook (trong 3 s đầu, ưu tiên trên / to nhất), cta (3,5 s cuối, ưu tiên dưới), label (còn lại)."""
    lines = [x for x in measure.get('ocr') or [] if x.get('text')]
    start, end = measure['window']['start'], measure['window']['end']
    pick = lambda xs: max(xs, key=lambda x: (x['pos'] == 'top', x['size'])) if xs else None  # noqa: E731
    hook = pick([x for x in lines if x['t0'] < start + 3])
    tail = [x for x in lines if x is not hook and x['t1'] >= end - 3.5]
    cta = max(tail, key=lambda x: (x['pos'] == 'bottom', x['t1'])) if tail else None
    label = next((x for x in lines if x is not hook and x is not cta and x['pos'] in ('center', 'bottom')), None)
    keep = ('text', 'pos', 'size', 'color', 'stroke', 'box_bg', 't0', 't1')
    return {role: {k: x.get(k) for k in keep} for role, x in (('hook', hook), ('label', label), ('cta', cta)) if x}


# ---------- tạo skill ----------

def grade(color: dict) -> dict:
    g = {'wb': .08 if color['warmth'] > .06 else -.08 if color['warmth'] < -.06 else 0,
         'saturation': .15 if color['saturation'] > .45 else -.15 if color['saturation'] < .2 else 0,
         'exposure': -.1 if color['brightness'] < .35 else .1 if color['brightness'] > .65 else 0,
         'contrast': .1 if color['contrast'] > .25 else 0}
    return {k: v for k, v in g.items() if v}


def build(ref_id: str, analysis: dict, measure: dict, draft: dict | None, poster: str) -> dict:
    """Skill JSON (nguồn của .md và mục tab Phong cách)."""
    speech = bool((analysis.get('transcript') or {}).get('segments'))
    chosen, dropped = picks(draft, measure, speech)
    start, end = measure['window']['start'], measure['window']['end']
    span = end - start
    rel = lambda t: round((t - start) / span, 4)  # noqa: E731
    lower = [m for m in measure.get('text') or [] if m['pos'] in ('center', 'bottom')]
    d = draft or {}
    name = (d.get('name') or f'Mẫu {ref_id[:4]}').strip()[:40]
    texts = text_roles(measure)
    hook_look = next((t for t in d.get('text_looks') or [] if 'hook' in t.get('role', '').lower()), None)
    font = nearest_font(hook_look['font'] if hook_look else '')
    preset = FONTS.get(font, (None,))[0]
    if preset and not d.get('pick_hook'):  # font mẫu khác font mặc định: hook dùng kiểu có font đó
        chosen['hook'] = next((it['id'] for it in slots()['hook']
                               if it['ops'][0].get('style', {}).get('preset') == preset), chosen['hook'])
    return {
        'version': 1, 'id': f'mau-{ref_id}', 'ref': ref_id, 'name': name, 'created': time.time(), 'poster': poster,
        'description': d.get('description') or f"Nhịp {measure['pacing'] or 'vừa'}, shot trung bình {measure['avg_shot']} s, màu {measure['color']['label']}.",
        'formula': {'hook': d.get('hook') or 'Vào thẳng hình đẹp nhất, chữ hook ở trên trong 0–3 s.',
                    'middle': d.get('middle') or f"Cắt mỗi {measure['avg_shot']} s, nối {', '.join(chosen['joins'])}.",
                    'cta': d.get('cta') or 'Chữ kêu gọi ở dưới 3 s cuối.'},
        'looks': {k: d.get(k, '') for k in ('subtitle', 'transitions', 'effects', 'color', 'music', 'sfx')},
        'text_looks': d.get('text_looks') or [],
        'hook_text': (d.get('hook_text') or '').strip(), 'cta_text': (d.get('cta_text') or '').strip(),
        'label_text': (d.get('label_text') or '').strip(), 'texts': texts, 'font': font,
        'accent': (texts.get('hook') or {}).get('color') or measure['color'].get('accent'),
        'picks': chosen, 'dropped': dropped,
        'rhythm': {'ref_start': start, 'shots_rel': [round(s / span, 4) for s in measure['shots']], 'shot_count': measure['shot_count'],
                   'avg_shot': measure['avg_shot'], 'ref_duration': round(span, 3), 'bpm': measure['music']['bpm'],
                   'on_beat': ((measure['music'].get('cuts_on_beat') or {}).get('ratio') or 0) >= .6,
                   'flashes_rel': [rel(f['t0']) for f in measure['flashes']],
                   'label_rel': [rel(m['t']) for m in lower][:2]},
        'grade': grade(measure['color']), 'color': measure['color'],
        'needs_captions': speech or bool(lower) or bool(d.get('pick_caption') in [it['id'] for it in slots()['caption']]),
    }


def _name(item_id):
    it = post_library.find(item_id)
    return f"`{item_id}` ({it['name']})" if it else f'`{item_id}`'


def markdown(style: dict) -> str:
    p, r = style['picks'], style['rhythm']
    looks = '\n'.join(f"- {t['role']}: {t['pos']}, cỡ {t['size']}, màu {t['color']}, font gần {t['font']}, hiện {t['anim']}"
                      for t in style['text_looks']) or '- (theo số đo: xem mục Số đo)'
    name = re.sub(r'[\n:|]+', ' ', style['name']).strip()
    desc = re.sub(r'\s+', ' ', f"Dựng clip theo phong cách video mẫu {name}: {r['shot_count']} shot, "
                  f"{(post_library.find(p['joins'][0]) or {}).get('name', 'cắt')}, màu {style['color']['label']}. "
                  f"Dùng khi muốn dựng giống video mẫu {name}.")[:320]
    lines = [
        '---',
        f"id: {style['id']}",
        f"name: {name}",
        'area: video-mau',
        f"description: {desc}",
        f"triggers: dựng theo mẫu {name}, theo mẫu {name}, mẫu {name}, phong cách {name}, {name}, style {name}",
        f"inputs: bản dựng Hậu kỳ có clip (in / out), lời Whisper nếu có phụ đề",
        f"outputs: clip.trim, clip.grade, join.set, caption.style, text.add, fx.add, audio.set (qua style_skill.plan)",
        f"examples: dựng theo mẫu {name} | dung theo mau {name} cho video nay | áp phong cách {name}",
        '---',
        '',
        f"# Phong cách: {name}",
        '',
        f"Học từ video mẫu {style['ref']} (tab Video mẫu). Agent dùng đúng các mục thư viện dưới đây, không tự chế.",
        '',
        '## Khi dùng', f"người dùng muốn dựng clip giống video mẫu {name}: kéo mục ở tab Phong cách hoặc nói \"dựng theo mẫu {name}\".", '',
        '## Mô tả', style['description'], '',
        '## Các bước',
        f"1. **Hook 0–3 s:** {style['formula']['hook']} Mục: {_name(p['hook'])}" + (f", chữ gợi ý \"{style['hook_text']}\"." if style['hook_text'] else '.'),
        f"2. **Giữa:** {style['formula']['middle']} Nhịp: {r['shot_count']} shot / {r['ref_duration']} s (trung bình {r['avg_shot']} s),"
        f" cắt {'theo phách' if r['on_beat'] else 'tự do'}{f' ({r['bpm']} BPM)' if r['bpm'] else ''}."
        + (f" Nhãn: {_name(p['label'])}." if p['label'] else ''),
        f"3. **CTA cuối:** {style['formula']['cta']} Mục: {_name(p['cta'])}" + (f", chữ \"{style['cta_text']}\"." if style['cta_text'] else '.'),
        '',
        '## Chữ trên hình', looks,
        *[f"- Đo được ({role}): \"{t['text']}\" · {t['pos']} · cao {t['size']:.0%} · màu {t['color']}"
          + (f" · viền {t['stroke']}" if t.get('stroke') else '') + (f" · nền nhãn {t['box_bg']}" if t.get('box_bg') else '')
          for role, t in (style.get('texts') or {}).items()],
        f"- Font gần nhất trong app: {style.get('font') or 'Be Vietnam Pro'}", '',
        '## Ánh xạ sang thư viện Hậu kỳ (id có thật)',
        f"- Phụ đề: {_name(p['caption'])}" + (' (cần chép lời)' if style['needs_captions'] else ' (mẫu không có lời: chỉ áp nếu clip có lời)'),
        f"- Chuyển cảnh (quay vòng ở mọi chỗ nối): {', '.join(_name(j) for j in p['joins'])}",
        f"- Hiệu ứng: {', '.join(_name(f) for f in p['fx']) or 'không'}"
        + (f" — flash ở {', '.join(f'{x:.0%}' for x in r['flashes_rel'])} độ dài video" if r['flashes_rel'] else ''),
        f"- Nhạc: {_name(p['music']) if p['music'] else 'không có nhạc'}",
        f"- SFX: {', '.join(_name(s) for s in p['sfx']) or 'không'}",
        f"- Màu (clip.grade mỗi clip): {json.dumps(style['grade']) if style['grade'] else 'giữ nguyên'} · tông mẫu {style['color']['label']} ({style['color']['mean']})",
        '',
        '## Mô tả thêm của AI',
        *[f"- {k}: {v}" for k, v in style['looks'].items() if v],
        '',
        '## Ops (style_skill.plan sinh, theo thứ tự ops.md)',
        '1. `clip.trim` mỗi clip: chia độ dài video mẫu theo tỉ lệ độ dài clip (chỉ cắt ngắn, không kéo dài), làm tròn theo phách nếu mẫu cắt theo phách.',
        '2. `clip.grade` mỗi clip theo tông mẫu.',
        '3. `join.set` mọi chỗ nối theo danh sách chuyển cảnh.',
        '4. Phụ đề → hook (0 s) → nhãn (mốc tương đối của mẫu) → CTA (3 s cuối).',
        '5. `fx.add` ở mốc tương đối của mẫu.',
        '6. `audio.set` nhạc + SFX.',
    ]
    return '\n'.join(lines) + '\n'


def save(style: dict) -> Path:
    folder = styles_dir()
    (folder / f"{style['id']}.json").write_text(json.dumps(style, ensure_ascii=False, indent=1))
    path = folder / f"{style['id']}.md"
    path.write_text(markdown(style))
    post_library.brief.cache_clear()
    return path


def remove(ref_id: str):
    for ext in ('json', 'md'):
        (styles_dir() / f'mau-{ref_id}.{ext}').unlink(missing_ok=True)
    post_library.brief.cache_clear()


def load(style_id: str) -> dict | None:
    if not STYLE_ID.match(style_id or ''):
        return None
    path = styles_dir() / f'{style_id}.json'
    return json.loads(path.read_text()) if path.is_file() else None


def all_styles() -> list[dict]:
    out = []
    for path in sorted(styles_dir().glob('mau-*.json')):
        try:
            out.append(json.loads(path.read_text()))
        except (OSError, ValueError):
            continue
    return sorted(out, key=lambda s: s.get('created', 0), reverse=True)


def select(text: str) -> dict | None:
    """Phong cách học được hợp câu chat (bộ chọn chung skill_select, khu video-mau, đọc thẳng thư mục styles)."""
    import skill_select as SS
    folder = styles_dir()
    if not any(folder.glob('mau-*.md')):
        return None
    items = SS.candidates('video-mau', root=folder)
    picks = SS.select(text, 'video-mau', items=items, log='hau-ky-phong-cach')['picks']
    return load(picks[0]['id']) if picks else None


def item(style: dict) -> dict:
    """Mục tab Phong cách của một phong cách học: ops là bản tĩnh (dùng khi không biết bản dựng); kéo thả / chat dùng plan()."""
    p = style['picks']
    sub = ' · '.join(x for x in [f"{style['rhythm']['shot_count']} shot", (post_library.find(p['joins'][0]) or {}).get('name', ''),
                                 (post_library.find(p['music']) or {}).get('name', '') if p['music'] else ''] if x)
    return {
        'id': style['id'], 'tab': 'kieu', 'group': 'Học từ Video mẫu', 'name': style['name'], 'sub': sub,
        'preview': f"Video mẫu · {style['rhythm']['avg_shot']} s/shot", 'poster': style['poster'], 'style_ref': style['ref'],
        **({'needs': 'analysis'} if style['needs_captions'] else {}),
        'aliases': [f"dựng theo mẫu {style['name']}", f"theo mẫu {style['name']}", f"mẫu {style['name']}", style['name']],
        'when': f"dựng giống video mẫu {style['name']}",
        'ops': plan(style, [(0.0, 6.0), (0.0, 6.0)]),
    }


# ---------- áp vào bản dựng ----------

def _resolved(item_id, t0, end, join=-1, joins=0, style='K01', caption_style=None, **override):
    it = post_library.find(item_id)
    ops = post_library.resolve(it, {'t0': round(max(0.0, t0), 3), 'end': end, 'join': join, 'joins': joins,
                                    'style': style, 'caption_style': caption_style or {}})
    for op in ops:
        op.update({k: v for k, v in override.items() if v and k in op})
    return ops


def _words(style: dict, role: str) -> str:
    """Chữ cho vai: câu AI viết cùng giọng mẫu, không có thì chữ đọc được trên video mẫu (OCR)."""
    return (style.get(f'{role}_text') or ((style.get('texts') or {}).get(role) or {}).get('text') or '').strip()[:60]


def _texted(ops: list[dict], style: dict, role: str) -> list[dict]:
    """#173: chữ thật + màu theo mẫu cho text.add của mục thư viện (thay chữ / màu mặc định của mục)."""
    seen = (style.get('texts') or {}).get(role) or {}
    words = _words(style, role)
    for op in ops:
        if op.get('op') != 'text.add':
            continue
        if words:
            op['text'] = words
            if op.get('style', {}).get('emph') and op['style']['emph'].lower() not in words.lower():
                op['style'] = {k: v for k, v in op['style'].items() if k != 'emph'}
        look = dict(op.get('style') or {})
        if seen.get('color'):
            look['color'] = seen['color']
        if role == 'hook' and style.get('accent'):
            look['accent'] = style['accent']
        if role != 'hook' and seen.get('box_bg'):
            look['bg'] = seen['box_bg']
        op['style'] = look
    return ops


def plan(style: dict, clips: list[tuple[float, float]], caption_style: dict | None = None) -> list[dict]:
    """Ops thật cho bản dựng có `clips` [(in, out)] (mốc file gốc): nhịp cắt tương đối theo độ dài clip + mục thư viện."""
    import post_edit
    p, r = style['picks'], style['rhythm']
    n = len(clips)
    if not n:
        return []
    lens = [max(0.1, b - a) for a, b in clips]
    total = sum(lens)
    beat = 60 / r['bpm'] if r.get('bpm') and r.get('on_beat') else None
    ops, targets = [], []
    budget = min(total, max(r['ref_duration'], r['avg_shot'] * n))
    for i, ((a, b), ln) in enumerate(zip(clips, lens)):
        want = budget * ln / total
        if beat:
            want = max(beat, round(want / beat) * beat)
        want = min(ln, max(min(ln, 1.0), want))
        targets.append(want)
        if want < ln - 0.04:
            ops.append({'op': 'clip.trim', 'index': i, 'in': round(a, 3), 'out': round(a + want, 3)})
    if style.get('grade'):
        ops += [{'op': 'clip.grade', 'index': i, **style['grade']} for i in range(n)]
    joins = p['joins'] or ['noi-cut']
    jtypes = [(post_library.find(joins[i % len(joins)]) or {}).get('ops', [{}])[0].get('type', 'cut') for i in range(n - 1)]
    edit = post_edit.Edit(id='planplan00', clips=[post_edit.Clip(src='x', **{'in': a}, out=a + t, dur=a + t)
                                                  for (a, _), t in zip(clips, targets)],
                          joins=[post_edit.Join(type=t) for t in jtypes])
    _, end = post_library.layout(edit)
    end = round(end, 3)
    for i, t in enumerate(jtypes):
        ops.append({'op': 'join.set', 'index': i, 'type': t})
    cap = post_library.find(p['caption']) if p.get('caption') else None
    if cap and style.get('needs_captions'):
        k = cap['style']
        ops += _resolved('phu-de-tu-dong', 0, end, style=k, caption_style=caption_style)
    texts = style.get('texts') or {}
    if p.get('hook'):
        ops += _texted(_resolved(p['hook'], 0, end), style, 'hook')
    label = _words(style, 'label')
    if p.get('label') and label:  # không có chữ nhãn (AI / OCR) thì không đặt nhãn mang chữ mặc định thư viện
        dur = (post_library.find(p['label']) or {}).get('dur') or 2
        rel = (texts['label']['t0'] - r.get('ref_start', 0)) / r['ref_duration'] if texts.get('label') else None
        rel = rel if rel is not None else (r['label_rel'][0] if r.get('label_rel') else None)
        t0 = min(rel * end, end - 3 - dur) if rel is not None else -1
        if t0 >= 2.2:  # sau hook, trước CTA
            ops += _texted(_resolved(p['label'], t0, end), style, 'label')
    if p.get('cta'):
        dur = (post_library.find(p['cta']) or {}).get('dur') or 2.5
        ops += _texted(_resolved(p['cta'], max(0.0, end - min(3.0, dur)), end), style, 'cta')
    for f in p.get('fx') or []:
        it = post_library.find(f)
        if f == 'fx-editorial-flash-overlay' and r.get('flashes_rel'):
            for x in r['flashes_rel'][:4]:
                ops += _resolved(f, x * end, end)
        elif it and it.get('dur'):
            ops += _resolved(f, min(end - it['dur'], max(2.2, end * .4)), end)
    if p.get('music'):
        ops += _resolved(p['music'], 0, end)
    for s in p.get('sfx') or []:
        ops += _resolved(s, max(0.0, end - 3) if 'cta' in s or 'chime' in s else 0.0, end)
    for op in ops:
        if 't0' in op and 't1' in op and op['t1'] <= op['t0']:
            op['t1'] = round(min(end, op['t0'] + .3), 3)
    return ops


def plan_edit(style: dict, edit) -> list[dict]:
    return plan(style, [(c.in_, c.out) for c in edit.clips], edit.caption_style)
