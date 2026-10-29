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


@pytest.mark.asyncio
async def test_import_poster_fast_then_learn_delete(sample, tmp_path, monkeypatch):
    async def run_agy(prompt, files, model, *, workspace, **_kwargs):
        assert 'pick_joins' in prompt and (workspace / 'timeline.png').is_file()
        assert not (workspace / 'video.mp4').exists()  # mặc định đọc video bằng ảnh (video-use), không gửi mp4
        measure = read_json(workspace / 'measure.json')
        assert measure['shot_count'] == 6
        first = read_json(workspace / 'evidence.json')['frames'][0]
        write_json(workspace / 'analysis-result.json', {
            'style': {k: 'x' for k in ['hook', 'pacing', 'camera', 'type', 'sound']},
            'observations': [{'time': first['time'], 'frame': first['file'], 'finding': 'Chữ vàng to ở trên'}],
            'unknowns': [], 'skill': {'name': 'Mẫu test', 'description': 'd', 'hook': 'h', 'middle': 'm', 'cta': 'c',
                                      'pick_joins': ['noi-whip'], 'pick_hook': 'chu-hook-dap'}})
        return ''
    monkeypatch.setattr(refs.AI, 'run_agy', run_agy)
    service = refs.VideoReferences(tmp_path / 'data')
    async with client(service) as browser:
        started = time.perf_counter()
        created = (await browser.post('/api/references', files={'file': ('m.mp4', sample.read_bytes(), 'video/mp4')})).json()
        assert time.perf_counter() - started < 2 and created['poster'].endswith('/poster.jpg')
        await service.tasks[created['id']]
        job = (await browser.get('/api/references/' + created['id'])).json()
        assert job['status'] == 'done', job['error']
        assert job['style_id'] == 'mau-' + created['id'] and job['timeline']
        skill = (await browser.get(f'/api/references/{created["id"]}/skill')).json()
        assert '# Phong cách: Mẫu test' in skill['markdown'] and skill['style']['picks']['joins'] == ['noi-whip']
        plan = (await browser.post(f'/api/references/styles/{job["style_id"]}/plan',
                                   json={'clips': [[0, 8], [0.5, 9]]})).json()
        assert plan['ops'][0]['op'] == 'clip.trim' and plan['ms'] < 500
        assert (await browser.delete('/api/references/' + created['id'])).status_code == 200
        assert (await browser.get('/api/references/' + created['id'])).status_code == 404
    assert not (service.root / created['id']).exists() and style_skill.load(job['style_id']) is None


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
