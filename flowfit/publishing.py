"""Approved MP4 snapshots, one durable queue, and isolated AutoSocial workers."""
import asyncio
import hashlib
import json
import logging
import os
import re
import shutil
import signal
import time
import uuid
from urllib.parse import quote
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from publish_store import Conflict, Store, encoded

ROOT = Path(__file__).resolve().parent
ID = r'^[a-f0-9]{12}$'
SHA = r'^[a-f0-9]{64}$'
HANDLES = {'tiktok': r'[a-z0-9._]{2,24}', 'instagram': r'[a-z0-9._]{1,30}', 'youtube': r'UC[A-Za-z0-9_-]{22}'}
PENDING = '?'  # tài khoản vừa bấm Kết nối, chưa đọc được ID / username: username = '?' + mã ngẫu nhiên
NAMES = {'tiktok': 'TikTok', 'youtube': 'YouTube', 'instagram': 'Instagram'}
COOKIE_DOMAINS = {'tiktok': ('tiktok.com',), 'youtube': ('youtube.com', 'google.com'), 'instagram': ('instagram.com',)}
SAMESITE = {'no_restriction': 'None', 'none': 'None', 'lax': 'Lax', 'strict': 'Strict'}
MAX_VIDEO = 300 * 1024 * 1024
logger = logging.getLogger(__name__)


def browser_cookies(raw, platform):
    """File Cookie-Editor (mảng {domain, name, value, expirationDate, sameSite…}) → cookie Playwright
    của đúng nền tảng. Không có cookie đúng domain → 422. Câu lỗi không bao giờ chứa giá trị cookie."""
    if isinstance(raw, str):
        try: raw = json.loads(raw)
        except ValueError: raw = None
    if isinstance(raw, dict): raw = raw.get('cookies')
    if not isinstance(raw, list) or not raw or len(raw) > 1000:
        raise HTTPException(422, 'File cookie không đọc được: cần file JSON xuất từ tiện ích Cookie-Editor')
    domains = COOKIE_DOMAINS[platform]
    out = []
    for c in raw:
        if not isinstance(c, dict): continue
        name, value, domain = c.get('name'), c.get('value'), str(c.get('domain') or '').strip().lower()
        if not isinstance(name, str) or not name or not isinstance(value, str) or len(value) > 8192: continue
        host = domain.lstrip('.')
        if not any(host == d or host.endswith('.' + d) for d in domains): continue
        cookie = {'name': name, 'value': value, 'domain': domain, 'path': str(c.get('path') or '/'),
                  'httpOnly': c.get('httpOnly') is True, 'secure': c.get('secure') is True}
        exp = c.get('expirationDate', c.get('expires'))
        if isinstance(exp, (int, float)) and not isinstance(exp, bool) and exp > 0: cookie['expires'] = float(exp)
        same = SAMESITE.get(str(c.get('sameSite') or '').lower())
        if same: cookie['sameSite'] = same
        if same == 'None': cookie['secure'] = True  # Chromium bỏ cookie SameSite=None thiếu Secure
        out.append(cookie)
    if not out:
        raise HTTPException(422, f'File cookie không có cookie của {NAMES[platform]} ({", ".join(domains)}). '
                                 f'Mở {domains[0]} đã đăng nhập, xuất cookie bằng Cookie-Editor rồi nhập lại.')
    return out


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def process_start(pid):
    try:
        return Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()[19]
    except (OSError, IndexError):
        return None


def group_alive(pgid):
    for path in Path('/proc').glob('[0-9]*/stat'):
        try:
            fields = path.read_text().rsplit(')', 1)[1].split()
            if int(fields[2]) == pgid and fields[0] != 'Z': return True
        except (OSError, ValueError, IndexError): pass
    return False


class AccountIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra='forbid')
    platform: Literal['tiktok', 'instagram', 'youtube'] = 'tiktok'
    label: str = Field(min_length=1, max_length=60)
    username: str = Field(default='', max_length=31)  # để trống: bấm Kết nối, worker tự đọc ID / username

    @model_validator(mode='after')
    def identity(self):
        if not self.username: return self
        if self.platform == 'youtube':
            if not re.fullmatch(r'UC[A-Za-z0-9_-]{22}', self.username):
                raise ValueError('YouTube cần channel ID bắt đầu bằng UC, không dùng @handle')
        else:
            pattern = r'@?[A-Za-z0-9._]{1,30}' if self.platform == 'instagram' else r'@?[A-Za-z0-9._]{2,24}'
            if not re.fullmatch(pattern, self.username): raise ValueError('Tên tài khoản không hợp lệ')
            self.username = self.username.lstrip('@').lower()
        return self


class PublishIn(BaseModel):
    model_config = ConfigDict(extra='forbid')
    request_id: str = Field(min_length=8, max_length=80, pattern=r'^[A-Za-z0-9_-]+$')
    source: str = Field(min_length=1, max_length=500)
    account_id: str = Field(pattern=ID)
    caption: str = Field(max_length=2200)
    scheduled_at: datetime | None = None
    timezone: str = Field(default='Asia/Ho_Chi_Minh', max_length=80)
    confirmed: Literal[True]
    repost_of: str | None = Field(default=None, pattern=ID)
    made_for_kids: bool | None = Field(default=None, strict=True)

    @field_validator('confirmed', mode='before')
    @classmethod
    def explicit_confirmation(cls, value):
        if value is not True: raise ValueError('Cần xác nhận đăng bài')
        return value

    @model_validator(mode='after')
    def validate_time(self):
        if self.scheduled_at and self.scheduled_at.utcoffset() is None:
            raise ValueError('Giờ đăng phải có múi giờ')
        try: ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError) as exc: raise ValueError('Múi giờ không hợp lệ') from exc
        if '\x00' in self.caption: raise ValueError('Nội dung không hợp lệ')
        return self


class CookieImportIn(BaseModel):
    # extra='ignore' + cookies: Any: lỗi kiểm dữ liệu của FastAPI không bao giờ in lại nội dung file cookie
    model_config = ConfigDict(str_strip_whitespace=True, extra='ignore')
    platform: Literal['tiktok', 'instagram', 'youtube'] = 'tiktok'
    label: str = Field(default='', max_length=60)
    account_id: str | None = Field(default=None, pattern=ID)
    cookies: Any = None


class PickIn(BaseModel):
    model_config = ConfigDict(extra='forbid')
    library: str = Field(min_length=1, max_length=255)


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra='forbid')
    enabled: bool = Field(strict=True)


class Publishing:
    def __init__(self, data: Path, source_receipt, *, worker_path=None, enabled=False, exports=None, library=None):
        self.data = data.resolve()
        self.library = Path(library or self.data.parent / 'media').resolve()  # Thư viện của Studio (/v1/media)
        self.cover_gate = asyncio.Semaphore(2)
        self.library_sha = {}  # (tên, cỡ, mtime_ns) → sha256 của video Thư viện (#231)
        self.root = self.data.parent / '.publishing-runtime'
        self.store = Store(self.root)
        self.source_receipt = source_receipt
        self.list_exports = exports or (lambda: [])
        self.worker = Path(worker_path or ROOT / 'publishing-worker.cjs').resolve()
        self.settings_file = self.root / 'settings.json'
        try: saved = json.loads(self.settings_file.read_text()).get('enabled') is True
        except (OSError, ValueError, AttributeError): saved = False
        self.enabled = enabled or saved  # công tắc "Bật đăng bài" trong Cài đặt (tắt mặc định)
        self.tasks, self.processes = {}, {}
        self.blocked = set()
        self.scheduler = None
        self.stopping = False
        self.start_lock = asyncio.Lock()
        self.router = APIRouter(prefix='/api/publishing', tags=['publishing'])
        for path, handler, methods in [('/accounts', self.accounts, ['GET']),
            ('/accounts', self.add_account, ['POST']), ('/accounts/{id}/login', self.login, ['POST']),
            ('/accounts/import', self.import_cookies, ['POST']), ('/library', self.library_videos, ['GET']),
            ('/library/cover', self.library_cover, ['GET']), ('/picks', self.pick, ['POST']),
            ('/picks/upload', self.upload, ['POST']),
            ('/jobs', self.jobs, ['GET']), ('/jobs', self.create, ['POST']),
            ('/jobs/{id}', self.get, ['GET']), ('/jobs/{id}/cancel', self.cancel, ['POST']),
            ('/jobs/{id}/video', self.video, ['GET']), ('/jobs/{id}/cover', self.cover, ['GET']),
            ('/jobs/{id}/retry', self.retry, ['POST']), ('/exports', self.exports, ['GET']), ('/exports/forget', self.forget_export, ['POST']),
            ('/settings', self.settings, ['POST']),
            ('/jobs/{id}/reconcile', self.reconcile, ['POST'])]:
            self.router.add_api_route(path, handler, methods=methods)

    def public(self, job):
        p = job['payload']
        receipt = job['receipt'] or {}
        return {'id': job['id'], 'request_id': job['request_id'], 'account_id': job['account_id'],
                'platform': p['platform'], 'source': p['source'], 'caption': p['caption'],
                'video_sha256': p['video_sha256'], 'qa_sha256': p['qa_sha256'],
                'scheduled_at': datetime.fromtimestamp(job['scheduled'], timezone.utc).isoformat(),
                'timezone': p['timezone'], 'status': job['state'], 'attempt': job['attempt'],
                'post_id': receipt.get('post_id'), 'post_url': receipt.get('post_url'),
                'made_for_kids': p.get('made_for_kids'), 'cover': f"/api/publishing/jobs/{job['id']}/cover"
                if (self.root / 'jobs' / job['id'] / 'cover.jpg').is_file() else None,
                'archive_pending': bool(job['archive_pending']), 'error': job['error']}

    async def video(self, id: str):
        self.job(id)
        path = self.root / 'jobs' / id / 'video.mp4'
        if path.is_symlink() or not path.is_file():
            raise HTTPException(404, 'Không còn bản chờ đăng')
        return FileResponse(path, media_type='video/mp4')

    async def cover(self, id: str):
        self.job(id)
        path = self.root / 'jobs' / id / 'cover.jpg'
        if path.is_symlink() or not path.is_file():
            raise HTTPException(404, 'Không có ảnh bìa')
        return FileResponse(path, media_type='image/jpeg')

    async def exports(self):
        return {'exports': await asyncio.to_thread(self.list_exports)}

    async def forget_export(self, body: dict):
        import export_receipt
        sha = str((body or {}).get('sha256') or '')
        if not re.fullmatch(r'[0-9a-f]{64}', sha):
            raise HTTPException(422, 'sha256 không hợp lệ')
        return {'forgot': await asyncio.to_thread(export_receipt.forget, self.data, sha)}

    async def settings(self, body: SettingsIn):
        tmp = self.settings_file.with_suffix('.tmp')
        tmp.write_text(encoded({'enabled': body.enabled}))
        tmp.replace(self.settings_file)
        self.enabled = body.enabled
        self.start_scheduler()
        return {'enabled': self.enabled}

    async def retry(self, id: str):
        self.require_enabled()
        self.job(id)
        if not self.store.retry(id, time.time()): raise HTTPException(409, 'Chỉ thử lại bài lỗi hoặc đã hủy')
        return self.public(self.job(id))

    def require_enabled(self):
        if not self.enabled: raise HTTPException(503, 'Chưa bật đăng bài trên máy này')

    def account(self, id):
        try: return self.store.account(id)
        except KeyError as exc: raise HTTPException(404, 'Không tìm thấy tài khoản') from exc

    def job(self, id):
        try: return self.store.get(id)
        except KeyError as exc: raise HTTPException(404, 'Không tìm thấy lịch đăng') from exc

    @staticmethod
    def shown(account):
        return {**account, 'username': '' if account['username'].startswith(PENDING) else account['username']}

    async def accounts(self):
        return {'enabled': self.enabled, 'platforms': ['tiktok', 'instagram', 'youtube'],
                'accounts': [self.shown(a) for a in self.store.accounts()]}

    async def add_account(self, body: AccountIn):
        username = body.username or PENDING + uuid.uuid4().hex[:12]
        try: return self.shown(self.store.add_account(body.platform, body.label, username))
        except Conflict as exc: raise HTTPException(409, str(exc)) from exc

    async def login(self, id: str):
        self.require_enabled()
        account = self.account(id)
        token = self.store.claim(account_id=id)
        if not token: raise HTTPException(409, 'Tài khoản đang được sử dụng')
        self.store.account_status(id, 'connecting')
        task = asyncio.create_task(self.login_worker(account, token))
        self.tasks['login:' + id] = task
        return self.shown(self.store.account(id))

    async def login_worker(self, account, token, action='login', cookies=None):
        fail = 'Cookie không đăng nhập được (có thể đã hết hạn). Xuất cookie mới rồi nhập lại' if action == 'import' \
            else 'Chưa xác nhận đúng tài khoản; đăng nhập lại'
        try:
            receipt = await (self.run_worker(account, token, action, cookies=cookies) if cookies is not None
                             else self.run_worker(account, token, action))
            name = receipt.get('username')
            good = receipt.get('status') == 'ready' and name == account['username']
            if (receipt.get('status') == 'ready' and account['username'].startswith(PENDING)
                    and isinstance(name, str) and re.fullmatch(HANDLES[account['platform']], name)):
                try:
                    self.store.set_username(account['id'], name)
                    good = True
                except Conflict:
                    self.store.account_status(account['id'], 'disconnected', 'Tài khoản này đã có trong danh sách')
                    return
            self.store.account_status(account['id'], 'ready' if good else 'disconnected', '' if good else fail)
        except (Exception, asyncio.CancelledError):
            self.store.account_status(account['id'], 'disconnected', fail if action == 'import' else 'Phiên đăng nhập đã đóng')
        finally:
            if token not in self.blocked: self.store.release(token)
            self.tasks.pop('login:' + account['id'], None)

    async def import_cookies(self, body: CookieImportIn):
        """Kết nối bằng file cookie: nạp vào profile Playwright của tài khoản (mới hoặc có sẵn), worker kiểm
        đăng nhập, đọc ID / tên. Cookie chỉ đi qua stdin của worker, không ghi file / log nào của FlowFit."""
        self.require_enabled()
        cookies = browser_cookies(body.cookies, body.platform)
        new = not body.account_id
        if new:
            account = self.store.add_account(body.platform, body.label or f'{NAMES[body.platform]} mới',
                                             PENDING + uuid.uuid4().hex[:12])
        else:
            account = self.account(body.account_id)
            if account['platform'] != body.platform: raise HTTPException(409, f'Tài khoản này không phải {NAMES[body.platform]}')
        token = self.store.claim(account_id=account['id'])
        if not token: raise HTTPException(409, 'Tài khoản đang được sử dụng')
        self.store.account_status(account['id'], 'connecting')
        await self.login_worker(account, token, 'import', cookies)
        after = self.store.account(account['id'])
        if after['status'] == 'ready': return self.shown(after)
        if new:
            self.store.remove_account(account['id'])
            shutil.rmtree(self.root / 'profiles' / account['id'], ignore_errors=True)
        raise HTTPException(409 if 'đã có' in after['error'] else 422, after['error'])

    def library_file(self, name):
        path = self.library / Path(name).name
        if (Path(name).name != name or path.suffix.lower() != '.mp4' or path.is_symlink() or not path.is_file()
                or not path.resolve().is_relative_to(self.library)):
            raise HTTPException(404, 'Không thấy video này trong Thư viện')
        return path

    async def library_videos(self):
        """Video Thư viện; approved = sha256 có trong sổ biên nhận Hậu kỳ (#231). Chỉ băm file có cỡ khớp 1 entry
        trong sổ, cache theo (tên, cỡ, mtime_ns)."""
        import export_receipt

        def scan():
            ledger = export_receipt.ledger_entries(self.data)
            sizes = {e.get('size') for e in ledger.values()}
            found, seen = [], set()
            for path in self.library.glob('*.mp4') if self.library.is_dir() else []:
                if path.is_symlink() or not path.is_file(): continue
                st = path.stat()
                entry, key = None, (path.name, st.st_size, st.st_mtime_ns)
                seen.add(key)
                if st.st_size in sizes or None in sizes:
                    if key not in self.library_sha:
                        try: self.library_sha[key] = digest(path)
                        except OSError: continue
                    entry = ledger.get(self.library_sha[key])
                found.append({'name': path.name, 'url': f'/v1/media/{quote(path.name)}', 'size': st.st_size,
                              'created_at': st.st_mtime, 'cover': f'/api/publishing/library/cover?name={quote(path.name)}',
                              'approved': bool(entry), 'title': (entry or {}).get('title') or '',
                              'edit': (entry or {}).get('edit')})
            for key in set(self.library_sha) - seen:  # file đã xoá / đổi: bỏ khỏi cache
                del self.library_sha[key]
            return sorted(found, key=lambda v: v['created_at'], reverse=True)
        return {'videos': await asyncio.to_thread(scan)}

    async def library_cover(self, name: str):
        """Ảnh bìa nhỏ của video Thư viện, dựng khi lưới cuộn tới (lazy), lưu cache theo tên + giờ sửa."""
        path = self.library_file(name)
        st = path.stat()
        cache = self.root / 'library-covers' / (hashlib.sha1(f'{name}:{st.st_mtime_ns}:{st.st_size}'.encode()).hexdigest() + '.jpg')
        if not cache.is_file():
            import export_receipt
            cache.parent.mkdir(parents=True, exist_ok=True)
            async with self.cover_gate:
                if not cache.is_file() and not await asyncio.to_thread(export_receipt.make_cover, path, cache):
                    raise HTTPException(404, 'Chưa dựng được ảnh bìa')
        return FileResponse(cache, media_type='image/jpeg', headers={'Cache-Control': 'max-age=86400'})

    async def pick(self, body: PickIn):
        """Chọn video Thư viện: ghi biên nhận (sha256, nguồn, thời gian) để vẫn kiểm toàn vẹn lúc đăng; sha256 có trong
        sổ biên nhận Hậu kỳ thì kind = 'hau-ky-export' (#231)."""
        import export_receipt
        path = self.library_file(body.library)
        st = path.stat()
        sha = self.library_sha.get((path.name, st.st_size, st.st_mtime_ns))  # đã băm lúc liệt kê Thư viện
        return await asyncio.to_thread(export_receipt.record_pick, self.data, path, 'library', path.name, sha)

    async def upload(self, request: Request, name: str = 'video.mp4'):
        """Tải video từ máy: thân request là nội dung file .mp4."""
        import export_receipt
        title = Path(name).name[:200]
        if Path(title).suffix.lower() != '.mp4': raise HTTPException(400, 'Chỉ nhận video .mp4')
        incoming = self.data / 'picks' / '.incoming'
        incoming.mkdir(parents=True, exist_ok=True)
        tmp = incoming / (uuid.uuid4().hex + '.mp4')
        try:
            size = 0
            with tmp.open('wb') as out:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_VIDEO: raise HTTPException(413, 'Video lớn hơn 300 MB')
                    out.write(chunk)
            if not size: raise HTTPException(400, 'File rỗng')
            return await asyncio.to_thread(export_receipt.record_pick, self.data, tmp, 'upload', title)
        finally:
            tmp.unlink(missing_ok=True)

    async def jobs(self):
        return [self.public(j) for j in self.store.jobs()]

    async def get(self, id: str):
        return self.public(self.job(id))

    async def create(self, body: PublishIn):
        self.require_enabled()
        request = body.model_dump(mode='json')
        async with self.start_lock:
            old = self.store.request(body.request_id)
            if old:
                if {'made_for_kids': None, **old['payload']['request']} != request:
                    raise HTTPException(409, 'Mã yêu cầu đã dùng cho nội dung khác')
                return self.public(old)
            account = self.account(body.account_id)
            if account['platform'] == 'youtube' and body.made_for_kids is None:
                raise HTTPException(400, 'Chọn video có dành cho trẻ em hay không')
            if account['status'] != 'ready': raise HTTPException(409, 'Đăng nhập đúng tài khoản trước khi lên lịch')
            when = body.scheduled_at.timestamp() if body.scheduled_at else time.time()
            if when < time.time() - 5: raise HTTPException(400, 'Chọn giờ đăng mới')
            if body.repost_of and self.job(body.repost_of)['state'] != 'published':
                raise HTTPException(409, 'Chỉ đăng lại bài đã xác nhận')
            approval = self.source_receipt(body.source)
            if asyncio.iscoroutine(approval): approval = await approval
            path = Path(approval['path']).resolve()
            if (not any(path.is_relative_to(self.data / d) for d in ('out', 'post', 'picks')) or not path.is_file() or path.suffix.lower() != '.mp4'
                    or path.stat().st_size > 300 * 1024 * 1024):
                raise HTTPException(400, 'Chọn video hợp lệ đã duyệt')
            if any(not isinstance(approval.get(k), str) or len(approval[k]) != 64
                   or any(c not in '0123456789abcdef' for c in approval[k]) for k in ('video_sha256', 'qa_sha256')):
                raise HTTPException(409, 'Thiếu bằng chứng duyệt video')
            if shutil.disk_usage(self.root).free < path.stat().st_size + 64 * 1024 * 1024:
                raise HTTPException(507, 'Không đủ chỗ để giữ bản chờ đăng')
            job_id = uuid.uuid4().hex[:12]
            folder = self.root / 'jobs' / job_id
            folder.mkdir(parents=True, mode=0o700)
            try:
                copy = asyncio.create_task(asyncio.to_thread(shutil.copyfile, path, folder / 'video.mp4'))
                try: await asyncio.shield(copy)
                except asyncio.CancelledError:
                    await asyncio.gather(copy, return_exceptions=True)
                    raise
                if await asyncio.to_thread(digest, folder / 'video.mp4') != approval['video_sha256']:
                    raise HTTPException(409, 'Video đã đổi sau khi duyệt')
                cover = approval.get('cover')
                if cover and Path(cover).is_file() and not Path(cover).is_symlink():
                    await asyncio.to_thread(shutil.copyfile, cover, folder / 'cover.jpg')
                else:
                    import export_receipt
                    await asyncio.to_thread(export_receipt.make_cover, folder / 'video.mp4', folder / 'cover.jpg')
                frozen = {'video_sha256': approval['video_sha256'], 'qa_sha256': approval['qa_sha256']}
                (folder / 'approval.json').write_text(encoded(frozen))
                payload = {**request, **frozen, 'request': request, 'platform': account['platform'],
                           'username': account['username'], 'approval_sha256': digest(folder / 'approval.json')}
                dedupe = hashlib.sha256(encoded([account['id'], frozen['video_sha256'], body.caption,
                    request['scheduled_at'], body.request_id if body.repost_of else None]).encode()).hexdigest()
                try: result = self.store.insert(job_id, body.request_id, payload, dedupe, when)
                except Conflict as exc: raise HTTPException(409, str(exc)) from exc
                if result['id'] != job_id: shutil.rmtree(folder)
            except BaseException:
                shutil.rmtree(folder, ignore_errors=True)
                raise
            return self.public(result)

    async def cancel(self, id: str):
        job = self.job(id)
        if self.store.cancel_waiting(id): return self.public(self.job(id))
        task = self.tasks.get(id)
        if task:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        elif job['state'] not in ('published', 'cancelled', 'unknown'):
            raise HTTPException(409, 'Cần đối soát worker trước khi hủy')
        return self.public(self.job(id))

    async def reconcile(self, id: str):
        self.require_enabled()
        job = self.job(id)
        if job['state'] != 'unknown': raise HTTPException(409, 'Chỉ đối soát bài chưa xác nhận')
        token = self.store.claim(job_id=id)
        if not token: raise HTTPException(409, 'Tài khoản đang được sử dụng')
        self.tasks[id] = asyncio.create_task(self.execute(id, token, 'reconcile'))
        return self.public(self.job(id))

    async def tick(self):
        if not self.enabled or self.stopping: return
        now = time.time()
        self.store.fail_late(now)
        for job in reversed(self.store.jobs()):
            if job['state'] != 'scheduled' or job['scheduled'] > now: continue
            token = self.store.claim(job_id=job['id'])
            if token: self.tasks[job['id']] = asyncio.create_task(self.execute(job['id'], token))

    def archive(self, job_id):
        folder = self.root / 'jobs' / job_id
        (folder / 'published.json').write_text(encoded(self.store.get(job_id)['receipt']))

    async def execute(self, id, token, action='publish'):
        job = self.store.get(id)
        folder = self.root / 'jobs' / id
        try:
            if (digest(folder / 'video.mp4') != job['payload']['video_sha256']
                    or digest(folder / 'approval.json') != job['payload']['approval_sha256']):
                raise ValueError('Bản chờ đăng hoặc bằng chứng duyệt đã đổi')
            account = self.store.account(job['account_id'])
            receipt = await self.run_worker(account, token, action, job)
            state = receipt.get('status')
            if state == 'published' and valid_receipt(receipt, account, job):
                self.store.transition(id, token, 'published', receipt=receipt, archive_pending=True)
                try:
                    self.archive(id)
                    self.store.archive_status(id, False)
                except OSError:
                    pass
            elif state == 'failed' and receipt.get('pre_submit') is True and self.store.get(id)['state'] == 'uploading':
                messages = {'login': 'Đăng nhập lại đúng tài khoản', 'integrity': 'Video đã đổi; tạo lại yêu cầu',
                            'dependency': 'Thiếu Playwright hoặc Chromium trên máy', 'network': 'Chưa kết nối được nền tảng'}
                self.store.transition(id, token, 'failed', receipt=receipt,
                                      error=messages.get(receipt.get('code'), 'Chưa đăng; kiểm tra uploader'))
                # Retry only a proven network failure before submit, at most two retries.
                if receipt.get('retryable') is True and job['attempt'] < 3:
                    self.store.transition(id, token, 'scheduled', error='Đang thử lại trước bước đăng')
            else:
                self.store.transition(id, token, 'unknown', receipt=receipt, error='Chưa xác nhận bài đăng; cần đối soát')
        except asyncio.CancelledError:
            state = self.store.get(id)['state']
            self.store.transition(id, token, 'unknown' if state == 'submitting' or action == 'reconcile' else 'cancelled',
                                  error='Đã dừng; cần đối soát' if state == 'submitting' else '')
            raise
        except Exception:
            state = self.store.get(id)['state']
            self.store.transition(id, token, 'unknown' if state in ('submitting', 'unknown') else 'failed',
                                  error='Worker bị gián đoạn; kiểm tra trước khi thử lại')
        finally:
            if token not in self.blocked: self.store.release(token)
            self.tasks.pop(id, None)

    async def run_worker(self, account, token, action, job=None, cookies=None):
        profile = self.root / 'profiles' / account['id']
        profile.mkdir(parents=True, exist_ok=True, mode=0o700)
        username = '' if account['username'].startswith(PENDING) else account['username']
        payload = {'action': action, 'profile': str(profile), 'username': username,
                   'platform': account['platform'], 'account_id': account['id'], 'token': token}
        if cookies is not None: payload['cookies'] = cookies
        if job:
            payload.update(video=str(self.root / 'jobs' / job['id'] / 'video.mp4'),
                           video_sha256=job['payload']['video_sha256'], caption=job['payload']['caption'],
                           created=job['created'], receipt=job['receipt'], made_for_kids=job['payload'].get('made_for_kids'))
        env = {k: v for k, v in os.environ.items() if k in ('PATH', 'HOME', 'DISPLAY', 'XAUTHORITY', 'LANG',
               'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'PLAYWRIGHT_BROWSERS_PATH', 'FLOWFIT_PLAYWRIGHT_MODULE')}
        env['FLOWFIT_AUTOSOCIAL_WORKER'] = '1'
        module = env.get('FLOWFIT_PLAYWRIGHT_MODULE')
        if not module:
            candidates = [ROOT.parent / 'node_modules/playwright/package.json',
                          Path.home() / 'xT/desk/node_modules/playwright/package.json']
            module = str(next((p for p in candidates if p.is_file()), ''))
        if module:
            env['FLOWFIT_PLAYWRIGHT_MODULE'] = module
            env['NODE_PATH'] = str(Path(module).resolve().parent.parent)
        spawn = asyncio.create_task(asyncio.create_subprocess_exec('node', str(self.worker), stdin=asyncio.subprocess.PIPE,
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL, start_new_session=True,
                    limit=128 * 1024, env=env))
        interrupted = False
        try: process = await asyncio.shield(spawn)
        except asyncio.CancelledError:
            process = await spawn
            interrupted = True
        try:
            self.processes[token] = process
            self.store.attach(token, process.pid, process_start(process.pid))
            if interrupted: raise asyncio.CancelledError
            process.stdin.write((encoded(payload) + '\n').encode())
            await process.stdin.drain()
            receipt = None
            async with asyncio.timeout({'login': 360, 'import': 90}.get(action, 600)):
                while line := await process.stdout.readline():
                    event = json.loads(line)
                    if event.get('phase') == 'submitting':
                        if not job or action != 'publish': raise ValueError('Unexpected submit')
                        if not self.store.transition(job['id'], token, 'submitting'): raise ValueError('Expired claim')
                        process.stdin.write(b'{"ack":"submitting"}\n')
                        await process.stdin.drain()
                    elif 'status' in event:
                        receipt = event
                await process.wait()
            if not receipt or process.returncode: raise ValueError('Incomplete worker receipt')
            return receipt
        finally:
            async def drain():
                try: os.killpg(process.pid, signal.SIGTERM)
                except ProcessLookupError: pass
                try: await asyncio.wait_for(process.wait(), 5)
                except asyncio.TimeoutError:
                    try: os.killpg(process.pid, signal.SIGKILL)
                    except ProcessLookupError: pass
                    await process.wait()
                if group_alive(process.pid):
                    try: os.killpg(process.pid, signal.SIGKILL)
                    except ProcessLookupError: pass
                    for _ in range(50):
                        if not group_alive(process.pid): break
                        await asyncio.sleep(.1)
                    else: self.blocked.add(token)
                self.processes.pop(token, None)
            cleanup = asyncio.create_task(drain())
            try: await asyncio.shield(cleanup)
            except asyncio.CancelledError:
                await cleanup
                raise

    async def recover(self):
        for claim in self.store.claims():
            if claim['owner_pid'] and process_start(claim['owner_pid']) == claim['owner_start']:
                continue  # Another live app process owns this profile; startup is not a takeover.
            pid = claim['pid']
            if pid and process_start(pid) == claim['process_start']:
                try: os.killpg(pid, signal.SIGKILL)
                except ProcessLookupError: pass
                for _ in range(50):
                    if not group_alive(pid): break
                    await asyncio.sleep(.1)
                else: continue  # Keep the profile fenced until its old worker has drained.
            elif pid and group_alive(pid):
                continue
            if claim['job_id']:
                self.store.transition(claim['job_id'], claim['token'], 'unknown', error='Phiên đăng bị gián đoạn; cần đối soát')
            else:
                self.store.account_status(claim['account_id'], 'disconnected', 'Phiên đăng nhập bị gián đoạn')
            self.store.release(claim['token'])
        self.store.fail_late(time.time(), tolerance=0)

    def start_scheduler(self):
        async def loop():
            while not self.stopping:
                try:
                    await self.tick()
                    for job in self.store.jobs():
                        if job['state'] == 'published' and job['archive_pending']:
                            try:
                                self.archive(job['id'])
                                self.store.archive_status(job['id'], False)
                            except OSError: pass
                except Exception:
                    logger.exception('Publishing scheduler failed; no additional worker started')
                await asyncio.sleep(2)
        if self.enabled and not self.scheduler: self.scheduler = asyncio.create_task(loop())

    async def close(self):
        self.stopping = True
        if self.scheduler: self.scheduler.cancel()
        tasks = list(self.tasks.values())
        for task in tasks: task.cancel()
        await asyncio.gather(*tasks, *([self.scheduler] if self.scheduler else []), return_exceptions=True)


def valid_receipt(receipt, account, job):
    from urllib.parse import urlparse
    post_id = receipt.get('post_id', '')
    url = urlparse(str(receipt.get('post_url', '')))
    if (receipt.get('username') != account['username'] or receipt.get('account_id') != account['id']
            or receipt.get('video_sha256') != job['payload']['video_sha256'] or url.scheme != 'https' or url.fragment):
        return False
    if account['platform'] == 'instagram':
        return (isinstance(post_id, str) and bool(re.fullmatch(r'\d{10,30}(?:_\d{1,30})?', post_id))
                and url.netloc == 'www.instagram.com' and bool(re.fullmatch(r'/reel/[A-Za-z0-9_-]{5,30}/', url.path))
                and not url.query and receipt.get('evidence') == 'publish-response')
    if account['platform'] == 'youtube':
        return (isinstance(post_id, str) and bool(re.fullmatch(r'[A-Za-z0-9_-]{11}', post_id))
                and url.netloc == 'www.youtube.com' and url.path == '/watch' and url.query == f'v={post_id}'
                and receipt.get('evidence') == 'publish-response-public-video')
    return (isinstance(post_id, str) and post_id.isdigit() and 15 <= len(post_id) <= 25
            and url.netloc == 'www.tiktok.com' and url.path == f"/@{account['username']}/video/{post_id}"
            and not url.query and receipt.get('evidence') == 'publish-response')
