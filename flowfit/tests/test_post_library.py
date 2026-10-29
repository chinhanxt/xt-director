"""Thư viện kéo thả Hậu kỳ (#108): library.json hợp lệ với server thật, GET /api/post/library, cỡ phụ đề, router khi meta trống."""
import json
from pathlib import Path

from fastapi.testclient import TestClient

from test_post_edit import ROOT, make_app, server  # noqa: F401  (fixture server)

import audio_bed  # noqa: E402
import post_agent  # noqa: E402
import post_edit  # noqa: E402
import post_hf  # noqa: E402
import post_library  # noqa: E402
import skill_router  # noqa: E402

SKILLS = ROOT / 'skills' / 'post'
LIB = json.loads((SKILLS / 'library.json').read_text())
TABS = {'chu', 'phu-de', 'hieu-ung', 'chuyen', 'am-thanh', 'mau', 'kieu', 'nhanh'}
resolve = post_library.resolve


def three_clips() -> post_edit.Edit:
    clips = [post_edit.Clip(src=f'/m/{i}.mp4', out=4.0, dur=4.0) for i in range(3)]
    return post_edit.Edit(id='abcdef0123', clips=clips, joins=[post_edit.Join(), post_edit.Join()],
                          caption_style={'style': 'K01', 'accent': '#FF0000'})


def test_every_item_resolves_to_ops_the_server_accepts():
    clips = [post_edit.Clip(src=f'/m/{i}.mp4', out=4.0, dur=4.0) for i in range(5)]  # 4 chỗ nối: kiểu edit quay vòng
    edit = post_edit.Edit(id='abcdef0123', clips=clips, joins=[post_edit.Join() for _ in range(4)],
                          caption_style={'style': 'K01', 'accent': '#FF0000'})
    words = [post_edit.Word(w='xin', t0=0.2, t1=0.6), post_edit.Word(w='chào', t0=0.7, t1=1.1)]
    ctx = {'t0': 1.0, 'end': 20.0, 'join': 1, 'joins': 4, 'style': 'K01', 'caption_style': edit.caption_style}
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
    assert {t[0] for t in LIB['tabs']} == {'nguon', 'chu', 'phu-de', 'hieu-ung', 'chuyen', 'am-thanh', 'mau', 'kieu'}
    by_id = {it['id']: it for it in items}
    sug = LIB['suggest']  # #141: menu Gợi ý thay 5 nút
    assert [g['name'] for g in sug['groups']] == ['Chung', 'Hook', 'Phụ đề', 'Chữ', 'Chuyển cảnh', 'Hiệu ứng', 'Âm thanh', 'Kiểu edit']
    labels = [c['label'] for g in sug['groups'] for c in g['items']]
    for g in sug['groups']:
        assert 4 <= len(g['items']) <= 8, g['name']
        for c in g['items']:
            assert (c.get('item') in by_id and not by_id[c['item']].get('off')) != bool(c.get('chat')), c
    assert 2 <= len(sug['top']) <= 3 and all(t in labels for t in sug['top'])
    pro = next(c for c in sug['groups'][0]['items'] if c['label'] == 'Dựng chuyên nghiệp')
    assert pro['chat'] == 'Dựng chuyên nghiệp video này'  # #121: câu này router chuyển pro pass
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


def test_resolve_matches_the_shared_fixture_of_post_library_js():
    """#109: Python và post-library.js điền chỗ trống giống nhau (test/post-library.test.js đọc cùng file)."""
    cases = json.loads((ROOT / 'tests' / 'fixtures' / 'library-resolve.json').read_text())['cases']
    by_id = {it['id']: it for it in LIB['items']}
    assert len(cases) >= 8
    for c in cases:
        assert resolve(by_id[c['item']], c['ctx']) == c['ops'], c['item']


def test_expand_use_like_dropping_a_tile():
    edit = three_clips()  # 12 s, chưa có phụ đề, kiểu K01
    caps = post_library.expand({'item': 'K01', 'at': 0}, edit)
    assert caps == [{'op': 'caption.from_words', 'style': 'K01'},
                    {'op': 'caption.style', 'style': {'style': 'K01', 'accent': '#FF0000'}}]
    assert post_library.expand({'item': 'phu-de-k05'}, edit)[0] == {'op': 'caption.from_words', 'style': 'K05'}
    hook = post_library.expand({'item': 'chu-hook', 'at': 11.9, 'params': {'text': 'Váy lụa xanh', 'nope': 1}}, edit)
    assert hook == [{'op': 'text.add', 't0': 11.5, 't1': 12.0, 'text': 'Váy lụa xanh', 'pos': 'top',
                     'style': {'role': 'hook', 'preset': 'H02', 'emph': 'dáng nhỏ'}}]  # emph lệch câu: bản xuất tự nhấn lại
    assert post_library.expand({'item': 'noi-fade', 'at': 8.1}, edit) == [{'op': 'join.set', 'index': 1, 'type': 'fade'}]
    cta = post_library.expand({'item': 'chu-cta'}, edit)[0]  # CTA cuối, agent bỏ trống at: đặt sát cuối video
    assert (cta['t0'], cta['t1']) == (9.0, 12.0)
    with_caps = edit.model_copy(update={'captions': [post_edit.Caption(t0=0, t1=1, text='Xin chào')]})
    assert post_library.expand({'item': 'K02'}, with_caps)[0]['op'] == 'caption.style'
    for bad in ({'item': 'khong-co'}, {'item': 'phu-de-k16'}, {'item': 'chu-hook', 'at': 'x'}, {}):
        try:
            post_library.expand(bad, edit)
        except post_edit.OpError:
            continue
        raise AssertionError(bad)
    one = post_edit.Edit(id='abcdef0123', clips=edit.clips[:1])
    try:
        post_library.expand({'item': 'noi-cut'}, one)
        raise AssertionError('1 clip không có chỗ nối')
    except post_edit.OpError:
        pass


def test_library_brief_lists_items_in_both_prompts_and_stays_small():
    brief = post_library.brief()
    assert 'chu-hook Hook' in brief and 'K01 Karaoke' in brief and 'mau-thu-do' in brief and 'nhac-cozy-acoustic' in brief
    assert 'K16' not in brief and len(brief) < 6000  # #141: ~150 mục, mỗi mục id + 1 cách gọi
    assert brief in post_agent.build_prompt([{'role': 'user', 'text': 'thêm hook'}], '', 1, '')
    assert brief in skill_router.light_prompt('thêm hook', [], {}, post_agent.OPS_SPEC)


THUMBS = ROOT.parent / 'desktop' / 'assets' / 'thumbs'


def test_library_tiles_have_real_small_thumbnails():
    """#134: Mẫu, Chuyển cảnh, Hiệu ứng, Hook H01–H08 có ảnh mẫu thật (make_thumbs.py), ≤ 80 KB; chuyển cảnh / hiệu
    ứng thêm webp động khi rê chuột."""
    def wants(it):
        return it['tab'] in ('mau', 'chuyen', 'hieu-ung') or (it['tab'] == 'chu' and it.get('group') == 'Hook')
    items = [it for it in LIB['items'] if wants(it)]
    assert len([it for it in items if it['tab'] == 'mau']) == 13
    assert len([it for it in items if it['tab'] == 'chu']) == 8
    for it in items:
        assert it.get('thumb') == f"{it['id']}.jpg", it['id']
        files = [it['thumb']] + ([it['anim']] if it['tab'] in ('chuyen', 'hieu-ung') else [])
        if it['tab'] in ('chuyen', 'hieu-ung'):
            assert it.get('anim') == f"{it['id']}.webp", it['id']
        for name in files:
            f = THUMBS / name
            assert f.is_file(), name
            assert 1000 < f.stat().st_size <= 80_000, (name, f.stat().st_size)
    for it in LIB['items']:
        if not wants(it):
            assert 'thumb' not in it, it['id']


def test_library_thumbs_come_only_from_self_made_neutral_sources():
    """#136, #138: thumb Hậu kỳ và ảnh mẫu Tạo ảnh dựng trên ảnh nền tự tạo (flowfit/tools/thumb-src/), không lấy clip /
    ảnh trong data/."""
    import image_gen
    srcs = json.loads((THUMBS / 'sources.json').read_text())
    pool = ROOT / 'tools' / 'thumb-src'
    made = sorted(pool.glob('*.jpg'))
    assert 6 <= len(made) <= 11
    for it in LIB['items']:
        for name in filter(None, (it.get('thumb'), it.get('anim'))):
            assert srcs.get(name), name
    for t in image_gen.load_templates():
        assert srcs.get(f"img-{t['id']}.webp"), t['id']
    for name, used in srcs.items():
        assert (THUMBS / name).is_file(), name
        for u in used:
            assert 'data/' not in u and u.startswith('flowfit/tools/thumb-src/'), (name, u)
            assert (ROOT.parent / u).is_file(), (name, u)
    for f in made:
        assert f.stat().st_size <= 160_000, f.name


def test_image_templates_have_real_small_thumbnails():
    import image_gen
    for t in image_gen.load_templates():
        f = THUMBS / f"img-{t['id']}.webp"
        assert f.is_file(), f.name
        assert 1000 < f.stat().st_size <= 80_000, (f.name, f.stat().st_size)


def test_make_thumbs_images_use_only_thumb_src_and_meet_each_template():
    """#138: lệnh `images` của make_thumbs.py: mỗi mẫu Tạo ảnh một bộ đầu vào lấy từ thumb-src/, đủ vai trò bắt buộc,
    không quá số ảnh tối đa của vai trò."""
    import sys
    import image_gen
    sys.path.insert(0, str(ROOT / 'tools'))
    import make_thumbs as M
    ids = {t['id'] for t in image_gen.load_templates()}
    assert set(M.IMAGES) == ids
    for tid, (spec, _note) in M.IMAGES.items():
        tpl = image_gen.get_template(tid)
        roles = [r for r, _, _ in spec]
        for r in tpl['needs']:
            assert r in roles, (tid, r)
        for r in set(roles):
            assert r in tpl['needs'] + tpl['optional'], (tid, r)
            assert roles.count(r) <= tpl['max'][r], (tid, r)
        for _, sid, _ in spec:
            assert sid in M.SOURCES, (tid, sid)
