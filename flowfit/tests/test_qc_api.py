"""POST /api/qc: chấm QC một clip Muse — AI xem clip.mp4 thật, dự phòng contact sheet (#15, #66)."""
import importlib.util
import json
import stat
import subprocess
import sys
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[1]

FAKE_AGY = f"""#!{sys.executable}
import json, os, subprocess, sys
folder = os.environ["FAKE_AGY_DIR"]
calls = os.path.join(folder, "calls.jsonl")
n = sum(1 for _ in open(calls)) if os.path.exists(calls) else 0
size = ""
if os.path.exists("frames.jpg"):
    size = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0",
                           "frames.jpg"], capture_output=True, text=True).stdout.strip()
with open(calls, "a") as f:
    f.write(json.dumps({{"model": sys.argv[sys.argv.index("--model") + 1],
                        "prompt": sys.argv[sys.argv.index("-p") + 1],
                        "files": sorted(os.listdir(".")), "sheet_size": size}}) + "\\n")
responses = json.load(open(os.path.join(folder, "responses.json")))
reply = responses[min(n, len(responses) - 1)]
print(json.dumps(reply if isinstance(reply, dict) else {{"status": "SUCCESS", "response": reply}}))
"""

VERDICT = {"watched": True, "face_stable": True, "product_stable": True, "anatomy_ok": True, "motion_ok": True,
           "end_frame_ok": True, "dialogue_ok": True, "audio_ok": True, "transcript": "", "score": 8, "issues": "",
           "fix": ""}


def reply(**changes) -> str:
    return "```json\n" + json.dumps({**VERDICT, **changes}, ensure_ascii=False) + "\n```"


GOOD = reply()
BAD_HANDS = reply(anatomy_ok=False, score=4, issues="tay trái 6 ngón ở khung 3",
                  fix="Keep both hands natural with five fingers.")
FRAMES_ONLY = "```json\n" + json.dumps({
    "face_stable": True, "product_stable": True, "anatomy_ok": True, "motion_ok": True, "end_frame_ok": True,
    "score": 8, "issues": "", "fix": ""}) + "\n```"


def make_clip(path: Path, seconds: float = 3):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc=s=360x640:r=24:d={seconds}",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path)], check=True)


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("KOL_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.syspath_prepend(str(ROOT))
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path / "home"))
    spec = importlib.util.spec_from_file_location("flowfit_server_qc_test", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    uploads = module.DATA / "uploads"
    (uploads / "kol.jpg").write_bytes(b"kol")
    (uploads / "dress.jpg").write_bytes(b"dress")
    video = tmp_path / "muse" / "clip1.mp4"
    video.parent.mkdir()
    make_clip(video)
    agy = tmp_path / "agy"
    agy.write_text(FAKE_AGY)
    agy.chmod(agy.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setattr(module.AI, "AGY_BIN", str(agy))
    monkeypatch.setenv("FAKE_AGY_DIR", str(tmp_path))

    def respond(*replies):
        (tmp_path / "responses.json").write_text(json.dumps(list(replies)))

    def calls() -> list[dict]:
        path = tmp_path / "calls.jsonl"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=module.app), base_url="http://flowfit")
    body = {"clip": str(video), "kol_image": "/files/uploads/kol.jpg", "product_images": ["/files/uploads/dress.jpg"],
            "prompt": "The model turns slowly to show the red dress."}
    return module, client, respond, calls, body


@pytest.mark.asyncio
async def test_qc_builds_six_frame_sheet_and_returns_verdict(api):
    module, client, respond, calls, body = api
    respond(GOOD)
    async with client:
        r = await client.post("/api/qc", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["pass"] is True and out["score"] == 8
    assert out["issues"] == "" and out["fix"] == ""
    sheet = module.DATA / out["sheet"].removeprefix("/files/")
    assert sheet.is_file()
    [call] = calls()
    assert {"clip.mp4", "frames.jpg", "ref1_kol.jpg", "ref2_product.jpg"} <= set(call["files"])
    assert call["sheet_size"] == "1080,1280"  # 3 cột x 2 hàng khung 360x640 = 6 khung
    assert "The model turns slowly" in call["prompt"]


@pytest.mark.asyncio
async def test_qc_sends_real_clip_with_expected_dialogue_and_audio_mode(api):
    module, client, respond, calls, body = api
    respond(reply(transcript="Váy này mặc mát lắm"))
    async with client:
        r = await client.post("/api/qc", json={**body, "dialogue": "Váy này mặc mát lắm", "audio_mode": "on"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["pass"] is True and out["transcript"] == "Váy này mặc mát lắm"
    [call] = calls()
    assert "clip.mp4" in call["files"]
    assert "«Váy này mặc mát lắm»" in call["prompt"]
    assert "`on`" in call["prompt"]


@pytest.mark.asyncio
async def test_qc_any_false_criterion_fails_even_with_good_score(api):
    module, client, respond, calls, body = api
    respond(reply(face_stable=False, score=8, issues="khung 4 đổi người"))
    async with client:
        r = await client.post("/api/qc", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["score"] == 8 and out["pass"] is False


@pytest.mark.asyncio
async def test_qc_falls_back_to_contact_sheet_when_video_watch_fails(api):
    module, client, respond, calls, body = api
    respond({"status": "ERROR", "error": "video not supported"}, FRAMES_ONLY)
    async with client:
        r = await client.post("/api/qc", json={**body, "dialogue": "Xin chào", "audio_mode": "on"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["pass"] is True and out["score"] == 8
    assert out["dialogue_ok"] is True and out["audio_ok"] is True and out["watched"] is False
    assert "chưa nghe được" in out["issues"].lower()
    first, second = calls()
    assert "clip.mp4" in first["files"]
    assert "clip.mp4" not in second["files"] and "frames.jpg" in second["files"]


@pytest.mark.asyncio
async def test_qc_falls_back_when_ai_says_it_could_not_open_the_video(api):
    module, client, respond, calls, body = api
    respond(reply(watched=False), FRAMES_ONLY)
    async with client:
        r = await client.post("/api/qc", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["watched"] is False
    assert len(calls()) == 2


@pytest.mark.asyncio
async def test_qc_speech_in_no_dialogue_mode_fails_dialogue(api):
    module, client, respond, calls, body = api
    respond(reply(transcript="Chào cả nhà, hôm nay mình review", score=9))
    async with client:
        r = await client.post("/api/qc", json={**body, "audio_mode": "nodialogue"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["dialogue_ok"] is False and out["pass"] is False


@pytest.mark.asyncio
async def test_qc_prompt_mode_without_storyboard_allows_free_dialogue(api):
    module, client, respond, calls, body = api
    respond(reply(transcript="Chào cả nhà, váy này mặc mát lắm", score=8))
    async with client:
        r = await client.post("/api/qc", json={**body, "dialogue": None, "audio_mode": "on"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["dialogue_ok"] is True and out["pass"] is True
    [call] = calls()
    audio = call["prompt"].split("## ÂM THANH", 1)[1]
    assert "THOẠI TỰ DO" in audio and "không ai được nói" not in audio


@pytest.mark.asyncio
async def test_qc_storyboard_clip_with_empty_dialogue_still_requires_silence(api):
    module, client, respond, calls, body = api
    respond(reply(transcript=""))
    async with client:
        r = await client.post("/api/qc", json={**body, "dialogue": "", "audio_mode": "on"})
    assert r.status_code == 200, r.text
    [call] = calls()
    audio = call["prompt"].split("## ÂM THANH", 1)[1]
    assert "không ai được nói" in audio and "THOẠI TỰ DO" not in audio


@pytest.mark.asyncio
async def test_qc_failing_clip_returns_issues_fix_and_passes_feedback(api):
    module, client, respond, calls, body = api
    respond(BAD_HANDS)
    async with client:
        r = await client.post("/api/qc", json={**body, "feedback": "tay bị méo", "model": "claude-sonnet-4-6"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["pass"] is False and 0 <= out["score"] <= 10
    assert "6 ngón" in out["issues"] and out["fix"].startswith("Keep both hands")
    [call] = calls()
    assert call["model"] == "claude-sonnet-4-6"
    assert "«tay bị méo»" in call["prompt"]


@pytest.mark.asyncio
async def test_qc_agy_error_returns_clear_502(api):
    module, client, respond, calls, body = api
    respond({"status": "ERROR", "error": "quota exhausted"})
    async with client:
        r = await client.post("/api/qc", json=body)
    assert r.status_code == 502
    assert r.json()["detail"].startswith("AI QC thất bại")
    assert "quota exhausted" in r.json()["detail"]
    assert len(calls()) == 3  # 1 lần xem video + 2 lần chấm contact sheet


@pytest.mark.asyncio
async def test_qc_agy_timeout_returns_502_without_hanging(api, monkeypatch):
    module, client, respond, calls, body = api
    monkeypatch.setattr(module.AI, "run_agy", _timeout)
    async with client:
        r = await client.post("/api/qc", json=body)
    assert r.status_code == 502
    assert "quá thời gian" in r.json()["detail"]


HANG_AGY = f"""#!{sys.executable}
import os, time
open(os.path.join(os.environ["FAKE_AGY_DIR"], "hang.pid"), "a").write(str(os.getpid()) + "\\n")
time.sleep(600)
"""


@pytest.mark.asyncio
async def test_qc_real_hanging_agy_is_killed_and_returns_502(api, tmp_path, monkeypatch):
    """agy treo thật (không trả lời): run_agy phải cắt theo giờ, giết tiến trình, API trả 502 — không treo."""
    import asyncio
    import os
    module, client, respond, calls, body = api
    agy = tmp_path / "agy"
    agy.write_text(HANG_AGY)
    monkeypatch.setattr(module.AI, "AGY_TIMEOUT", -29)  # wait_for(limit + 30) = 1 giây
    async with client:
        r = await asyncio.wait_for(client.post("/api/qc", json=body), 20)
    assert r.status_code == 502
    assert "quá thời gian" in r.json()["detail"]
    pids = [int(x) for x in (tmp_path / "hang.pid").read_text().split()]
    assert len(pids) == 3  # 1 lần xem video + 2 lần contact sheet, lần nào cũng bị cắt
    alive = []
    for pid in pids:
        try:
            with open(f"/proc/{pid}/stat") as f:
                if f.read().split()[2] != "Z":
                    alive.append(pid)
        except FileNotFoundError:
            pass
    for pid in alive:
        os.kill(pid, 9)  # dọn để test hỏng không bỏ lại tiến trình
    assert alive == [], f"agy {alive} vẫn chạy sau khi hết giờ"


async def _timeout(*args, **kwargs):
    import director
    raise director.DirectorError("AGYXT quá thời gian")


@pytest.mark.asyncio
async def test_qc_rejects_missing_clip_bad_video_and_foreign_images(api, tmp_path):
    module, client, respond, calls, body = api
    junk = tmp_path / "junk.mp4"
    junk.write_bytes(b"not a video")
    async with client:
        missing = await client.post("/api/qc", json={**body, "clip": str(tmp_path / "nope.mp4")})
        broken = await client.post("/api/qc", json={**body, "clip": str(junk)})
        foreign = await client.post("/api/qc", json={**body, "product_images": ["/etc/passwd"]})
    assert missing.status_code == broken.status_code == foreign.status_code == 400
    assert "Không thấy clip" in missing.json()["detail"]
    assert "Không đọc được clip" in broken.json()["detail"]
    assert calls() == []


# QA #66 — khoảng hở: tắt tiếng có người nói, JSON video sai schema, ngưỡng 7 ở nhánh contact sheet, chế độ lạ.
@pytest.mark.asyncio
async def test_qc_speech_in_muted_mode_fails_dialogue(api):
    module, client, respond, calls, body = api
    respond(reply(transcript="Mua ngay kẻo hết", score=9))
    async with client:
        r = await client.post("/api/qc", json={**body, "audio_mode": "off"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["dialogue_ok"] is False and out["pass"] is False
    assert "TẮT TIẾNG" in calls()[0]["prompt"]


@pytest.mark.asyncio
async def test_qc_silent_clip_in_no_dialogue_mode_passes(api):
    module, client, respond, calls, body = api
    respond(reply(transcript="", score=8))
    async with client:
        r = await client.post("/api/qc", json={**body, "audio_mode": "nodialogue"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["dialogue_ok"] is True and out["pass"] is True


@pytest.mark.asyncio
async def test_qc_video_reply_missing_audio_fields_falls_back_to_contact_sheet(api):
    module, client, respond, calls, body = api
    respond(FRAMES_ONLY, FRAMES_ONLY)  # lần xem video trả JSON thiếu watched/dialogue_ok/audio_ok/transcript
    async with client:
        r = await client.post("/api/qc", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["watched"] is False and out["pass"] is True
    first, second = calls()
    assert "clip.mp4" in first["files"] and "clip.mp4" not in second["files"]


@pytest.mark.asyncio
async def test_qc_contact_sheet_fallback_needs_score_seven(api):
    module, client, respond, calls, body = api
    six = FRAMES_ONLY.replace('"score": 8', '"score": 6.5')
    respond({"status": "ERROR", "error": "video not supported"}, six)
    async with client:
        r = await client.post("/api/qc", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["score"] == 6.5 and out["pass"] is False


@pytest.mark.asyncio
async def test_qc_rejects_unknown_audio_mode(api):
    module, client, respond, calls, body = api
    async with client:
        r = await client.post("/api/qc", json={**body, "audio_mode": "loud"})
    assert r.status_code == 422
    assert calls() == []


# #71: Không thoại = chỉ tiếng môi trường, nhạc ghép ở Hậu kỳ; chú thích trong transcript không phải lời nói.
@pytest.mark.asyncio
async def test_qc_background_music_in_no_dialogue_mode_fails_audio(api):
    module, client, respond, calls, body = api
    respond(reply(music=True, score=9))
    async with client:
        r = await client.post("/api/qc", json={**body, "audio_mode": "nodialogue"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["audio_ok"] is False and out["pass"] is False
    prompt = calls()[0]["prompt"]
    assert "không nhạc nền" in prompt and "nhạc nền và tiếng môi trường là đúng" not in prompt
    assert '"music"' in prompt


@pytest.mark.asyncio
async def test_qc_background_music_fails_audio_in_dialogue_mode_too(api):
    module, client, respond, calls, body = api
    respond(reply(music=True, transcript="Váy này mặc mát lắm"))
    async with client:
        r = await client.post("/api/qc", json={**body, "dialogue": "Váy này mặc mát lắm", "audio_mode": "on"})
    assert r.json()["audio_ok"] is False


@pytest.mark.asyncio
async def test_qc_music_the_user_asked_for_is_allowed(api):
    module, client, respond, calls, body = api
    respond(reply(music=True))
    async with client:
        r = await client.post("/api/qc", json={**body, "audio_mode": "nodialogue",
                                               "prompt": "She dances to upbeat pop music in the street."})
    out = r.json()
    assert out["audio_ok"] is True and out["pass"] is True


@pytest.mark.asyncio
async def test_qc_no_music_prompt_does_not_count_as_asking_for_music(api):
    module, client, respond, calls, body = api
    respond(reply(music=True))
    async with client:
        r = await client.post("/api/qc", json={**body, "audio_mode": "nodialogue",
                                               "prompt": "She turns slowly. Quiet room tone, no music."})
    assert r.json()["audio_ok"] is False


@pytest.mark.asyncio
@pytest.mark.parametrize("mode", ["off", "nodialogue"])
@pytest.mark.parametrize("transcript", ["[nhạc nền]", "(tiếng gió)", "♪", "[nhạc nền] (tiếng gió) ♪"])
async def test_qc_transcript_annotations_are_not_speech(api, mode, transcript):
    module, client, respond, calls, body = api
    respond(reply(transcript=transcript))
    async with client:
        r = await client.post("/api/qc", json={**body, "audio_mode": mode})
    out = r.json()
    assert out["dialogue_ok"] is True and out["pass"] is True


@pytest.mark.asyncio
async def test_qc_speech_next_to_annotation_still_fails_in_muted_mode(api):
    module, client, respond, calls, body = api
    respond(reply(transcript="[nhạc nền] Mua ngay kẻo hết"))
    async with client:
        r = await client.post("/api/qc", json={**body, "audio_mode": "off"})
    assert r.json()["dialogue_ok"] is False
