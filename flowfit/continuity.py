"""Reference identities and the scene edges actually consumed by generation."""
import hashlib
import json
import shutil
from pathlib import Path

from post_plan import digest, read_json, write_json

BUSY = {'rendering', 'keyframe', 'qc_image', 'qc_video', 'replanning'}


def graph(scenes):
    nodes = []
    for i, scene in enumerate(scenes):
        nodes.append({'id': f'scene-{i}', 'depends_on': [f'scene-{i-1}'] if i and
                      scene['transition'] in ('continue', 'match_cut') else []})
    return nodes


def affected(nodes, changed):
    by_id = {n['id']: n['depends_on'] for n in nodes}
    if len(by_id) != len(nodes) or changed not in by_id:
        raise ValueError('Scene graph has duplicate or unknown IDs')
    visited, visiting = set(), set()

    def visit(key):
        if key not in by_id or key in visiting:
            raise ValueError('Scene graph has unknown dependency or cycle')
        if key in visited:
            return
        visiting.add(key)
        for dependency in by_id[key]:
            visit(dependency)
        visiting.remove(key)
        visited.add(key)

    for key in by_id:
        visit(key)
    result = {changed}
    for _ in nodes:
        result.update(key for key, deps in by_id.items() if result.intersection(deps))
    return result


def dependents(video, idx):
    ids = affected(graph(video['scenes']), f'scene-{idx}')
    return [s for i, s in enumerate(video['scenes']) if i != idx and f'scene-{i}' in ids]


def assert_idle(video, idx, rechain):
    scenes = [video['scenes'][idx], *(dependents(video, idx) if rechain else [])]
    if video.get('status') == 'assembling' or any(s['status'] in BUSY for s in scenes):
        from fastapi import HTTPException
        raise HTTPException(409, 'Cảnh hoặc cảnh phụ thuộc đang chạy, đợi xong rồi sửa')


def invalidate(video, idx, rechain):
    video.update(final_stale=bool(video.get('final')), status='producing')
    targets = dependents(video, idx) if rechain else []
    video['continuity_warning'] = '' if rechain else 'Các cảnh phụ thuộc được giữ theo yêu cầu; cần kiểm tra điểm nối.'
    for scene in targets:
        scene.update(status='pending', vid_attempts=0, qc_video=None, start_media_id=None,
                     chain_src=None, end_media_id=None)
        if scene['transition'] == 'match_cut':
            scene.update(img_attempts=0, candidates=[], qc_image=None, approved=True)
    video['invalidated_scenes'] = [s['idx'] for s in targets]


def profile(batch, video, references):
    """references: (role, source Path); descriptions are observations, never product facts."""
    entities = []
    bible = video.get('storyboard') or {}
    for role in ('character', 'product', 'setting'):
        refs = [{'sha256': digest(path), 'source': str(path)} for kind, path in references if kind == role]
        description = bible.get({'character': 'kol_bible', 'product': 'product_bible', 'setting': 'setting'}[role]) or ''
        identity = json.dumps([role, [r['sha256'] for r in refs] or description], ensure_ascii=False)
        entities.append({'id': role + '-' + hashlib.sha256(identity.encode()).hexdigest()[:16],
                         'role': role, 'references': refs, 'visual_description': description})
    return {'version': 1, 'brief': batch.get('prompt', ''), 'entities': entities,
            'facts_policy': 'Descriptions are visual observations; do not invent price, material claims or benefits.',
            'scenes': [{**node, 'entities': [e['id'] for e in entities],
                        'dialogue': s.get('dialogue', ''), 'purpose': s.get('purpose', '')}
                       for node, s in zip(graph(video['scenes']), video['scenes'])]}


def snapshot(folder, context=None, parent=None):
    if context is None and parent and (parent / 'continuity.json').is_file():
        context = read_json(parent / 'continuity.json')
    if context is None:
        return
    context = json.loads(json.dumps(context))
    refs = folder / 'references'
    refs.mkdir(exist_ok=True)
    roles = [entity['role'] for entity in context['entities']]
    if len(set(roles)) != len(roles) or not set(roles).issubset({'character', 'product', 'setting'}):
        raise ValueError('Vai trò tham chiếu không hợp lệ')
    for entity in context['entities']:
        for i, ref in enumerate(entity['references']):
            source = Path(ref.get('source', '')) if 'source' in ref else parent / ref['file']
            if 'source' not in ref and not source.resolve().is_relative_to(parent.resolve()):
                raise ValueError('Ảnh tham chiếu nằm ngoài phiên bản trước')
            if not source.is_file() or source.is_symlink() or digest(source) != ref['sha256']:
                raise ValueError('Ảnh tham chiếu đã thay đổi trước bàn giao')
            name = f'{entity["role"]}-{i}{source.suffix.lower()}'
            shutil.copyfile(source, refs / name)
            if digest(refs / name) != ref['sha256']:
                raise ValueError('Ảnh tham chiếu thay đổi trong lúc sao chép')
            ref.clear()
            ref.update(file=f'references/{name}', sha256=digest(refs / name))
    write_json(folder / 'continuity.json', context)


def ensure(folder):
    if (folder / 'continuity.json').exists():
        return
    assets = read_json(folder / 'assets.json')['assets']
    write_json(folder / 'continuity.json', {'version': 1, 'entities': [], 'scenes': [],
               'footage': [{'id': a['id'], 'sha256': a['sha256']} for a in assets if a['kind'] == 'video'],
               'limits': ['Chỉ có footage; chưa có ảnh tham chiếu nhân vật/sản phẩm riêng.']})
