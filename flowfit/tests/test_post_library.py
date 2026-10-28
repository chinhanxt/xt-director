"""Thư viện kéo thả Hậu kỳ (#108): library.json hợp lệ với server thật, GET /api/post/library, cỡ phụ đề, router khi meta trống."""
import json
import re
from pathlib import Path

from fastapi.testclient import TestClient

from test_post_edit import ROOT, make_app, server  # noqa: F401  (fixture server)

import audio_bed  # noqa: E402
import post_agent  # noqa: E402
import post_edit  # noqa: E402
import post_hf  # noqa: E402
import skill_router  # noqa: E402

SKILLS = ROOT / 'skills' / 'post'
LIB = json.loads((SKILLS / 'library.json').read_text())
TABS = {'chu', 'phu-de', 'hieu-ung', 'chuyen', 'am-thanh', 'mau', 'nhanh'}
SLOT = re.compile(r'^\$(t0|t1|end)([+-]\d+(?:\.\d+)?)?$')


def resolve(item: dict, ctx: dict) -> list[dict]:
    """Như post-library.js resolve(): điền chỗ trống $t0 / $t1 / $end / $join / $style / $scale*k / $merge."""
    t0, end = ctx['t0'], ctx['end']
    dur = item.get('dur', 2)

    def val(v, cs):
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
            out = {k: val(x, cs) for k, x in v.items() if k != '$merge'}
            return {**cs, **out} if v.get('$merge') else out
        if isinstance(v, list):
            return [val(x, cs) for x in v]
        return v

    ops = [val(op, ctx['caption_style']) for op in item['ops']]
    for op in ops:
        if 't0' in op and 't1' in op and end > 0:
            op['t1'] = min(op['t1'], end)
    return ops


def three_clips() -> post_edit.Edit:
    clips = [post_edit.Clip(src=f'/m/{i}.mp4', out=4.0, dur=4.0) for i in range(3)]
    return post_edit.Edit(id='abcdef0123', clips=clips, joins=[post_edit.Join(), post_edit.Join()],
                          caption_style={'style': 'K01', 'accent': '#FF0000'})


def test_every_item_resolves_to_ops_the_server_accepts():
    edit = three_clips()
    words = [post_edit.Word(w='xin', t0=0.2, t1=0.6), post_edit.Word(w='chào', t0=0.7, t1=1.1)]
    ctx = {'t0': 1.0, 'end': 12.0, 'join': 1, 'style': 'K01', 'caption_style': edit.caption_style}
    ids = [it['id'] for it in LIB['items']]
    assert len(ids) == len(set(ids))
    for item in LIB['items']:
        assert item['tab'] in TABS and item['name'] and 'preview' in item, item['id']
        e = edit
        for raw in resolve(item, ctx):
            op = post_edit.OP.validate_python(raw)
            if isinstance(op, post_edit.CaptionFromWords):
                op = op.model_copy(update={'words': words})
            e = post_edit.apply(e, op)
        if any(o['op'] == 'caption.style' for o in item['ops']):
            assert e.caption_style.get('accent') == '#FF0000', f'{item["id"]} xoá mất caption_style cũ'
        assert item.get('needs') == 'analysis' or not any(o['op'] == 'caption.from_words' for o in item['ops']), item['id']


def test_library_only_uses_real_blocks_music_styles_and_templates():
    items = LIB['items']
    have = post_hf.installed_blocks()
    fx = [it for it in items if it['tab'] == 'hieu-ung']
    assert fx and all(it['block'] in have and it['ops'][0]['block'] == it['block'] for it in fx)
    sounds = audio_bed.catalog()
    for it in items:
        for op in it['ops']:
            if op['op'] == 'audio.set' and op.get('music'):
                assert op['music'] in sounds, it['id']
        if it['tab'] == 'am-thanh':
            assert it['preview'] in sounds, it['id']
    caps = [it['style'] for it in items if it['tab'] == 'phu-de' and it.get('style')]
    assert caps == [f'K{i:02d}' for i in range(1, 17)]
    assert [it['id'] for it in items if it.get('off')] == ['phu-de-k16']
    tpls = sorted(it['template'] for it in items if it['tab'] == 'mau')
    assert tpls == sorted(p.stem for p in (SKILLS / 'templates').glob('*.md')) and len(tpls) == 13
    assert {t[0] for t in LIB['tabs']} == {'nguon', 'chu', 'phu-de', 'hieu-ung', 'chuyen', 'am-thanh', 'mau'}
    by_id = {it['id']: it for it in items}
    assert [c['label'] for c in LIB['chips']] == ['Thêm hook', 'Chữ to hơn', 'Bỏ nhạc', 'Tạo phụ đề']
    assert all(c['item'] in by_id for c in LIB['chips'])
    assert by_id['nhanh-bo-nhac']['ops'] == [{'op': 'audio.set', 'music': ''}]


def test_get_library_and_sfx_preview(server):  # noqa: F811
    with TestClient(make_app(server)) as client:
        r = client.get('/api/post/library')
        assert r.status_code == 200 and r.json() == LIB
        assert client.get('/api/post/music/whoosh-reverse-1s').status_code == 200
        assert client.get('/api/post/music/khong-co').status_code == 404


def test_caption_scale_grows_caption_font_and_is_clamped():
    edit = post_edit.Edit(id='abcdef0123', captions=[post_edit.Caption(t0=0, t1=1, text='Xin chào')],
                          caption_style={'style': 'K01', 'scale': 1.15})
    doc, _ = post_hf.composition(edit, 2.0, warn=lambda _: None)
    assert 'style="--cs: 1.15"' in doc and 'calc(62px * var(--cs, 1))' in doc
    assert post_hf.caption_scale(edit.model_copy(update={'caption_style': {'scale': 9}})) == 1.6
    assert post_hf.caption_scale(edit.model_copy(update={'caption_style': {'scale': 0.1}})) == 0.8
    assert post_hf.caption_scale(edit.model_copy(update={'caption_style': {}})) == 1.0


def test_router_and_templates_work_without_template_or_caption_style():
    """Mở clip là vào thẳng timeline (#108): meta không có template / caption_style."""
    analysis = {'clips': [{'index': 0, 'words': [], 'cuts': []}]}
    assert skill_router.hard_rules(analysis, {}, {}) == []
    assert skill_router.hard_rules(analysis, {'template': '', 'caption_style': ''}, {}) == []
    assert skill_router.template_of({}) == ''
    assert len(post_agent.templates({})) == 13
    assert len(post_agent.templates({'template': ''})) == 13
    assert post_agent.picked_templates({}, 'thêm hook') == []
