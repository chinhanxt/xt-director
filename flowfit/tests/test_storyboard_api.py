"""POST /api/storyboard: Đạo diễn AI viết storyboard theo skill qua agy (#14)."""
import importlib.util
import json
import os
import socket
import stat
import sys
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[1]

FAKE_AGY = f"""#!{sys.executable}
import json, os, sys
folder = os.environ["FAKE_AGY_DIR"]
calls = os.path.join(folder, "calls.jsonl")
n = sum(1 for _ in open(calls)) if os.path.exists(calls) else 0
with open(calls, "a") as f:
    f.write(json.dumps({{"model": sys.argv[sys.argv.index("--model") + 1],
                        "prompt": sys.argv[sys.argv.index("-p") + 1],
                        "cloud_code_url": os.environ.get("CLOUD_CODE_URL"),
                        "files": sorted(os.listdir("."))}}) + "\\n")
responses = json.load(open(os.path.join(folder, "responses.json")))
print(json.dumps({{"status": "SUCCESS", "response": responses[min(n, len(responses) - 1)]}}))
"""


def clip(n: int, dialogue: str = "Chiếc váy này mặc đi chơi rất xinh") -> dict:
    return {"purpose": f"mục đích clip {n}", "transition": "continue",
            "video_prompt": f"Clip {n}: the model in reference image 1 turns slowly to show the dress from reference image 2.",
            "dialogue": dialogue, "end_state": f"clip {n} ends with a medium shot, model facing camera"}


def storyboard(clips: list[dict]) -> str:
    return "```json\n" + json.dumps({
        "kol_bible": "Vietnamese woman, mid twenties, long black hair",
        "product_bible": "red silk slip dress with thin straps",
        "product_name_vi": "váy lụa đỏ", "setting": "bright apartment", "title": "Váy lụa đỏ",
        "caption": "Váy lụa đỏ cho buổi hẹn #vay", "scenes": clips}, ensure_ascii=False) + "\n```"


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("KOL_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.syspath_prepend(str(ROOT))
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path / "home"))
    spec = importlib.util.spec_from_file_location("flowfit_server_storyboard_test", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    uploads = module.DATA / "uploads"
    (uploads / "kol.jpg").write_bytes(b"kol")
    (uploads / "dress.jpg").write_bytes(b"dress")
    agy = tmp_path / "agy"
    agy.write_text(FAKE_AGY)
    agy.chmod(agy.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setattr(module.AI, "AGY_BIN", str(agy))
    # agy_env bỏ CLOUD_CODE_URL khi proxy app (18639) không nghe (#97): cố định trạng thái cổng, không phụ thuộc
    # app đang chạy hay biến môi trường của máy (#99). Mặc định proxy "đang bật"; test đặt proxy["open"] = False.
    monkeypatch.delenv("CLOUD_CODE_URL", raising=False)
    proxy = {"open": True}
    real_connect = socket.create_connection

    def fake_connect(address, *args, **kwargs):
        if address[1] != 18639:
            return real_connect(address, *args, **kwargs)
        if not proxy["open"]:
            raise ConnectionRefusedError(f"proxy {address} tắt (giả trong test)")
        return type("Conn", (), {"close": lambda self: None})()

    monkeypatch.setattr(socket, "create_connection", fake_connect)
    module.proxy = proxy
    monkeypatch.setenv("FAKE_AGY_DIR", str(tmp_path))

    def respond(*texts: str):
        (tmp_path / "responses.json").write_text(json.dumps(list(texts)))

    def calls() -> list[dict]:
        path = tmp_path / "calls.jsonl"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=module.app), base_url="http://flowfit")
    return module, client, respond, calls


BODY = {"skill_id": "kol", "prompt": "váy đi hẹn hò", "kol_image": "/files/uploads/kol.jpg",
        "product_images": ["/files/uploads/dress.jpg"], "clips": 2, "duration": 8, "aspect": "9:16"}


@pytest.mark.asyncio
async def test_storyboard_has_one_complete_clip_per_requested_clip(api):
    module, client, respond, calls = api
    respond(storyboard([clip(1), clip(2)]))
    async with client:
        r = await client.post("/api/storyboard", json=BODY)
    assert r.status_code == 200, r.text
    scenes = r.json()["scenes"]
    assert len(scenes) == 2
    for s in scenes:
        assert s["video_prompt"] and s["dialogue"] and s["end_state"] and s["purpose"]
    [call] = calls()
    assert call["model"] == "gemini-3.8-flash-high"
    assert call["cloud_code_url"] == "http://127.0.0.1:18639"
    assert {"ref1_kol.jpg", "ref2_product.jpg"} <= set(call["files"])
    assert '"keyframe_prompt"' not in call["prompt"]  # spec JSON không còn ảnh khung đầu


@pytest.mark.asyncio
async def test_storyboard_without_app_proxy_lets_agy_use_its_own_login(api):
    module, client, respond, calls = api
    module.proxy["open"] = False
    respond(storyboard([clip(1), clip(2)]))
    async with client:
        r = await client.post("/api/storyboard", json=BODY)
    assert r.status_code == 200, r.text
    [call] = calls()
    assert call["cloud_code_url"] is None


@pytest.mark.asyncio
async def test_broken_json_first_time_is_sent_back_for_repair(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("CLOUD_CODE_URL", "http://127.0.0.1:19999")
    respond('{"kol_bible": "cut off', storyboard([clip(1), clip(2)]))
    async with client:
        r = await client.post("/api/storyboard", json={**BODY, "model": "claude-sonnet-4-6"})
    assert r.status_code == 200, r.text
    assert len(r.json()["scenes"]) == 2
    first, second = calls()
    assert first["model"] == second["model"] == "claude-sonnet-4-6"
    assert first["cloud_code_url"] == "http://127.0.0.1:19999"
    assert "LẦN TRƯỚC BẠN TRẢ SAI" in second["prompt"] and "JSON" in second["prompt"]


@pytest.mark.asyncio
async def test_dialogue_over_syllable_budget_is_sent_back_for_repair(api):
    module, client, respond, calls = api
    long_line = " ".join(["chữ"] * 25)
    respond(storyboard([clip(1, long_line), clip(2)]), storyboard([clip(1), clip(2)]))
    async with client:
        r = await client.post("/api/storyboard", json=BODY)
    assert r.status_code == 200, r.text
    assert r.json()["scenes"][0]["dialogue"] != long_line
    assert "25 âm tiết > ngân sách 19" in calls()[1]["prompt"]


def test_validate_storyboard_rejects_long_dialogue_missing_fields_and_digits():
    sys.path.insert(0, str(ROOT))
    import director
    ok = json.loads(storyboard([clip(1), clip(2)]).strip("`json\n"))
    assert director.validate_storyboard(ok, 2, 8, True) == []
    bad = json.loads(storyboard([clip(1, " ".join(["chữ"] * 20)), {**clip(2, "giá 99 nghìn"), "end_state": ""}]).strip("`json\n"))
    errs = director.validate_storyboard(bad, 2, 8, True)
    assert "cảnh 1: thoại 20 âm tiết > ngân sách 19 — rút gọn, giữ 1 câu trọn vẹn" in errs
    assert any("cảnh 2" in e and "end_state" in e for e in errs)
    assert any("cảnh 2" in e and "chữ số" in e for e in errs)


def _sb(group=None):
    sb = json.loads(storyboard([clip(1), clip(2)]).strip("`json\n"))
    if group:
        sb["sensitive_group"] = group
    return sb


def test_refusal_words_are_not_checked_when_sensitive_is_off():
    """#122: tắt Chế độ nhạy cảm thì không kiểm từ cấm, như trước #111 (hết chặn nhầm "nude lipstick")."""
    sys.path.insert(0, str(ROOT))
    import director
    sb = _sb()
    sb["product_bible"] = "nude lipstick in a see-through glass bottle"
    sb["scenes"][1]["video_prompt"] += " She poses seductively, sexy look."
    assert director.validate_storyboard(sb, 2, 8, True) == []
    rp = {"redo": "video", "video_prompt": "x" * 60 + " sexy see-through", "diagnosis": "d", "dialogue": ""}
    assert director.validate_replan(rp, "continue", 8) == []


def test_sensitive_swimwear_group_rejects_common_and_group_words():
    sys.path.insert(0, str(ROOT))
    import director
    sb = _sb("swimwear")
    sb["product_bible"] = "black two-piece swimsuit, sexy cut"
    sb["scenes"][1]["video_prompt"] += " A see-through cover-up, showing cleavage."
    errs = director.validate_storyboard(sb, 2, 8, True, sensitive=True)
    assert any(e.startswith("kol_bible/product_bible") and "sexy" in e for e in errs)
    assert any(e.startswith("cảnh 2:") and "cleavage" in e and "see-through" in e and "swimwear" in e for e in errs)
    assert not any(e.startswith("cảnh 1:") for e in errs)
    assert director.refusal_words("swimwear catalog shoot, two-piece swimsuit, golden hour beach", group="swimwear") == []


def test_sensitive_cosmetics_group_allows_nude_lipstick_but_not_before_after():
    sys.path.insert(0, str(ROOT))
    import director
    sb = _sb("cosmetics")
    sb["product_bible"] = "nude lipstick, matte finish, see-through glass bottle"
    assert director.validate_storyboard(sb, 2, 8, True, sensitive=True) == []
    sb["scenes"][0]["video_prompt"] += " Show before and after skin on her cheek."
    errs = director.validate_storyboard(sb, 2, 8, True, sensitive=True)
    assert any(e.startswith("cảnh 1:") and "before and after" in e for e in errs)


def test_sensitive_group_none_only_checks_common_words():
    sys.path.insert(0, str(ROOT))
    import director
    sb = _sb("none")
    sb["product_bible"] = "air fryer with curves and a see-through window"
    assert director.validate_storyboard(sb, 2, 8, True, sensitive=True) == []
    sb["scenes"][0]["video_prompt"] += " erotic mood"
    assert any("erotic" in e for e in director.validate_storyboard(sb, 2, 8, True, sensitive=True))


def test_sensitive_requires_a_known_group():
    sys.path.insert(0, str(ROOT))
    import director
    errs = director.validate_storyboard(_sb(), 2, 8, True, sensitive=True)
    assert any("sensitive_group" in e for e in errs)
    errs = director.validate_storyboard(_sb("weird"), 2, 8, True, sensitive=True)
    assert any("sensitive_group" in e for e in errs)


def test_sensitive_replan_uses_group_rules():
    sys.path.insert(0, str(ROOT))
    import director
    rp = {"redo": "video", "video_prompt": "x" * 60 + " nude lipstick swatch", "diagnosis": "d", "dialogue": ""}
    assert director.validate_replan(rp, "continue", 8, sensitive=True, group="cosmetics") == []
    errs = director.validate_replan(rp, "continue", 8, sensitive=True, group="swimwear")
    assert any("nude" in e for e in errs)


def test_director_prompt_loads_sensitive_handbook_only_when_on():
    sys.path.insert(0, str(ROOT))
    import director
    skill = director.get_skill("kol")
    off = director.build_director_prompt(skill, "bikini", [("a.jpg", "sản phẩm")], 2, 8, "9:16", "")
    on = director.build_director_prompt(skill, "bikini", [("a.jpg", "sản phẩm")], 2, 8, "9:16", "", sensitive=True)
    sensitive_md = (ROOT / "skills" / "_sensitive.md").read_text()
    assert sensitive_md.strip()[:80] not in off and "sensitive_group" not in off
    assert sensitive_md.strip()[:80] in on and '"sensitive_group"' in on
    assert "9b" not in (ROOT / "skills" / "_base.md").read_text()
    sb = {"kol_bible": "k", "product_bible": "p", "setting": "s", "continuity": {}, "sensitive_group": "swimwear"}
    scenes = [{"transition": "start", "purpose": "p", "video_prompt": "v", "end_state": "e"}]
    rp_off = director.build_replan_prompt(skill, sb, scenes, 0, "", [], "auto", 8)
    rp_on = director.build_replan_prompt(skill, sb, scenes, 0, "", [], "auto", 8, sensitive=True)
    assert sensitive_md.strip()[:80] not in rp_off
    assert sensitive_md.strip()[:80] in rp_on and "swimwear" in rp_on


SWIM = ("```json\n" + json.dumps({
    "kol_bible": "adult woman in her mid-twenties", "product_bible": "black metallic two-piece swimsuit, tie straps",
    "product_name_vi": "bikini", "setting": "beach", "title": "Bikini", "caption": "Bikini #bien",
    "sensitive_group": "swimwear", "scenes": [clip(1), clip(2)]}, ensure_ascii=False) + "\n```")


@pytest.mark.asyncio
async def test_storyboard_api_passes_sensitive_flag(api):
    module, client, respond, calls = api
    respond(SWIM)
    async with client:
        off = await client.post("/api/storyboard", json=BODY)
        on = await client.post("/api/storyboard", json={**BODY, "sensitive": True})
    assert off.status_code == on.status_code == 200, on.text
    first, second = calls()
    assert "sensitive_group" not in first["prompt"]
    assert '"sensitive_group"' in second["prompt"]
    assert on.json()["sensitive_group"] == "swimwear"


@pytest.mark.asyncio
async def test_storyboard_rejects_unknown_skill_and_foreign_images(api):
    module, client, respond, calls = api
    async with client:
        unknown = await client.post("/api/storyboard", json={**BODY, "skill_id": "nope"})
        foreign = await client.post("/api/storyboard", json={**BODY, "product_images": ["/etc/passwd"]})
        too_many = await client.post("/api/storyboard", json={**BODY, "clips": 9})
    assert unknown.status_code == foreign.status_code == too_many.status_code == 400
    assert calls() == []


@pytest.mark.asyncio
async def test_skills_are_listed(api):
    module, client, respond, calls = api
    async with client:
        r = await client.get("/api/skills")
    assert r.status_code == 200
    assert "kol" in [s["id"] for s in r.json()]


@pytest.mark.asyncio
async def test_non_string_dialogue_is_sent_back_for_repair(api):
    """AI trả dialogue dạng list (nhiều câu) thì phải được gọi sửa, không văng lỗi 500."""
    module, client, respond, calls = api
    bad = storyboard([{**clip(1), "dialogue": ["Chiếc váy này", "mặc đi chơi rất xinh"]}, clip(2)])
    respond(bad, storyboard([clip(1), clip(2)]))
    async with client:
        r = await client.post("/api/storyboard", json=BODY)
    assert r.status_code == 200, r.text
    assert len(calls()) == 2
    assert "cảnh 1: thiếu 'dialogue'" in calls()[1]["prompt"]


@pytest.mark.asyncio
async def test_ai_failing_every_attempt_returns_502(api):
    module, client, respond, calls = api
    respond('{"kol_bible": "cut off')
    async with client:
        r = await client.post("/api/storyboard", json=BODY)
    assert r.status_code == 502
    assert r.json()["detail"].startswith("AI đạo diễn thất bại")
    assert len(calls()) == 3


@pytest.mark.asyncio
async def test_storyboard_without_kol_image_sends_only_product_images(api):
    module, client, respond, calls = api
    respond(storyboard([clip(1), clip(2)]))
    body = {k: v for k, v in BODY.items() if k != "kol_image"}
    async with client:
        r = await client.post("/api/storyboard", json=body)
    assert r.status_code == 200, r.text
    [call] = calls()
    assert "ref1_kol.jpg" not in call["files"] and "ref2_product.jpg" in call["files"]


@pytest.mark.parametrize("skill_id", ["kol", "thu-do", "giau-mat"])
def test_director_prompt_never_briefs_flow_keyframe_or_image_to_video(skill_id):
    sys.path.insert(0, str(ROOT))
    import director
    prompt = director.build_director_prompt(director.get_skill(skill_id), "váy", [("kol.jpg", "KOL"), ("dress.jpg", "sản phẩm")],
                                            2, 8, "9:16", "")
    assert "keyframe_prompt" not in prompt
    assert "image-to-video" not in prompt.lower()


@pytest.mark.parametrize("scene", [
    "cảnh là chuỗi",
    {**clip(2), "video_prompt": 12345},
    {**clip(2), "transition": ["continue"]},
])
def test_wrong_typed_scene_fields_become_repair_errors(scene):
    sys.path.insert(0, str(ROOT))
    import director
    sb = json.loads(storyboard([clip(1), scene]).strip("`json\n"))
    errs = director.validate_storyboard(sb, 2, 8, True)
    assert any(e.startswith("cảnh 2") for e in errs)
