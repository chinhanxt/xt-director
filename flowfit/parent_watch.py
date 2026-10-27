"""Tự tắt FlowFit khi app EM BÔNG (tiến trình cha) chết đột ngột (#57).

App truyền PID của nó qua FLOWFIT_PARENT_PID. Mỗi `interval` giây kiểm tra:
cha chết thì tiến trình bị nhận nuôi, getppid() đổi → tắt cả nhóm tiến trình
(uvicorn + agy, ffmpeg… con của nó). Không có biến môi trường thì không làm gì.
"""
import asyncio
import os
import signal


def _shutdown_group():
    group = os.getpgrp()
    os.killpg(group, signal.SIGTERM)
    return group


async def watch_parent(interval=5.0, on_dead=None):
    try:
        parent = int(os.environ.get('FLOWFIT_PARENT_PID') or 0)
    except ValueError:
        return
    if parent <= 0:
        return
    while True:
        await asyncio.sleep(interval)
        if os.getppid() != parent:
            if on_dead:
                on_dead()
                return
            group = _shutdown_group()
            # uvicorn tắt êm; còn kẹt (kết nối treo, con bỏ qua SIGTERM) thì giết hẳn
            await asyncio.sleep(3)
            os.killpg(group, signal.SIGKILL)
            return
