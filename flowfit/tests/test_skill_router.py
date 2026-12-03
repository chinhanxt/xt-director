"""Bộ chọn skill (#94): luật cứng, tìm theo nghĩa, flash-lite điều phối (agy giả), đường dự phòng."""
import json
import time

import pytest

import skill_router as SR
from test_post_agent import api, events, fakes, reply, wait_agent  # noqa: F401  (fixture)
from test_post_edit import server  # noqa: F401  (fixture)


def route(route_: str, recipes: list[str], ops: list[dict], say: str) -> str:
    return '```json\n' + json.dumps({'route': route_, 'recipes': recipes, 'ops': ops, 'say': say},
                                    ensure_ascii=False) + '\n```'


def router_step(server, eid) -> dict:
    return next(e['data']['router'] for e in events(server, eid) if e['event'] == 'step' and 'router' in e['data'])


# --- Tầng 1 ---

ANALYSIS = {'clips': [{'index': 0, 'words': [{'w': 'Váy', 't0': 0.7, 't1': 1.0}, {'w': 'này', 't0': 1.1, 't1': 1.4},
                                              {'w': 'đẹp', 't0': 2.3, 't1': 2.6}],
                       'cuts': [{'t0': 0.03, 't1': 0.63, 'kind': 'still'},
                                {'t0': 1.45, 't1': 2.25, 'kind': 'silence'}]}]}


def test_hard_rules_still_head_silence_mid_and_thu_do_template():
    got = SR.hard_rules(ANALYSIS, {'template': 'thu-do'}, {})
    assert got == ['R-cut-dead-air', 'R-cut-silence-breath', 'R-hook-text', 'R-broll-detail', 'R-cta-gio-hang']


def test_hard_rules_ignore_short_still_and_other_template():
    short = {'clips': [{'words': ANALYSIS['clips'][0]['words'], 'cuts': [{'t0': 0.03, 't1': 0.3, 'kind': 'still'}]}]}
    assert SR.hard_rules(short, {'skill': 'giai-thich'}, {}) == []


TAIL = [{'w': 'Váy', 't0': 0.2, 't1': 0.5}, {'w': 'đẹp', 't0': 2.0, 't1': 2.4}]


@pytest.mark.parametrize('rule,analysis,meta,style,want', [
    ('still-head', [{'t0': 0.0, 't1': 0.6, 'kind': 'still'}], {}, {}, ['R-cut-dead-air']),
    ('still-tail', [{'t0': 2.5, 't1': 3.2, 'kind': 'still'}], {}, {}, ['R-cut-dead-air']),
    ('silence-mid', [{'t0': 0.8, 't1': 1.5, 'kind': 'silence'}], {}, {}, ['R-cut-silence-breath']),
    ('still-mid', [{'t0': 0.8, 't1': 1.5, 'kind': 'still'}], {}, {}, ['R-fix-still-frame']),
    ('mau-thu-do', [], {'template': 'thu-do'}, {}, ['R-hook-text', 'R-broll-detail', 'R-cta-gio-hang']),
    ('mau-lookbook', [], {'template': 'lookbook'}, {}, ['R-hook-text', 'R-pace-music-cut', 'R-cta-gio-hang']),
    ('mau-truoc-sau', [], {'skill': 'truoc-sau'}, {}, ['R-hook-result-first', 'R-trans-split-before-after']),
    ('phu-de-karaoke', [], {}, {'style': 'K01'}, ['R-text-keyword-caption']),
])
def test_each_rule_in_the_table_fires_alone(rule, analysis, meta, style, want):
    clips = {'clips': [{'index': 0, 'words': TAIL, 'cuts': analysis}]}
    assert SR.hard_rules(clips, meta, style, [r for r in SR.rules() if r['id'] == rule]) == want
    assert SR.hard_rules(clips, meta, style) == want  # cả bảng: không luật nào khác bắt nhầm


def test_karaoke_rule_reads_meta_caption_style_the_ui_sends():
    meta = {'title': 'Váy lụa', 'template': '', 'caption_style': 'K01', 'source': 'luong-1'}  # editBody() của UI
    assert SR.hard_rules({'clips': []}, meta, {}) == ['R-text-keyword-caption']
    assert SR.hard_rules({'clips': []}, {**meta, 'caption_style': 'k01'}, {}) == ['R-text-keyword-caption']
    assert SR.hard_rules({'clips': []}, meta, {'style': 'K03'}) == []  # caption.style mới hơn meta lúc tạo


def test_every_rule_in_the_table_has_a_test():
    ids = {r['id'] for r in SR.rules()}
    tested = {'still-head', 'still-tail', 'silence-mid', 'still-mid', 'mau-thu-do', 'mau-lookbook', 'mau-truoc-sau',
              'phu-de-karaoke', 'noi-clip'}
    assert ids == tested


def test_join_rule_fires_from_two_clips_by_analysis_or_edit_count():
    one = {'clips': [{'index': 0, 'words': TAIL, 'cuts': []}]}
    assert SR.hard_rules(one, {}, {}) == []
    assert SR.hard_rules(one, {}, {}, clips=3) == ['R-trans-chon-kieu']
    assert SR.hard_rules({'clips': one['clips'] * 2}, {}, {}) == ['R-trans-chon-kieu']


def test_every_rule_points_at_an_existing_recipe():
    known = SR.recipes()
    assert len(known) >= 49 + 23
    assert [r for rule in SR.rules() for r in rule['recipes'] if r not in known] == []


# --- Tầng 2 ---

def model_cached() -> bool:
    from huggingface_hub import hf_hub_download
    try:
        for f in SR.EMBED_FILES:
            hf_hub_download(SR.EMBED_REPO, f, local_files_only=True)
        return True
    except Exception:  # noqa: BLE001
        return False


@pytest.mark.slow
@pytest.mark.skipif(not model_cached(), reason='chưa tải model nhúng: python skill_router.py download')
def test_semantic_search_finds_hook_and_text_recipes_fast(tmp_path):
    sem, items = SR.Semantic(tmp_path / 'embed'), SR.recipes()
    sem.search('khởi động', items)  # nạp model + nhúng công thức (lần đầu)
    t = time.perf_counter()
    top = sem.search('chữ to lên, hook mạnh hơn', items)
    took = (time.perf_counter() - t) * 1000
    assert any(i.startswith('R-hook') for i in top), top
    assert any(i.startswith('R-text') or 'caption' in i for i in top), top
    assert took < 50, took
    again = SR.Semantic(tmp_path / 'embed')
    again.index(items)  # lần sau đọc cache trên đĩa, không nhúng lại
    assert again.ids == sem.ids and (again.vectors == sem.vectors).all()


# --- Tầng 3 + model lớn (agy giả) ---

def test_small_request_goes_direct_and_big_model_is_not_called(api, fakes):
    client, server, eid = api
    assert client.post(f'/api/post/edits/{eid}/ops',
                       json={'ops': [{'op': 'audio.set', 'music': 'music-lofi-tea'}]}).is_success
    fakes['routes'] = [route('direct', [], [{'op': 'audio.set', 'music': ''}], 'Đã bỏ nhạc.')]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'bỏ nhạc, ồn quá'})
    evs = wait_agent(server, eid)

    assert fakes['agent'] == [] and fakes['qc'] == []  # model lớn không được gọi
    assert fakes['light'][0]['model'] == 'gemini-3.8-flash-low' and 'bỏ nhạc' in fakes['light'][0]['prompt']
    assert '{"op": "audio.set", "music": ""}' in fakes['light'][0]['prompt']  # flash-lite thật từng trả music null
    ops = [e['data']['op'] for e in evs if e['event'] == 'op' and e['data']['rev'] > 2]
    assert [(o['op'], o['music']) for o in ops] == [('audio.set', '')]
    assert client.get(f'/api/post/edits/{eid}').json()['audio']['music'] == ''
    assert evs[-1]['event'] == 'done' and evs[-1]['data']['route'] == 'direct' and fakes['renders'] == []
    step = router_step(server, eid)
    assert step['route'] == 'direct' and set(step['ms']) == {'rules', 'library', 'semantic', 'light'}
    stats = [json.loads(line) for line in (server.DATA / 'post' / 'router-stats.jsonl').read_text().splitlines()]
    assert stats[-1]['handled'] == 'direct' and stats[-1]['text'] == 'bỏ nhạc, ồn quá'


def prompt_97(server, eid) -> str:
    """Prompt thật của #97 (staging trước bộ chọn) cho cùng bản dựng + cùng hội thoại."""
    import post_agent
    folder = server.DATA / 'post' / eid
    meta = json.loads((folder / 'edit.json').read_text()).get('meta') or {}
    chat = json.loads((folder / 'chat.json').read_text())
    chat = chat[:max(i for i, m in enumerate(chat) if m['role'] == 'user') + 1]
    return post_agent.build_prompt(chat, '', 1, post_agent.context(folder, meta))


def test_big_request_goes_to_big_model_with_only_selected_recipes(api, fakes):
    client, server, eid = api
    fakes['routes'] = [route('plan', ['R-pace-music-cut', 'R-hook-text', 'khong-co-id'], [], 'Dựng lại.')]
    fakes['replies'] = [reply('Thêm hook.', [{'op': 'text.add', 't0': 0, 't1': 1.5, 'text': 'Lookbook', 'pos': 'top'}])]
    fakes['verdicts'] = [{'pass': True, 'issues': ''}]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'làm lại cả video kiểu lookbook'})
    evs = wait_agent(server, eid)

    assert evs[-1]['event'] == 'done' and len(fakes['agent']) == 1
    call = fakes['agent'][0]
    assert call['files'] == []  # như #97: ngữ cảnh nằm sẵn trong prompt, model lớn không tự mở file
    prompt = call['prompt']
    assert '## edit.json' in prompt and 'Lời Whisper' in prompt and 'Trình tự thao tác' in prompt
    assert '## Công thức R-pace-music-cut' in prompt and '## Công thức R-hook-text' in prompt
    assert prompt.count('## Công thức R-') == 2 and 'khong-co-id' not in prompt
    assert '## Mẫu dựng lookbook' in prompt and prompt.count('## Mẫu dựng ') == 1
    assert 'recipes/_index.md' not in prompt  # không bảo model lớn đi tra file
    assert router_step(server, eid)['recipes'] == ['R-pace-music-cut', 'R-hook-text']
    old = prompt_97(server, eid)
    assert len(prompt) < len(old), (len(prompt), len(old))


def test_invalid_direct_ops_fall_back_to_big_model(api, fakes):
    client, server, eid = api
    fakes['routes'] = [route('direct', [], [{'op': 'text.update', 'index': 9, 'text': 'x'}], 'Sửa.')]
    fakes['replies'] = [reply('Không có chữ số 9.', [])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'chữ to hơn cho dễ đọc'})
    evs = wait_agent(server, eid)
    assert len(fakes['agent']) == 1 and evs[-1]['event'] == 'done'
    assert client.get(f'/api/post/edits/{eid}').json()['rev'] == 1


def test_missing_embedding_model_skips_tier_two_and_still_finishes(api, fakes):
    client, server, eid = api  # fixture trỏ EMBED_REPO vào repo không có
    fakes['routes'] = [route('plan', ['R-hook-text'], [], '')]
    fakes['replies'] = [reply('Ổn rồi.', [])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'hook mạnh hơn'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done'
    step = router_step(server, eid)
    assert step['semantic_skipped'] is True and step['route'] == 'plan'


def test_light_model_failure_falls_back_to_the_97_prompt(api, fakes):
    client, server, eid = api  # routes rỗng: model nhẹ lỗi
    fakes['models'] = ['gemini-3.8-flash-low', 'gemini-4-argon-low', 'gemini-3.8-flash-high']
    fakes['replies'] = [reply('Ổn rồi.', [])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'xem giúp'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done'
    assert [c['model'] for c in fakes['light']] == ['gemini-3.8-flash-low', 'gemini-4-argon-low']
    assert router_step(server, eid)['route'] == 'old'
    assert fakes['agent'][0]['files'] == [] and fakes['agent'][0]['prompt'] == prompt_97(server, eid)


def test_no_light_model_in_agy_models_goes_straight_to_the_old_path(api, fakes):
    client, server, eid = api
    fakes['models'] = ['gemini-3.8-flash-high', 'claude-opus-5-5-low']
    fakes['replies'] = [reply('Ổn rồi.', [])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'bỏ nhạc, ồn quá'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done' and fakes['light'] == []
    assert router_step(server, eid)['route'] == 'old' and len(fakes['agent']) == 1


def test_light_models_prefers_flash_low_then_other_light_ones_present(monkeypatch):
    listed = ['gemini-4-argon-low', 'gemini-3.8-flash-high', 'gemini-3.8-flash-low', 'claude-opus-5-5-low']
    assert SR.light_models(listed) == ['gemini-3.8-flash-low', 'gemini-4-argon-low']
    assert SR.light_models(['gemini-4-argon-low', 'gemini-2.5-flash-lite']) == ['gemini-4-argon-low',
                                                                                'gemini-2.5-flash-lite']
    assert SR.light_models(['gemini-3.8-flash-high']) == [] and SR.light_models([]) == []
    monkeypatch.setattr(SR, 'LIGHT_PREFER', ['gemini-3.1-flash-lite'])  # model ưu tiên không có trên máy
    assert SR.light_models(listed) == ['gemini-4-argon-low', 'gemini-3.8-flash-low']


def test_agy_models_reads_the_real_list_once_and_caches(monkeypatch, tmp_path):
    import asyncio

    import director
    calls = tmp_path / 'calls'
    fake = tmp_path / 'agy'
    fake.write_text(f"""#!/bin/sh
echo x >> {calls}
echo 'Fetching available models...'
printf 'gemini-4-argon-low\\tGemini 4 Argon (Low)\\ngemini-3.8-flash-low\\tGemini 3.8 Flash (Low)\\n'
""")
    fake.chmod(0o755)
    monkeypatch.setattr(director, 'AGY_BIN', str(fake))
    monkeypatch.setattr(SR, '_models', [])
    assert asyncio.run(SR.agy_models()) == ['gemini-4-argon-low', 'gemini-3.8-flash-low']
    assert asyncio.run(SR.agy_models()) == ['gemini-4-argon-low', 'gemini-3.8-flash-low']
    assert calls.read_text().count('x') == 1
    monkeypatch.setattr(SR, '_models', [])
    monkeypatch.setattr(director, 'AGY_BIN', str(tmp_path / 'khong-co-agy'))
    assert asyncio.run(SR.agy_models()) == []  # agy hỏng: không có model nhẹ, không lỗi


def test_plan_context_drops_last_recipes_until_shorter_than_the_97_context(tmp_path):
    import post_agent
    (tmp_path / 'edit.json').write_text(json.dumps({'clips': [{'src': 'a.mp4'}], 'meta': {'template': 'thu-do'}}))
    (tmp_path / 'analysis.json').write_text(json.dumps(ANALYSIS))
    meta = {'template': 'thu-do'}  # bản dựng thật 28/10: mẫu thu-do, người dùng đòi đổi sang lookbook
    ids = ['R-hook-text', 'R-broll-detail', 'R-cta-gio-hang', 'R-pace-speed-ramp-twirl', 'R-cta-luu-lai']
    ctx, kept = post_agent.plan_context(tmp_path, meta, ids, 'dựng lại cả video kiểu lookbook')
    assert len(ctx) < len(post_agent.context(tmp_path, meta))
    assert kept == ids[:len(kept)] and kept and all(f'## Công thức {i}' in ctx for i in kept)
    assert '## Mẫu dựng lookbook' in ctx and '## Mẫu dựng thu-do' not in ctx


def test_wants_light_only_for_short_or_small_edit_messages():
    assert SR.wants_light('bỏ nhạc') and SR.wants_light('x' * 80)
    assert not SR.wants_light('x' * 81)
    long_small = 'Mình xem lại rồi, đoạn đầu ổn nhưng phần chữ to lên một chút cho dễ đọc trên điện thoại nha'
    assert len(long_small) > 80 and SR.wants_light(long_small)


LONG = ('Làm lại cả video theo mẫu lookbook: mở bằng cảnh xoay váy, cắt theo nhịp nhạc, '
        'thêm chữ giá ở giữa và kết bằng lời nhắc bấm giỏ hàng')


def test_long_big_request_skips_light_model_and_goes_straight_to_plan(api, fakes):
    client, server, eid = api
    assert len(LONG) > SR.SHORT and not SR.wants_light(LONG)
    folder = server.DATA / 'post' / eid
    edit = json.loads((folder / 'edit.json').read_text())
    edit['meta'] = {**edit.get('meta', {}), 'template': 'lookbook'}
    (folder / 'edit.json').write_text(json.dumps(edit, ensure_ascii=False))
    fakes['routes'] = [route('direct', [], [{'op': 'audio.set', 'music': ''}], 'không được dùng')]
    fakes['replies'] = [reply('Dựng lại.', [{'op': 'text.add', 't0': 0, 't1': 1.5, 'text': 'Lookbook', 'pos': 'top'}])]
    fakes['verdicts'] = [{'pass': True, 'issues': ''}]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': LONG})
    evs = wait_agent(server, eid)

    assert fakes['light'] == [] and len(fakes['agent']) == 1 and evs[-1]['event'] == 'done'
    step = router_step(server, eid)
    assert step['route'] == 'plan' and step['model'] is None
    assert step['recipes'][:3] == ['R-hook-text', 'R-pace-music-cut', 'R-cta-gio-hang']  # luật mẫu lookbook
    prompt = fakes['agent'][0]['prompt']
    assert '## Công thức R-hook-text' in prompt and fakes['agent'][0]['files'] == []
    assert prompt.count('## Mẫu dựng ') <= 2


def test_long_message_with_small_edit_keyword_still_asks_light_model(api, fakes):
    client, server, eid = api
    text = 'Bản này ổn rồi, chỉ cần bỏ nhạc nền đi vì mình sẽ lồng tiếng sau, còn lại giữ nguyên giúp mình nha'
    assert len(text) > SR.SHORT
    fakes['routes'] = [route('direct', [], [{'op': 'audio.set', 'music': ''}], 'Đã bỏ nhạc.')]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': text})
    evs = wait_agent(server, eid)
    assert len(fakes['light']) == 1 and fakes['agent'] == []
    assert evs[-1]['data']['route'] == 'direct'


def test_picked_templates_cap_at_two_like_97():
    import post_agent
    every = ' '.join(p.stem for p in (SR.SKILLS / 'templates').glob('*.md'))
    assert len(post_agent.picked_templates({}, every)) == 2


def test_direct_route_use_library_item_applies_with_item_on_op_event(api, fakes):
    """#109: "Thêm hook" → model nhẹ trả `use` (không ops thô) → áp thẳng, sự kiện op có item, không gọi model lớn."""
    client, server, eid = api
    fakes['routes'] = ['```json\n' + json.dumps({'route': 'direct', 'recipes': [], 'use': [{'item': 'chu-hook', 'at': 0}],
                                                  'say': 'Đã thêm hook.'}) + '\n```']
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'Thêm hook ngắn gọn'})
    evs = wait_agent(server, eid)
    assert evs[-1]['data']['route'] == 'direct' and fakes['agent'] == []
    ops = [e['data'] for e in evs if e['event'] == 'op' and e['data']['rev'] > 1]
    assert [(d['op']['op'], d['op']['t1'], d['item'], d['use']) for d in ops] == [('text.add', 2.1, 'chu-hook', 0)]
    assert 'chu-hook Hook' in fakes['light'][0]['prompt']


def test_pro_pass_trigger_first_message_or_explicit():
    assert SR.pro_pass('dựng video bán set bikini này', first=True)
    assert SR.pro_pass('Làm đẹp giúp mình', first=True) and SR.pro_pass('edit giúp', first=True)
    assert not SR.pro_pass('thêm hook', first=True) and not SR.pro_pass('bỏ nhạc', first=True)
    assert not SR.pro_pass('dựng', first=False)  # tin chỉnh sau: đường nhanh như cũ
    assert SR.pro_pass('Dựng chuyên nghiệp video này', first=False)  # nút gợi ý: lúc nào cũng pro pass
