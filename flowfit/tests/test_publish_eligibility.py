"""#158: "bản đã duyệt" = bản Xuất MP4 của Hậu kỳ. Biên nhận ghi lúc xuất, Đăng bài chỉ nhận video khớp biên nhận."""
import asyncio
from datetime import datetime, timedelta, timezone
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import export_receipt
from post_plan import digest
from publishing import Publishing

YT = 'UC' + 'a' * 22


def clip(path: Path, seconds=2.0):
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'testsrc=s=180x320:r=24:d={seconds}',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(path)], check=True)


def exported(data: Path, draft=False):
    folder = data / 'post' / 'e1' / 'render-j1'
    folder.mkdir(parents=True)
    (data / 'post' / 'e1' / 'edit.json').write_text(json.dumps({'id': 'e1', 'meta': {'title': 'Váy hoa'}}))
    video = folder / 'hau_ky.mp4'
    clip(video)
    export_receipt.record({'id': 'j1', 'edit': 'e1', 'draft': draft}, video)
    return video, '/files/post/e1/render-j1/hau_ky.mp4'


def test_export_writes_receipt_and_cover_but_draft_does_not(tmp_path):
    video, _ = exported(tmp_path / 'data')
    receipt = json.loads((video.parent / 'receipt.json').read_text())
    assert receipt['sha256'] == digest(video) and receipt['edit'] == 'e1' and receipt['job'] == 'j1'
    assert receipt['exported_at'] > 0 and receipt['file'] == 'hau_ky.mp4'
    assert (video.parent / 'cover.jpg').stat().st_size > 1000
    draft, _ = exported(tmp_path / 'draft', draft=True)
    assert not (draft.parent / 'receipt.json').exists()


def test_source_accepts_only_the_exported_bytes(tmp_path):
    data = tmp_path / 'data'
    video, url = exported(data)
    got = export_receipt.source(data, '/flowfit' + url)
    assert got['video_sha256'] == digest(video) and got['qa_sha256'] == digest(video.parent / 'receipt.json')
    assert got['cover'] == video.parent / 'cover.jpg'
    video.write_bytes(video.read_bytes() + b'x')
    with pytest.raises(HTTPException, match='đã đổi sau khi Xuất') as err:
        export_receipt.source(data, url)
    assert err.value.status_code == 409


@pytest.mark.parametrize('bad', ['/v1/media/hau-ky.mp4', '/files/out/x.mp4', '/files/post/e1/render-j1/../../e1/edit.json',
                                 '/files/post/e1/render-j1/khac.mp4', '/etc/passwd'])
def test_unexported_or_foreign_files_get_clear_vietnamese_409(tmp_path, bad):
    data = tmp_path / 'data'
    video, _ = exported(data)
    (video.parent / 'khac.mp4').write_bytes(video.read_bytes())
    with pytest.raises(HTTPException, match='chưa được Xuất MP4 từ Hậu kỳ') as err:
        export_receipt.source(data, bad)
    assert err.value.status_code == 409


def test_symlinked_export_is_refused(tmp_path):
    data = tmp_path / 'data'
    video, url = exported(data)
    outside = tmp_path / 'ngoai.mp4'
    outside.write_bytes(video.read_bytes())
    video.unlink(); video.symlink_to(outside)
    with pytest.raises(HTTPException):
        export_receipt.source(data, url)


@pytest.fixture
def svc(tmp_path):
    data = tmp_path / 'data'
    video, url = exported(data)
    service = Publishing(data, lambda s: export_receipt.source(data, s), exports=lambda: export_receipt.exports(data))
    account = service.store.add_account('youtube', 'Kênh', YT)
    service.store.account_status(account['id'], 'ready')
    app = FastAPI(); app.include_router(service.router)
    return service, TestClient(app), url, account['id'], video


def job_body(url, account, **kw):
    return {'request_id': 'req_00001', 'source': url, 'account_id': account, 'caption': 'Váy hoa #ootd',
            'confirmed': True, 'made_for_kids': False,
            'scheduled_at': (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(), **kw}


def test_publishing_is_off_by_default_and_switch_persists(svc):
    service, client, url, account, _ = svc
    assert client.get('/api/publishing/accounts').json()['enabled'] is False
    r = client.post('/api/publishing/jobs', json=job_body(url, account))
    assert r.status_code == 503 and 'Chưa bật đăng bài' in r.json()['detail']
    assert client.post('/api/publishing/settings', json={'enabled': True}).json() == {'enabled': True}
    assert Publishing(service.data, service.source_receipt).enabled is True
    client.post('/api/publishing/settings', json={'enabled': False})
    assert Publishing(service.data, service.source_receipt).enabled is False


def test_job_from_export_returns_200_with_cover_and_unexported_gets_409(svc):
    service, client, url, account, video = svc
    client.post('/api/publishing/settings', json={'enabled': True})
    exports = client.get('/api/publishing/exports').json()['exports']
    assert [e['source'] for e in exports] == [url]
    assert exports[0]['title'] == 'Váy hoa' and exports[0]['cover'] == '/files/post/e1/render-j1/cover.jpg'
    r = client.post('/api/publishing/jobs', json=job_body(url, account))
    assert r.status_code == 200, r.text
    job = r.json()
    assert job['status'] == 'scheduled' and job['cover'] == f"/api/publishing/jobs/{job['id']}/cover"
    cover = client.get(job['cover'])
    assert cover.status_code == 200 and cover.headers['content-type'] == 'image/jpeg' and len(cover.content) > 1000
    (video.parent / 'receipt.json').unlink()
    r = client.post('/api/publishing/jobs', json=job_body(url, account, request_id='req_00002', caption='khác'))
    assert r.status_code == 409 and 'chưa được Xuất MP4 từ Hậu kỳ' in r.json()['detail']


def test_connect_without_typing_id_adopts_identity_read_by_worker(svc, monkeypatch):
    service, client, *_ = svc
    service.enabled = True
    seen = []
    async def worker(account, token, action, job=None):
        seen.append(account['username'])
        return {'status': 'ready', 'username': 'UC' + 'b' * 22}
    monkeypatch.setattr(service, 'run_worker', worker)
    created = client.post('/api/publishing/accounts', json={'platform': 'youtube', 'label': 'Kênh 2'})
    assert created.status_code == 200 and created.json()['username'] == ''
    async def connect():
        await service.login(created.json()['id'])
        await asyncio.gather(*service.tasks.values())
    asyncio.run(connect())
    account = service.store.account(created.json()['id'])
    assert account['status'] == 'ready' and account['username'] == 'UC' + 'b' * 22 and seen[0].startswith('?')


def test_failed_job_can_be_retried_by_user(svc):
    service, client, url, account, _ = svc
    client.post('/api/publishing/settings', json={'enabled': True})
    job = client.post('/api/publishing/jobs', json=job_body(url, account)).json()
    assert client.post(f"/api/publishing/jobs/{job['id']}/retry").status_code == 409
    with service.store.connect() as db: db.execute("UPDATE jobs SET state='failed', error='x', attempt=3")
    again = client.post(f"/api/publishing/jobs/{job['id']}/retry")
    assert again.status_code == 200 and again.json()['status'] == 'scheduled' and again.json()['attempt'] == 0


def test_worker_login_without_username_reads_identity_but_publish_still_requires_match():
    """Nút Kết nối: worker tự đọc ID / username (TikTok, YouTube, Instagram); có username thì vẫn phải khớp."""
    root = Path(__file__).resolve().parents[1]
    source = '''const assert=require('assert/strict');
const [w,yt,ig]=process.argv.slice(1).map(require);
const ch='UC'+'a'.repeat(22);
const tt={request:{get:async()=>({json:async()=>({message:'success',data:{user_id:'1',username:'Shop.A'}})})}};
const ytPage={evaluate:async()=>({channelId:ch,loggedIn:true}),context:()=>({cookies:async()=>[]}),url:()=>'https://studio.youtube.com/x'};
const igPage={request:{get:async()=>({json:async()=>({status:'ok',user:{username:'shop_b',pk:7}})})},
  context:()=>({cookies:async()=>[{name:'ds_user_id',value:'7'}]})};
(async()=>{
  assert.equal((await w.verifyAccount(tt,'')).username,'shop.a');
  await assert.rejects(w.verifyAccount(tt,'other'));
  assert.equal((await yt.verify(ytPage,'')).username,ch);
  await assert.rejects(yt.verify(ytPage,'UC'+'b'.repeat(22)));
  assert.equal((await ig.verify(igPage,'')).username,'shop_b');
  await assert.rejects(ig.verify(igPage,'x'));
  console.log('ok');
})().catch(e=>{console.error(e);process.exit(1)});'''
    files = [str(root / f) for f in ('publishing-worker.cjs', 'publishing-youtube.cjs', 'publishing-instagram.cjs')]
    result = subprocess.run(['node', '-e', source, *files], capture_output=True, text=True)
    assert result.stdout.strip() == 'ok', result.stderr


def test_worker_rejects_empty_username_outside_login(tmp_path):
    worker = Path(__file__).resolve().parents[1] / 'publishing-worker.cjs'
    payload = json.dumps({'action': 'publish', 'platform': 'tiktok', 'account_id': 'a' * 12, 'username': '',
                          'profile': str(tmp_path)})
    result = subprocess.run(['node', str(worker)], input=payload + '\n', capture_output=True, text=True, timeout=30)
    assert json.loads(result.stdout.strip().splitlines()[-1])['status'] == 'failed'


def test_forget_drops_export_with_same_sha_from_list(tmp_path):
    """#203: xoá video khỏi Thư viện thì bản Xuất cùng sha256 không còn trong danh sách Đăng bài (file video giữ)."""
    data = tmp_path / 'data'
    video, _ = exported(data)
    sha = json.loads((video.parent / 'receipt.json').read_text())['sha256']
    assert len(export_receipt.exports(data)) == 1
    assert export_receipt.forget(data, 'f' * 64) == 0
    assert export_receipt.forget(data, sha) == 2  # biên nhận cạnh bản render + sổ biên nhận (#231)
    assert export_receipt.exports(data) == [] and video.is_file()


# ─── #231 Sổ biên nhận Hậu kỳ theo sha256 ─────────────────────────────────────

@pytest.fixture
def lib(tmp_path):
    """data FlowFit = app/flowfit, Thư viện = app/media (như app thật). Bản Xuất e1 + bản sao byte-giống-hệt trong
    Thư viện + 1 clip khác."""
    data, media = tmp_path / 'app' / 'flowfit', tmp_path / 'app' / 'media'
    video, _ = exported(data)
    media.mkdir(parents=True)
    (media / 'khoe-do-final.mp4').write_bytes(video.read_bytes())
    clip(media / 'clip-khac.mp4', 1.0)
    service = Publishing(data, lambda s: export_receipt.source(data, s), enabled=True, library=media)
    account = service.store.add_account('youtube', 'Kênh', YT)
    service.store.account_status(account['id'], 'ready')
    app = FastAPI(); app.include_router(service.router)
    return service, TestClient(app), data, media, video, account['id']


def test_export_writes_ledger_entry_keyed_by_sha(tmp_path):
    data = tmp_path / 'data'
    video, _ = exported(data)
    sha = digest(video)
    entry = json.loads((data / 'export-ledger' / f'{sha}.json').read_text())
    assert entry['kind'] == 'hau-ky-export' and entry['sha256'] == sha and (entry['edit'], entry['job']) == ('e1', 'j1')
    assert entry['title'] == 'Váy hoa' and entry['file'] == 'hau_ky.mp4' and entry['exported_at'] > 0
    assert entry['size'] == video.stat().st_size and export_receipt.ledger_get(data, sha) == entry
    assert (video.parent / 'receipt.json').is_file()  # biên nhận cạnh bản render vẫn ghi như cũ
    draft, _ = exported(tmp_path / 'draft', draft=True)
    assert not (tmp_path / 'draft' / 'export-ledger').exists()


def test_library_copy_of_export_is_approved_without_confirm_and_can_be_published(lib):
    service, client, data, media, video, account = lib
    sha = digest(video)
    shutil.rmtree(data / 'post')  # Khoe đồ đã dọn: chỉ còn sổ biên nhận
    videos = {v['name']: v for v in client.get('/api/publishing/library').json()['videos']}
    assert videos['khoe-do-final.mp4']['approved'] is True and videos['khoe-do-final.mp4']['title'] == 'Váy hoa'
    assert videos['clip-khac.mp4']['approved'] is False
    pick = client.post('/api/publishing/picks', json={'library': 'khoe-do-final.mp4'}).json()
    assert pick['kind'] == 'hau-ky-export' and pick['title'] == 'Váy hoa' and pick['edit'] == 'e1'
    folder = data / pick['source'].removeprefix('/files/').removesuffix('/video.mp4')
    receipt = json.loads((folder / 'receipt.json').read_text())
    assert receipt['kind'] == 'hau-ky-export' and receipt['sha256'] == sha and receipt['job'] == 'j1'
    got = export_receipt.source(data, pick['source'])
    assert got['video_sha256'] == sha and got['qa_sha256'] == digest(folder / 'receipt.json')
    body = job_body(pick['source'], account)
    r = client.post('/api/publishing/jobs', json=body)
    assert r.status_code == 200, r.text
    assert r.json()['video_sha256'] == got['video_sha256'] and r.json()['qa_sha256'] == got['qa_sha256']
    other = client.post('/api/publishing/picks', json={'library': 'clip-khac.mp4'}).json()
    assert other['kind'] == 'library'


def test_changed_bytes_are_not_approved_and_old_library_pick_is_upgraded(lib):
    service, client, data, media, video, _ = lib
    final = media / 'khoe-do-final.mp4'
    assert client.post('/api/publishing/picks', json={'library': 'clip-khac.mp4'}).json()['kind'] == 'library'
    final.write_bytes(final.read_bytes()[:-1] + b'\0')  # cùng cỡ, khác nội dung
    v = {x['name']: x for x in client.get('/api/publishing/library').json()['videos']}['khoe-do-final.mp4']
    assert v['approved'] is False
    assert client.post('/api/publishing/picks', json={'library': 'khoe-do-final.mp4'}).json()['kind'] == 'library'
    final.write_bytes(video.read_bytes())
    # chọn trước khi có sổ (kind library) → chọn lại sau khi có sổ thì nâng thành bản Xuất
    sha = digest(video)
    entry = (data / 'export-ledger' / f'{sha}.json').read_text()
    (data / 'export-ledger' / f'{sha}.json').unlink()
    (video.parent / 'receipt.json').unlink()
    assert client.post('/api/publishing/picks', json={'library': 'khoe-do-final.mp4'}).json()['kind'] == 'library'
    (data / 'export-ledger' / f'{sha}.json').write_text(entry)
    assert client.post('/api/publishing/picks', json={'library': 'khoe-do-final.mp4'}).json()['kind'] == 'hau-ky-export'


def test_pick_reuses_listed_sha_and_cached_copy_without_rehashing(lib, monkeypatch):
    """#233: chọn video Thư viện sau khi liệt kê dùng sha256 đã băm; bản sao cũ cùng cỡ + mtime khỏi băm lại; sổ biên
    nhận đọc một lần tới khi đổi; cache sha bỏ file đã xoá."""
    service, client, data, media, video, _ = lib
    assert client.get('/api/publishing/library').status_code == 200
    hashed = []
    real = export_receipt.digest
    monkeypatch.setattr(export_receipt, 'digest', lambda p: hashed.append(Path(p).name) or real(p))
    first = client.post('/api/publishing/picks', json={'library': 'khoe-do-final.mp4'}).json()
    again = client.post('/api/publishing/picks', json={'library': 'khoe-do-final.mp4'}).json()
    assert first['kind'] == again['kind'] == 'hau-ky-export' and first['sha256'] == again['sha256'] == digest(video)
    assert hashed == []
    assert export_receipt.ledger_entries(data) is export_receipt.ledger_entries(data)
    export_receipt.forget(data, digest(video))
    assert digest(video) not in export_receipt.ledger_entries(data)
    assert any(name == 'khoe-do-final.mp4' for name, _, _ in service.library_sha)
    (media / 'khoe-do-final.mp4').unlink()
    client.get('/api/publishing/library')
    assert all(name != 'khoe-do-final.mp4' for name, _, _ in service.library_sha)


def test_forget_removes_ledger_entry_and_render_receipt(lib):
    service, client, data, media, video, _ = lib
    sha = digest(video)
    r = client.post('/api/publishing/exports/forget', json={'sha256': sha})
    assert r.json() == {'forgot': 2}
    assert not (data / 'export-ledger' / f'{sha}.json').exists() and not (video.parent / 'receipt.json').exists()
    assert export_receipt.ledger_get(data, sha) is None
    v = {x['name']: x for x in client.get('/api/publishing/library').json()['videos']}['khoe-do-final.mp4']
    assert v['approved'] is False


def test_backfill_from_render_receipts_and_cli_ledger_add(tmp_path):
    data = tmp_path / 'data'
    video, _ = exported(data)
    sha = digest(video)
    shutil.rmtree(data / 'export-ledger')  # như bản Xuất trước #231
    export_receipt._backfilled.discard(str(data.resolve()))
    assert export_receipt.ledger_get(data, sha)['title'] == 'Váy hoa'  # chép lười lần đầu tra sổ
    lone = tmp_path / 'khoe-do-20261031-102223.mp4'
    clip(lone, 1.0)
    subprocess.run([sys.executable, '-m', 'export_receipt', 'ledger-add', str(lone), '--data', str(data),
                    '--edit', 'abc', '--job', 'def', '--title', 'Khoe đồ'], check=True,
                   cwd=Path(__file__).resolve().parents[1], capture_output=True)
    entry = export_receipt.ledger_get(data, digest(lone))
    assert (entry['edit'], entry['job'], entry['title'], entry['file']) == ('abc', 'def', 'Khoe đồ', lone.name)
    assert entry['size'] == lone.stat().st_size
