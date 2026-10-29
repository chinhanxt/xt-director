"""Agent dựng qua chat (#81): agy giả, render giả, QC giả; kiểm thứ tự sự kiện, 422, giới hạn vòng, hàng đợi, hủy."""
import asyncio
import json
import socket
import threading
import time
from pathlib import Path

import httpx
import pytest
import uvicorn
from fastapi.testclient import TestClient

from test_post_edit import clip, make_app, new_edit, server  # noqa: F401  (fixture server)

HOOK = {'op': 'text.add', 't0': 0, 't1': 1.5, 'text': 'Ai dáng nhỏ coi nè', 'pos': 'top'}
CTA = {'op': 'text.add', 't0': 2.5, 't1': 3.5, 'text': 'Bấm giỏ hàng', 'pos': 'bottom'}
CAPS = {'op': 'caption.from_words', 'style': 'K01'}
FX = {'op': 'fx.add', 't0': 1.0, 't1': 2.0, 'block': 'light-sweep-pass'}


def reply(say: str, ops: list[dict]) -> str:
    return 'Kế hoạch đây.\n```json\n' + json.dumps({'say': say, 'ops': ops}, ensure_ascii=False) + '\n```'


@pytest.fixture
def fakes(monkeypatch, tmp_path):
    """render, phân tích, agy, QC đều giả; trả bảng ghi lại các lần gọi + kịch bản agy/QC để test điền."""
    import director
    import post_agent
    import post_analyze
    import post_render
    from post_edit import write_json

    import skill_router
    rec = {'agent': [], 'qc': [], 'renders': [], 'replies': [], 'verdicts': [], 'gate': None,
           'light': [], 'routes': [],  # routes rỗng = model nhẹ lỗi → về cách cũ
           'models': ['gemini-3.8-flash-high', 'gemini-3.8-flash-low']}  # `agy models` giả

    def render(job, *args, **kwargs):  # khớp cả render (6 tham số) lẫn render_hf (#80, thêm edit)
        folder = next(a for a in args if isinstance(a, Path) and a.is_dir())
        job.update(stage='Render', progress=0.5)
        rec['renders'].append(job['quality'])
        out = folder / 'hau_ky.mp4'
        out.write_bytes(b'fake mp4')
        return out

    def analyze_edit(sources, srcs, path, say):
        say(f'Đang chép lời {len(srcs)} clip…')
        result = {'clips': [{'index': i, 'src': s, 'hash': 'x', 'words': [
            {'w': 'Xin', 't0': 0.1, 't1': 0.5}, {'w': 'chào', 't0': 0.6, 't1': 1.0}], 'segments': [], 'cuts': []}
            for i, s in enumerate(srcs)]}
        write_json(path, result)
        return result

    async def run_agent(prompt, files, model):
        rec['agent'].append({'prompt': prompt, 'files': sorted(files), 'model': model})
        if rec['gate'] is not None:
            await asyncio.to_thread(rec['gate'].wait, 5)
        return rec['replies'].pop(0)

    async def run_light(prompt, model):
        rec['light'].append({'prompt': prompt, 'model': model})
        if not rec['routes']:
            raise director.DirectorError('AGYXT lỗi: flash-lite giả không chạy')
        return rec['routes'].pop(0)

    async def qc_draft(video, model):
        rec['qc'].append(str(video))
        return rec['verdicts'].pop(0)

    monkeypatch.setattr(post_render, 'render', render)
    monkeypatch.setattr(post_render, 'render_hf', render)
    monkeypatch.setattr(post_analyze, 'analyze_edit', analyze_edit)
    monkeypatch.setattr(post_agent, 'run_agent', run_agent)
    monkeypatch.setattr(post_agent, 'qc_draft', qc_draft)
    monkeypatch.setattr(post_agent, 'run_light', run_light)
    monkeypatch.setattr(skill_router, 'EMBED_REPO', 'khong-co/model-nhung')  # tầng 2 bỏ qua, test nhanh

    async def agy_models():
        return rec['models']
    monkeypatch.setattr(skill_router, 'agy_models', agy_models)
    monkeypatch.setattr(post_agent, 'PAUSE', 0.01)
    return rec


@pytest.fixture
def api(server, fakes, tmp_path):  # noqa: F811
    a = tmp_path / 'a.mp4'
    clip(a, 4.0)
    with TestClient(make_app(server)) as client:
        edit_id = new_edit(client)
        assert client.post(f'/api/post/edits/{edit_id}/ops', json={'ops': [{'op': 'clip.add', 'src': str(a)}]}).is_success
        yield client, server, edit_id


def events(server, edit_id) -> list[dict]:
    path = server.DATA / 'post' / edit_id / 'events.jsonl'
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []


def wait_agent(server, edit_id, count: int = 1, kinds=('done', 'error')) -> list[dict]:
    for _ in range(200):
        evs = events(server, edit_id)
        if len([e for e in evs if e['event'] in kinds and e['data'].get('agent')]) >= count:
            return evs
        time.sleep(0.05)
    raise AssertionError(f'agent chưa xong: {[e["event"] for e in events(server, edit_id)]}')


def test_chat_applies_ops_in_order_without_any_render_or_qc(api, fakes):
    client, server, eid = api
    fakes['replies'] = [reply('Thêm hook trên đầu. Thêm phụ đề karaoke.', [HOOK, CAPS, FX, CTA])]
    r = client.post(f'/api/post/edits/{eid}/chat', json={'text': 'dựng kiểu thử đồ', 'model': 'gemini-x'})
    assert r.status_code == 200, r.text

    evs = wait_agent(server, eid)
    kinds = [e['event'] for e in evs if e['event'] != 'op' or e['data']['rev'] > 1]  # bỏ op clip.add lúc dựng test
    first = {k: kinds.index(k) for k in ('step', 'say', 'op')}
    assert first['step'] < first['say'] < first['op']
    assert evs[[e['event'] for e in evs].index('step')]['data']['text'].startswith('Đang chép lời')
    ops = [e['data']['op']['op'] for e in evs if e['event'] == 'op' and e['data']['rev'] > 1]
    assert ops == ['text.add', 'caption.from_words', 'fx.add', 'text.add']  # từng thao tác một, đúng thứ tự
    says = [e['data']['text'] for e in evs if e['event'] == 'say']
    assert says[:2] == ['Thêm hook trên đầu.', 'Thêm phụ đề karaoke.']
    # lượt chat chỉ sửa bản dựng: không render nháp, không QC, không render bản cuối (chỉ Xuất MP4 mới render)
    assert 'render' not in kinds and fakes['renders'] == [] and fakes['qc'] == [] and len(fakes['agent']) == 1
    assert evs[-1]['event'] == 'done' and evs[-1]['data']['agent'] and evs[-1]['data']['file'] is None
    assert evs[-1]['data']['summary']

    edit = client.get(f'/api/post/edits/{eid}').json()
    assert [t['text'] for t in edit['texts']] == ['Ai dáng nhỏ coi nè', 'Bấm giỏ hàng']
    assert [c['text'] for c in edit['captions']] == ['Xin chào'] and edit['fx'][0]['block'] == 'light-sweep-pass'

    call = fakes['agent'][0]
    assert call['model'] == 'gemini-x' and 'dựng kiểu thử đồ' in call['prompt']
    assert call['files'] == []  # vòng 1 không gửi file: ngữ cảnh nằm sẵn trong prompt (agy tự mở file thì quá giờ)
    assert '## edit.json' in call['prompt'] and 'Trình tự thao tác' in call['prompt'] and 'Lời Whisper' in call['prompt']
    chat = client.get(f'/api/post/edits/{eid}/chat').json()['messages']
    assert [m['role'] for m in chat][:2] == ['user', 'agent'] and chat[0]['text'] == 'dựng kiểu thử đồ'


def test_bad_op_is_reported_back_as_422_and_nothing_half_applied(api, fakes):
    client, server, eid = api
    bad = {'op': 'text.update', 'index': 7, 'text': 'x'}
    fakes['replies'] = [reply('Thêm hook.', [HOOK, bad]), reply('Sửa lại.', [HOOK])]
    fakes['verdicts'] = [{'pass': True, 'issues': ''}]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm hook'})
    evs = wait_agent(server, eid)

    assert '422' in fakes['agent'][1]['prompt'] and 'text.update: không có vị trí 7' in fakes['agent'][1]['prompt']
    ops = [e['data']['op']['op'] for e in evs if e['event'] == 'op' and e['data']['rev'] > 1]
    assert ops == ['text.add']  # vòng 1 không áp gì, vòng 2 áp đúng một hook
    assert evs[-1]['event'] == 'done'
    assert [t['text'] for t in client.get(f'/api/post/edits/{eid}').json()['texts']] == ['Ai dáng nhỏ coi nè']


def test_two_chats_run_one_after_another_and_cancel_keeps_rev(api, fakes):
    client, server, eid = api
    fakes['replies'] = [reply('Một.', []), reply('Hai.', [])]
    fakes['verdicts'] = []
    fakes['gate'] = threading.Event()
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'câu một'})
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'câu hai'})
    time.sleep(0.3)
    assert len(fakes['agent']) == 1  # tin hai chờ, không chạy song song trên cùng bản dựng
    rev = client.get(f'/api/post/edits/{eid}').json()['rev']

    r = client.post(f'/api/post/edits/{eid}/cancel')
    assert r.status_code == 200 and r.json()['cancelled'] == 2
    evs = wait_agent(server, eid, kinds=('error',))
    assert evs[-1]['data']['cancelled'] is True
    time.sleep(0.2)
    assert len(fakes['agent']) == 1 and client.get(f'/api/post/edits/{eid}').json()['rev'] == rev

    fakes['gate'].set()
    fakes['gate'] = None
    fakes['replies'] = [reply('Ba.', []), reply('Bốn.', [])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'câu ba'})
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'câu bốn'})
    evs = wait_agent(server, eid, count=2, kinds=('done',))
    says = [e['data']['text'] for e in evs if e['event'] == 'say']
    assert says[-2:] == ['Ba.', 'Bốn.']  # nối tiếp đúng thứ tự
    assert 'câu ba' in fakes['agent'][-1]['prompt']  # lịch sử chat đi kèm tin sau


def test_agent_failure_emits_error_and_keeps_last_rev(api, fakes, monkeypatch):
    client, server, eid = api
    import director

    async def broken(prompt, files, model):
        raise director.DirectorError('AGYXT quá thời gian')

    import post_agent
    monkeypatch.setattr(post_agent, 'run_agent', broken)
    rev = client.get(f'/api/post/edits/{eid}').json()['rev']
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'dựng'})
    evs = wait_agent(server, eid, kinds=('error',))
    assert 'quá thời gian' in evs[-1]['data']['error']
    assert client.get(f'/api/post/edits/{eid}').json()['rev'] == rev


def test_chat_on_unknown_edit_is_404_and_empty_text_is_422(api):
    client, _, eid = api
    assert client.post('/api/post/edits/0123456789/chat', json={'text': 'x'}).status_code == 404
    assert client.post(f'/api/post/edits/{eid}/chat', json={'text': ''}).status_code == 422
    assert client.get(f'/api/post/edits/{eid}/chat').json() == {'messages': [], 'running': False}


# --- Stream: client đóng giữa chừng, job vẫn chạy; nối lại đủ sự kiện ---

@pytest.fixture
def live(server, fakes, tmp_path):  # noqa: F811
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    srv = uvicorn.Server(uvicorn.Config(make_app(server), host='127.0.0.1', port=port, log_level='warning'))
    t = threading.Thread(target=srv.run, daemon=True)
    t.start()
    while not srv.started:
        time.sleep(0.05)
    yield f'http://127.0.0.1:{port}'
    srv.should_exit = True
    t.join(5)


def test_closing_stream_midway_job_still_finishes_and_resume_sees_all(live, server, fakes, tmp_path):
    a = tmp_path / 'a.mp4'
    clip(a, 4.0)
    eid = httpx.post(f'{live}/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
    fakes['replies'] = [reply('Thêm hook.', [HOOK, CTA])]
    fakes['verdicts'] = [{'pass': True, 'issues': ''}]
    fakes['gate'] = threading.Event()
    httpx.post(f'{live}/api/post/edits/{eid}/chat', json={'text': 'dựng'})

    seen = []
    with httpx.stream('GET', f'{live}/api/post/edits/{eid}/stream', timeout=10) as r:
        for line in r.iter_lines():
            if line.startswith('id: '):
                seen.append(int(line[4:]))
            if line.startswith('event: step'):
                break  # đóng client ngay sau sự kiện đầu
    fakes['gate'].set()

    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done'
    got = []
    with httpx.stream('GET', f'{live}/api/post/edits/{eid}/stream', headers={'Last-Event-ID': str(seen[-1])},
                      timeout=10) as r:
        for line in r.iter_lines():
            if line.startswith('id: '):
                got.append(int(line[4:]))
            if line.startswith('event: done') and got[-1] == evs[-1]['id']:
                break
    assert got == [e['id'] for e in evs if e['id'] > seen[-1]]


def test_manual_op_during_agent_apply_is_not_lost(api, fakes, monkeypatch):
    """chinhan sửa tay (POST /ops) đúng lúc agent đang áp từng thao tác: không thao tác nào bị mất, rev không trùng."""
    import post_agent
    client, server, eid = api
    monkeypatch.setattr(post_agent, 'PAUSE', 0.4)
    fakes['replies'] = [reply('Thêm hook và CTA.', [HOOK, CTA])]
    fakes['verdicts'] = [{'pass': True, 'issues': ''}]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'dựng'})
    for _ in range(200):  # chờ agent áp xong thao tác đầu, đang nghỉ trước thao tác hai
        if any(e['event'] == 'op' and e['data']['rev'] > 1 for e in events(server, eid)):
            break
        time.sleep(0.02)
    manual = {'op': 'text.add', 't0': 1.5, 't1': 2.5, 'text': 'Sửa tay', 'pos': 'center'}
    assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': [manual]}).is_success
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done'

    edit = client.get(f'/api/post/edits/{eid}').json()
    assert sorted(t['text'] for t in edit['texts']) == ['Ai dáng nhỏ coi nè', 'Bấm giỏ hàng', 'Sửa tay']
    revs = [json.loads(line)['rev'] for line in (server.DATA / 'post' / eid / 'ops.jsonl').read_text().splitlines()]
    assert revs == sorted(set(revs)) and edit['rev'] == revs[-1]


def test_bad_round_then_empty_ops_answers_without_render(api, fakes):
    """Vòng 1 trả thao tác sai, vòng 2 agent chỉ trả lời (ops rỗng): xong như câu trả lời, không render, không báo lỗi."""
    client, server, eid = api
    fakes['replies'] = [reply('Thêm hook.', [{'op': 'text.update', 'index': 7, 'text': 'x'}]),
                        reply('Bản dựng ổn rồi, không cần sửa.', [])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'xem giúp'})
    evs = wait_agent(server, eid)

    assert evs[-1]['event'] == 'done' and evs[-1]['data']['file'] is None
    assert fakes['renders'] == [] and fakes['qc'] == []
    assert client.get(f'/api/post/edits/{eid}').json()['rev'] == 1


def test_cancel_between_two_ops_keeps_the_applied_one(api, fakes, monkeypatch):
    import post_agent
    client, server, eid = api
    monkeypatch.setattr(post_agent, 'PAUSE', 0.4)
    fakes['replies'] = [reply('Thêm hook và CTA.', [HOOK, CTA])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'dựng'})
    for _ in range(200):
        if any(e['event'] == 'op' and e['data']['rev'] > 1 for e in events(server, eid)):
            break
        time.sleep(0.02)
    r = client.post(f'/api/post/edits/{eid}/cancel').json()
    assert r['cancelled'] == 1 and r['rev'] == 2
    wait_agent(server, eid)
    time.sleep(0.6)  # quá khoảng nghỉ: thao tác hai không được áp sau khi hủy
    edit = client.get(f'/api/post/edits/{eid}').json()
    assert edit['rev'] == 2 and [t['text'] for t in edit['texts']] == ['Ai dáng nhỏ coi nè']
    assert fakes['renders'] == []


def test_non_json_reply_is_reported_back_not_crash(api, fakes):
    # Chạy thật 28/10: agy trả lời không phải JSON → UnboundLocalError OpError, job chết ngay vòng 1.
    client, server, eid = api
    fakes['replies'] = ['Mình sẽ dựng video thử đồ như sau…', reply('Thêm hook.', [HOOK])]
    fakes['verdicts'] = [{'pass': True, 'issues': ''}]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm hook'})
    evs = wait_agent(server, eid)

    assert len(fakes['agent']) == 2 and '422' in fakes['agent'][1]['prompt']
    assert evs[-1]['event'] == 'done'


def test_agy_env_drops_dead_app_proxy(monkeypatch):
    import director
    monkeypatch.setenv('CLOUD_CODE_URL', director.CLOUD_CODE_URL_DEFAULT)
    monkeypatch.setattr(director.socket if hasattr(director, 'socket') else __import__('socket'), 'create_connection',
                        lambda *a, **k: (_ for _ in ()).throw(OSError('refused')))
    assert 'CLOUD_CODE_URL' not in director.agy_env()  # proxy app tắt → agy dùng tài khoản đăng nhập sẵn


def test_qc_issue_contradicted_by_edit_is_dropped():
    # Chạy thật 28/10: QC báo "thiếu hook ở 0.0s" trong khi hook có t0 = 0 → agent chạy đủ 3 vòng vô ích (#100)
    import post_agent, post_edit
    e = post_edit.Edit(id='x', clips=[post_edit.Clip(src='/a.mp4', out=9.2)],
                       texts=[post_edit.Text(t0=0.0, t1=1.5, text='Đồ mới về', pos='top'),
                              post_edit.Text(t0=8.0, t1=9.2, text='Xem giỏ hàng nha', pos='top')])
    v = post_agent.drop_contradicted({'pass': False, 'issues': '0.0s: thiếu chữ hook trên khung hình đầu.'}, e)
    assert v['pass'] is True and v['issues'] == ''
    v = post_agent.drop_contradicted({'pass': False, 'issues': '0.0s: thiếu chữ hook. 9.0s: câu thoại cuối bị cắt.'}, e)
    assert v['pass'] is False and 'cắt' in v['issues'] and 'hook' not in v['issues']


def test_edit_opened_without_template_or_caption_style_still_chats(server, fakes, tmp_path):  # noqa: F811
    """#108: mở clip vào thẳng timeline, meta chỉ có title + source (không template / caption_style) → chat chạy."""
    a = tmp_path / 'a.mp4'
    clip(a, 3.0)
    with TestClient(make_app(server)) as client:
        r = client.post('/api/post/edits', json={'clips': [{'src': str(a)}], 'meta': {'title': 'Váy', 'source': 'row:r1'}})
        assert r.status_code == 200, r.text
        eid = r.json()['id']
        fakes['replies'] = [reply('Thêm hook.', [HOOK])]
        assert client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm hook'}).status_code == 200
        evs = wait_agent(server, eid)
        assert evs[-1]['event'] == 'done', evs[-1]
        assert [t['text'] for t in client.get(f'/api/post/edits/{eid}').json()['texts']] == ['Ai dáng nhỏ coi nè']
        router = next(e for e in evs if e['event'] == 'step' and 'router' in e['data'])
        assert router['data']['router']['route'] in ('plan', 'old', 'direct')


def test_use_library_item_expands_to_ops_and_op_events_carry_item(api, fakes):
    """#109: agy giả trả `use: [{item: "K01", at: 0}]` → server áp caption.from_words kiểu K01; sự kiện op có item."""
    client, server, eid = api
    fakes['replies'] = ['```json\n' + json.dumps({'say': 'Đặt phụ đề K01.', 'use': [{'item': 'K01', 'at': 0},
                        {'item': 'chu-hook', 'at': 0, 'params': {'text': 'Váy lụa xanh'}}],
                        'ops': [{'op': 'audio.set', 'music': ''}]}, ensure_ascii=False) + '\n```']
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'dựng lại cả video với phụ đề karaoke và hook thật đẹp nha bạn ơi'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done', evs[-1]
    ops = [e['data'] for e in evs if e['event'] == 'op' and e['data']['rev'] > 1]
    assert [(d['op']['op'], d.get('item'), d.get('use')) for d in ops] == [
        ('caption.from_words', 'K01', 0), ('caption.style', 'K01', 0), ('text.add', 'chu-hook', 1), ('audio.set', None, None)]
    assert ops[0]['op']['style'] == 'K01'
    edit = client.get(f'/api/post/edits/{eid}').json()
    assert [c['text'] for c in edit['captions']] == ['Xin chào'] and edit['caption_style']['style'] == 'K01'
    assert edit['texts'][0]['text'] == 'Váy lụa xanh' and edit['texts'][0]['t0'] == 0
    assert 'K01 Karaoke' in fakes['agent'][0]['prompt'] and '"use"' in fakes['agent'][0]['prompt']


def test_unknown_library_item_goes_back_to_agent_as_422(api, fakes):
    client, server, eid = api
    fakes['replies'] = ['```json\n{"say": "Thêm.", "use": [{"item": "khong-co"}]}\n```', reply('Thêm hook.', [HOOK])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'dựng lại cả video với một hook thật đẹp ở đầu nha bạn ơi'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done' and len(fakes['agent']) == 2
    assert "không có mục thư viện 'khong-co'" in fakes['agent'][1]['prompt']


def test_fake_agent_three_clips_without_join_type_gets_smooth_joins_and_rules(api, fakes, tmp_path):
    """#120 agy giả: agent thêm 2 clip (đủ 3), không gửi join.set → mọi chỗ nối mượt; lượt sau gửi zoom 2 lần → 422
    quay lại agent, không áp nửa vời; bộ chọn skill bắt công thức chọn kiểu nối."""
    client, server, eid = api
    b, c = tmp_path / 'b.mp4', tmp_path / 'c.mp4'
    clip(b, 3.0)
    clip(c, 3.0)
    fakes['replies'] = [reply('Thêm hai clip.', [{'op': 'clip.add', 'src': str(b)}, {'op': 'clip.add', 'src': str(c)}])]
    assert client.post(f'/api/post/edits/{eid}/chat', json={'text': 'ghép 3 clip', 'model': 'gemini-x'}).is_success
    wait_agent(server, eid)
    joins = client.get(f'/api/post/edits/{eid}').json()['joins']
    assert len(joins) == 2 and all(j['type'] not in ('cut', 'lien') for j in joins), joins
    zoom2 = [{'op': 'join.set', 'index': 0, 'type': 'zoom'}, {'op': 'join.set', 'index': 1, 'type': 'zoom'}]
    fakes['replies'] = [reply('Zoom hai chỗ.', zoom2), reply('Đổi chỗ 2.', [zoom2[0], {**zoom2[1], 'type': 'light-leak'}])]
    assert client.post(f'/api/post/edits/{eid}/chat', json={'text': 'nối kịch tính hơn', 'model': 'gemini-x'}).is_success
    wait_agent(server, eid, 2)
    assert 'zoom tối đa 1 lần' in fakes['agent'][-1]['prompt']
    routed = [e['data']['router']['recipes'] for e in events(server, eid) if e['event'] == 'step' and 'router' in e['data']]
    assert 'R-trans-chon-kieu' in routed[-1]  # luật cứng noi-clip: bản dựng ≥ 2 clip
    assert [j['type'] for j in client.get(f'/api/post/edits/{eid}').json()['joins']] == ['zoom', 'light-leak']
