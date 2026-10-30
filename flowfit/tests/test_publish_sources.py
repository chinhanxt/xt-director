"""#190: kết nối tài khoản đăng bài bằng file cookie + chọn video nhiều nguồn (Thư viện, tải từ máy).
Worker giả + cookie giả: không mở trình duyệt, không đăng thật, không dùng tài khoản thật."""
import json
import logging
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import export_receipt
from post_plan import digest
from publishing import Publishing, browser_cookies

SECRET = 'GIA-sessionid-khong-that-0123456789'
FLOWFIT = Path(__file__).resolve().parents[1]

# Worker giả (env bị lọc nên ghi cạnh chính nó): đọc lệnh từ stdin, ghi lại lệnh (bỏ giá trị cookie) để test kiểm, "đăng nhập" nếu có cookie sessionid
FAKE_WORKER = r'''
const fs = require('fs');
require('readline').createInterface({ input: process.stdin }).once('line', (line) => {
const input = JSON.parse(line);
const seen = { action: input.action, platform: input.platform, username: input.username,
  cookies: (input.cookies || []).map(({ value, ...c }) => ({ ...c, has_value: Boolean(value) })) };
fs.writeFileSync(__dirname + '/seen.json', JSON.stringify(seen));
const ok = (input.cookies || []).some((c) => c.name === 'sessionid' && c.value);
process.stdout.write(JSON.stringify(ok ? { status: 'ready', username: 'shop.gia' }
  : { status: 'failed', pre_submit: true, code: 'login' }) + '\n');
process.exit(0);
});
'''


def cookie(name, value, domain, **kw):
    return {'domain': domain, 'name': name, 'value': value, 'path': '/', 'expirationDate': 1893456000.5,
            'httpOnly': True, 'secure': True, 'sameSite': 'no_restriction', 'hostOnly': False, 'session': False, **kw}


TIKTOK_FILE = [cookie('sessionid', SECRET, '.tiktok.com'), cookie('tt_csrf_token', 'csrf-gia', 'www.tiktok.com', sameSite='lax'),
               cookie('SID', 'google-gia', '.google.com')]


@pytest.fixture
def svc(tmp_path, monkeypatch):
    worker = tmp_path / 'fake-worker.cjs'
    worker.write_text(FAKE_WORKER)
    data = tmp_path / 'app' / 'flowfit'
    library = tmp_path / 'app' / 'media'
    library.mkdir(parents=True)
    service = Publishing(data, lambda s: export_receipt.source(data, s), worker_path=worker, enabled=True, library=library)
    app = FastAPI(); app.include_router(service.router)
    with TestClient(app) as client:
        yield service, client, tmp_path


def seen(tmp_path):
    return json.loads((tmp_path / 'seen.json').read_text())


def test_cookie_file_connects_tiktok_account_with_only_platform_cookies(svc, caplog):
    service, client, tmp = svc
    caplog.set_level(logging.DEBUG)
    r = client.post('/api/publishing/accounts/import', json={'platform': 'tiktok', 'label': 'Shop giả', 'cookies': json.dumps(TIKTOK_FILE)})
    assert r.status_code == 200, r.text
    acc = r.json()
    assert acc['status'] == 'ready' and acc['username'] == 'shop.gia' and acc['label'] == 'Shop giả'
    got = seen(tmp)
    assert got['action'] == 'import' and got['platform'] == 'tiktok' and got['username'] == ''
    assert [c['name'] for c in got['cookies']] == ['sessionid', 'tt_csrf_token']  # cookie google.com bị bỏ
    first, second = got['cookies']
    assert first == {'name': 'sessionid', 'domain': '.tiktok.com', 'path': '/', 'httpOnly': True, 'secure': True,
                     'expires': 1893456000.5, 'sameSite': 'None', 'has_value': True}
    assert second['sameSite'] == 'Lax' and second['domain'] == 'www.tiktok.com'
    listed = client.get('/api/publishing/accounts').json()['accounts']
    assert [(a['username'], a['status']) for a in listed] == [('shop.gia', 'ready')]
    # Giá trị cookie không lọt ra response, log hay file nào của FlowFit (chỉ worker nạp vào profile)
    assert SECRET not in r.text and SECRET not in caplog.text and SECRET not in json.dumps(listed)
    for f in service.root.rglob('*'):
        if f.is_file(): assert SECRET.encode() not in f.read_bytes(), f


def test_cookie_file_for_wrong_domain_gets_clear_422_without_values(svc):
    service, client, tmp = svc
    only_google = [cookie('SID', SECRET, '.google.com'), cookie('sessionid', SECRET, '.evil-tiktok.com')]
    r = client.post('/api/publishing/accounts/import', json={'platform': 'tiktok', 'label': 'Sai', 'cookies': json.dumps(only_google)})
    assert r.status_code == 422
    assert 'tiktok.com' in r.json()['detail'] and 'TikTok' in r.json()['detail']
    assert SECRET not in r.text
    assert service.store.accounts() == [] and not (tmp / 'seen.json').exists()
    bad = client.post('/api/publishing/accounts/import', json={'platform': 'tiktok', 'label': 'Hỏng', 'cookies': '{không phải json'})
    assert bad.status_code == 422 and 'Cookie-Editor' in bad.json()['detail']


def test_expired_cookie_does_not_leave_new_account_and_reimport_updates_existing(svc, monkeypatch):
    service, client, tmp = svc
    stale = [cookie('tt_csrf_token', SECRET, '.tiktok.com')]  # thiếu sessionid: worker giả không đăng nhập được
    r = client.post('/api/publishing/accounts/import', json={'platform': 'tiktok', 'label': 'Cũ', 'cookies': json.dumps(stale)})
    assert r.status_code == 422 and 'hết hạn' in r.json()['detail'] and SECRET not in r.text
    assert service.store.accounts() == [] and not list((service.root / 'profiles').glob('*'))
    existing = service.store.add_account('tiktok', 'Kênh', 'shop.gia')
    again = client.post('/api/publishing/accounts/import', json={'platform': 'tiktok', 'account_id': existing['id'],
                                                                 'cookies': json.dumps(TIKTOK_FILE)})
    assert again.status_code == 200 and again.json()['status'] == 'ready' and again.json()['id'] == existing['id']
    assert seen(tmp)['username'] == 'shop.gia'  # tài khoản có sẵn: worker phải khớp đúng username
    yt = client.post('/api/publishing/accounts/import', json={'platform': 'youtube', 'account_id': existing['id'],
                                                              'cookies': json.dumps(TIKTOK_FILE)})
    assert yt.status_code == 409


def test_cookie_editor_formats_are_normalised_for_playwright():
    youtube = browser_cookies({'cookies': [cookie('SID', 'x', '.google.com', sameSite='unspecified', expirationDate=None),
                                           cookie('LOGIN_INFO', 'y', '.youtube.com', sameSite='strict'),
                                           cookie('x', 'z', 'accounts.google.com.evil.io')]}, 'youtube')
    assert [(c['name'], c.get('sameSite'), 'expires' in c) for c in youtube] == [('SID', None, False), ('LOGIN_INFO', 'Strict', True)]
    insta = browser_cookies(json.dumps([cookie('sessionid', 'v', '.instagram.com', secure=False)]), 'instagram')
    assert insta[0]['secure'] is True  # SameSite=None bắt buộc Secure trên Chromium


def clip(path: Path, seconds=1.0, color='teal'):
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'color=c={color}:s=180x320:r=24:d={seconds}',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(path)], check=True)


def job(source, account, request_id='req_lib_0001'):
    return {'request_id': request_id, 'source': source, 'account_id': account, 'caption': 'Thử #190', 'confirmed': True,
            'scheduled_at': (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()}


def test_library_video_pick_records_receipt_and_can_be_scheduled(svc):
    service, client, tmp = svc
    clip(service.library / 'clip thu.mp4')
    (service.library / 'anh.png').write_bytes(b'png')
    lib = client.get('/api/publishing/library').json()['videos']
    assert [v['name'] for v in lib] == ['clip thu.mp4']
    cover = client.get(lib[0]['cover'])
    assert cover.status_code == 200 and cover.headers['content-type'] == 'image/jpeg' and len(cover.content) > 300
    assert client.get('/api/publishing/library/cover', params={'name': '../flowfit/x.mp4'}).status_code == 404
    pick = client.post('/api/publishing/picks', json={'library': 'clip thu.mp4'})
    assert pick.status_code == 200, pick.text
    p = pick.json()
    assert p['kind'] == 'library' and p['title'] == 'clip thu.mp4' and p['sha256'] == digest(service.library / 'clip thu.mp4')
    assert p['source'].startswith('/files/picks/') and p['cover'].endswith('/cover.jpg')
    receipt = json.loads((service.data / p['source'].removeprefix('/files/')).with_name('receipt.json').read_text())
    assert receipt['kind'] == 'library' and receipt['name'] == 'clip thu.mp4' and receipt['sha256'] == p['sha256'] and receipt['picked_at'] > 0
    assert client.post('/api/publishing/picks', json={'library': 'clip thu.mp4'}).json()['source'] == p['source']  # chọn lại không chép thêm
    assert client.post('/api/publishing/picks', json={'library': '../../etc/passwd'}).status_code == 404
    account = service.store.add_account('tiktok', 'Kênh', 'shop.gia')
    service.store.account_status(account['id'], 'ready')
    r = client.post('/api/publishing/jobs', json=job(p['source'], account['id']))
    assert r.status_code == 200, r.text
    assert r.json()['video_sha256'] == p['sha256'] and r.json()['cover']
    # Bản đã chọn bị sửa sau biên nhận → không đăng được
    video = service.data / p['source'].removeprefix('/files/')
    video.write_bytes(video.read_bytes() + b'x')
    r = client.post('/api/publishing/jobs', json=job(p['source'], account['id'], 'req_lib_0002'))
    assert r.status_code == 409


def test_upload_from_computer_becomes_a_pick(svc):
    service, client, tmp = svc
    src = tmp / 'tu-may.mp4'
    clip(src, color='navy')
    r = client.post('/api/publishing/picks/upload', params={'name': 'tu may.mp4'}, content=src.read_bytes())
    assert r.status_code == 200, r.text
    p = r.json()
    assert p['kind'] == 'upload' and p['title'] == 'tu may.mp4' and p['sha256'] == digest(src)
    assert export_receipt.source(service.data, p['source'])['video_sha256'] == digest(src)
    assert client.post('/api/publishing/picks/upload', params={'name': 'x.mov'}, content=b'abc').status_code == 400
    assert not list((service.data / 'picks').glob('.incoming/*'))


# Playwright giả: ghi lại headless + cookie đã nạp; trang chỉ "đăng nhập" khi profile đã có cookie phiên
FAKE_PLAYWRIGHT = r'''
const fs = require('fs');
const log = (x) => fs.appendFileSync(__dirname + '/calls.jsonl', JSON.stringify(x) + '\n');
exports.chromium = { launchPersistentContext: async (profile, opts) => {
  let jar = [];
  log({ launch: profile, headless: opts.headless });
  const page = {
    goto: async (url) => log({ goto: url }), url: () => 'https://studio.youtube.com/channel/x',
    waitForTimeout: async () => {},
    request: { get: async () => ({ json: async () => jar.some((c) => c.name === 'sessionid')
      ? { message: 'success', data: { user_id: '9', username: 'Shop.Gia' } } : { message: 'error' } }) },
    evaluate: async () => ({ channelId: 'UC' + 'g'.repeat(22), loggedIn: jar.some((c) => c.name === 'SID') }),
    context: () => ({ cookies: async () => jar }),
  };
  return { pages: () => [page], newPage: async () => page, close: async () => log({ close: true }),
    addCookies: async (c) => { jar = c; log({ cookies: c.map((x) => x.name + '@' + x.domain) }); } };
} };
'''


@pytest.mark.parametrize('platform,cookies,user', [
    ('tiktok', [{'name': 'sessionid', 'value': 'v', 'domain': '.tiktok.com', 'path': '/'}], 'shop.gia'),
    ('youtube', [{'name': 'SID', 'value': 'v', 'domain': '.google.com', 'path': '/'}], 'UC' + 'g' * 22)])
def test_real_worker_import_adds_cookies_headless_then_reads_identity(tmp_path, platform, cookies, user):
    pw = tmp_path / 'node_modules' / 'playwright'
    pw.mkdir(parents=True)
    (pw / 'package.json').write_text('{"name":"playwright","main":"index.js"}')
    (pw / 'index.js').write_text(FAKE_PLAYWRIGHT)
    (pw.parent / 'dotenv').mkdir()  # AutoSocial vendor cần dotenv
    (pw.parent / 'dotenv' / 'index.js').write_text('exports.config = () => ({});')
    payload = {'action': 'import', 'platform': platform, 'account_id': 'a' * 12, 'username': '',
               'profile': str(tmp_path / 'profile'), 'cookies': cookies}
    env = {'PATH': __import__('os').environ['PATH'], 'FLOWFIT_PLAYWRIGHT_MODULE': str(pw / 'package.json'),
           'NODE_PATH': str(pw.parent)}  # như run_worker
    r = subprocess.run(['node', str(FLOWFIT / 'publishing-worker.cjs')], input=json.dumps(payload) + '\n',
                       capture_output=True, text=True, timeout=60, env=env)
    receipt = json.loads(r.stdout.strip().splitlines()[-1])
    calls = [json.loads(line) for line in (pw / 'calls.jsonl').read_text().splitlines()]
    assert calls[0]['headless'] is True and calls[1] == {'cookies': [f"{c['name']}@{c['domain']}" for c in cookies]}
    assert calls[-1] == {'close': True}
    assert receipt['status'] == 'ready' and receipt['username'] == user, receipt
    assert 'v"' not in r.stdout
