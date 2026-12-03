import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import subprocess
import sys
import time

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from publishing import AccountIn, Publishing, PublishIn, digest, process_start, group_alive, valid_receipt
from publish_store import Store


@pytest.fixture
def service(tmp_path):
    data = tmp_path / 'data'
    source = data / 'out' / 'test.mp4'
    source.parent.mkdir(parents=True)
    source.write_bytes(b'approved-video-fixture')
    def approval(url):
        if url != '/files/out/test.mp4': raise HTTPException(400, 'Invalid source')
        return {'path': source, 'video_sha256': digest(source), 'qa_sha256': 'a' * 64}
    service = Publishing(data, approval, enabled=True)
    account = service.store.add_account('tiktok', 'Review', 'flowfit.test')
    service.store.account_status(account['id'], 'ready')
    service.test_account = account['id']
    return service


def body(service, **kwargs):
    return PublishIn(request_id='request_0001', source='/files/out/test.mp4',
                     account_id=service.test_account, caption='Váy cổ yếm — "đẹp"\n#review', confirmed=True, **kwargs)


def published(service, job):
    account = service.store.account(service.test_account)
    return {'status': 'published', 'post_id': '1234567890123456789',
            'post_url': 'https://www.tiktok.com/@flowfit.test/video/1234567890123456789',
            'account_id': account['id'], 'username': account['username'],
            'video_sha256': job['payload']['video_sha256'], 'evidence': 'publish-response'}


async def run_due(service):
    await service.tick()
    await asyncio.gather(*list(service.tasks.values()))


def test_router_validates_explicit_intent_timezone_and_private_paths(service):
    app = FastAPI(); app.include_router(service.router)
    with TestClient(app) as client:
        request = body(service).model_dump(mode='json')
        assert client.post('/api/publishing/jobs', json={**request, 'confirmed': False}).status_code == 422
        assert client.post('/api/publishing/jobs', json={**request, 'scheduled_at': '2026-10-23T12:00:00'}).status_code == 422
        assert client.post('/api/publishing/jobs', json={**request, 'timezone': 'Mars/Test'}).status_code == 422
        assert client.post('/api/publishing/jobs', json={**request, 'source': '/etc/passwd'}).status_code == 400
        result = client.post('/api/publishing/jobs', json=request)
        assert result.status_code == 200
        assert 'profile' not in result.text and str(service.root) not in result.text
        assert not service.root.is_relative_to(service.data)
        assert client.get('/api/publishing/accounts').json()['platforms'] == ['tiktok', 'instagram', 'youtube']
        assert client.post('/api/publishing/accounts', json={'label':'Other', 'platform':'threads', 'username':'abc'}).status_code == 422


def test_request_id_and_content_are_immutable(service):
    async def check():
        first = await service.create(body(service))
        assert await service.create(body(service)) == first
        changed = body(service).model_copy(update={'caption': 'Nội dung mới'})
        with pytest.raises(HTTPException) as error: await service.create(changed)
        assert error.value.status_code == 409
        duplicate = body(service).model_copy(update={'request_id': 'request_0002'})
        with pytest.raises(HTTPException) as error: await service.create(duplicate)
        assert error.value.status_code == 409
        assert len(service.store.jobs()) == 1
    asyncio.run(check())


def test_atomic_claim_and_account_mutex_survive_second_store(service):
    job = asyncio.run(service.create(body(service)))
    second = Store(service.root)
    with ThreadPoolExecutor(max_workers=2) as pool:
        claims = list(pool.map(lambda s: s.claim(job_id=job['id']), [service.store, second]))
    assert len([claim for claim in claims if claim]) == 1
    assert second.claim(account_id=service.test_account) is None
    token = next(c for c in claims if c)
    service.store.release(token)
    assert not service.store.transition(job['id'], token, 'published', receipt={'bad': True})


@pytest.mark.parametrize('artifact', ['video.mp4', 'approval.json'])
def test_tampered_queue_never_launches_browser(service, artifact, monkeypatch):
    async def forbidden(*_args): pytest.fail('must not launch worker')
    monkeypatch.setattr(service, 'run_worker', forbidden)
    async def check():
        job = await service.create(body(service))
        (service.root / 'jobs' / job['id'] / artifact).write_bytes(b'changed')
        await run_due(service)
        assert service.store.get(job['id'])['state'] == 'failed'
    asyncio.run(check())


def test_frozen_video_is_not_replaced_by_new_edit(service, monkeypatch):
    calls = []
    async def upload(_account, _token, _action, job):
        calls.append(job['id']); return published(service, job)
    monkeypatch.setattr(service, 'run_worker', upload)
    async def check():
        job = await service.create(body(service))
        (service.data / 'out/test.mp4').write_bytes(b'new-unapproved-edit')
        await run_due(service)
        result = service.store.get(job['id'])
        assert result['state'] == 'published' and len(calls) == 1
        assert digest(service.root / 'jobs' / job['id'] / 'video.mp4') == result['payload']['video_sha256']
    asyncio.run(check())


def test_archive_failure_never_uploads_again(service, monkeypatch):
    calls = []
    async def upload(_account, _token, _action, job):
        calls.append(job['id']); return published(service, job)
    monkeypatch.setattr(service, 'run_worker', upload)
    monkeypatch.setattr(service, 'archive', lambda _id: (_ for _ in ()).throw(PermissionError('archive')))
    async def check():
        job = await service.create(body(service))
        await run_due(service)
        for _ in range(3): await service.tick()
        stored = service.store.get(job['id'])
        assert stored['state'] == 'published' and stored['archive_pending'] and len(calls) == 1
        assert stored['receipt']['post_id']
    asyncio.run(check())


def test_late_schedule_does_not_burst_after_restart(service):
    async def check():
        body_ = body(service, scheduled_at=datetime.now(timezone.utc) + timedelta(hours=1))
        job = await service.create(body_)
        with service.store.connect() as db: db.execute('UPDATE jobs SET scheduled=?', (time.time() - 100,))
        await service.recover()
        await service.tick()
        assert service.store.get(job['id'])['state'] == 'failed' and not service.tasks
    asyncio.run(check())


def test_unverified_receipt_cannot_publish_or_automatically_retry(service, monkeypatch):
    calls = []
    async def upload(_account, token, _action, job):
        calls.append(job['id'])
        service.store.transition(job['id'], token, 'submitting')
        return {'status':'published', 'ok': True, 'http_status': 200, 'post_url':'https://www.tiktok.com/tiktokstudio/content'}
    monkeypatch.setattr(service, 'run_worker', upload)
    async def check():
        job = await service.create(body(service))
        await run_due(service)
        await service.tick()
        assert service.store.get(job['id'])['state'] == 'unknown' and len(calls) == 1
    asyncio.run(check())


def test_only_proven_pre_submit_network_failures_retry_at_most_twice(service, monkeypatch):
    calls = []
    async def upload(_account, _token, _action, job):
        calls.append(job['id']); return {'status':'failed', 'pre_submit':True, 'retryable':True}
    monkeypatch.setattr(service, 'run_worker', upload)
    async def check():
        job = await service.create(body(service))
        for _ in range(5): await run_due(service)
        assert service.store.get(job['id'])['state'] == 'failed' and len(calls) == 3
    asyncio.run(check())


@pytest.mark.parametrize('phase,expected', [('before', 'cancelled'), ('after', 'unknown')])
def test_cancel_drains_native_worker_before_releasing_profile(service, tmp_path, phase, expected):
    script = tmp_path / 'wait.cjs'
    script.write_text('''const rl=require('readline').createInterface({input:process.stdin});
rl.once('line',line=>{ const p=JSON.parse(line);
if(process.env.TEST_PHASE==='after') console.log(JSON.stringify({phase:'submitting'}));
setInterval(()=>{},100); });'''.replace("process.env.TEST_PHASE==='after'", str(phase == 'after').lower()))
    service.worker = script
    async def check():
        job = await service.create(body(service))
        await service.tick()
        for _ in range(100):
            if service.processes and (phase == 'before' or service.store.get(job['id'])['state'] == 'submitting'): break
            await asyncio.sleep(.01)
        assert service.processes
        process = next(iter(service.processes.values()))
        await service.cancel(job['id'])
        assert process.returncode is not None
        assert not service.store.claims() and not service.processes
        assert service.store.get(job['id'])['state'] == expected
    asyncio.run(check())


def test_restart_keeps_interrupted_submission_unknown_and_fences_stale_receipt(service):
    async def check():
        job = await service.create(body(service))
        token = service.store.claim(job_id=job['id'])
        service.store.transition(job['id'], token, 'submitting')
        with service.store.connect() as db: db.execute('UPDATE claims SET owner_pid=99999999')
        await service.recover()
        assert service.store.get(job['id'])['state'] == 'unknown'
        assert not service.store.transition(job['id'], token, 'published', receipt=published(service, service.store.get(job['id'])))
        await service.tick()
        assert not service.tasks
    asyncio.run(check())


def test_second_live_app_startup_does_not_take_over_an_owned_profile(service):
    async def check():
        job = await service.create(body(service))
        token = service.store.claim(job_id=job['id'])
        other = Publishing(service.data, service.source_receipt, enabled=True)
        await other.recover()
        assert service.store.get(job['id'])['state'] == 'uploading'
        assert service.store.claims()[0]['token'] == token
    asyncio.run(check())


def test_full_json_worker_protocol_freezes_caption_and_ack_before_submit(service, tmp_path, monkeypatch):
    monkeypatch.setenv('VERY_SECRET_TEST_KEY', 'never-pass-this')
    script = tmp_path / 'success.cjs'
    script.write_text('''const rl=require('readline').createInterface({input:process.stdin});
let p; rl.on('line',line=>{if(!p){p=JSON.parse(line); console.log(JSON.stringify({phase:'submitting'}));}
else {if(JSON.parse(line).ack!=='submitting'||process.env.VERY_SECRET_TEST_KEY||!p.caption.includes('đẹp')) process.exit(4);
console.log(JSON.stringify({status:'published',account_id:p.account_id,username:p.username,video_sha256:p.video_sha256,
post_id:'1234567890123456789',post_url:'https://www.tiktok.com/@flowfit.test/video/1234567890123456789',evidence:'publish-response'}));
process.exit(0);}});''')
    service.worker = script
    async def check():
        job = await service.create(body(service))
        await run_due(service)
        assert service.store.get(job['id'])['state'] == 'published'
        assert not service.store.claims()
    asyncio.run(check())


def test_crashed_node_does_not_leave_browser_descendants_using_profile(service, tmp_path):
    script = tmp_path / 'crash.cjs'
    evidence = tmp_path / 'child.json'
    script.write_text('''const rl=require('readline').createInterface({input:process.stdin});
let p; rl.on('line',line=>{if(!p){p=JSON.parse(line); console.log(JSON.stringify({phase:'submitting'}));}
else {const child=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
require('fs').writeFileSync(EVIDENCE,JSON.stringify({group:process.pid,child:child.pid})); process.exit(3);}});'''.replace('EVIDENCE', json.dumps(str(evidence))))
    service.worker = script
    async def check():
        job = await service.create(body(service))
        await run_due(service)
        child = json.loads(evidence.read_text())
        assert not group_alive(child['group'])
        assert service.store.get(job['id'])['state'] == 'unknown' and not service.store.claims()
    asyncio.run(check())


def test_wrong_account_or_wrong_video_cannot_supply_receipt(service):
    job = asyncio.run(service.create(body(service)))
    stored = service.store.get(job['id']); account = service.store.account(service.test_account)
    receipt = published(service, stored)
    assert valid_receipt(receipt, account, stored)
    for key, value in [('username','another'), ('account_id','f'*12), ('video_sha256','b'*64),
                       ('post_url','https://evil.test/video/1234567890123456789'), ('evidence','http-200')]:
        assert not valid_receipt({**receipt, key:value}, account, stored)


def test_node_confirmation_requires_exact_create_response_identity_caption_and_post_id():
    worker = Path(__file__).resolve().parents[1] / 'publishing-worker.cjs'
    source = '''const assert=require('assert/strict');
const {candidateFromResponse:c,accountIdentity:i}=require(process.argv[1]);
const input={username:'flowfit.test',caption:'Review',created:1000};
const body={status_code:0,aweme:{aweme_id:'1234567890123456789',desc:'Review',create_time:1001,author:{unique_id:'flowfit.test'}}};
assert.equal(c('https://www.tiktok.com/upload','POST',200,body,input),null);
assert.equal(c('https://www.tiktok.com/tiktokstudio/content','GET',200,body,input),null);
assert.equal(c('https://www.tiktok.com/api/v1/item/create/','POST',200,{status_code:0},input),null);
assert.equal(c('https://www.tiktok.com/api/v1/item/create/','POST',200,body,input).verified,true);
body.aweme.author.unique_id='wrong';
assert.equal(c('https://www.tiktok.com/api/v1/item/create/','POST',200,body,input).verified,false);
assert.equal(i({message:'success',data:{user_id:'123',username:'flowfit.test'}}).username,'flowfit.test');
assert.equal(i({status_code:0,data:{nickname:'A stranger'}}),null);
console.log('confirmed');'''
    result = subprocess.run(['node', '-e', source, str(worker)], capture_output=True, text=True, check=True)
    assert result.stdout.strip() == 'confirmed'
