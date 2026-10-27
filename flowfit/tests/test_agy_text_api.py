"""POST /api/agy/text: Kịch bản AI của app gọi agy qua run_agy, chung hàng đợi với storyboard / QC (#48)."""
import asyncio
import base64
import importlib.util
import json
import stat
import sys
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from test_storyboard_api import BODY, clip, storyboard  # noqa: E402

# agy giả: ghi thời điểm bắt đầu / kết thúc, --gemini_dir, cwd, file; ngủ 0.4s để hai lệnh chồng nhau nếu không xếp hàng.
FAKE_AGY = f"""#!{sys.executable}
import json, os, sys, time
folder = os.environ["FAKE_AGY_DIR"]
prompt = sys.argv[sys.argv.index("-p") + 1]
start = time.time()
time.sleep(0.4)
kind = "script" if prompt.startswith("KICH_BAN") else "storyboard"
with open(os.path.join(folder, "calls.jsonl"), "a") as f:
    f.write(json.dumps({{"kind": kind, "start": start, "end": time.time(),
                        "model": sys.argv[sys.argv.index("--model") + 1],
                        "gemini_dir": sys.argv[sys.argv.index("--gemini_dir") + 1],
                        "cwd": os.getcwd(), "files": sorted(os.listdir("."))}}) + "\\n")
response = "Cảnh 1 cận son\\nCảnh 2 tô son" if kind == "script" else open(os.path.join(folder, "storyboard.txt")).read()
print(json.dumps({{"status": "SUCCESS", "response": response}}))
"""


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("KOL_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.syspath_prepend(str(ROOT))
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path / "home"))
    spec = importlib.util.spec_from_file_location("flowfit_server_agy_text_test", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    uploads = module.DATA / "uploads"
    (uploads / "kol.jpg").write_bytes(b"kol")
    (uploads / "dress.jpg").write_bytes(b"dress")
    (tmp_path / "storyboard.txt").write_text(storyboard([clip(1), clip(2)]))
    agy = tmp_path / "agy"
    agy.write_text(FAKE_AGY)
    agy.chmod(agy.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setattr(module.AI, "AGY_BIN", str(agy))
    monkeypatch.setattr(module.AI, "_lock", asyncio.Lock())  # khóa gắn event loop: mỗi test một khóa mới
    monkeypatch.setenv("FAKE_AGY_DIR", str(tmp_path))

    def calls() -> list[dict]:
        path = tmp_path / "calls.jsonl"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=module.app), base_url="http://flowfit", timeout=30)
    return module, client, calls


SCRIPT = {"prompt": "KICH_BAN viết 2 cảnh son", "model": "gemini-3.8-flash-medium", "timeout": 120,
          "images": [{"name": "sanpham_1.png", "b64": base64.b64encode(b"png").decode()}]}


@pytest.mark.asyncio
async def test_script_and_storyboard_sent_together_run_one_after_another(api):
    module, client, calls = api
    async with client:
        script, board = await asyncio.gather(client.post("/api/agy/text", json=SCRIPT),
                                             client.post("/api/storyboard", json=BODY))
    assert script.status_code == 200, script.text
    assert script.json() == {"response": "Cảnh 1 cận son\nCảnh 2 tô son"}
    assert board.status_code == 200, board.text
    assert len(board.json()["scenes"]) == 2
    first, second = sorted(calls(), key=lambda c: c["start"])
    assert {first["kind"], second["kind"]} == {"script", "storyboard"}
    assert first["end"] <= second["start"], "hai lệnh agy chồng thời gian"


@pytest.mark.asyncio
async def test_script_runs_with_own_temporary_gemini_dir_and_workspace_is_removed(api):
    module, client, calls = api
    async with client:
        r = await client.post("/api/agy/text", json=SCRIPT)
    assert r.status_code == 200, r.text
    [call] = calls()
    work, gemini = Path(call["cwd"]), Path(call["gemini_dir"])
    assert gemini.is_relative_to(work) and gemini != Path.home() / ".gemini"
    assert call["model"] == "gemini-3.8-flash-medium"
    assert "sanpham_1.png" in call["files"]
    assert not work.exists() and not gemini.exists()


@pytest.mark.asyncio
async def test_bad_input_and_agy_failure_return_clear_vietnamese_errors(api, monkeypatch):
    module, client, calls = api
    async with client:
        empty = await client.post("/api/agy/text", json={"prompt": "  "})
        bad_name = await client.post("/api/agy/text", json={**SCRIPT, "images": [{"name": "../x.png", "b64": ""}]})

        async def broken(*args, **kwargs):
            raise module.AI.DirectorError("AGYXT quá thời gian")
        monkeypatch.setattr(module.AI, "run_agy", broken)
        failed = await client.post("/api/agy/text", json=SCRIPT)
    assert empty.status_code == 400 and "prompt" in empty.json()["detail"]
    assert bad_name.status_code == 400 and "ảnh" in bad_name.json()["detail"]
    assert failed.status_code == 502 and "quá thời gian" in failed.json()["detail"]


@pytest.mark.asyncio
async def test_unexpected_error_returns_vietnamese_detail_without_traceback(api, monkeypatch):
    module, client, calls = api

    async def broken(*args, **kwargs):
        raise RuntimeError("Traceback boom")
    monkeypatch.setattr(module.AI, "run_agy", broken)
    async with client:
        r = await client.post("/api/agy/text", json=SCRIPT)
        status = (await client.get("/api/status")).json()
    assert r.status_code == 500
    assert "agy" in r.json()["detail"] and "Traceback" not in r.json()["detail"]
    assert status["agy_waiting"] == 0


@pytest.mark.asyncio
async def test_status_counts_script_requests_waiting_for_agy(api):
    module, client, calls = api
    async with client:
        assert (await client.get("/api/status")).json()["agy_waiting"] == 0
        await module.AI._lock.acquire()
        try:
            pending = asyncio.ensure_future(client.post("/api/agy/text", json=SCRIPT))
            for _ in range(50):
                if (await client.get("/api/status")).json()["agy_waiting"] == 1:
                    break
                await asyncio.sleep(0.02)
            assert (await client.get("/api/status")).json()["agy_waiting"] == 1
        finally:
            module.AI._lock.release()
        assert (await pending).status_code == 200
        assert (await client.get("/api/status")).json()["agy_waiting"] == 0
