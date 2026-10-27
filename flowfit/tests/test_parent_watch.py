"""parent_watch: tự tắt khi app cha chết (#57)."""
import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from parent_watch import watch_parent  # noqa: E402


def run(interval, on_dead, timeout=0.5):
    async def main():
        try:
            await asyncio.wait_for(watch_parent(interval, on_dead), timeout)
        except asyncio.TimeoutError:
            pass
    asyncio.run(main())


def test_no_env_returns_immediately(monkeypatch):
    monkeypatch.delenv('FLOWFIT_PARENT_PID', raising=False)
    calls = []
    run(0.01, lambda: calls.append(1))
    assert calls == []


def test_parent_alive_keeps_running(monkeypatch):
    monkeypatch.setenv('FLOWFIT_PARENT_PID', str(os.getppid()))
    calls = []
    run(0.01, lambda: calls.append(1), timeout=0.2)
    assert calls == []


def test_parent_gone_calls_on_dead(monkeypatch):
    monkeypatch.setenv('FLOWFIT_PARENT_PID', str(os.getppid() + 999999))
    calls = []
    run(0.01, lambda: calls.append(1))
    assert calls == [1]
