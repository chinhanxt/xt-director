"""Agent dựng qua chat (#81): agy giả, render giả, QC giả; kiểm thứ tự sự kiện, 422, giới hạn vòng, hàng đợi, hủy."""
import asyncio
import json
import socket
import subprocess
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
        # #140: app thật phân tích ngầm ngay lúc thêm clip; test bắt đầu từ lúc phân tích đã xong
        assert client.post(f'/api/post/edits/{edit_id}/analyze').is_success
        for _ in range(200):
            if any(e['event'] == 'done' and e['data'].get('analysis') for e in events(server, edit_id)):
                break
            time.sleep(0.02)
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
    r = client.post(f'/api/post/edits/{eid}/chat', json={'text': 'theo mẫu thử đồ', 'model': 'gemini-x'})
    assert r.status_code == 200, r.text

    evs = wait_agent(server, eid)
    kinds = [e['event'] for e in evs if e['event'] != 'op' or e['data']['rev'] > 1]  # bỏ op clip.add lúc dựng test
    first = {k: kinds.index(k) for k in ('step', 'say', 'op')}
    assert first['step'] < first['say'] < first['op']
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
    assert call['model'] == 'gemini-x' and 'theo mẫu thử đồ' in call['prompt']
    assert call['files'] == []  # vòng 1 không gửi file: ngữ cảnh nằm sẵn trong prompt (agy tự mở file thì quá giờ)
    assert '## edit.json' in call['prompt'] and 'Trình tự thao tác' in call['prompt'] and 'Lời Whisper' in call['prompt']
    chat = client.get(f'/api/post/edits/{eid}/chat').json()['messages']
    assert [m['role'] for m in chat][:2] == ['user', 'agent'] and chat[0]['text'] == 'theo mẫu thử đồ'


def test_bad_op_is_reported_back_as_422_and_nothing_half_applied(api, fakes):
    client, server, eid = api
    bad = {'op': 'text.update', 'index': 7, 'text': 'x'}
    fakes['replies'] = [reply('Thêm hook.', [HOOK, bad]), reply('Sửa lại.', [HOOK])]
    fakes['verdicts'] = [{'pass': True, 'issues': ''}]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm hook ngắn gọn'})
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
    httpx.post(f'{live}/api/post/edits/{eid}/chat', json={'text': 'thêm hook và CTA, cảm ơn'})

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
    """người dùng sửa tay (POST /ops) đúng lúc agent đang áp từng thao tác: không thao tác nào bị mất, rev không trùng."""
    import post_agent
    client, server, eid = api
    monkeypatch.setattr(post_agent, 'PAUSE', 0.4)
    fakes['replies'] = [reply('Thêm hook và CTA.', [HOOK, CTA])]
    fakes['verdicts'] = [{'pass': True, 'issues': ''}]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm hook và CTA, cảm ơn'})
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
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm hook và CTA, cảm ơn'})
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
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm hook ngắn gọn'})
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
        assert client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm hook ngắn gọn'}).status_code == 200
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
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'làm lại cả video với phụ đề karaoke và hook thật đẹp nha bạn ơi'})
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
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'làm lại cả video với một hook thật đẹp ở đầu nha bạn ơi'})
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


# --- Lượt dựng chuyên nghiệp (#121) ---

def use_reply(say: str, use: list[dict], ops: list[dict] | None = None) -> str:
    return '```json\n' + json.dumps({'say': say, 'use': use, 'ops': ops or []}, ensure_ascii=False) + '\n```'


PRO_USE = [{'item': 'chu-hook', 'at': 0, 'params': {'text': 'Bikini tôn dáng',
                                                    'style': {'role': 'hook', 'preset': 'H02', 'emph': 'tôn dáng'}}},
           {'item': 'K03'}, {'item': 'noi-fade', 'at': 4.0}, {'item': 'nhac-lofi-chill-loop'}, {'item': 'am-chime'},
           {'item': 'chu-cta'}]


@pytest.fixture
def api2(api, tmp_path):
    """Bản dựng 2 clip (có một chỗ nối) cho lượt dựng chuyên nghiệp."""
    client, server, eid = api
    b = tmp_path / 'b.mp4'
    clip(b, 4.0)
    assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'clip.add', 'src': str(b)}]}).is_success
    return client, server, eid


def test_pro_pass_first_message_full_edit_in_one_turn(api2, fakes):
    client, server, eid = api2
    fakes['replies'] = [use_reply('Dựng trọn video.', PRO_USE)]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'dựng giúp mình'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done', evs[-1]

    router = next(e['data']['router'] for e in evs if e['event'] == 'step' and 'router' in e['data'])
    assert router['route'] == 'pro' and fakes['light'] == []  # luật cứng: không tốn lượt model nhẹ
    assert len(fakes['agent']) == 1
    prompt = fakes['agent'][0]['prompt']
    assert 'LƯỢT DỰNG CHUYÊN NGHIỆP' in prompt and 'K01 Karaoke' in prompt and 'noi-fade' in prompt
    assert 'Trình tự thao tác (ops.md)' not in prompt  # prompt gọn: không kèm ops.md dài
    assert 'Chỗ nối 0 ở 3.70 s (fade, lời sát mép 0.10 s → noi-cut)' in prompt  # mờ chéo mặc định 0,3 s (#120)
    assert any(e['event'] == 'step' and e['data']['text'].startswith('Tự kiểm: đạt') for e in evs)

    edit = client.get(f'/api/post/edits/{eid}').json()
    hook = edit['texts'][0]
    assert hook['style']['role'] == 'hook' and hook['style']['preset'] == 'H02' and hook['style']['emph'] == 'tôn dáng'
    assert edit['captions'] and edit['caption_style']['style'] == 'K03'
    assert edit['joins'] == [{'type': 'fade'}]
    ops = [e['data']['op']['op'] for e in evs if e['event'] == 'op' and e['data']['rev'] > 2]
    assert ops.index('join.set') < ops.index('caption.from_words')  # nối (đổi timeline) áp trước phụ đề
    assert edit['audio']['music'] == 'music-lofi-chill-loop' and edit['audio']['chime'] is True
    assert edit['texts'][1]['style']['role'] == 'cta' and edit['texts'][1]['t1'] == pytest.approx(8.0, abs=0.3)


def test_pro_pass_self_check_returns_overlap_to_agent_then_passes(api2, fakes):
    client, server, eid = api2
    bad = [{'item': 'K05'}, *PRO_USE[2:]]  # phụ đề K05 giữa khung
    center_hook = {'op': 'text.add', 't0': 0, 't1': 1.5, 'text': 'Bikini tôn dáng', 'pos': 'center',
                   'style': {'role': 'hook', 'preset': 'H02', 'emph': 'tôn dáng'}}
    fix = {'op': 'text.update', 'index': 1, 'pos': 'top'}  # chữ 0 là CTA (use áp trước ops)
    fakes['replies'] = [use_reply('Dựng.', bad, [center_hook]), reply('Dời hook lên trên.', [fix])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'làm đẹp video này'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done', evs[-1]
    assert len(fakes['agent']) == 2 and fakes['renders'] == [] and fakes['qc'] == []
    second = fakes['agent'][1]['prompt']
    assert 'TỰ KIỂM' in second and 'phụ đề đè hook' in second
    assert client.get(f'/api/post/edits/{eid}').json()['texts'][-1]['pos'] == 'top'


def test_pro_pass_self_check_returns_at_most_twice(api2, fakes):
    client, server, eid = api2
    no_cta = [u for u in PRO_USE if u['item'] != 'chu-cta']
    fakes['replies'] = [use_reply('Dựng.', no_cta), reply('Chưa sửa.', []), reply('Vẫn chưa.', []), reply('x', [])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'Dựng chuyên nghiệp video này'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done', evs[-1]
    assert len(fakes['agent']) == 3  # 1 lượt + tối đa 2 lần trả lại
    assert 'thiếu CTA' in fakes['agent'][1]['prompt']
    assert any(e['event'] == 'step' and e['data']['text'].startswith('Tự kiểm còn') for e in evs)


def test_self_check_catches_overlap_repeated_joins_and_double_zoom():
    import post_agent
    import post_edit as PE
    clips = [PE.Clip(src=f'/{i}.mp4', out=3.0, dur=3.0) for i in range(5)]
    caps = [PE.Caption(t0=0.2, t1=1.4, text='xin chào')]
    hook = PE.Text(t0=0, t1=1.5, text='Bikini tôn dáng', pos='center', style={'role': 'hook', 'preset': 'H02'})
    cta = PE.Text(t0=12.0, t1=15.0, text='Xem giỏ hàng nha', pos='bottom', style={'role': 'cta'})
    e = PE.Edit(id='x', clips=clips, captions=caps, caption_style={'style': 'K05'}, texts=[hook, cta],
                joins=[PE.Join(type='blur')] * 3 + [PE.Join(type='cut')], audio=PE.Audio(music='music-calm-loop'))
    issues = ' | '.join(post_agent.self_check(e, words=True))
    assert 'phụ đề đè hook' in issues and 'blur lặp 3 lần liền' in issues
    e2 = e.model_copy(update={'joins': [PE.Join(type='zoom'), PE.Join(type='fade'), PE.Join(type='zoom'),
                                        PE.Join(type='cut')], 'caption_style': {'style': 'K01'},
                              'texts': [hook.model_copy(update={'pos': 'top'}), cta]})
    issues = post_agent.self_check(e2, words=True)
    assert len(issues) == 1 and 'zoom 2 lần' in issues[0]
    two_hooks = e2.model_copy(update={'joins': [PE.Join(type='fade')] * 2 + [PE.Join(type='blur')] * 2,
                                      'texts': [hook.model_copy(update={'pos': 'top'})] * 2 + [cta]})
    assert any('cùng vùng' in i for i in post_agent.self_check(two_hooks, words=True))
    assert post_agent.self_check(e2.model_copy(update={'joins': [PE.Join(type='fade'), PE.Join(type='blur')] * 2}),
                                 words=True) == []


def test_add_hook_without_style_gets_preset_and_emph(api, fakes):
    client, server, eid = api
    fakes['replies'] = [reply('Thêm hook.', [{'op': 'text.add', 't0': 0, 't1': 1.5, 'text': 'Set bikini tôn dáng nè',
                                               'pos': 'top'}])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm hook ngắn gọn'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done', evs[-1]
    style = client.get(f'/api/post/edits/{eid}').json()['texts'][0]['style']
    assert style['role'] == 'hook' and style['preset'] in {f'H0{i}' for i in range(1, 9)}
    assert style['emph'] and style['emph'] in 'Set bikini tôn dáng nè' and style['emph'] != 'nè'


def test_caption_style_given_as_string_is_fixed_not_422(api, fakes):
    """Chạy thật 29/10: agent gửi {"op": "caption.style", "style": "K01"} → 422 tốn một vòng ~5 s."""
    client, server, eid = api
    fakes['replies'] = [reply('Đổi kiểu.', [CAPS, {'op': 'caption.style', 'style': 'K03'}])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'phụ đề kiểu từ khoá cho rõ'})
    wait_agent(server, eid)
    assert len(fakes['agent']) == 1
    assert client.get(f'/api/post/edits/{eid}').json()['caption_style']['style'] == 'K03'


def test_rough_clip_ops_apply_before_use_items(api, fakes):
    """#121 chạy thật: agent cắt (ops) sau khi thả phụ đề (use) → phụ đề còn chữ đã cắt. Cắt / dời clip áp trước `use`."""
    client, server, eid = api
    fakes['replies'] = [use_reply('Cắt rồi thêm phụ đề.', [{'item': 'K03'}, {'item': 'chu-cta'}],
                                  [{'op': 'clip.trim', 'index': 0, 'out': 3.0}])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'cắt đuôi, thêm phụ đề và CTA giúp mình với nhé bạn ơi cảm ơn nhiều lắm nha'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done', evs[-1]
    ops = [e['data']['op']['op'] for e in evs if e['event'] == 'op' and e['data']['rev'] > 1]
    assert ops[0] == 'clip.trim' and ops[1:] == ['caption.from_words', 'caption.style', 'text.add']
    cta = client.get(f'/api/post/edits/{eid}').json()['texts'][0]
    assert cta['t1'] == pytest.approx(3.0, abs=0.05)  # CTA sát cuối video đã cắt, không treo quá cuối


def test_self_check_catches_two_clips_speech_overlapping_at_a_crossfade_join():
    """Chạy thật 29/10: nối fade 0,3 s khi lời chạm mép clip → "tinh tế nè" và "Chất liệu" chồng nhau (chữ lẫn giọng)."""
    import post_agent
    import post_edit as PE
    e = PE.Edit(id='x', clips=[PE.Clip(src='/a.mp4', out=4.0, dur=4.0), PE.Clip(src='/b.mp4', out=4.0, dur=4.0)],
                joins=[PE.Join(type='fade', dur=0.3)],
                captions=[PE.Caption(t0=2.6, t1=3.86, text='tinh tế nè'), PE.Caption(t0=3.7, t1=4.6, text='Chất liệu')])
    issues = post_agent.self_check(e, words=True)
    assert any('đè nhau ở chỗ nối 0 (fade)' in i and 'noi-cut' in i for i in issues), issues


def test_pro_pass_join_change_after_captions_regroups_captions(api2, fakes):
    """Đổi kiểu nối sau khi đã có phụ đề (vòng sửa): mốc clip sau dời, server tự tạo lại phụ đề theo timeline mới."""
    client, server, eid = api2
    fakes['replies'] = [use_reply('Dựng.', PRO_USE)]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'dựng giúp mình'})
    wait_agent(server, eid)
    before = client.get(f'/api/post/edits/{eid}').json()
    fakes['replies'] = [reply('Nối cắt thẳng.', [{'op': 'join.set', 'index': 0, 'type': 'cut'}])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'Dựng chuyên nghiệp video này'})
    evs = wait_agent(server, eid, 2)
    assert evs[-1]['event'] == 'done', evs[-1]
    ops = [e['data']['op']['op'] for e in evs if e['event'] == 'op' and e['data']['rev'] > before['rev']]
    assert ops == ['join.set', 'caption.from_words']
    after = client.get(f'/api/post/edits/{eid}').json()
    assert after['caption_style']['style'] == 'K03'  # giữ kiểu
    last = lambda e: e['captions'][-1]['words'][-1]['t0']  # noqa: E731 — chữ cuối nằm ở clip 2
    assert last(after) == pytest.approx(last(before) + 0.25, abs=0.02)  # bỏ mờ chéo 0,25 s của noi-fade


@pytest.fixture
def gated(server, fakes, monkeypatch, tmp_path):  # noqa: F811
    """#140: phân tích ngầm bật; Whisper giả chờ cổng `gate` để test thấy tin chat chạy trong lúc phân tích dở."""
    import post_analyze
    from post_edit import write_json
    monkeypatch.setenv('POST_AUTO_ANALYZE', '1')
    rec = {'gate': threading.Event(), 'calls': []}

    def analyze_edit(sources, srcs, path, say):
        rec['calls'].append(list(srcs))
        assert rec['gate'].wait(10), 'cổng phân tích chưa mở'
        result = {'clips': [{'index': i, 'src': s, 'hash': s, 'words': [
            {'w': 'Xin', 't0': 0.1, 't1': 0.5}, {'w': 'chào', 't0': 0.6, 't1': 1.0}], 'segments': [], 'cuts': []}
            for i, s in enumerate(srcs)]}
        write_json(path, result)
        return result
    monkeypatch.setattr(post_analyze, 'analyze_edit', analyze_edit)
    paths = [tmp_path / 'g1.mp4', tmp_path / 'g2.mp4']
    clip(paths[0], 3.0, 'red')
    clip(paths[1], 3.0, 'blue')
    with TestClient(make_app(server)) as client:
        eid = new_edit(client)
        ops = [{'op': 'clip.add', 'src': str(p)} for p in paths]
        assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': ops}).is_success
        yield client, server, eid, rec
        rec['gate'].set()


def test_clip_add_starts_background_analysis_and_join_chat_does_not_wait(gated, fakes):
    """#140: clip.add tự chạy phân tích ngầm; "đổi chuyển cảnh sang mờ" áp ngay, "tạo phụ đề" chờ đúng job đó."""
    client, server, eid, rec = gated
    for _ in range(100):
        if rec['calls']:
            break
        time.sleep(0.02)
    assert len(rec['calls']) == 1 and len(rec['calls'][0]) == 2  # job tự chạy cho cả 2 clip, chưa ai gửi /analyze

    fakes['replies'] = [reply('Đổi sang mờ.', [{'op': 'join.set', 'index': 0, 'type': 'fade'}])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'đổi chuyển cảnh sang mờ'})
    evs = wait_agent(server, eid)
    assert evs[-1]['event'] == 'done', evs[-1]
    assert not rec['gate'].is_set()  # áp xong khi phân tích vẫn đang chạy
    assert client.get(f'/api/post/edits/{eid}').json()['joins'][0]['type'] == 'fade'
    assert not (server.DATA / 'post' / eid / 'analysis.json').exists()
    assert not any(e['event'] == 'step' and e['data']['text'].startswith('Đang chép lời') for e in evs)

    fakes['replies'] = [reply('Thêm phụ đề.', [CAPS])]
    client.post(f'/api/post/edits/{eid}/chat', json={'text': 'tạo phụ đề'})
    time.sleep(0.4)
    evs = events(server, eid)
    assert len([e for e in evs if e['event'] == 'done' and e['data'].get('agent')]) == 1  # tin hai đang chờ
    assert any(e['event'] == 'step' and e['data']['text'].startswith('Đang chép lời') for e in evs)
    assert len(fakes['agent']) == 1  # chưa gọi agent khi chưa có lời
    rec['gate'].set()
    evs = wait_agent(server, eid, 2)
    assert evs[-1]['event'] == 'done', evs[-1]
    assert ' '.join(c['text'] for c in client.get(f'/api/post/edits/{eid}').json()['captions']) == 'Xin chào Xin chào'
    assert len(rec['calls']) == 1  # tin chat chờ đúng job đang chạy, không chạy lại
    assert [e['data'].get('analysis') for e in evs if e['event'] == 'done'].count(True) == 1


def test_third_clip_only_analyses_the_new_clip(server, monkeypatch, tmp_path):  # noqa: F811
    """#140: thêm clip thứ 3 thì phân tích ngầm chỉ chạy Whisper cho clip mới, 2 clip cũ lấy từ cache (băm file)."""
    import post_analyze
    monkeypatch.setenv('POST_AUTO_ANALYZE', '1')
    seen = []

    def analyze(paths, say=lambda t: None):
        seen.append([Path(p).name for p in paths])
        return [{'words': [{'w': Path(p).stem, 't0': 0.1, 't1': 0.5}], 'segments': [], 'cuts': []} for p in paths]
    monkeypatch.setattr(post_analyze, 'analyze', analyze)
    paths = [tmp_path / f'c{i}.mp4' for i in range(3)]
    for p, color in zip(paths, ('red', 'blue', 'green')):
        clip(p, 2.0, color)

    def settle(client, eid, n):
        for _ in range(200):
            if len(seen) >= n and not [t for t in asyncio.all_tasks(client.portal.call(asyncio.get_running_loop))
                                       if 'analyze_loop' in repr(t)]:
                return
            time.sleep(0.02)
        raise AssertionError(f'phân tích chưa xong: {seen}')

    with TestClient(make_app(server)) as client:
        r = client.post('/api/post/edits', json={'clips': [{'src': str(paths[0])}, {'src': str(paths[1])}]})
        eid = r.json()['id']
        settle(client, eid, 1)
        assert seen == [['c0.mp4', 'c1.mp4']]  # tạo bản dựng có clip: tự phân tích
        assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'clip.add', 'src': str(paths[2])}]}).is_success
        settle(client, eid, 2)
        assert seen == [['c0.mp4', 'c1.mp4'], ['c2.mp4']]
        an = client.get(f'/api/post/edits/{eid}/analysis').json()
        assert [c['words'][0]['w'] for c in an['clips']] == ['c0', 'c1', 'c2']


def test_agent_knows_track_ops_ting_at_cta_quieter_music_and_broll(api, fakes, tmp_path, monkeypatch):
    """#143: "thêm tiếng ting ở chỗ CTA", "nhạc nhỏ lại", "thêm B-roll ảnh túi ở giây 3" thành ops track mới."""
    import post_agent
    client, server, eid = api
    media = tmp_path / 'media'
    media.mkdir()
    bag = media / 'tui-xach.png'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=brown:s=200x200', '-frames:v', '1',
                    str(bag)], check=True)
    monkeypatch.setattr(post_agent, 'media_block', lambda lib, limit=30: f'## Ảnh / video trong Thư viện\n- {bag}')
    assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': [
        {'op': 'text.add', 't0': 2.5, 't1': 4.0, 'text': 'Bấm giỏ hàng', 'pos': 'bottom', 'style': {'role': 'cta'}},
        {'op': 'audio.add', 'src': 'music-calm-loop', 'kind': 'music', 'volume_db': -2}]}).is_success
    fakes['replies'] = [reply('Thêm tiếng ting ở CTA. Nhạc nhỏ lại. Thêm B-roll túi.', [
        {'op': 'audio.add', 'src': 'bell-ding', 't0': 2.5},
        {'op': 'audio.update', 'index': 0, 'volume_db': -6},
        {'op': 'overlay.add', 'src': str(bag), 't0': 3.0, 't1': 4.0, 'w': 1}])]
    r = client.post(f'/api/post/edits/{eid}/chat', json={'text': 'thêm tiếng ting ở chỗ CTA, nhạc nhỏ lại, thêm B-roll '
                                                            'ảnh túi ở giây 3'})
    assert r.status_code == 200, r.text
    wait_agent(server, eid)
    prompt = fakes['agent'][0]['prompt']
    assert '"op": "audio.add"' in prompt and '"op": "overlay.add"' in prompt and '"op": "track.add"' in prompt
    assert str(bag) in prompt  # yêu cầu có ảnh: kèm danh sách ảnh trong Thư viện
    edit = client.get(f'/api/post/edits/{eid}').json()
    assert [(s['src'], s['t0'], s['volume_db']) for s in edit['sounds']] == [('music-calm-loop', 0, -6), ('bell-ding', 2.5, 0)]
    assert edit['overlays'][0]['t0'] == 3.0 and edit['overlays'][0]['track'] == 'overlay-1'
    assert post_agent.summary(post_edit_model(edit))['sounds'][1]['src'] == 'bell-ding'


def post_edit_model(data: dict):
    import post_edit
    return post_edit.Edit.model_validate(data)


def test_suppress_all_passes_keyword_args():
    """warm() gọi suppress_all(SS.select, …, groups=…): phải truyền kwargs, không nuốt TypeError."""
    import post_agent
    got = {}
    post_agent.suppress_all(lambda a, groups=None: got.update(a=a, groups=groups), 1, groups=['x'])
    assert got == {'a': 1, 'groups': ['x']}
