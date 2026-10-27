"""flow_import (#9): chỉ nhập clip MP4 từ máy — không mở Flow tool, không đọc Chrome profile."""
import asyncio
import importlib.util
import json
import os
import subprocess
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


def clip(path: Path, audio: bool):
    args = ['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=180x320:d=1']
    if audio:
        args += ['-f', 'lavfi', '-i', 'sine=d=1', '-shortest']
    subprocess.run(args + ['-pix_fmt', 'yuv420p', str(path)], check=True)


@pytest.fixture
def runtime(tmp_path, monkeypatch):
    downloads = tmp_path / 'Downloads'
    downloads.mkdir()
    monkeypatch.setenv('FLOWFIT_DOWNLOADS', str(downloads))
    spec = importlib.util.spec_from_file_location('studio_flow_import', Path(__file__).resolve().parents[1] / 'flow_import.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.DEFAULT_SETTINGS['voice'] = ''  # real voice cloning is covered by test_revoice_*
    out = tmp_path / 'out'
    db, assembled = {'batches': []}, []
    ids = iter(f'{i:012x}' for i in range(100))

    async def assemble(batch, video):
        assembled.append(batch['id'])
        video['status'] = 'done'

    app = FastAPI()
    app.include_router(module.create_router(db, lambda: None, out, lambda p: '/files/' + p.relative_to(tmp_path).as_posix(),
                                            lambda: next(ids), lambda: 1.0, lambda v, m: v['log'].append(m), assemble))
    return TestClient(app), module, downloads, db, assembled, tmp_path


def test_package_from_tool_downloads_is_imported_in_scene_order(runtime):
    client, module, downloads, db, assembled, root = runtime
    clip(downloads / 'vay_xam_canh2.mp4', audio=False)
    clip(downloads / 'vay_xam_canh1.mp4', audio=True)
    (downloads / 'vay_xam_kichban.json').write_text(json.dumps({'title': 'Váy xám', 'scenes': [{'dialogue': 'Một'}, {'dialogue': 'Hai'}]}))
    pkg = client.get('/api/flow-import/packages').json()[0]
    assert pkg['slug'] == 'vay_xam' and pkg['title'] == 'Váy xám' and pkg['ready'] and not pkg['imported']
    batch = client.post('/api/flow-import/packages/vay_xam', json={'brief': 'chữ ngắn'}).json()
    scenes = batch['videos'][0]['scenes']
    assert [s['dialogue'] for s in scenes] == ['Một', 'Hai'] and scenes[1]['chain_src'] == scenes[0]['video']
    assert assembled == [batch['id']] and batch['user_brief'] == 'chữ ngắn'
    assert 'Video: Váy xám' in batch['prompt'] and 'Cảnh 2 (): thoại «Hai»' in batch['prompt']
    assert 'chữ ngắn' in batch['prompt'] and 'GÓI KOC MẶC ĐỊNH' not in batch['prompt']
    second = root / scenes[1]['video'].removeprefix('/files/')
    assert module.has_audio(second), 'clip without audio gets a silent track for assembly'
    assert client.get('/api/flow-import/packages').json()[0]['imported']


def test_incomplete_package_is_refused(runtime):
    client, module, downloads, db, assembled, root = runtime
    clip(downloads / 'ao_canh1.mp4', audio=True)
    (downloads / 'ao_kichban.json').write_text(json.dumps({'scenes': [{}, {}, {}]}))
    pkg = client.get('/api/flow-import/packages').json()[0]
    assert not pkg['ready'] and [s['file'] for s in pkg['scenes']] == ['ao_canh1.mp4', None, None]
    response = client.post('/api/flow-import/packages/ao', json={})
    assert response.status_code == 409 and '2, 3' in response.json()['detail'] and not db['batches']


def test_no_flow_tool_or_chrome_profile(runtime):
    client, module, *_ = runtime
    assert not hasattr(module, 'chrome_profiles') and not hasattr(module, 'CHROME_STATE')
    assert client.post('/api/flow-import/open').status_code in (404, 405)
    cfg = client.get('/api/flow-import/config').json()
    assert 'profiles' not in cfg and 'url' not in cfg['settings'] and cfg['settings']['auto_import'] is False
    saved = client.put('/api/flow-import/config', json={'auto_import': True, 'voice': ''}).json()
    assert saved == {'auto_import': True, 'voice': ''}


def test_watcher_imports_new_complete_package_once(runtime):
    client, module, downloads, db, assembled, root = runtime
    clock = {'t': 1000.0}
    ids = iter(f'{i:012x}' for i in range(200, 300))

    async def assemble(batch, video):
        assembled.append(batch['id'])

    router = module.create_router(db, lambda: None, root / 'out2', lambda p: '/files/' + p.relative_to(root).as_posix(),
                                  lambda: next(ids), lambda: clock['t'], lambda v, m: v['log'].append(m), assemble)
    watch = lambda: asyncio.run(router.watch_once())
    assert watch() == [], 'auto import is opt-in'
    db['clip_import'] = {'auto_import': True}
    assert watch() == [] and db['clip_import']['auto_since'] == 1000.0
    clip(downloads / 'moi_canh1.mp4', audio=True)
    os.utime(downloads / 'moi_canh1.mp4', (1001, 1001))
    clock['t'] = 1100.0
    assert watch() == [], 'no script yet: the tool may still be downloading'
    (downloads / 'moi_kichban.json').write_text(json.dumps({'title': 'Mới', 'scenes': [{'dialogue': 'A'}]}))
    os.utime(downloads / 'moi_kichban.json', (1098, 1098))
    assert watch() == [], 'files must settle before import'
    clock['t'] = 1110.0
    first = watch()
    assert [b['name'] for b in first] == ['Mới']
    assert watch() == [], 'imported only once'
    db['clip_import']['auto_import'] = False
    clip(downloads / 'khac_canh1.mp4', audio=True)
    (downloads / 'khac_kichban.json').write_text('{}')
    os.utime(downloads / 'khac_canh1.mp4', (1101, 1101))
    os.utime(downloads / 'khac_kichban.json', (1101, 1101))
    assert watch() == []


def test_revoice_failure_keeps_original_audio(runtime, monkeypatch):
    client, module, downloads, db, assembled, root = runtime
    import sys, types
    fake = types.ModuleType('voice_unify')
    fake.unify = lambda *a, **k: (_ for _ in ()).throw(RuntimeError('cuda oom'))
    monkeypatch.setitem(sys.modules, 'voice_unify', fake)
    paths = [root / 'a.mp4']
    kept, note = module.revoice(paths, ['A'], root, 'Chị gái')
    assert kept == paths and 'giữ giọng gốc' in note and 'cuda oom' in note
    fake.unify = lambda paths, texts, folder, voice: [folder / 'a_voice.mp4']
    swapped, note = module.revoice(paths, ['A'], root, 'Chị gái')
    assert swapped == [root / 'voice' / 'a_voice.mp4'] and 'Chị gái' in note
    assert module.revoice(paths, ['A'], root, '') == (paths, '')


def test_empty_brief_uses_default_koc_package(runtime):
    client, module, *_ = runtime
    script = {'title': 'Đầm len', 'productBible': 'grey ribbed knit halter dress',
              'scenes': [{'purpose': 'Hook', 'dialogue': 'Mẫu đầm này ôm dáng'}]}
    brief = module.build_brief(script, '', audio_locked=True)
    assert 'GÓI KOC MẶC ĐỊNH' in brief and 'HOOK' in brief and 'CTA' in brief
    assert 'Sản phẩm: grey ribbed knit halter dress' in brief and 'Cảnh 1 (Hook)' in brief
    assert 'ÂM THANH ĐÃ XONG' in brief
    assert 'ÂM THANH ĐÃ XONG' not in module.build_brief(script, 'chỉ phụ đề', audio_locked=False)


def test_upload_mp4_from_machine_makes_one_assembled_batch(runtime):
    client, module, downloads, db, assembled, root = runtime
    clip(root / 'b.mp4', audio=True)
    clip(root / 'a.mp4', audio=False)
    files = [('clips', (n, (root / n).read_bytes(), 'video/mp4')) for n in ('b.mp4', 'a.mp4')]
    batch = client.post('/api/flow-import/upload', files=files, data={'title': 'Áo'}).json()
    assert batch['name'] == 'Áo' and len(batch['videos'][0]['scenes']) == 2 and assembled == [batch['id']]
    assert client.post('/api/flow-import/upload', files=[('clips', ('x.txt', b'x', 'text/plain'))]).status_code == 400
