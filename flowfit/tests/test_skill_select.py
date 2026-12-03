"""#161 System 1: bộ chọn skill chung, lint chuẩn viết skill, API trang Quản lý skill, bộ đánh giá."""
import json
import shutil
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import director
import skill_router as SR
import skill_select as SS

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools import skill_eval, skill_lint  # noqa: E402

WARN_AREAS = ()  # khu chưa chuẩn hoá (chỉ cảnh báo); hiện không còn


def has_model() -> bool:
    try:
        SR.Semantic(Path('/tmp/x'))._load()
        return True
    except Exception:  # noqa: BLE001
        return False


needs_model = pytest.mark.skipif(not has_model(), reason='chưa tải model nhúng (skill_router.py download)')


def test_fold_drops_accents_case_and_punctuation():
    assert SS.fold('Đồ  BƠI!!') == SS.fold('do boi') == 'do boi'


def test_rule_tier_picks_swimwear_group_for_do_boi_without_embedding():
    out = SS.select('đồ bơi', 'dao-dien', groups=('nhom-sp',), semantic=False)
    assert out['picks'][0]['id'] == 'swimwear' and out['tier'] == 'a' and out['ms']['a'] < 20
    assert SS.select('quay set bikini den', 'dao-dien', groups=('nhom-sp',), semantic=False)['picks'][0]['id'] == 'swimwear'


def test_sensitive_handbook_loads_only_the_matched_group_and_lists_the_rest():
    text = director.sensitive_handbook('Set bikini đen ánh kim đi biển')
    assert '## swimwear' in text and '## cosmetics' not in text and '`cosmetics`' in text
    assert (ROOT / 'skills' / '_sensitive.md').read_text().strip()[:80] in text
    assert director.sensitive_groups('', group='kids') == ['kids']


def test_sensitive_handbook_without_a_match_keeps_every_group_like_before():
    text = director.sensitive_handbook('một sản phẩm gì đó')
    groups = sorted(p.stem for p in (ROOT / 'skills' / 'nhom-sp').glob('*.md'))
    assert len(groups) == 8 and all(f'## {g} ' in text for g in groups) and '---\nid:' not in text


def test_craft_front_matter_is_not_sent_in_the_director_prompt():
    hb = director.base_handbook()
    assert 'load: always' not in hb and 'triggers:' not in hb


@needs_model
def test_embedding_tier_finds_a_skill_without_trigger_words():
    out = SS.select('mấy clip màu lệch nhau quá, cho cùng tông giùm', 'hau-ky')
    assert out['tier'] == 'b' and 'post/recipes/R-color-match-clips' in [p['key'] for p in out['picks'][:3]]
    assert all({'id', 'key', 'area', 'score', 'tier', 'why'} <= set(p) for p in out['picks'])


def test_disabled_skill_is_never_picked_and_selection_is_logged():
    SS.set_off('nhom-sp/swimwear', True)
    out = SS.select('đồ bơi', 'dao-dien', groups=('nhom-sp',), semantic=False, log='dao-dien')
    assert 'nhom-sp/swimwear' not in [p['key'] for p in out['picks']]
    SS.set_off('nhom-sp/swimwear', False)
    SS.select('đồ bơi', 'dao-dien', groups=('nhom-sp',), semantic=False, log='dao-dien')
    rows = [json.loads(x) for x in SS.stats_path().read_text().splitlines()]
    assert rows[-1]['agent'] == 'dao-dien' and rows[-1]['picks'][0]['key'] == 'nhom-sp/swimwear'
    assert {'text', 'tier', 'ms', 'area'} <= set(rows[-1])
    assert SS.usage()['nhom-sp/swimwear']['count'] == 1


def test_brief_autonomous_default_topic_comes_from_the_goal():
    import brief_agent
    plan = brief_agent.resolve({'goal': 'không lộ mặt, quay gương khoe váy'}, autonomous=True)
    assert plan['brief']['skill_id'] == 'giau-mat'


# --- lint ---

def test_every_skill_passes_lint():
    errors = [i for i in skill_lint.lint_all(warn=WARN_AREAS) if i['level'] == 'error']
    assert errors == []


def test_lint_flags_missing_fields_vague_description_fake_names_and_length():
    bad = ('---\nid: R-x\nname: X\narea: hau-ky\ndescription: hay\ntriggers: a, b\ninputs: i\noutputs: o\n'
           'examples: một câu\n---\n`clip.bay` `R-khong-co` "item": "khong-co"\n' + 'dòng\n' * 210)
    msgs = ' | '.join(i['msg'] for i in skill_lint.lint_skill('post/recipes/R-x', bad))
    for part in ('mô tả mơ hồ', 'triggers cần', 'examples cần', 'clip.bay', 'R-khong-co', '"khong-co"', 'tối đa 200'):
        assert part in msgs
    assert 'thiếu trường `inputs`' in ' '.join(i['msg'] for i in skill_lint.lint_skill('a', '---\nid: a\n---\n'))
    wrong_area = skill_lint.lint_skill('post/recipes/R-hook-text', (ROOT / 'skills/post/recipes/R-hook-text.md')
                                       .read_text().replace('area: hau-ky', 'area: dao-dien'))
    assert any('không khớp thư mục' in i['msg'] for i in wrong_area)


# --- API trang Quản lý skill ---

@pytest.fixture
def client(tmp_path, monkeypatch):
    skills = tmp_path / 'skills'
    shutil.copytree(ROOT / 'skills', skills)
    monkeypatch.setattr(SS, 'SKILLS', skills)
    app = FastAPI()
    app.include_router(SS.create_router())
    return TestClient(app), skills


def test_api_lists_views_edits_toggles_and_tries(client):
    c, skills = client
    cat = c.get('/api/skills/catalog').json()
    assert set(cat['areas']) == {'dao-dien', 'hau-ky', 'tao-anh', 'video-mau'}
    swim = next(i for i in cat['items'] if i['key'] == 'nhom-sp/swimwear')
    assert swim['area'] == 'dao-dien' and swim['off'] is False and swim['lint'] == []
    text = c.get('/api/skills/file', params={'key': 'nhom-sp/swimwear'}).json()['text']
    ok = c.put('/api/skills/file', json={'key': 'nhom-sp/swimwear', 'text': text.replace('monokini', 'đồ tắm biển')})
    assert ok.status_code == 200 and 'đồ tắm biển' in (skills / 'nhom-sp/swimwear.md').read_text()
    bad = c.put('/api/skills/file', json={'key': 'nhom-sp/swimwear', 'text': text.replace('area: dao-dien\n', '')})
    assert bad.status_code == 422 and 'thiếu trường `area`' in json.dumps(bad.json(), ensure_ascii=False)
    assert 'area: dao-dien' in (skills / 'nhom-sp/swimwear.md').read_text()  # sai chuẩn thì không lưu
    assert c.post('/api/skills/toggle', json={'key': 'nhom-sp/swimwear', 'off': True}).json()['off'] is True
    tried = c.post('/api/skills/try', json={'text': 'đồ bơi', 'area': 'dao-dien'}).json()
    assert 'nhom-sp/swimwear' not in [p['key'] for p in tried['picks']]
    c.post('/api/skills/toggle', json={'key': 'nhom-sp/swimwear', 'off': False})
    tried = c.post('/api/skills/try', json={'text': 'đồ bơi', 'area': 'dao-dien'}).json()
    assert tried['picks'][0]['key'] == 'nhom-sp/swimwear' and tried['tier'] == 'a'
    assert c.get('/api/skills/file', params={'key': '../../server'}).status_code == 404


OM_SKILLS = ('R-hook-3s', 'R-structure-hook-cta', 'R-text-mobile', 'R-caption-sync', 'R-broll-plan')  # #176 OpenMontage


@pytest.mark.parametrize('key', [f'post/recipes/{k}' for k in OM_SKILLS] + ['post/_pro-pass'])
def test_openmontage_skills_only_reference_real_ops_items_and_recipes(key):
    """#176: skill viết lại từ OpenMontage chỉ gọi thao tác post_edit, mục library.json, công thức có thật; lint sạch cả cảnh báo."""
    import re
    text = (SS.SKILLS / f'{key}.md').read_text()
    names = skill_lint.known()
    assert skill_lint.lint_skill(key, text, names) == []
    ops = set(re.findall(r'"op":\s*"([a-z_]+\.[a-z_]+)"', text))
    ops |= {t for t in re.findall(r'`([a-z]+\.[a-z_]+)`', text) if t.split('.')[0] in skill_lint.OP_PREFIX}
    assert ops and ops <= names['ops'], ops - names['ops']
    recipes = set(re.findall(r'\bR-[a-z0-9]+(?:-[a-z0-9]+)*', text)) - {'R-x'}
    assert recipes <= names['recipes'], recipes - names['recipes']
    items = {t for t in re.findall(r'`([a-z0-9-]+)`', text) if t.split('-')[0] in skill_lint.ITEM_PREFIX}
    assert items <= names['items'] | names['recipes'], items - names['items']
    assert 'OpenMontage' in text  # ghi nguồn tham khảo (AGPL: viết lại, không chép)


def test_openmontage_skills_have_eval_rows():
    rows = skill_eval.rows()
    for k in OM_SKILLS:
        assert sum(f'post/recipes/{k}' in r['expect'] for r in rows) >= 2, k


# --- bộ đánh giá ---

@needs_model
def test_eval_set_meets_accuracy_and_latency_targets():
    data = skill_eval.rows()
    assert len(data) >= 60
    got = skill_eval.run(data)
    assert got['top1'] >= 0.75 and got['top3'] >= 0.90, got['miss']
    assert got['p95_ms'] < 50


def test_image_writer_loads_only_the_matching_sensitive_group():
    import image_gen
    tpl = image_gen.get_template('look')
    inputs = [{'n': 1, 'role': 'outfit', 'mode': 'product'}]
    described = {1: {'en': 'black metallic bikini set', 'details': 'side tie straps'}}
    prompt = image_gen.writer_prompt(tpl, inputs, described, '', '9:16', 1, True)
    assert '## swimwear' in prompt and '## kids' not in prompt
