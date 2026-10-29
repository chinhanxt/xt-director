"""flowfit/server.py: không còn Google Flow, ghép clip, worker và khởi động uvicorn (#9)."""
import asyncio
import importlib.util
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from fastapi import HTTPException

ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / "server.py"


def clip(path: Path, seconds: float, color: str = "gray"):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"color=c={color}:s=180x320:r=24:d={seconds}",
                    "-f", "lavfi", "-i", f"sine=d={seconds}", "-shortest", "-pix_fmt", "yuv420p", str(path)], check=True)


@pytest.fixture
def studio(monkeypatch, tmp_path):
    monkeypatch.setenv("KOL_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.syspath_prepend(str(ROOT))
    spec = importlib.util.spec_from_file_location("flowfit_server_test", SERVER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "OUT", tmp_path)
    monkeypatch.setattr(module, "DATA", tmp_path)
    monkeypatch.setattr(module, "save_db", lambda: None)
    batch = {"id": "batch", "kol": {"image": "kol.jpg"}, "videos": []}
    video = {"id": "video", "status": "review", "scenes": [{"status": "done", "video": "/files/scene.mp4"}]}
    batch["videos"].append(video)
    monkeypatch.setattr(module, "db", {"batches": [batch]})
    (tmp_path / "batch").mkdir()
    return module, batch, video


def test_server_has_no_google_flow_code():
    text = SERVER.read_text(encoding="utf-8")
    assert not re.search(r"FLOW_API|flow_upload|flow_image|/api/flow/|flow_accounts|Postproduction|\bfk\(", text)


def test_assemble_joins_two_clips_into_one_mp4_of_total_length(studio, tmp_path):
    module, _, _ = studio
    a, b, out = tmp_path / "a.mp4", tmp_path / "b.mp4", tmp_path / "final.mp4"
    clip(a, 1.0, "red")
    clip(b, 1.5, "blue")
    module.assemble([(a, "cut"), (b, "cut")], out)
    assert abs(module.probe_duration(out) - 2.5) < 0.1


def test_worker_does_not_start_a_second_assembly(studio):
    module, batch, video = studio
    video["status"] = "assembling"
    assert module.next_step() is None


def test_agent_batch_auto_assembles_when_all_scenes_done(studio):
    module, batch, video = studio
    batch["auto_assemble"] = True
    video["status"] = "producing"
    assert module.next_step() == (module.step_assemble, (batch, video))


def test_scene_without_clip_waits_instead_of_calling_a_media_engine(studio):
    module, batch, video = studio
    video["status"] = "producing"
    video["scenes"][0].update(status="pending", idx=0)
    assert module.next_step() is None


@pytest.mark.asyncio
async def test_duplicate_assembly_request_returns_conflict(studio, monkeypatch):
    module, batch, video = studio
    started, release = asyncio.Event(), asyncio.Event()

    async def blocked_thread(fn, segments, dst):
        started.set()
        await release.wait()
        dst.write_bytes(b"complete-video")

    monkeypatch.setattr(module.asyncio, "to_thread", blocked_thread)
    first = asyncio.create_task(module.assemble_video("batch", "video"))
    await started.wait()
    try:
        with pytest.raises(HTTPException) as error:
            await asyncio.wait_for(module.assemble_video("batch", "video"), 0.2)
        assert error.value.status_code == 409
    finally:
        release.set()
        await first


@pytest.mark.asyncio
async def test_failed_reassembly_preserves_previous_final(studio, monkeypatch):
    module, batch, video = studio
    final = module.OUT / "batch" / "final_video.mp4"
    final.write_bytes(b"previous-good-video")

    def fail(segments, dst):
        dst.write_bytes(b"incomplete")
        raise RuntimeError("encoder failed")

    monkeypatch.setattr(module, "assemble", fail)
    with pytest.raises(HTTPException):
        await module.assemble_video("batch", "video")
    assert final.read_bytes() == b"previous-good-video"


@pytest.mark.asyncio
async def test_agent_batch_creation_is_idempotent_after_lost_link(studio):
    module, _, _ = studio
    (module.DATA / "uploads").mkdir()
    (module.DATA / "uploads" / "product.jpg").write_bytes(b"jpeg")
    body = module.BatchIn(skill_id="review", agent_session_id="session:0", auto_assemble=True,
                          products=[{"images": ["/files/uploads/product.jpg"]}])
    first = await module.create_batch(body)
    second = await module.create_batch(body)
    assert first["id"] == second["id"]
    assert len([b for b in module.db["batches"] if b.get("agent_session_id") == "session:0"]) == 1


@pytest.mark.asyncio
async def test_failed_step_marks_scene_error_without_flow_retry(studio):
    module, batch, video = studio
    video.update(status="producing", log=[], errors=0)

    async def broken(*args):
        raise RuntimeError("encoder failed")

    await module.run_step(broken, (batch, video))
    assert video["errors"] == 1 and "encoder failed" in video["log"][-1]
    assert module.state["busy"] is None


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_uvicorn_serves_status_and_skills(tmp_path):
    port = free_port()
    env = {**os.environ, "KOL_DATA_DIR": str(tmp_path / "data")}
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", str(port)],
                            cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        base, status = f"http://127.0.0.1:{port}", None
        for _ in range(100):
            try:
                status = httpx.get(base + "/api/status", timeout=1)
                break
            except httpx.TransportError:
                assert proc.poll() is None, proc.stdout.read().decode()
                time.sleep(0.1)
        assert status is not None and status.status_code == 200
        assert "active" in status.json()
        skills = httpx.get(base + "/api/skills", timeout=5)
        assert skills.status_code == 200 and len(skills.json()) == 13
    finally:
        proc.terminate()
        proc.wait(timeout=10)


@pytest.mark.asyncio
async def test_batch_sensitive_flag_reaches_director_and_replan(studio, monkeypatch):
    """#122: lô có cờ sensitive thì đạo diễn và Làm lại cảnh dùng cùng cờ + nhóm; lô cũ không cờ = tắt."""
    module, batch, video = studio
    seen = []

    async def direct(*a, sensitive=False, **k):
        seen.append(("direct", sensitive))
        return {"kol_bible": "k", "product_bible": "p", "sensitive_group": "swimwear" if sensitive else None,
                "scenes": [{"transition": "start", "video_prompt": "v"}]}

    async def replan(*a, sensitive=False, **k):
        seen.append(("replan", sensitive, a[1].get("sensitive_group")))
        return {"redo": "video", "video_prompt": "v", "diagnosis": "d"}

    monkeypatch.setattr(module.AI, "direct", direct)
    monkeypatch.setattr(module.AI, "replan", replan)
    monkeypatch.setattr(module, "continuity_profile", lambda b, v: {})
    for flag in (None, True):
        b = {"id": "batch", "skill_id": "kol", "prompt": "bikini", "scenes": 1, "duration": 8, "aspect": "9:16",
             "kol": None, "shared": []}
        if flag:
            b["sensitive"] = True
        v = {"id": "v", "log": [], "product": {"name": "", "images": []}}
        await module.step_direct(b, v)
        assert ("sensitive_group" in v["storyboard"]) == bool(flag)
        s = v["scenes"][0]
        s["redo_request"] = {"feedback": "", "target": "video"}
        await module.step_replan(b, v, s)
    assert seen == [("direct", False), ("replan", False, None), ("direct", True), ("replan", True, "swimwear")]
