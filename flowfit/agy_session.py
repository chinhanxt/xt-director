"""Phiên agy giữ sẵn cho agent dựng (#106): mỗi model một tiến trình agy stream-json chạy nền.

Lệnh agy mới mỗi tin tốn ~10 s khởi tạo; phiên giữ sẵn trả một lượt ~5 s.
- Phiên nằm trong workspace tạm riêng (agy_workspace) có `.agents/agents/router.md`: không công cụ, không file.
- Một lượt một lúc trên mỗi phiên (khóa riêng của phiên, không dùng `director._lock`).
- Phiên chết / quá giờ / status != SUCCESS: đóng phiên, lượt đó chạy `run_agy` như cũ; tin sau mở phiên mới.
- Sau MAX_TURNS lượt thì mở phiên mới (hội thoại trong phiên dài dần).
- Hủy lượt / tắt app: kill cả nhóm tiến trình của phiên.
Tắt hẳn: FLOWFIT_AGY_SESSION=0.
"""
import asyncio
import json
import os
import signal
import sys
from contextlib import ExitStack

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


def enabled() -> bool:
    return os.environ.get('FLOWFIT_AGY_SESSION', '1') != '0'


class Session:
    def __init__(self, model: str):
        self.model = model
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
        (agents / 'router.md').write_text(ROUTER)
        self.proc = await asyncio.create_subprocess_exec(
            AI.AGY_BIN, '--gemini_dir', str(gemini), '--app_data_dir', 'antigravity-cli', '--print=',
            '--agent', 'router', '--input-format', 'stream-json', '--output-format', 'stream-json',
            '--model', AI.model_id(self.model), '--dangerously-skip-permissions', '--disable-slash-commands',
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
            if self.turns >= MAX_TURNS:
                await self.close()
                task = asyncio.get_running_loop().create_task(warm([self.model]))  # mở phiên mới ngay, tin sau khỏi chờ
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


def session(model: str) -> Session:
    return _sessions.setdefault(model, Session(model))


async def warm(models: list[str]):
    """Mở sẵn phiên cho từng model (bỏ qua model đang có phiên). Lỗi: bỏ qua, tin chat tự mở lại hoặc chạy lệnh cũ."""
    if not enabled():
        return
    for model in models:
        s = session(model)
        async with s.lock:
            if s.alive():
                continue
            try:
                await s.start()
            except Exception as exc:  # noqa: BLE001 — chỉ là mở sẵn
                await s.close()
                print(f'Không mở sẵn được phiên agy {model}: {exc}', file=sys.stderr)


async def ask(prompt: str, model: str, timeout: float) -> str:
    """Một lượt không kèm file: qua phiên giữ sẵn; phiên hỏng thì chạy `run_agy` một lần như cũ."""
    if enabled():
        try:
            return await session(model).ask(prompt, timeout)
        except AI.DirectorError as exc:
            print(f'Phiên agy {model} hỏng, chạy lệnh agy riêng: {exc}', file=sys.stderr)
    return await AI.run_agy(prompt, {}, model, timeout=timeout)


async def close_all():
    for s in list(_sessions.values()):
        await s.close()
