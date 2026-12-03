"""#159 Video mẫu → skill dựng → áp vào Hậu kỳ: đo video mẫu tự dựng (biết đáp án), skill chỉ trỏ mục thật,
áp lên bản dựng 2 clip bằng ops server nhận, route Xóa / Thử lại / plan."""
import json
import sys
import time
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import make_ref_sample  # noqa: E402
import post_edit  # noqa: E402
import post_library  # noqa: E402
import skill_router  # noqa: E402
import style_measure  # noqa: E402
import style_skill  # noqa: E402
import video_references as refs  # noqa: E402
from post_plan import read_json, write_json  # noqa: E402


@pytest.fixture(scope='module')
def sample(tmp_path_factory):
    return make_ref_sample.build(tmp_path_factory.mktemp('ref') / 'sample.mp4')


@pytest.fixture(scope='module')
def measured(sample, tmp_path_factory):
    return style_measure.measure(sample, tmp_path_factory.mktemp('job'), 0, make_ref_sample.total(), True)


@pytest.fixture(autouse=True)
def styles(tmp_path, monkeypatch):
    monkeypatch.setenv('FLOWFIT_STYLES_DIR', str(tmp_path / 'styles'))
    post_library.brief.cache_clear()
    yield tmp_path / 'styles'
    post_library.brief.cache_clear()


def test_sample_measures_known_shots_bpm_text_and_flash(measured):
    assert abs(measured['shot_count'] - len(make_ref_sample.SHOTS)) <= 1
    assert abs(measured['music']['bpm'] - make_ref_sample.BPM) <= 5
    assert measured['music']['cuts_on_beat']['ratio'] >= .8
    assert len(measured['flashes']) == 1 and abs(measured['flashes'][0]['t0'] - make_ref_sample.FLASH[0]) < .1
    assert {m['pos'] for m in measured['text']} >= {'top', 'bottom'}  # 2 kiểu chữ: hook trên, nhãn dưới
    assert measured['hook']['text'] and measured['hook']['text'][0]['pos'] == 'top'
    assert measured['color']['label'] and measured['color']['mean'].startswith('#')
    assert 'scene_detect' in measured['openmontage']['steps_completed']


def all_ids(style):
    p = style['picks']
    return [x for x in [p['caption'], p['hook'], p['label'], p['cta'], p['music'], *p['joins'], *p['fx'], *p['sfx']] if x]


def test_skill_only_references_real_library_items(measured, styles):
    draft = {'name': 'Nhanh gọn', 'description': 'x', 'hook': 'x', 'middle': 'x', 'cta': 'x',
             'pick_joins': ['noi-whip', 'noi-khong-co'], 'pick_fx': ['fx-bia'], 'pick_music': 'nhac-gia', 'pick_hook': 'chu-cta'}
    style = style_skill.build('abcdef012345', {'transcript': {'segments': []}}, measured, draft, '/p.jpg')
    lib = {it['id']: it for it in post_library.base()['items']}
    assert all(i in lib for i in all_ids(style))
    assert {'noi-khong-co', 'fx-bia', 'nhac-gia', 'chu-cta'} <= set(style['dropped'])
    assert style['picks']['joins'] == ['noi-whip']
    assert lib[style['picks']['hook']]['group'] == 'Hook'
    assert 'fx-editorial-flash-overlay' in style['picks']['fx']  # mẫu có flash
    md = style_skill.save(style).read_text()
    named = set(__import__('re').findall(r'`([a-z0-9-]+)`', md)) - {'abcdef012345'}
    assert named and named <= set(lib) | {'clip.trim', 'clip.grade', 'join.set', 'fx.add', 'audio.set'}, named - set(lib)
    assert (styles / 'mau-abcdef012345.json').is_file()


def two_clips():
    clips = [post_edit.Clip(src=f'/m/{i}.mp4', out=12.0, dur=12.0) for i in range(2)]
    return post_edit.Edit(id='abcdef0123', clips=clips, joins=[post_edit.Join()])


def test_apply_on_two_clip_edit_has_join_text_caption_fx_audio(measured):
    style = style_skill.build('abcdef012345', {'transcript': {'segments': [{'start': 0, 'end': 1, 'text': 'chào'}]}},
                              measured, {'pick_joins': ['noi-whip']}, '/p.jpg')
    style_skill.save(style)
    edit = two_clips()
    started = time.perf_counter()
    ops = post_library.expand({'item': style['id']}, edit)  # đường agent / chat
    ms = (time.perf_counter() - started) * 1000
    assert ms < 500, ms
    kinds = [o['op'] for o in ops]
    assert {'clip.trim', 'join.set', 'text.add', 'caption.from_words', 'fx.add', 'audio.set'} <= set(kinds)
    words = [post_edit.Word(w='xin', t0=0.2, t1=0.6)]
    for raw in ops:
        op = post_edit.OP.validate_python(raw)
        if isinstance(op, post_edit.CaptionFromWords):
            op = op.model_copy(update={'words': words})
        edit = post_edit.apply(edit, op)
    assert edit.joins[0].type == 'whip'
    total = sum(c.out - c.in_ for c in edit.clips)
    assert abs(total - make_ref_sample.total()) <= .6  # nhịp cắt theo độ dài video mẫu (làm tròn theo phách)
    assert edit.texts[0].style['role'] == 'hook' and edit.texts[0].t0 == 0
    assert any(t.style.get('role') == 'cta' for t in edit.texts)
    assert edit.fx and edit.fx[0].block == 'editorial-flash-overlay'
    flash_rel = edit.fx[0].t0 / total
    assert abs(flash_rel - make_ref_sample.FLASH[0] / make_ref_sample.total()) < .05
    assert edit.audio.music == (post_library.find(style['picks']['music'])['ops'][0]['music'])
    assert edit.captions


def test_style_appears_in_library_and_chat_name_picks_it(measured):
    style = style_skill.build('abcdef012345', {'transcript': {'segments': []}}, measured, {'name': 'Nhanh gọn'}, '/p.jpg')
    style_skill.save(style)
    item = post_library.find('mau-abcdef012345')
    assert item['tab'] == 'kieu' and item['poster'] == '/p.jpg'
    assert any(it['id'] == 'mau-abcdef012345' for it in post_library.library()['items'])
    assert 'mau-abcdef012345' in post_library.brief()
    pick = skill_router.library_pick('dựng theo mẫu Nhanh gọn', two_clips())
    assert pick and pick['use'][0]['item'] == 'mau-abcdef012345'


def client(service):
    app = FastAPI()
    app.include_router(service.router)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test')


def learned_reply(prompt, frame='000'):
    return '```json\n' + json.dumps({
        'style': {k: 'x' for k in ['hook', 'pacing', 'camera', 'type', 'sound']},
        'observations': [{'frame': frame, 'finding': 'Chữ vàng to ở trên'}], 'unknowns': [],
        'skill': {'name': 'Mẫu test', 'description': 'd', 'hook': 'h', 'middle': 'm', 'cta': 'c',
                  'pick_joins': ['noi-whip'], 'pick_hook': 'chu-hook-dap', 'hook_text': 'XEM NGAY NÈ',
                  'cta_text': 'Theo dõi để xem tiếp'}}, ensure_ascii=False) + '\n```'


@pytest.mark.asyncio
async def test_import_poster_fast_then_learn_delete(sample, tmp_path, monkeypatch):
    # #173 học nhanh: 1 lượt AI, chỉ 2 ảnh (grid.jpg + timeline.png), JSON trả trong câu trả lời; OCR chạy song song
    calls = []

    async def run_agy(prompt, files, model, **_kwargs):
        calls.append((prompt, dict(files)))
        assert set(files) == {'grid.jpg', 'timeline.png'} and all(Path(f).is_file() for f in files.values())
        assert 'pick_joins' in prompt and '6 shot' in prompt and len(prompt) < 9000
        return learned_reply(prompt, '003')
    monkeypatch.setenv('FLOWFIT_AGY_SESSION', '0')
    monkeypatch.setattr(refs.AI, 'run_agy', run_agy)
    service = refs.VideoReferences(tmp_path / 'data')
    async with client(service) as browser:
        started = time.perf_counter()
        created = (await browser.post('/api/references', files={'file': ('m.mp4', sample.read_bytes(), 'video/mp4')})).json()
        assert time.perf_counter() - started < 2 and created['poster'].endswith('/poster.jpg')
        await service.tasks[created['id']]
        job = (await browser.get('/api/references/' + created['id'])).json()
        assert job['status'] == 'done', job['error']
        assert len(calls) == 1 and job['style_id'] == 'mau-' + created['id'] and job['timeline']
        # khung bằng chứng đúng mốc từng mục; observation lấy đúng giây của ô AI dẫn
        times = {f['time'] for f in job['analysis']['frames']}
        assert set(job['measure']['moments'].values()) <= times
        obs = job['analysis']['observations'][0]
        assert obs['frame'] == 'frames/003.jpg' and obs['time'] == job['analysis']['frames'][3]['time']
        assert {x['text'] for x in job['measure']['ocr']} >= {'Chất vải mát lạnh'}
        skill = (await browser.get(f'/api/references/{created["id"]}/skill')).json()
        assert '# Phong cách: Mẫu test' in skill['markdown'] and skill['style']['picks']['joins'] == ['noi-whip']
        assert 'Đo được (label): "Chất vải mát lạnh"' in skill['markdown']
        plan = (await browser.post(f'/api/references/styles/{job["style_id"]}/plan',
                                   json={'clips': [[0, 8], [0.5, 9]]})).json()
        assert plan['ops'][0]['op'] == 'clip.trim' and plan['ms'] < 500
        texts = {o['style']['role']: o['text'] for o in plan['ops'] if o['op'] == 'text.add'}
        assert texts['hook'] == 'XEM NGAY NÈ' and texts['cta'] == 'Theo dõi để xem tiếp'
        assert (await browser.delete('/api/references/' + created['id'])).status_code == 200
        assert (await browser.get('/api/references/' + created['id'])).status_code == 404
    assert not (service.root / created['id']).exists() and style_skill.load(job['style_id']) is None


@pytest.mark.asyncio
async def test_fast_learn_uses_warm_viewer_session_and_reasks_once_on_bad_json(sample, tmp_path, monkeypatch):
    asked, warmed = [], []

    async def ask_files(prompt, files, model, timeout=None, agent='viewer'):
        asked.append(prompt)
        return 'không phải JSON' if len(asked) == 1 else learned_reply(prompt)

    async def warm(models, agent='router'):
        warmed.append((tuple(models), agent))
    monkeypatch.setattr(refs.agy_session, 'enabled', lambda: True)
    monkeypatch.setattr(refs.agy_session, 'ask_files', ask_files)
    monkeypatch.setattr(refs.agy_session, 'warm', warm)
    monkeypatch.setattr(refs.AI, 'run_agy', lambda *a, **k: pytest.fail('không mở agy riêng khi có phiên'))
    service = refs.VideoReferences(tmp_path / 'data')
    async with client(service) as browser:
        created = (await browser.post('/api/references', files={'file': ('m.mp4', sample.read_bytes(), 'video/mp4')})).json()
        await service.tasks[created['id']]
    job = service.jobs[created['id']]
    assert job['status'] == 'done', job['error']
    assert warmed and warmed[0][1] == 'viewer'
    assert len(asked) == 2 and 'LẦN TRƯỚC BẠN TRẢ SAI' in asked[1]


def test_ocr_reads_vietnamese_lines_position_and_color(sample, measured):
    """#173 AC: 2 dòng chữ tiếng Việt có dấu đọc đúng ≥ 90 % ký tự, đúng trên / dưới, màu chữ gần màu thật."""
    import style_ocr
    from difflib import SequenceMatcher
    lines = style_ocr.read_video(sample, style_measure.shot_times(measured))
    def best(text):
        return max(lines, key=lambda x: SequenceMatcher(None, x['text'], text).ratio())
    def dist(a, b):
        return sum((int(a[i:i + 2], 16) - int(b[i:i + 2], 16)) ** 2 for i in (1, 3, 5)) ** .5
    for text, _t0, _t1, kind in make_ref_sample.TEXTS[:2]:
        got = best(text)
        same = 1 - levenshtein(got['text'], text) / len(text)
        assert same >= .9, (got['text'], text)
        assert got['pos'] == ('top' if kind == 'hook' else 'bottom')
        assert dist(got['color'], make_ref_sample.HOOK_COLOR if kind == 'hook' else make_ref_sample.LABEL_COLOR) < 60, got
    assert best('Chất vải mát lạnh')['box_bg'] is not None  # nhãn có hộp nền tối
    assert best('COI NÈ MỌI NGƯỜI')['stroke'] is not None  # hook có viền đen


def levenshtein(a, b):
    row = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, cb in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (ca != cb))
    return row[-1]


def test_apply_uses_real_text_and_sample_colors_not_library_defaults(measured):
    """#173 AC: áp kiểu không còn chữ mặc định thư viện; màu chữ / nền nhãn theo mẫu (so màu)."""
    measure = {**measured, 'ocr': [
        {'text': 'COI NÈ MỌI NGƯỜI', 'pos': 'top', 'size': .08, 'color': '#F7D20C', 'stroke': '#0A0100', 'box_bg': None,
         't0': .3, 't1': 2.0},
        {'text': 'Chất vải mát lạnh', 'pos': 'bottom', 'size': .05, 'color': '#FCFFFF', 'stroke': None, 'box_bg': '#100010',
         't0': 5.0, 't1': 7.5},
        {'text': 'Theo dõi nha', 'pos': 'bottom', 'size': .05, 'color': '#FFFAFF', 'stroke': None, 'box_bg': '#300030',
         't0': 9.5, 't1': 10.3}]}
    draft = {'pick_hook': 'chu-hook', 'pick_label': 'chu-chu-thich', 'pick_cta': 'chu-cta', 'cta_text': 'Lưu lại liền kẻo hết nha'}
    style = style_skill.build('abcdef012345', {'transcript': {'segments': []}}, measure, draft, '/p.jpg')
    clips = [post_edit.Clip(src=f'/m/{i}.mp4', out=12.0, dur=12.0) for i in range(3)]
    edit = post_edit.Edit(id='abcdef0123', clips=clips, joins=[post_edit.Join(), post_edit.Join()])
    ops = style_skill.plan_edit(style, edit)
    texts = {o['style']['role']: o for o in ops if o['op'] == 'text.add'}
    defaults = {o['text'] for it in post_library.base()['items'] if it['tab'] == 'chu' for o in it['ops'] if 'text' in o}
    assert {'hook', 'note', 'cta'} <= set(texts)
    assert not {t['text'] for t in texts.values()} & defaults
    assert texts['hook']['text'] == 'COI NÈ MỌI NGƯỜI' and texts['note']['text'] == 'Chất vải mát lạnh'
    assert texts['cta']['text'] == 'Lưu lại liền kẻo hết nha'  # câu AI viết thắng chữ đọc được
    assert texts['hook']['style']['color'] == '#F7D20C' and texts['hook']['style']['accent'] == '#F7D20C'
    assert texts['note']['style']['color'] == '#FCFFFF' and texts['note']['style']['bg'] == '#100010'
    assert texts['cta']['style']['bg'] == '#300030'
    for raw in ops:  # server nhận, bản xuất vẽ đúng màu
        op = post_edit.OP.validate_python(raw)
        if not isinstance(op, post_edit.CaptionFromWords):
            edit = post_edit.apply(edit, op)
    import post_hf
    markup, _ = post_hf.text_parts(edit, lambda _w: None)
    html = '\n'.join(markup)
    assert 'color: #F7D20C' in html and 'background: #100010' in html


def test_no_label_text_means_no_default_label():
    style = {'picks': {'caption': None, 'hook': 'chu-hook', 'label': 'chu-chu-thich', 'cta': 'chu-cta', 'joins': ['noi-cut'],
                       'fx': [], 'music': None, 'sfx': []},
             'rhythm': {'ref_duration': 10, 'avg_shot': 2, 'shot_count': 5, 'label_rel': [.5], 'flashes_rel': []},
             'texts': {}, 'hook_text': 'Mở hộp nè', 'cta_text': 'Mua liền tay', 'label_text': ''}
    ops = style_skill.plan(style, [(0, 6), (0, 6)])
    assert not any(o.get('text') == 'Vải cotton 100%' for o in ops)


def test_nearest_app_font():
    assert style_skill.nearest_font('Bebas Neue condensed') == 'Anton'
    assert style_skill.nearest_font('serif sang trọng') == 'Playfair Display'
    assert style_skill.nearest_font('Montserrat sans-serif đậm') == 'Be Vietnam Pro'
    assert style_skill.nearest_font('chữ tròn mập kiểu bubble') == 'Paytone One'


def test_measure_has_palette_and_exact_moments(measured):
    c = measured['color']
    assert len(c['palette']) == 5 and c['accent'].startswith('#')
    m = measured['moments']
    assert m['fx'] == pytest.approx(sum(make_ref_sample.FLASH) / 2, abs=.08)
    assert m['hook'] == pytest.approx(.3) and m['nhip'] == pytest.approx(measured['cuts'][0] + .04)


def test_openmontage_vendor_is_agpl_and_called_as_separate_tool():
    root = Path(__file__).resolve().parents[1]
    vendor = root / 'vendor' / 'OpenMontage'
    assert 'GNU AFFERO GENERAL PUBLIC LICENSE' in (vendor / 'LICENSE').read_text()
    for name in ('style_measure.py', 'style_skill.py', 'video_references.py'):
        text = (root / name).read_text()
        assert 'from tools.' not in text and 'import tools' not in text and 'from lib.' not in text
    assert json.loads((vendor / 'schemas/artifacts/video_analysis_brief.schema.json').read_text())


def test_generated_skill_passes_skill_lint_and_skill_select_picks_it(measured, styles):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
    import skill_lint
    style = style_skill.build('abcdef012345', {'transcript': {'segments': []}}, measured, {'name': 'Nhịp gõ chữ vàng'}, '/p.jpg')
    md = style_skill.save(style).read_text()
    problems = [x for x in skill_lint.lint_skill('post/styles/mau-abcdef012345', md) if x['level'] == 'error']
    assert problems == []
    assert style_skill.select('dựng theo mẫu nhịp gõ chữ vàng')['id'] == 'mau-abcdef012345'
    pick = skill_router.library_pick('dung theo mau nhip go chu vang cho video nay', two_clips())
    assert pick and pick['use'][0]['item'] == 'mau-abcdef012345' and pick['rule'] in ('aliases', 'video-mau')


def legacy_job(root, sample=None, id='0123456789ab'):
    """Bản cũ (trước #159 / #173): có analysis (khung + lời AI), không measure / style_name / poster.jpg."""
    import subprocess
    folder = root / 'references' / id
    (folder / 'frames').mkdir(parents=True)
    src = sample or root / 'tmp.mp4'
    if not sample:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=green:s=160x284:d=1', str(src)], check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(src), '-frames:v', '1', str(folder / 'frames/000.jpg')], check=True)
    if sample:
        (folder / 'source.mp4').write_bytes(sample.read_bytes())
    style = {'hook': 'Mở bằng cận cảnh, kèm nhãn tên sản phẩm \'Áo thun trơn\' ở góc trên.', 'pacing': 'đều',
             'camera': 'đứng', 'type': "Nhãn 'Áo thun trơn' trắng nền đen.", 'sound': 'lời'}
    write_json(folder / 'job.json', {
        'id': id, 'status': 'done', 'created': 1.0, 'error': '', 'start': 0, 'end': make_ref_sample.total(), 'focus': '',
        'source_url': None, 'preview': f'/files/references/{id}/source.mp4', 'model': 'cu',
        'analysis': {'frames': [{'time': 0.3, 'file': 'frames/000.jpg', 'reason': 'hook'}], 'style': style,
                     'observations': [], 'unknowns': [], 'transcript': {'segments': []}}})
    return folder


@pytest.mark.asyncio
async def test_legacy_reference_gets_poster_name_and_relearns_without_download(sample, tmp_path, monkeypatch):
    # #183 bản cũ: mở tab tạo bù poster.jpg từ source.mp4, tên lấy từ lời AI, nhãn "Bản cũ"; Học lại chạy luồng mới
    folder = legacy_job(tmp_path / 'data', sample)
    monkeypatch.setenv('FLOWFIT_AGY_SESSION', '0')

    async def run_agy(prompt, files, model, **_kwargs):
        return learned_reply(prompt)
    monkeypatch.setattr(refs.AI, 'run_agy', run_agy)
    service = refs.VideoReferences(tmp_path / 'data')
    async with client(service) as browser:
        job = (await browser.get('/api/references')).json()[0]
        assert job['poster'].endswith('/poster.jpg') and (folder / 'poster.jpg').stat().st_size > 0
        assert job['name'] == 'Áo thun trơn' and job['legacy'] is True
        got = await browser.post(f'/api/references/{job["id"]}/relearn')
        assert got.status_code == 200, got.text
        await service.tasks[job['id']]
        job = (await browser.get('/api/references/' + job['id'])).json()
        assert job['status'] == 'done', job['error']
        assert job['legacy'] is False and job['measure']['shot_count'] and job['name'] == 'Mẫu test'
        assert job['poster'] and job['timeline']
        again = await browser.post(f'/api/references/{job["id"]}/relearn')
        assert again.status_code == 409


@pytest.mark.asyncio
async def test_legacy_without_video_takes_poster_from_hook_frame(tmp_path):
    folder = legacy_job(tmp_path / 'data')
    service = refs.VideoReferences(tmp_path / 'data')
    async with client(service) as browser:
        job = (await browser.get('/api/references')).json()[0]
        assert job['poster'] and (folder / 'poster.jpg').read_bytes() == (folder / 'frames/000.jpg').read_bytes()
        assert (await browser.post(f'/api/references/{job["id"]}/relearn')).status_code == 409
