"""Phiên agy giữ sẵn cho agent dựng (#106): mỗi model một tiến trình agy stream-json chạy nền.

Lệnh agy mới mỗi tin tốn ~10 s khởi tạo; phiên giữ sẵn trả một lượt ~5 s.
- Phiên nằm trong workspace tạm riêng (agy_workspace) có `.agents/agents/router.md`: không công cụ, không file.
- Một lượt một lúc trên mỗi phiên (khóa riêng của phiên, không dùng `director._lock`).
- Phiên chết / quá giờ / status != SUCCESS: đóng phiên, lượt đó chạy `run_agy` như cũ; tin sau mở phiên mới.
- Sau MAX_TURNS lượt thì mở phiên mới (hội thoại trong phiên dài dần).
- Hủy lượt / tắt app: kill cả nhóm tiến trình của phiên.
- Phiên `viewer` (#142, Tạo ảnh): lượt kèm ảnh, ảnh mở bằng view_file theo đường dẫn tuyệt đối (không chép vào phiên);
  ít lượt hơn (VIEWER_TURNS) để ảnh của job trước không lẫn vào job sau. Hỏng thì `exec_agy` như cũ.
- #152 Tạo ảnh: phiên `describe` (mô tả một ảnh tham chiếu khi thả vào ô) và phiên `writer` (viết prompt chỉ bằng chữ,
  không công cụ, `ask_text`). Mỗi tin là một việc mới; DESCRIBE_TURNS / WRITER_TURNS lượt thì mở phiên mới.
Tắt hẳn: FLOWFIT_AGY_SESSION=0.
"""
import asyncio
import json
import os
import signal
import sys
from contextlib import ExitStack
from pathlib import Path

import director as AI
from agy_workspace import agy_workspace, cleanup_wrapper_marker

MAX_TURNS = 20
START_TIMEOUT = 60  # lượt mồi lúc mở phiên
ROUTER = """---
name: router
description: Trả lời ngắn, chỉ văn bản hoặc JSON, không dùng công cụ.
tools: []
inheritCustomizations: false
---
Bạn trả lời ngắn gọn đúng yêu cầu. Không dùng công cụ, không đọc file.
"""
VIEWER_TURNS = int(os.environ.get('FLOWFIT_AGY_VIEWER_TURNS', '2'))
VIEWER_EFFORT = os.environ.get('FLOWFIT_AGY_VIEWER_EFFORT', '')  # model có sẵn mức effort trong tên: --effort xung đột
VIEWER = """---
name: viewer
description: Xem ảnh được chỉ định bằng view_file, trả lời đúng định dạng yêu cầu.
inheritCustomizations: false
---
Chỉ dùng công cụ view_file để xem ảnh theo đường dẫn tuyệt đối được ghi trong tin. Không tạo, sửa, xoá file, không chạy lệnh,
không dùng công cụ khác. Mỗi tin là một việc mới: bỏ qua ảnh và yêu cầu của các tin trước.
"""
WRITER = """---
name: writer
description: Viết prompt ảnh chỉ từ chữ trong tin, trả JSON, không dùng công cụ.
tools: []
inheritCustomizations: false
---
Bạn viết đúng yêu cầu trong tin, chỉ bằng chữ. Không dùng công cụ, không đọc file. Mỗi tin là một việc mới: bỏ qua mẫu,
ảnh và yêu cầu của các tin trước.
"""
DESCRIBE_TURNS = int(os.environ.get('FLOWFIT_AGY_DESCRIBE_TURNS', '6'))
WRITER_TURNS = int(os.environ.get('FLOWFIT_AGY_WRITER_TURNS', '8'))
AGENTS = {'router': ROUTER, 'viewer': VIEWER, 'describe': VIEWER.replace('name: viewer', 'name: describe', 1), 'writer': WRITER}


def enabled() -> bool:
    return os.environ.get('FLOWFIT_AGY_SESSION', '1') != '0'


class Session:
    def __init__(self, model: str, agent: str = 'router'):
        self.model = model
        self.agent = agent
        self.max_turns = {'viewer': VIEWER_TURNS, 'describe': DESCRIBE_TURNS, 'writer': WRITER_TURNS}.get(agent, MAX_TURNS)
        self.lock = asyncio.Lock()
        self.proc = None
        self.turns = 0
        self.stack = None

    def alive(self) -> bool:
        return self.proc is not None and self.proc.returncode is None

    async def start(self):
        """Mở tiến trình rồi chạy một lượt mồi: agy khởi tạo xong trước khi tin thật tới. Gọi khi đang giữ khóa."""
        stack = ExitStack()
        work, gemini = stack.enter_context(agy_workspace({}))
        self.stack = stack
        agents = work / '.agents' / 'agents'
        agents.mkdir(parents=True)
        (agents / f'{self.agent}.md').write_text(AGENTS[self.agent])
        effort = ['--effort', VIEWER_EFFORT] if self.agent in ('viewer', 'describe') and VIEWER_EFFORT else []
        self.proc = await asyncio.create_subprocess_exec(
            AI.AGY_BIN, '--gemini_dir', str(gemini), '--app_data_dir', 'antigravity-cli', '--print=',
            '--agent', self.agent, '--input-format', 'stream-json', '--output-format', 'stream-json',
            '--model', AI.model_id(self.model), '--dangerously-skip-permissions', '--disable-slash-commands', *effort,
            cwd=work, env=AI.agy_env(), stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL, start_new_session=True, limit=16 * 1024 * 1024)
        self.turns = 0
        await asyncio.wait_for(self.turn('ok'), START_TIMEOUT)

    async def exited(self):
        """proc.wait() còn chờ cả ống stdout (Python 3.12) nên đọc mã thoát trực tiếp."""
        while self.proc.returncode is None:
            await asyncio.sleep(0.2)

    async def turn(self, prompt: str) -> str:
        self.turns += 1
        line = json.dumps({'event': 'user', 'message': {'role': 'user', 'content': prompt}}, ensure_ascii=False)
        self.proc.stdin.write(line.encode() + b'\n')
        await self.proc.stdin.drain()
        exited, read = asyncio.ensure_future(self.exited()), None
        try:  # agy thoát mà tiến trình con còn giữ stdout thì readline không bao giờ hết: chờ cả hai
            while True:
                read = asyncio.ensure_future(self.proc.stdout.readline())
                await asyncio.wait({read, exited}, return_when=asyncio.FIRST_COMPLETED)
                raw = read.result() if read.done() else b''
                if not raw:
                    raise AI.DirectorError('Phiên agy đóng giữa lượt')
                try:
                    event = json.loads(raw)
                except ValueError:
                    continue
                if isinstance(event, dict) and event.get('event') == 'result':
                    result = event.get('result') or {}
                    if result.get('status') != 'SUCCESS':
                        raise AI.DirectorError(f'Phiên agy lỗi: {str(result)[:300]}')
                    return result.get('response', '')
        finally:
            exited.cancel()
            if read is not None:
                read.cancel()

    async def ask(self, prompt: str, timeout: float) -> str:
        """Một lượt trên phiên; lỗi gì cũng đóng phiên rồi báo DirectorError (hủy thì đóng phiên, hủy tiếp)."""
        async with self.lock:
            try:
                if not self.alive():
                    await self.close()
                    await self.start()
                answer = await asyncio.wait_for(self.turn(prompt), timeout)
            except Exception as exc:
                await self.close()
                raise AI.DirectorError(f'{type(exc).__name__}: {exc}') from exc
            except BaseException:
                await self.close()
                raise
            if self.turns >= self.max_turns:
                await self.close()
                task = asyncio.get_running_loop().create_task(warm([self.model], self.agent))  # mở phiên mới ngay, tin sau khỏi chờ
                _background.add(task)
                task.add_done_callback(_background.discard)
            return answer

    async def close(self):
        proc, self.proc = self.proc, None
        if proc is not None:
            try:  # cả khi agy đã thoát: tiến trình con còn sót trong nhóm cũng phải chết
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.stdin.close()
            await proc.wait()
            cleanup_wrapper_marker(proc.pid)
        stack, self.stack = self.stack, None
        if stack is not None:
            stack.close()


_sessions: dict[str, Session] = {}
_background: set[asyncio.Task] = set()


def session(model: str, agent: str = 'router') -> Session:
    key = model if agent == 'router' else f'{agent}:{model}'
    if key not in _sessions:
        _sessions[key] = Session(model, agent)
    return _sessions[key]


async def warm(models: list[str], agent: str = 'router'):
    """Mở sẵn phiên cho từng model (bỏ qua model đang có phiên). Lỗi: bỏ qua, tin chat tự mở lại hoặc chạy lệnh cũ."""
    if not enabled():
        return
    for model in models:
        s = session(model, agent)
        async with s.lock:
            if s.alive():
                continue
            try:
                await s.start()
            except Exception as exc:  # noqa: BLE001 — chỉ là mở sẵn
                await s.close()
                print(f'Không mở sẵn được phiên agy {model}: {exc}', file=sys.stderr)
            except BaseException:  # bị hủy giữa lúc mở (tắt app): đóng phiên, không để agy mồ côi
                await s.close()
                raise


async def ask(prompt: str, model: str, timeout: float) -> str:
    """Một lượt không kèm file: qua phiên giữ sẵn; phiên hỏng thì chạy `run_agy` một lần như cũ."""
    if enabled():
        try:
            return await session(model).ask(prompt, timeout)
        except AI.DirectorError as exc:
            print(f'Phiên agy {model} hỏng, chạy lệnh agy riêng: {exc}', file=sys.stderr)
    return await AI.run_agy(prompt, {}, model, timeout=timeout)


async def ask_text(prompt: str, files: dict, model: str, timeout: float | None = None) -> str:
    """Lượt chỉ chữ qua phiên `writer` (#152); phiên hỏng thì `exec_agy` không file một lần. Runner của `ask_json`
    (`files` phải rỗng: bước viết prompt không gửi ảnh)."""
    if files:
        raise ValueError('ask_text không gửi file')
    if enabled():
        try:
            return await session(model, 'writer').ask(prompt, timeout or AI.AGY_TIMEOUT)
        except AI.DirectorError as exc:
            print(f'Phiên agy writer {model} hỏng, chạy lệnh agy riêng: {exc}', file=sys.stderr)
    return await AI.exec_agy(prompt, {}, model, timeout=timeout)


async def ask_files(prompt: str, files: dict, model: str, timeout: float | None = None, agent: str = 'viewer') -> str:
    """Lượt kèm ảnh (`files` tên → đường dẫn) qua phiên `agent` (`viewer` / `describe`); phiên hỏng thì `exec_agy`
    một lần như cũ.

    Cùng chữ ký runner của `director.ask_json`. Không giữ `director._lock` (dịch vụ ảnh tự giới hạn)."""
    if enabled():
        listing = '\n'.join(f'- `{name}`: {Path(path).resolve()}' for name, path in files.items())
        # đo thật 29/10: xem lần lượt từng ảnh thêm ~3.5 s mỗi ảnh
        text = (f'{prompt}\n\n# ĐƯỜNG DẪN ẢNH\n\nGọi view_file cho TẤT CẢ ảnh dưới đây trong cùng một bước (gọi song song, '
                f'không xem lần lượt), rồi trả lời ngay, không gọi công cụ nào khác:\n{listing}')
        try:
            return await session(model, agent).ask(text, timeout or AI.AGY_TIMEOUT)
        except AI.DirectorError as exc:
            print(f'Phiên agy {agent} {model} hỏng, chạy lệnh agy riêng: {exc}', file=sys.stderr)
    return await AI.exec_agy(prompt, files, model, timeout=timeout)


async def close_all():
    background = list(_background)  # phiên đang mở lại ở nền (hết lượt) phải dừng trước, kẻo mở xong sau khi đóng
    for task in background:
        task.cancel()
    if background:
        await asyncio.gather(*background, return_exceptions=True)
    for s in list(_sessions.values()):
        await s.close()
