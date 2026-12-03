"""Thư viện Hậu kỳ lớn hơn (#141): SFX theo mốc, 7 kiểu nối mới, vai chữ mới, khối hiệu ứng dọc tự dựng."""
import json
import re
from pathlib import Path

import pytest

from test_post_edit import ROOT, make_app, server  # noqa: F401  (fixture server)
from test_post_render import audio_streams, clip, post, wait  # noqa: F401  (fixture post)

import audio_bed  # noqa: E402
import post_edit  # noqa: E402
import post_hf  # noqa: E402

needs_cli = pytest.mark.skipif(not post_hf.BIN.exists(), reason='chưa cài HyperFrames ghim riêng (cd flowfit/hf && npm ci)')
NEW_JOINS = ('push', 'slide', 'wipe', 'mask', 'morph', 'glitch', 'spin')
SELF_MADE = sorted(p.stem for p in (post_hf.HF / 'compositions').glob('fx-*.html'))


def two_clips(**kw) -> post_edit.Edit:
    clips = [post_edit.Clip(src=f'/m/{i}.mp4', out=4.0, dur=4.0) for i in range(2)]
    return post_edit.Edit(id='abcdef0123', clips=clips, joins=[post_edit.Join()], **kw)


def apply(edit, raw):
    return post_edit.apply(edit, post_edit.OP.validate_python(raw))


# --- SFX đặt theo mốc ---

def test_sfx_add_keeps_cues_sorted_refuses_unknown_and_removes():
    e = apply(two_clips(), {'op': 'sfx.add', 'id': 'pop-1', 'at': 3.0})
    e = apply(e, {'op': 'sfx.add', 'id': 'cash-register-cha-ching', 'at': 1.0, 'gain_db': 3})
    assert [(c.id, c.at) for c in e.audio.sfx] == [('cash-register-cha-ching', 1.0), ('pop-1', 3.0)]
    with pytest.raises(post_edit.OpError):
        apply(e, {'op': 'sfx.add', 'id': 'khong-co', 'at': 1.0})
    e = apply(e, {'op': 'sfx.remove', 'index': 0})
    assert [c.id for c in e.audio.sfx] == ['pop-1']
    with pytest.raises(post_edit.OpError):
        apply(e, {'op': 'sfx.remove', 'index': 5})


def test_cut_ranges_moves_sfx_cues_with_the_picture():
    e = apply(two_clips(), {'op': 'sfx.add', 'id': 'pop-1', 'at': 6.0})
    e = apply(e, {'op': 'clip.cut_ranges', 'index': 0, 'ranges': [[1.0, 2.0]]})
    assert e.audio.sfx[0].at == pytest.approx(5.0, abs=0.01)


def test_mix_plan_places_library_cues_under_voice_and_drops_unknown_ids():
    plan = audio_bed.plan(6.0, [], [], audio_bed.catalog(), music=None, whoosh=False, chime=False,
                          cues=[{'id': 'pop-1', 'at': 2.0, 'gain_db': 2}, {'id': 'khong-co', 'at': 1.0},
                                {'id': 'pop-2', 'at': 9.0}])
    assert plan['sfx'] == [{'id': 'pop-1', 'at': 2.0, 'role': 'cue', 'under_voice_db': audio_bed.SFX_UNDER_VOICE_DB - 2}]


def test_edit_with_only_sfx_still_goes_through_the_mix(post, tmp_path):  # noqa: F811
    client, server = post
    a = tmp_path / 'a.mp4'
    clip(a, 2.0, 'red')
    body = {'clips': [{'path': str(a)}], 'audio': {'sfx': [{'id': 'pop-1', 'at': 0.5}]}}
    job = wait(client, client.post('/api/post/render', json=body).json()['id'])
    assert job['status'] == 'done', job
    assert [c['role'] for c in job['audio']['sfx']] == ['cue'] and len(audio_streams(server.absf(job['file']))) == 1


def test_sfx_changes_the_preview_mix_key():
    e = two_clips()
    with_cue = apply(e, {'op': 'sfx.add', 'id': 'pop-1', 'at': 1.0})
    assert post_edit.audio_key(e, []) != post_edit.audio_key(with_cue, [])


# --- 7 kiểu nối mới ---

@pytest.mark.parametrize('kind', NEW_JOINS)
def test_new_join_types_are_hyperframes_joins_with_their_own_tweens(kind):
    assert kind in post_edit.HF_JOINS and post_edit.JOIN_DUR[kind] > 0
    tweens = post_hf.join_tweens(kind, '#a', '#b', 1.0, post_edit.JOIN_DUR[kind], 0.5, '')
    assert tweens and any('"#b"' in t for t in tweens)
    js = ' '.join(tweens)
    assert 'repeat' not in js and 'yoyo' not in js  # một lần, không lặp


def test_spin_like_zoom_is_allowed_once_per_video():
    clips = [post_edit.Clip(src=f'/m/{i}.mp4', out=4.0, dur=4.0) for i in range(4)]
    e = post_edit.Edit(id='abcdef0123', clips=clips, joins=[post_edit.Join() for _ in range(3)])
    e = apply(e, {'op': 'join.set', 'index': 0, 'type': 'spin'})
    with pytest.raises(post_edit.OpError, match='spin'):
        apply(e, {'op': 'join.set', 'index': 2, 'type': 'spin'})


def test_timeline_js_knows_every_join_type_and_its_overlap():
    js = (ROOT.parent / 'desktop' / 'assets' / 'post-timeline.js').read_text()
    for kind, dur in post_edit.JOIN_DUR.items():
        if kind == 'fade':
            continue
        key = f'"{kind}"' if '-' in kind else kind
        assert re.search(rf'{re.escape(key)}: {dur}\b', js), kind
        assert re.search(rf'{re.escape(key)}: "[^"]+"', js), kind  # có icon / tên


# --- Vai chữ mới ---

def test_new_text_roles_render_their_own_markup_and_css_only_when_used():
    texts = [post_edit.Text(t0=0, t1=2, text='199K', style={'role': 'price', 'old': '299K'}),
             post_edit.Text(t0=2, t1=4, text='Mát · Không nhăn · Dễ giặt', style={'role': 'bullets'}),
             post_edit.Text(t0=4, t1=6, text='01 · Chất liệu', style={'role': 'chapter'}),
             post_edit.Text(t0=6, t1=8, text='Vải cotton', style={'role': 'note'}),
             post_edit.Text(t0=8, t1=10, text='Mua ngay', pos='bottom', style={'role': 'cta', 'look': 'arrow'})]
    doc, _ = post_hf.composition(post_edit.Edit(id='abcdef0123', texts=texts), 10)
    assert '<s class="old">299K</s><span class="now">199K</span>' in doc
    assert doc.count('class="li"') == 3 and '<span class="no">01</span><span class="ti">Chất liệu</span>' in doc
    assert 'class="txt-in note"' in doc and 'class="txt-in cta arrow"' in doc and 'class="ar"' in doc
    for css in ('.txt-in.price', '.txt-in.bullets', '.txt-in.chapter', '.txt-in.note', '.txt-in.cta.arrow'):
        assert css in doc, css
    plain, _ = post_hf.composition(post_edit.Edit(id='abcdef0123', texts=[texts[3].model_copy(
        update={'style': {'role': 'label'}})]), 2)
    assert '.txt-in.price' not in plain and '.txt-in.bullets' not in plain


# --- Khối hiệu ứng dọc tự dựng ---

def test_self_made_blocks_are_finite_offline_and_seek_safe():
    assert len(SELF_MADE) >= 10
    for name in SELF_MADE:
        src = (post_hf.HF / 'compositions' / f'{name}.html').read_text()
        assert f'data-composition-id="{name}"' in src and f'window.__timelines[host.getAttribute' in src, name
        urls = set(re.findall(r'https?://[^"\')\s]+', src)) - {'https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js'}
        assert not urls, (name, urls)
        for bad in ('@keyframes', 'infinite', 'repeat:', 'yoyo', 'Math.random', 'Date.now', 'requestAnimationFrame'):
            assert bad not in src, (name, bad)


@needs_cli
def test_every_installed_block_passes_hyperframes_lint_in_one_project(tmp_path):
    a = tmp_path / 'a.mp4'
    clip(a, 4.0, 'gray')
    blocks = sorted(post_hf.installed_blocks())
    e = post_edit.Edit(id='abcdef0123', clips=[post_edit.Clip(src=str(a), out=4.0, dur=4.0)],
                       fx=[post_edit.Fx(t0=0.2, t1=3.0, block=b) for b in blocks])
    out = post_hf.build(e, a, 4.0, tmp_path / 'p', scale=post_hf.DRAFT_SCALE)
    assert {p.stem for p in (out / 'compositions').glob('*.html')} == set(blocks)
    report = post_hf.lint(out)
    assert report.get('ok'), [f for f in report.get('findings', []) if f.get('severity') == 'error']


# --- Bộ chọn thật + agy giả: gọi tên mục / yêu cầu chung chung làm ngay, không gọi model (#141) ---

from test_post_agent import api, api2, fakes, wait_agent  # noqa: E402,F401,F811  (fixture)

import post_library  # noqa: E402
import skill_router  # noqa: E402


def chat_ops(client, server, eid, text):
    before = len([1 for line in (server.DATA / 'post' / eid / 'events.jsonl').read_text().splitlines()])
    client.post(f'/api/post/edits/{eid}/chat', json={'text': text})
    evs = wait_agent(server, eid, count=len([1 for m in client.get(f'/api/post/edits/{eid}/chat').json()['messages']
                                              if m['role'] == 'user']))
    new = evs[before:]
    done = [e for e in new if e['event'] == 'done' and e['data'].get('agent')]
    assert done and done[-1]['data'].get('route') == 'direct', new
    return [e['data'] for e in new if e['event'] == 'op'], [e['data']['text'] for e in new if e['event'] == 'say']


def test_vague_and_named_requests_pick_library_items_without_any_model(api2, fakes):  # noqa: F811
    client, server, eid = api2
    fakes['routes'] = [{'route': 'plan'}] * 9  # model nhẹ giả trả rác nếu bị gọi
    ops, says = chat_ops(client, server, eid, 'dùng hiệu ứng lia nhanh')
    assert [(o['item'], o['op']['type']) for o in ops] == [('noi-whip', 'whip')] and says
    ops, _ = chat_ops(client, server, eid, 'thêm hiệu ứng')
    tabs = {post_library.find(o['item'])['tab'] for o in ops}
    assert tabs == {'hieu-ung'} and ops[0]['op']['op'] == 'fx.add' and ops[0]['op']['t0'] >= 0
    ops, says = chat_ops(client, server, eid, 'sinh động hơn')
    assert len({o['item'] for o in ops}) >= 2 and all(post_library.find(o['item']) for o in ops)
    assert says and 'Đã chọn' in says[0]
    assert fakes['light'] == [] and fakes['agent'] == []  # không model nào được gọi
    ops, _ = chat_ops(client, server, eid, 'mượt hơn')
    assert {post_library.find(o['item'])['tab'] for o in ops} == {'chuyen'}


def test_library_pick_respects_questions_negation_extra_words_and_mood():
    clips = [post_edit.Clip(src=f'/m/{i}.mp4', out=4.0, dur=4.0) for i in range(4)]
    e = post_edit.Edit(id='abcdef0123', clips=clips, joins=[post_edit.Join(type='fade') for _ in range(3)])
    pick = skill_router.library_pick
    for text in ('có nên thêm hiệu ứng không?', 'sửa chính tả phụ đề', 'thêm hiệu ứng cho đoạn cuối', 'bỏ hiệu ứng'):
        assert pick(text, e) is None, text
    assert pick('bỏ nhạc', e)['use'] == [{'item': 'nhanh-bo-nhac'}]
    assert pick('chuyển cảnh flash', e)['use'][0]['item'] == 'noi-flash'
    assert pick('thêm hiệu ứng flash', e)['use'][0]['item'] == 'fx-editorial-flash-overlay'
    whips = [u['item'] for u in pick('lia nhanh', e)['use']]
    assert whips == ['noi-whip', 'noi-whip', 'noi-fade']  # không 3 lần liền cùng kiểu (server trả 422)
    sale = e.model_copy(update={'meta': {'template': 'sale-chot-don'}})
    assert pick('thêm hiệu ứng', sale)['use'][0]['item'] == 'fx-sale-badge'
    used = sale.model_copy(update={'fx': [post_edit.Fx(t0=1, t1=2, block='fx-sale-badge')]})
    assert pick('thêm hiệu ứng', used)['use'][0]['item'] == 'fx-circle'  # mục đã có thì lấy mục kế
    one = post_edit.Edit(id='abcdef0123', clips=clips[:1])
    assert pick('mượt hơn', one) is None  # 1 clip: không có chỗ nối, để model trả lời
    lively = [u['item'] for u in pick('sinh động hơn', one)['use']]
    assert 'am-whoosh' not in lively and len(lively) >= 2


def test_every_item_has_aliases_and_when_and_vague_rules_point_at_real_items():
    lib = post_library.library()
    by_id = {it['id']: it for it in lib['items']}
    counts = {t: sum(it['tab'] == t for it in lib['items']) for t in ('hieu-ung', 'chuyen', 'chu', 'am-thanh', 'kieu')}
    assert counts['hieu-ung'] >= 12 and counts['chuyen'] >= 16 and counts['chu'] >= 24
    assert counts['am-thanh'] >= 30 and counts['kieu'] >= 10, counts
    for it in lib['items']:
        assert it.get('aliases') and all(isinstance(a, str) and a for a in it['aliases']), it['id']
        assert isinstance(it.get('when'), str) and it['when'], it['id']
    table = json.loads(skill_router.RULES.read_text())['vague']
    for rule in table['rules']:
        for slot in rule['slots']:
            for ids in slot.values():
                assert all(i in by_id for i in ids), (rule['id'], ids)
    sounds = audio_bed.catalog()
    for it in lib['items']:
        for op in it['ops']:
            if op['op'] == 'sfx.add':
                assert op['id'] in sounds and (it['tab'] != 'am-thanh' or it['preview'] == op['id']), it['id']
            if op['op'] == 'fx.add':
                assert op['block'] in post_hf.installed_blocks(), it['id']
            if op['op'] == 'join.set' and isinstance(op['type'], list):
                assert len(set(op['type'])) >= 2 or op['type'] == ['cut'], it['id']  # quay vòng: không 3 lần liền


def test_edit_style_presets_apply_on_one_and_four_clips():
    words = [post_edit.Word(w='xin', t0=0.2, t1=0.6)]
    for n in (1, 4):
        clips = [post_edit.Clip(src=f'/m/{i}.mp4', out=4.0, dur=4.0) for i in range(n)]
        e = post_edit.Edit(id='abcdef0123', clips=clips, joins=[post_edit.Join() for _ in range(n - 1)])
        for it in [i for i in post_library.library()['items'] if i['tab'] == 'kieu']:
            ops = post_library.expand({'item': it['id'], 'at': 0}, e)
            assert sum(o['op'] == 'join.set' for o in ops) == n - 1, it['id']
            x = e
            for raw in ops:
                op = post_edit.OP.validate_python(raw)
                if isinstance(op, post_edit.CaptionFromWords):
                    op = op.model_copy(update={'words': words})
                x = post_edit.apply(x, op)


def test_audio_tab_has_every_cc0_sound_with_clear_src_for_143():
    """người dùng 29/10: tab Âm thanh có đủ 15 nhạc + 113 SFX CC0 trong assets/audio/cc0, mục nào cũng nghe thử được."""
    sounds = audio_bed.catalog()
    au = [it for it in post_library.library()['items'] if it['tab'] == 'am-thanh']
    assert {it['preview'] for it in au} == set(sounds) and len(sounds) == 128
    for it in au:
        assert it['src'] == sounds[it['preview']]['file'] and (audio_bed.LIBRARY / it['src']).is_file(), it['id']
    groups = list(dict.fromkeys(it['group'] for it in au))
    assert len(groups) == len(set(groups))  # mỗi nhóm liền một khối trên UI
    assert (audio_bed.LIBRARY / 'LICENSES.md').read_text().count('CC0') > 3
