"""Nơi tạo ảnh thứ 4 của tab Tạo ảnh (#205): Codex CLI (gói ChatGPT Plus của người dùng), xoay vòng nhiều hồ sơ.

- Hồ sơ = một thư mục CODEX_HOME (vd `~/.codex_profiles/acc1`) đã `codex login`. App chỉ lưu đường dẫn + nhãn +
  trạng thái trong `<data>/codex_profiles.json` (ngoài git). Email / gói đọc từ claim của id_token trong `auth.json`
  chỉ để hiển thị; KHÔNG trả / ghi log token nào.
- Một ảnh: `CODEX_HOME=<hồ sơ> codex exec --skip-git-repo-check -C <tạm> -s workspace-write --json -i ref-1 -i ref-2 …`,
  prompt qua stdin (`-i` nuốt tham số phía sau). Codex không lưu được file vào thư mục chạy (sandbox), ảnh nằm ở
  `<CODEX_HOME>/generated_images/<thread_id>/*.png`, `thread_id` lấy từ sự kiện `thread.started`.
  Đo thật 30/10 (lead, acc mua): 179 s, PNG 941×1672.
- Chọn hồ sơ: bật, có `auth.json`, không đang nghỉ, chưa bận; ưu tiên dùng lâu nhất chưa dùng. Hết lượt: đánh dấu nghỉ
  tới giờ reset Codex báo (không đọc được thì REST_DEFAULT giây), thử hồ sơ khác. Không có công cụ ảnh / lỗi: ghi lỗi,
  thử hồ sơ khác. Từ chối nội dung: dừng (hồ sơ khác cũng từ chối cùng prompt). Không đổi prompt.
- Quota (#211): `CODEX_HOME=<hồ sơ> codex app-server` (JSON-RPC theo dòng, như công cụ codex-profile): `initialize` →
  `initialized` → `account/rateLimits/read` → `rateLimits.primary` / `secondary` (`usedPercent`, `windowDurationMins`,
  `resetsAt`). Đọc song song, cache QUOTA_TTL giây, mỗi hồ sơ tối đa QUOTA_TIMEOUT giây. Hết 5h / tuần: nghỉ tới
  `resetsAt`. Chọn hồ sơ: còn nhiều quota 5h đi trước (theo bậc 10%), cùng bậc thì xoay vòng. Đo thật 30/10 (acc mua,
  Plus): 2,75 s, 5h còn 99%, tuần còn 100%.
- Model (#211): `<data>/codex_settings.json` `{model, effort}`; có model thì `codex exec -m <model>`, có effort thì
  `-c model_reasoning_effort=<effort>`; trống = mặc định Codex.
  Danh sách lấy bằng `model/list` của app-server (cache MODELS_TTL).
- Thêm hồ sơ bằng đăng nhập: `CODEX_HOME=<gốc>/<nhãn> codex login --device-auth`, app hiện link + mã cho người dùng tự đăng
  nhập trên trình duyệt; có `auth.json` thì thêm vào danh sách (và vào `<gốc>/profiles.json` của công cụ codex-profile).
"""
import asyncio
import base64
import contextlib
import glob
import json
import os
import re
import shutil
import signal
import tempfile
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

TIMEOUT = int(os.environ.get('FLOWFIT_CODEX_TIMEOUT', '600'))
# đo thật 30/10 acc2 (Free): 30 s, «… the built-in image generation tool isn’t available in this session …»
LOGIN_TIMEOUT = int(os.environ.get('FLOWFIT_CODEX_LOGIN_TIMEOUT', '900'))  # mã đăng nhập Codex hết hạn sau 15 phút
REST_DEFAULT = int(os.environ.get('FLOWFIT_CODEX_REST', '3600'))
PROFILES_ROOT = Path(os.environ.get('FLOWFIT_CODEX_PROFILES_ROOT', str(Path.home() / '.codex_profiles')))
WAIT_POLL = 0.3
QUOTA_TTL = 60
QUOTA_TIMEOUT = float(os.environ.get('FLOWFIT_CODEX_QUOTA_TIMEOUT', '8'))
MODELS_TTL = 600
WINDOW_LABEL = {300: 'Quota 5h', 1440: 'Quota Ngày', 10080: 'Quota Tuần'}
TOKEN_ERR = re.compile(r'token_revoked|token_expired|refresh_token_reused|invalidated oauth|\b401\b|unauthori[sz]ed', re.I)

QUOTA_TEXT = re.compile(r'usage limit|rate.?limit|quota|\b429\b|too many requests|limit reached|try again (at|in)', re.I)
UNSUPPORTED_TEXT = re.compile(
    r"image[_ ]gen\w*[^.]{0,40}(not available|unavailable|isn.t available|not enabled|disabled)|(don't|do not|doesn't) have (access to )?"
    r"(an |the |any )?image|no image (generation )?tool|not supported on your plan|upgrade", re.I)
REFUSAL_TEXT = re.compile(r"\b(polic(y|ies)|safety|guidelines?|refus\w*|declin\w*|inappropriate|violat\w*|"
                          r"can(no|')t help|not able to help|prohibited|explicit)\b", re.I)
AUTH_TEXT = re.compile(r'\b401\b|unauthori[sz]ed|log ?in again|not logged in|token (expired|revoked|is invalid)', re.I)
SECRET = re.compile(r'eyJ[\w-]+\.[\w-]+\.[\w-]+|\b(sk|rt|sess)-[\w-]{8,}|Bearer\s+\S+', re.I)
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
LABEL_OK = re.compile(r'^[\w][\w .-]{0,39}$')


class CodexError(Exception):
    """`kind`: quota | unsupported | refusal | auth | timeout | tool; `quote`: câu Codex trả (đã che token)."""

    def __init__(self, kind: str, message: str, quote: str = '', reset: Optional[float] = None):
        super().__init__(message)
        self.kind = kind
        self.quote = quote
        self.reset = reset


def scrub(text: str) -> str:
    return SECRET.sub('[ẩn]', ANSI.sub('', str(text or '')))


def quote_of(text: str, limit: int = 240) -> str:
    one = ' '.join(scrub(text).split())
    return one if len(one) <= limit else one[:limit - 1] + '…'


def codex_bin() -> str:
    found = os.environ.get('FLOWFIT_CODEX_BIN') or shutil.which('codex')
    if found:
        return found
    nvm = sorted(glob.glob(str(Path.home() / '.nvm/versions/node/*/bin/codex')))  # Electron mở từ menu: PATH thiếu nvm
    return nvm[-1] if nvm else 'codex'


def auth_info(home: Path) -> dict:
    """Email + gói từ claim id_token trong auth.json. Chỉ hai trường này rời khỏi hàm, không bao giờ token."""
    try:
        token = ((json.loads((home / 'auth.json').read_text()).get('tokens') or {}).get('id_token') or '')
        part = token.split('.')[1]
        claims = json.loads(base64.urlsafe_b64decode(part + '=' * (-len(part) % 4)))
    except FileNotFoundError:
        return {'login': False, 'email': '', 'plan': ''}
    except (ValueError, IndexError, AttributeError, OSError):
        return {'login': True, 'email': '', 'plan': ''}
    auth = claims.get('https://api.openai.com/auth') or {}
    return {'login': True, 'email': str(claims.get('email') or ''), 'plan': str(auth.get('chatgpt_plan_type') or '')}


def parse_reset(text: str, now: Optional[float] = None) -> Optional[float]:
    """"try again in 2 hours 5 minutes" / "try again at 9:41 PM" / "… at Nov 2nd, 2026 9:41 PM" → epoch."""
    now = time.time() if now is None else now
    m = re.search(r'try again in ([^.]*)', text or '', re.I)
    if m:
        secs = 0
        for n, unit in re.findall(r'(\d+)\s*(day|hour|hr|minute|min|second|sec)', m.group(1), re.I):
            secs += int(n) * {'d': 86400, 'h': 3600, 'm': 60, 's': 1}[unit[0].lower()]
        if secs:
            return now + secs
    m = re.search(r'try again at (.+?)(?:\.\s|\.$|$)', text or '', re.I)
    if not m:
        return None
    s = m.group(1)
    t = re.search(r'(\d{1,2}):(\d{2})\s*([AaPp][Mm])?', s)
    if not t:
        return None
    hour, minute = int(t.group(1)) % 24, int(t.group(2))
    if t.group(3):
        hour = hour % 12 + (12 if t.group(3).lower() == 'pm' else 0)
    base = datetime.fromtimestamp(now)
    d = re.search(r'([A-Z][a-z]{2})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})', s)
    if d:
        try:
            day = datetime.strptime(f'{d.group(1)} {d.group(2)} {d.group(3)}', '%b %d %Y')
        except ValueError:
            return None
        return day.replace(hour=hour, minute=minute).timestamp()
    at = base.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if at.timestamp() <= now:
        at += timedelta(days=1)
    return at.timestamp()


def classify(message: str, failed: bool) -> CodexError:
    quote = quote_of(message)
    said = f' Codex trả: «{quote}»' if quote else ' Codex không trả lời gì.'
    if QUOTA_TEXT.search(message or ''):
        return CodexError('quota', 'Hồ sơ Codex hết lượt.' + said, quote, parse_reset(message))
    if AUTH_TEXT.search(message or ''):
        return CodexError('auth', 'Hồ sơ Codex cần đăng nhập lại.' + said, quote)
    if UNSUPPORTED_TEXT.search(message or ''):
        return CodexError('unsupported', 'Hồ sơ Codex không có công cụ tạo ảnh.' + said, quote)
    if not failed and REFUSAL_TEXT.search(message or ''):
        return CodexError('refusal', 'Codex từ chối tạo ảnh này.' + said, quote)
    return CodexError('tool', 'Codex lỗi, chưa có ảnh.' + said, quote)


CODEX_PROMPT = """Use your built-in image generation tool exactly ONCE to create one image, then stop.
Rules: do not run shell commands, do not create, edit or save any files, do not ask questions.
{refs}
Aspect ratio: {aspect}.

Image prompt:
{prompt}"""


def codex_prompt(prompt: str, names: list[str], aspect: str) -> str:
    refs = (f"Attached images, in this order: {', '.join(f'Reference image {k} = attached image {k} ({n})' for k, n in enumerate(names, 1))}. "
            'Give them to the image tool in this same order.' if names else 'Use no reference images.')
    return CODEX_PROMPT.format(refs=refs, aspect=aspect, prompt=prompt)


async def _kill(proc):
    if proc.returncode is None:
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(proc.pid, signal.SIGKILL)
        with contextlib.suppress(Exception):
            await proc.wait()


async def run_once(home: Path, prompt: str, refs: dict[str, Path], aspect: str, dest: Path,
                   to_png: Callable[[Path, Path], None], model: str = '', effort: str = '') -> float:
    """Một lượt `codex exec` với CODEX_HOME = `home`. Ảnh mới nhất của thread ghi ra `dest` (PNG). Trả số giây."""
    started = time.time()
    with tempfile.TemporaryDirectory(prefix='kolimg_codex_') as tmp:
        work = Path(tmp)
        for name, src in refs.items():
            shutil.copy(src, work / name)
        args = [codex_bin(), 'exec', '--skip-git-repo-check', '-C', str(work), '-s', 'workspace-write', '--json']
        if model:
            args += ['-m', model]
        if effort:
            args += ['-c', f'model_reasoning_effort="{effort}"']
        for name in refs:
            args += ['-i', str(work / name)]
        env = {**os.environ, 'CODEX_HOME': str(home)}
        proc = await asyncio.create_subprocess_exec(*args, cwd=str(work), env=env, stdin=asyncio.subprocess.PIPE,
                                                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                                                    start_new_session=True)
        try:
            out, err = await asyncio.wait_for(proc.communicate(codex_prompt(prompt, list(refs), aspect).encode()),
                                              TIMEOUT)
        except asyncio.TimeoutError:
            await _kill(proc)
            raise CodexError('timeout', f'Codex quá giờ ({TIMEOUT} giây) mà chưa có ảnh.')
        except BaseException:  # huỷ job: giết cả nhóm tiến trình codex
            await _kill(proc)
            raise
        thread, errors, said = '', [], ''
        for line in out.decode(errors='replace').splitlines():
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            kind = ev.get('type')
            if kind == 'thread.started':
                thread = str(ev.get('thread_id') or '')
            elif kind == 'error':
                errors.append(str(ev.get('message') or ''))
            elif kind == 'turn.failed':
                errors.append(str((ev.get('error') or {}).get('message') or ''))
            elif kind == 'item.completed' and (ev.get('item') or {}).get('type') == 'agent_message':
                said = str(ev['item'].get('text') or '')
        pics = []
        if thread and re.fullmatch(r'[\w-]+', thread):
            pics = [p for p in (home / 'generated_images' / thread).glob('*') if p.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp')]
        pics += [p for p in work.glob('*') if p.name not in refs and p.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp')]
        pics = [p for p in pics if p.stat().st_mtime >= started - 1]
        if not pics:
            msg = ' '.join(e for e in errors if e) or said or err.decode(errors='replace')[-400:]
            raise classify(msg, failed=bool(errors) or proc.returncode != 0)
        newest = max(pics, key=lambda p: p.stat().st_mtime)
        to_png(newest, dest)
    return round(time.time() - started, 1)


# ─── app-server: quota, model ─────────────────────────────────────────────────

async def app_server(home: Path, method: str, params: Optional[dict] = None, timeout: Optional[float] = None) -> dict:
    """Một yêu cầu JSON-RPC tới `codex app-server` (stdio). Trả `result`; lỗi JSON-RPC: CodexError (auth nếu lỗi token)."""
    timeout = QUOTA_TIMEOUT if timeout is None else timeout
    proc = await asyncio.create_subprocess_exec(codex_bin(), 'app-server', env={**os.environ, 'CODEX_HOME': str(home)},
                                                stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                                                stderr=asyncio.subprocess.DEVNULL, start_new_session=True)

    def send(obj: dict):
        proc.stdin.write((json.dumps(obj) + '\n').encode())

    async def reply(rid: int) -> dict:
        async for raw in proc.stdout:
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if isinstance(msg, dict) and msg.get('id') == rid:
                return msg
        raise CodexError('tool', 'Codex app-server dừng mà không trả lời.')

    async def talk() -> dict:
        send({'jsonrpc': '2.0', 'id': 1, 'method': 'initialize',
              'params': {'clientInfo': {'name': 'xt-studio', 'version': '1.0'}}})
        await proc.stdin.drain()
        await reply(1)
        send({'jsonrpc': '2.0', 'method': 'initialized', 'params': {}})
        send({'jsonrpc': '2.0', 'id': 2, 'method': method, 'params': params or {}})
        await proc.stdin.drain()
        return await reply(2)

    try:
        msg = await asyncio.wait_for(talk(), timeout)
    except asyncio.TimeoutError:
        raise CodexError('timeout', f'Codex app-server quá {timeout:g} giây chưa trả lời.')
    except (BrokenPipeError, ConnectionResetError):
        raise CodexError('tool', 'Codex app-server dừng mà không trả lời.')
    finally:
        await _kill(proc)
    if 'error' in msg:
        text = str((msg.get('error') or {}).get('message') or '')
        if TOKEN_ERR.search(text):
            raise CodexError('auth', 'Cần đăng nhập lại', quote_of(text))
        raise CodexError('tool', f'Codex app-server lỗi: {quote_of(text)}', quote_of(text))
    return msg.get('result') or {}


def quota_window(w, fallback: str) -> Optional[dict]:
    if not isinstance(w, dict) or w.get('usedPercent') is None:
        return None
    left = max(0.0, min(100.0, 100.0 - float(w['usedPercent'])))
    reset = w.get('resetsAt')
    return {'label': WINDOW_LABEL.get(w.get('windowDurationMins'), fallback), 'left': round(left, 1),
            'resets_at': reset if isinstance(reset, (int, float)) else None}


def parse_quota(result: dict) -> dict:
    """`account/rateLimits/read` → {plan, primary, secondary?}. Free chỉ có primary."""
    rl = result.get('rateLimits') or {}
    q = {'plan': str(rl.get('planType') or result.get('planType') or ''), 'primary': quota_window(rl.get('primary'), 'Quota')}
    second = quota_window(rl.get('secondary'), 'Quota Phụ')
    if second:
        q['secondary'] = second
    return q


async def read_quota(home: Path) -> dict:
    """Quota một hồ sơ. Không lỗi ra ngoài: {error} ('Cần đăng nhập lại' khi token hỏng)."""
    if not (home / 'auth.json').exists():
        return {'error': 'Chưa đăng nhập'}
    try:
        return {**parse_quota(await app_server(home, 'account/rateLimits/read')), 'read_at': time.time()}
    except CodexError as exc:
        return {'error': 'Cần đăng nhập lại' if exc.kind == 'auth' else f'Không đọc được quota: {exc}'}
    except OSError as exc:
        return {'error': f'Không chạy được codex: {exc}'}


def quota_out_until(q: Optional[dict], now: float) -> Optional[float]:
    """Hết 5h hoặc tuần (còn 0%): nghỉ tới lúc reset muộn nhất trong các cửa sổ đã hết."""
    ends = [w['resets_at'] for w in (q or {}).values() if isinstance(w, dict) and w.get('left', 1) <= 0
            and w.get('resets_at') and w['resets_at'] > now]
    return max(ends) if ends else None


# ─── Hồ sơ ────────────────────────────────────────────────────────────────────

class Store:
    def __init__(self, data: Path):
        self.file = data / 'codex_profiles.json'
        self.settings_file = data / 'codex_settings.json'
        self.busy: set[str] = set()
        self.quota: dict[str, tuple[float, dict]] = {}  # id hồ sơ → (lúc đọc, quota)
        self.models: tuple[float, list[dict]] = (0, [])
        self.quota_lock = asyncio.Lock()

    def settings(self) -> dict:
        try:
            d = json.loads(self.settings_file.read_text())
        except (FileNotFoundError, ValueError):
            d = {}
        d = d if isinstance(d, dict) else {}
        return {'model': str(d.get('model') or ''), 'effort': str(d.get('effort') or '')}

    def save_settings(self, **fields) -> dict:
        d = {**self.settings(), **fields}
        self.settings_file.parent.mkdir(parents=True, exist_ok=True)
        self.settings_file.write_text(json.dumps(d, ensure_ascii=False))
        return d

    async def refresh_quotas(self, force: bool = False):
        """Đọc quota song song các hồ sơ đã bật (cache QUOTA_TTL). Hết 5h / tuần: đánh dấu nghỉ tới reset."""
        async with self.quota_lock:  # nhiều lượt gọi cùng lúc: chỉ một lần đọc
            await self._refresh_quotas(force)

    async def _refresh_quotas(self, force: bool):
        now = time.time()
        todo = [p for p in self.load() if p.get('enabled', True)
                and (force or now - self.quota.get(p['id'], (0, None))[0] > QUOTA_TTL)]
        if not todo:
            return
        got = await asyncio.gather(*(read_quota(Path(p['path'])) for p in todo))
        now = time.time()
        for p, q in zip(todo, got):
            self.quota[p['id']] = (now, q)
            until = quota_out_until(q, now)
            if until and (p.get('rest_until') or 0) < until:
                with contextlib.suppress(HTTPException):
                    self.update(p['id'], rest_until=until, error='Hồ sơ Codex hết quota (đọc từ Codex).')

    def left_5h(self, pid: str) -> float:
        q = self.quota.get(pid, (0, {}))[1] or {}
        return float((q.get('primary') or {}).get('left', 50))  # chưa đọc được: xếp giữa

    async def list_models(self) -> list[dict]:
        """Model Codex từ `model/list` (hồ sơ đã đăng nhập đầu tiên đọc được), cache MODELS_TTL."""
        if self.models[1] and time.time() - self.models[0] < MODELS_TTL:
            return self.models[1]
        for p in self.load():
            if not (Path(p['path']) / 'auth.json').exists():
                continue
            try:
                res = await app_server(Path(p['path']), 'model/list', {})
            except (CodexError, OSError):
                continue
            models = [{'id': str(m.get('model') or m.get('id')), 'name': str(m.get('displayName') or m.get('model') or m.get('id')),
                       'default': bool(m.get('isDefault')),
                       'efforts': [str(e.get('reasoningEffort')) for e in m.get('supportedReasoningEfforts') or []
                                   if isinstance(e, dict) and e.get('reasoningEffort')],
                       'default_effort': str(m.get('defaultReasoningEffort') or '')} for m in res.get('data') or [] if m.get('model') or m.get('id')]
            if models:
                self.models = (time.time(), models)
                return models
        return []

    def load(self) -> list[dict]:
        try:
            return json.loads(self.file.read_text())
        except (FileNotFoundError, ValueError):
            return []

    def save(self, items: list[dict]):
        self.file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.file.with_suffix('.tmp')
        tmp.write_text(json.dumps(items, ensure_ascii=False, indent=1))
        tmp.replace(self.file)

    def get(self, pid: str) -> dict:
        p = next((x for x in self.load() if x['id'] == pid), None)
        if p is None:
            raise HTTPException(404, 'Không có hồ sơ Codex này')
        return p

    def update(self, pid: str, **fields) -> dict:
        items = self.load()
        for p in items:
            if p['id'] == pid:
                p.update(fields)
                self.save(items)
                return p
        raise HTTPException(404, 'Không có hồ sơ Codex này')

    def add(self, path: str, label: str = '') -> dict:
        home = Path(os.path.expanduser(path.strip())).resolve()
        if not home.is_dir():
            raise HTTPException(422, f'Không có thư mục «{path}»')
        items = self.load()
        if any(Path(p['path']) == home for p in items):
            raise HTTPException(409, f'Hồ sơ «{home}» đã có trong app')
        entry = {'id': uuid.uuid4().hex[:8], 'path': str(home), 'label': (label.strip() or home.name)[:40],
                 'enabled': True, 'rest_until': None, 'error': '', 'uses': 0, 'last_used': 0, 'added': time.time()}
        self.save([*items, entry])
        return entry

    def remove(self, pid: str):
        self.get(pid)
        self.save([p for p in self.load() if p['id'] != pid])

    def view(self, p: dict, now: Optional[float] = None) -> dict:
        now = time.time() if now is None else now
        info = auth_info(Path(p['path']))
        resting = bool(p.get('rest_until') and p['rest_until'] > now)
        status = ('off' if not p.get('enabled', True) else 'no_login' if not info['login']
                  else 'resting' if resting else 'error' if p.get('error') else 'ready')
        return {**{k: p.get(k) for k in ('id', 'path', 'label', 'enabled', 'error', 'uses', 'last_used')},
                'rest_until': p['rest_until'] if resting else None, 'email': info['email'], 'plan': info['plan'],
                'status': status, 'busy': p['id'] in self.busy, 'quota': self.quota.get(p['id'], (0, None))[1]}

    def listing(self) -> dict:
        views = [self.view(p) for p in self.load()]
        return {'profiles': views, 'ready': sum(v['status'] in ('ready', 'error') for v in views), 'total': len(views)}

    def candidates(self, exclude: set[str]) -> list[dict]:
        """Hồ sơ dùng được (bật, đã đăng nhập, không nghỉ), chưa thử trong lượt này; lỗi lần trước xếp cuối, rồi còn
        nhiều quota 5h hơn (bậc 10%), rồi lâu chưa dùng (xoay vòng)."""
        views = [self.view(p) for p in self.load() if p['id'] not in exclude]
        ok = [v for v in views if v['status'] in ('ready', 'error')]
        return sorted(ok, key=lambda v: (v['status'] == 'error', -(self.left_5h(v['id']) // 10), v.get('last_used') or 0))

    async def acquire(self, exclude: set[str]) -> Optional[dict]:
        while True:
            cands = self.candidates(exclude)
            if not cands:
                return None
            free = next((c for c in cands if c['id'] not in self.busy), None)
            if free:
                self.busy.add(free['id'])
                self.update(free['id'], last_used=time.time())
                return free
            await asyncio.sleep(WAIT_POLL)


_stores: dict[str, Store] = {}


def store_for(data: Path) -> Store:
    key = str(Path(data).resolve())
    if key not in _stores:
        _stores[key] = Store(Path(key))
    return _stores[key]


async def generate(store: Store, prompt: str, refs: dict[str, Path], aspect: str, dest: Path,
                   to_png: Callable[[Path, Path], None], on_profile: Callable[[dict], None] = lambda p: None) -> dict:
    """Vẽ một ảnh, xoay vòng hồ sơ. Trả {seconds, profile: nhãn}. Hết hồ sơ dùng được: CodexError kèm lý do từng hồ sơ."""
    tried: set[str] = set()
    reasons: list[str] = []
    kinds: list[str] = []
    await store.refresh_quotas()
    cfg = store.settings()
    while True:
        prof = await store.acquire(tried)
        if prof is None:
            if not reasons:
                raise CodexError('tool', 'Chưa có hồ sơ Codex nào sẵn sàng (tab Tài khoản → Codex: thêm / bật hồ sơ, '
                                 'hoặc chờ hồ sơ hết nghỉ).')
            kind = 'quota' if all(k == 'quota' for k in kinds) else 'tool'
            raise CodexError(kind, 'Hết hồ sơ Codex dùng được. ' + ' · '.join(reasons), reasons[-1])
        tried.add(prof['id'])
        on_profile(prof)
        try:
            seconds = await run_once(Path(prof['path']), prompt, refs, aspect, dest, to_png, cfg['model'], cfg['effort'])
        except CodexError as exc:
            if exc.kind == 'quota':
                store.update(prof['id'], rest_until=exc.reset or time.time() + REST_DEFAULT, error=str(exc))
                store.quota.pop(prof['id'], None)  # lần sau đọc lại quota thật
            else:
                store.update(prof['id'], error=str(exc))
            if exc.kind in ('refusal', 'timeout'):
                raise
            reasons.append(f"{prof['label']}: {exc}")
            kinds.append(exc.kind)
            continue
        finally:
            store.busy.discard(prof['id'])
        cur = store.get(prof['id'])
        store.update(prof['id'], error='', rest_until=None, uses=int(cur.get('uses') or 0) + 1)
        return {'seconds': seconds, 'profile': prof['label']}


# ─── Đăng nhập hồ sơ mới ──────────────────────────────────────────────────────

def register_switcher(root: Path, home: Path, label: str, email: str):
    """Thêm hồ sơ mới vào `<gốc>/profiles.json` của công cụ codex-profile (nếu có file), cùng dạng các dòng sẵn có."""
    meta = root / 'profiles.json'
    if not meta.is_file():
        return
    try:
        d = json.loads(meta.read_text())
    except ValueError:
        return
    profiles = d.get('profiles') if isinstance(d, dict) else None
    if not isinstance(profiles, list) or any(p.get('dir') == str(home) for p in profiles if isinstance(p, dict)):
        return
    ids = [int(p['id']) for p in profiles if isinstance(p, dict) and str(p.get('id', '')).isdigit()]
    profiles.append({'id': str(max(ids, default=0) + 1), 'name': label, 'alias': label, 'email': email,
                     'dir': str(home), 'created_at': int(time.time())})
    tmp = meta.with_suffix('.tmp')
    tmp.write_text(json.dumps(d, ensure_ascii=False, indent=2))
    tmp.replace(meta)


class Logins:
    def __init__(self, store: Store):
        self.store = store
        self.items: dict[str, dict] = {}
        self.procs: dict[str, asyncio.subprocess.Process] = {}

    def public(self, lid: str) -> dict:
        x = self.items[lid]
        return {k: x.get(k) for k in ('id', 'label', 'path', 'status', 'url', 'code', 'error', 'profile', 'started')}

    async def start(self, label: str) -> dict:
        label = (label or '').strip()
        if not LABEL_OK.match(label):
            raise HTTPException(422, 'Nhãn chỉ gồm chữ, số, dấu cách, chấm, gạch (tối đa 40 ký tự)')
        home = PROFILES_ROOT / label
        if (home / 'auth.json').exists():
            raise HTTPException(409, f'Thư mục «{home}» đã đăng nhập, dùng "Thêm bằng đường dẫn"')
        if any(x['path'] == str(home) and x['status'] == 'waiting' for x in self.items.values()):
            raise HTTPException(409, 'Đang đăng nhập hồ sơ này')
        created = not home.exists()
        home.mkdir(parents=True, exist_ok=True)
        lid = uuid.uuid4().hex[:8]
        self.items[lid] = {'id': lid, 'label': label, 'path': str(home), 'status': 'waiting', 'url': '', 'code': '',
                           'error': '', 'profile': None, 'started': time.time(), 'created': created}
        proc = await asyncio.create_subprocess_exec(codex_bin(), 'login', '--device-auth',
                                                    env={**os.environ, 'CODEX_HOME': str(home)},
                                                    stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
                                                    stderr=asyncio.subprocess.STDOUT, start_new_session=True)
        self.procs[lid] = proc
        asyncio.get_running_loop().create_task(self._watch(lid, proc, home))
        for _ in range(100):  # chờ tới khi Codex in link + mã (thường < 2 giây)
            if self.items[lid]['code'] or self.items[lid]['status'] != 'waiting':
                break
            await asyncio.sleep(0.05)
        return self.public(lid)

    async def _watch(self, lid: str, proc, home: Path):
        x = self.items[lid]

        async def read():
            async for raw in proc.stdout:
                line = scrub(raw.decode(errors='replace'))
                url = re.search(r'https://\S+', line)
                if url and not x['url']:
                    x['url'] = url.group(0).rstrip('.,)')
                code = re.search(r'\b[A-Z0-9]{4}-[A-Z0-9]{4,6}\b', line)
                if code and not x['code']:
                    x['code'] = code.group(0)
            await proc.wait()

        try:
            await asyncio.wait_for(read(), LOGIN_TIMEOUT)
        except asyncio.TimeoutError:
            await _kill(proc)
            if x['status'] == 'waiting':
                x.update(status='failed', error=f'Quá {LOGIN_TIMEOUT // 60} phút chưa đăng nhập xong')
        if x['status'] == 'waiting':
            info = auth_info(home)
            if info['login']:
                try:
                    prof = self.store.add(str(home), x['label'])
                except HTTPException:  # đã có trong app (đăng nhập lại): giữ dòng cũ
                    prof = next(p for p in self.store.load() if Path(p['path']) == home.resolve())
                    self.store.update(prof['id'], error='', rest_until=None)
                register_switcher(PROFILES_ROOT, home, x['label'], info['email'])
                x.update(status='done', profile=prof['id'], email=info['email'], plan=info['plan'])
            else:
                x.update(status='failed', error='Codex dừng mà chưa có auth.json (chưa đăng nhập xong)')
        if x['status'] != 'done' and x['created'] and not (home / 'auth.json').exists():
            shutil.rmtree(home, ignore_errors=True)  # thư mục do app vừa tạo, chưa đăng nhập: dọn
        self.procs.pop(lid, None)

    async def cancel(self, lid: str) -> dict:
        if lid not in self.items:
            raise HTTPException(404, 'Không có lượt đăng nhập này')
        if self.items[lid]['status'] == 'waiting':
            self.items[lid]['status'] = 'cancelled'
            proc = self.procs.get(lid)
            if proc:
                await _kill(proc)
        return self.public(lid)


class ProfileIn(BaseModel):
    path: str = Field(..., min_length=1, max_length=500)
    label: str = Field('', max_length=40)


class ProfilePatch(BaseModel):
    enabled: Optional[bool] = None
    label: Optional[str] = Field(None, max_length=40)


class SettingsIn(BaseModel):
    model: str = Field('', max_length=80, pattern=r'^[\w.:/-]*$')
    effort: str = Field('', max_length=20, pattern=r'^[a-z]*$')


class LoginIn(BaseModel):
    label: str = Field(..., max_length=40)


def create_router(data: Path) -> APIRouter:
    router = APIRouter(prefix='/codex')  # gắn dưới router /api/images của image_gen
    store = store_for(data)
    logins = Logins(store)

    @router.get('/profiles')
    async def profiles(refresh: bool = False):
        await store.refresh_quotas(force=refresh)
        return store.listing()

    @router.get('/models')
    async def models():
        return {'models': await store.list_models(), **store.settings()}

    @router.get('/settings')
    async def get_settings():
        return store.settings()

    @router.put('/settings')
    async def put_settings(body: SettingsIn):
        return store.save_settings(model=body.model.strip(), effort=body.effort)

    @router.post('/profiles')
    async def add_profile(body: ProfileIn):
        return store.view(store.add(body.path, body.label))

    @router.patch('/profiles/{pid}')
    async def patch_profile(pid: str, body: ProfilePatch):
        fields = {k: v for k, v in body.model_dump().items() if v is not None}
        if 'label' in fields:
            fields['label'] = fields['label'].strip() or store.get(pid)['label']
        if fields.get('enabled'):
            fields.update(rest_until=None, error='')  # bật lại = thử lại ngay
        return store.view(store.update(pid, **fields))

    @router.delete('/profiles/{pid}')
    async def delete_profile(pid: str):
        """Chỉ xoá khỏi app, không đụng thư mục hồ sơ."""
        store.remove(pid)
        return {'ok': True}

    @router.post('/login')
    async def login(body: LoginIn):
        return await logins.start(body.label)

    @router.get('/login/{lid}')
    async def login_state(lid: str):
        if lid not in logins.items:
            raise HTTPException(404, 'Không có lượt đăng nhập này')
        return logins.public(lid)

    @router.delete('/login/{lid}')
    async def login_cancel(lid: str):
        return await logins.cancel(lid)

    return router
