"""Dịch vụ tạo ảnh bằng agy (#123): skill ảnh, /api/images/prompt, /jobs (song song, tự kiểm, tạo lại 1 lần), kho ảnh."""
import asyncio
import base64
import importlib.util
import json
import os
import re
import stat
import subprocess
import sys
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[1]
MOCKUP_IDS = {"combo", "sheet", "look", "thumb", "frame", "bg", "psheet", "studio", "flat", "detail", "poster",
              "banner", "info", "edit", "swap"}

# agy giả: lệnh generate_image thì để ảnh mẫu trong brain/<conversation>/ của state agy (FAKE_GEN_FAIL lần đầu: không file, trả
# câu FAKE_GEN_REPLY); lệnh viết prompt / tự kiểm thì trả lần lượt từng câu trong writer.json / check.json.
# Mô tả ảnh (#152): trả describe.json nếu có, không thì một mô tả riêng theo thứ tự gọi.
# --input-format stream-json: phiên giữ sẵn (#142), ảnh đọc từ khối "# ĐƯỜNG DẪN ẢNH" (đường dẫn tuyệt đối);
# phiên `writer` chỉ chữ, không có ảnh.
FAKE_AGY = f"""#!{sys.executable}
import json, os, re, shutil, sys, time
folder = os.environ["FAKE_AGY_DIR"]
calls = os.path.join(folder, "calls.jsonl")
model = sys.argv[sys.argv.index("--model") + 1]

def answer(prompt, files, mode, paths=()):
    kind = ("gen" if "IMAGE PROMPT:" in prompt else "check" if "TỰ KIỂM" in prompt
            else "describe" if "MÔ TẢ ẢNH THAM CHIẾU" in prompt else "writer")
    seen = [json.loads(l) for l in open(calls)] if os.path.exists(calls) else []
    n = sum(1 for c in seen if c["kind"] == kind)
    with open(calls, "a") as f:
        f.write(json.dumps({{"kind": kind, "model": model, "prompt": prompt, "files": files, "pid": os.getpid(),
                            "mode": mode}}) + "\\n")
    if kind == "gen":
        time.sleep(float(os.environ.get("FAKE_AGY_SLOW") or 0))
        if n < int(os.environ.get("FAKE_GEN_FAIL") or 0):
            return os.environ.get("FAKE_GEN_REPLY", "done")
        # agy 1.4.11 (#207): agent riêng `imagegen` chỉ có generate_image; ảnh nằm trong brain/<conversation>/,
        # không chép vào cwd; brain/.user_uploaded giữ bản ảnh tham chiếu (không được lấy nhầm)
        assert sys.argv[sys.argv.index("--agent") + 1] == "imagegen"
        spec = open(os.path.join(".agents", "agents", "imagegen.md")).read()
        assert "name: imagegen\\n" in spec and "- generate_image\\n" in spec
        brain = os.path.join(sys.argv[sys.argv.index("--gemini_dir") + 1], "antigravity-cli", "brain", "conv-1")
        os.makedirs(os.path.join(brain, ".user_uploaded"), exist_ok=True)
        for f in files:
            if f.startswith("ref-"):
                shutil.copy(f, os.path.join(brain, ".user_uploaded", "upload-" + f))
        shutil.copy(os.environ["FAKE_IMG"], os.path.join(brain, "watch_on_street_1761836700.png"))
        for f in os.listdir(os.path.join(brain, ".user_uploaded")):  # mới hơn ảnh tạo: lọc sai là lấy nhầm
            os.utime(os.path.join(brain, ".user_uploaded", f), (time.time() + 60, time.time() + 60))
        return "done"
    if kind == "writer":
        time.sleep(float(os.environ.get("FAKE_WRITER_SLOW") or 0))
    if kind == "describe":
        time.sleep(float(os.environ.get("FAKE_DESCRIBE_SLOW") or 0))
        if not os.path.exists(os.path.join(folder, "describe.json")):
            import hashlib
            key = hashlib.md5(open(paths[0] if paths else [f for f in files if f.startswith("ref")][0], "rb").read()).hexdigest()[:6]
            return "```json\\n" + json.dumps({{"en": f"described {{key}}", "vi": f"món {{key}}",
                "details": f"thing {{key}} with a matte charcoal surface, rounded edges and a small white logo"}}) + "\\n```"
    replies = json.load(open(os.path.join(folder, kind + ".json")))
    return replies[min(n, len(replies) - 1)]

if "-p" in sys.argv:
    text = answer(sys.argv[sys.argv.index("-p") + 1], sorted(os.listdir(".")), "oneshot")
    print(json.dumps({{"status": "SUCCESS", "response": text}}))
    sys.exit(0)
agent = sys.argv[sys.argv.index("--agent") + 1]
assert agent in ("viewer", "describe", "writer"), agent
# agy thật chỉ nhận agent có file .agents/agents/<agent>.md với đúng "name: <agent>" (chạy thật 29/10)
assert "name: " + agent + "\\n" in open(os.path.join(".agents", "agents", agent + ".md")).read(), agent
for line in sys.stdin:
    prompt = json.loads(line)["message"]["content"]
    if prompt == "ok":
        text = "ok"
    else:
        found = re.findall(r"^- `([^`]+)`: (/.+)$", prompt, re.M)
        if agent == "writer":
            assert not found and "ĐƯỜNG DẪN ẢNH" not in prompt
        else:
            assert found and all(os.path.isfile(path) for _, path in found), found
        text = answer(prompt, sorted(name for name, _ in found), "session:" + agent, [p for _, p in found])
    print(json.dumps({{"event": "result", "result": {{"status": "SUCCESS", "response": text}}}}), flush=True)
"""


def fenced(data) -> str:
    return "```json\n" + json.dumps(data, ensure_ascii=False) + "\n```"


RUBRIC_OK = {"roles": 2, "composition": 2, "lighting": 2, "frame": 2, "consistency": 2, "template": 2}
WRITER = fenced({
    "rubric": RUBRIC_OK,
    "scene": ("One photorealistic full-body photo of the character from reference image 1, the only person in the "
              "frame, wearing the trousers from reference image 2, holding the bag from reference image 3 at her hip, "
              "earrings from reference image 4 on both ears, sunglasses from reference image 5 on her face."),
    "summary_vi": "Giữ mặt ảnh 1 · mặc quần ảnh 2 (bỏ người mặc) · cầm túi ảnh 3 · đeo bông tai ảnh 4, kính ảnh 5.",
})


def check_reply(n: int, ok: bool = True, fix: str = "") -> str:
    rows = [{"n": k, "role": "x", "ok": ok if k == 0 else True, "note": "tay trái 6 ngón" if not ok and k == 0 else "khớp"}
            for k in range(n + 1)]
    return fenced({"checks": rows, "pass": ok, "fix": fix})


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("KOL_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.syspath_prepend(str(ROOT))
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path / "home"))
    spec = importlib.util.spec_from_file_location("flowfit_server_image_test", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    uploads = module.DATA / "uploads"
    img = tmp_path / "fake.png"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=96x64", "-frames:v", "1",
                    str(img)], check=True)
    for name, color in (("model", "red"), ("pants-worn", "blue"), ("bag", "green"), ("earrings", "yellow"),
                        ("glasses", "white")):  # màu khác nhau: cache mô tả theo băm ảnh (#152)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={color}:s=96x64", "-frames:v", "1",
                        str(uploads / f"{name}.jpg")], check=True)
    agy = tmp_path / "agy"
    agy.write_text(FAKE_AGY)
    agy.chmod(agy.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setattr(module.AI, "AGY_BIN", str(agy))
    monkeypatch.setenv("FAKE_AGY_DIR", str(tmp_path))
    monkeypatch.setenv("FAKE_IMG", str(img))
    monkeypatch.setenv("CLOUD_CODE_URL", "http://127.0.0.1:9")  # agy_env không dò proxy thật
    monkeypatch.setenv("FLOWFIT_AGY_SESSION", "0")  # mặc định lệnh agy một lần; test phiên giữ sẵn tự bật
    monkeypatch.setattr(sys.modules["agy_session"], "_sessions", {})

    def respond(kind: str, *replies):
        (tmp_path / f"{kind}.json").write_text(json.dumps(list(replies)))

    def calls(kind: str | None = None) -> list[dict]:
        path = tmp_path / "calls.jsonl"
        rows = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
        return [r for r in rows if kind is None or r["kind"] == kind]

    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=module.app), base_url="http://flowfit")
    return module, client, respond, calls


FOUR_ROLES = [
    {"role": "char", "path": "/files/uploads/model.jpg"},
    {"role": "outfit", "path": "/files/uploads/pants-worn.jpg", "mode": "worn"},
    {"role": "prod", "path": "/files/uploads/bag.jpg"},
    {"role": "acc", "path": "/files/uploads/earrings.jpg"},
    {"role": "acc", "path": "/files/uploads/glasses.jpg"},
]


async def wait_job(module, jid: str, timeout: float = 30) -> list[dict]:
    path = module.DATA / "images" / "jobs" / f"{jid}.jsonl"
    for _ in range(int(timeout * 20)):
        if path.exists():
            events = [json.loads(line) for line in path.read_text().splitlines()]
            if any(e["event"] in ("done", "cancelled") or (e["event"] == "error" and "i" not in e["data"]) for e in events):
                return events
        await asyncio.sleep(0.05)
    raise AssertionError("job chưa xong")


def test_fifteen_templates_with_full_front_matter():
    sys.path.insert(0, str(ROOT))
    import image_gen
    templates = image_gen.load_templates()
    assert len(templates) == 15
    assert {t["id"] for t in templates} == MOCKUP_IDS
    for t in templates:
        assert {"id", "name", "group", "aspect", "needs", "desc"} <= set(t), t["id"]
        assert t["name"] and t["desc"], t["id"]
        assert t["group"] in {"nguoi-mau", "san-pham", "video-qc"}, t["id"]
        assert t["aspect"] in image_gen.ASPECTS, t["id"]
        assert t["needs"] and set(t["needs"]) <= set(image_gen.ROLES), t["id"]
        assert "```text" in t["body"], f"{t['id']} thiếu prompt mẫu tiếng Anh"
    roles = image_gen.block_map("roles")
    assert set(roles) == {"char", "outfit.product", "outfit.worn", "prod", "acc", "bg"} == set(image_gen.block_map("roles-vi"))


def test_every_template_has_valid_needs_and_optional_with_max_counts():
    """#134: front matter `needs` (bắt buộc) và `optional` (tùy chọn) dạng `vai-trò:số tối đa`; Tạo ảnh chỉ hiện các ô này."""
    sys.path.insert(0, str(ROOT))
    import image_gen
    for path in sorted((ROOT / "skills" / "image").glob("*.md")):
        if path.name.startswith("_") or path.name == "README.md":
            continue
        head = path.read_text().split("---")[1]
        assert re.search(r"^needs: \w", head, re.M) and re.search(r"^optional:", head, re.M), path.name
    for t in image_gen.load_templates():
        assert t["needs"] and set(t["needs"]) <= set(image_gen.ROLES), t["id"]
        assert set(t["optional"]) <= set(image_gen.ROLES) and not set(t["optional"]) & set(t["needs"]), t["id"]
        assert set(t["max"]) == set(t["needs"]) | set(t["optional"]), t["id"]
        assert all(isinstance(n, int) and 1 <= n <= 4 for n in t["max"].values()), t["id"]
    by = {t["id"]: t for t in image_gen.load_templates()}
    assert by["sheet"]["needs"] == ["char"] and by["sheet"]["optional"] == []
    assert by["studio"]["needs"] == ["prod"] and by["studio"]["optional"] == ["bg"]
    assert set(by["combo"]["needs"]) | set(by["combo"]["optional"]) == set(image_gen.ROLES)


@pytest.mark.asyncio
async def test_templates_api_returns_needs_optional_and_max(api):
    module, client, respond, calls = api
    async with client:
        r = await client.get("/api/images/templates")
    assert r.status_code == 200
    rows = {t["id"]: t for t in r.json()}
    assert len(rows) == 15
    for t in rows.values():
        assert {"needs", "optional", "max"} <= set(t), t["id"]
    assert rows["combo"]["max"] == {"char": 1, "outfit": 3, "prod": 2, "acc": 4, "bg": 2}
    assert rows["look"]["needs"] == ["char", "outfit"] and rows["look"]["optional"] == ["acc", "bg"]


@pytest.mark.asyncio
async def test_jobs_rejects_role_the_template_does_not_use_or_too_many(api):
    module, client, respond, calls = api
    async with client:
        extra = await client.post("/api/images/jobs", json={"template": "sheet", "inputs": FOUR_ROLES[:3], "prompt": "x"})
        many = await client.post("/api/images/jobs", json={"template": "info", "prompt": "x", "inputs": [
            {"role": "prod", "path": "/files/uploads/bag.jpg"}, {"role": "prod", "path": "/files/uploads/glasses.jpg"}]})
    assert extra.status_code == 422
    assert extra.json()["detail"] == "Mẫu «Nhiều góc» không dùng ảnh Trang phục, Sản phẩm"
    assert many.status_code == 422 and many.json()["detail"] == "Mẫu «Thông tin SP» nhận tối đa 1 ảnh Sản phẩm"
    assert calls() == []


@pytest.mark.asyncio
async def test_prompt_numbers_roles_in_order_and_auto_picks_combo(api):
    module, client, respond, calls = api
    respond("writer", WRITER)
    async with client:
        r = await client.post("/api/images/prompt", json={"inputs": FOUR_ROLES, "note": "phố cà phê buổi sáng"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["template"] == "combo"
    assert [(x["n"], x["role"]) for x in out["roles"]] == [(1, "char"), (2, "outfit"), (3, "prod"), (4, "acc"), (5, "acc")]
    assert out["roles"][1]["mode"] == "worn" and "chỉ lấy đồ" in out["roles"][1]["take"]
    assert out["summary_vi"].startswith("Giữ mặt ảnh 1")
    prompt = out["prompt"]
    assert re.search(r"reference image 2 = outfit.*take only the clothes.*ignore the wearer's face", prompt, re.I)
    assert re.search(r"reference image 1 = character.*only person", prompt, re.I)
    assert prompt.index("Reference image 1") < prompt.index("Reference image 2") < prompt.index("Reference image 5")
    assert "Aspect ratio 9:16." in prompt
    [call] = calls("writer")
    assert not [f for f in call["files"] if f.startswith("ref")]  # #152: viết prompt chỉ bằng chữ
    assert "Ghép ảnh" in call["prompt"] and "phố cà phê buổi sáng" in call["prompt"]
    describes = calls("describe")
    assert len(describes) == 5 and all(len([f for f in d["files"] if f.startswith("ref")]) == 1 for d in describes)
    [worn] = [d for d in describes if "(outfit.worn)" in d["prompt"]]
    assert "the clothes being worn, not the wearer" in worn["prompt"]  # mô tả theo vai trò
    assert len(set(re.findall(r"described ([0-9a-f]{6}) — thing", call["prompt"]))) == 5
    assert "RUBRIC TỰ CHẤM PROMPT" in call["prompt"]
    assert "```fallback-model" not in call["prompt"] and "```roles-vi" not in call["prompt"]  # khối chỉ code dùng
    assert "```roles\n" in call["prompt"] and "```rules\n" in call["prompt"]
    assert out["rubric"] == {"roles": 2, "composition": 2, "lighting": 2, "frame": 2, "consistency": 2, "template": 2}


@pytest.mark.asyncio
async def test_sensitive_mode_uses_director_group_rules_and_rewrites_banned_words(api):
    module, client, respond, calls = api
    good = json.loads(WRITER.removeprefix("```json\n").removesuffix("\n```"))
    bad = {**good, "sensitive_group": "cosmetics", "scene": good["scene"] + " Whitening glow on her skin."}
    respond("writer", fenced(bad), fenced({**good, "sensitive_group": "cosmetics"}))
    async with client:
        r = await client.post("/api/images/prompt", json={"inputs": FOUR_ROLES, "sensitive": True})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["sensitive_group"] == "cosmetics"
    assert "adult woman in her mid-twenties" in out["prompt"] and "Whitening" not in out["prompt"]
    first, second = calls("writer")
    assert (module.AI.SKILLS_DIR / "_sensitive.md").read_text()[:60] in first["prompt"]
    assert '"sensitive_group"' in first["prompt"] and "whitening" in second["prompt"]


@pytest.mark.asyncio
async def test_sensitive_mode_with_group_none_adds_no_catalog_rule(api):
    """Tích 18+ mà ảnh không nhạy cảm (AI xếp "none"): không gắn câu cố định catalog / ban ngày vào prompt."""
    module, client, respond, calls = api
    good = json.loads(WRITER.removeprefix("```json\n").removesuffix("\n```"))
    respond("writer", fenced({**good, "sensitive_group": "none"}))
    async with client:
        r = await client.post("/api/images/prompt", json={"inputs": FOUR_ROLES, "sensitive": True})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["sensitive_group"] == "none"
    assert "adult woman in her mid-twenties" not in out["prompt"]


@pytest.mark.asyncio
async def test_jobs_rejects_missing_required_role_in_vietnamese(api):
    module, client, respond, calls = api
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": FOUR_ROLES[:1], "prompt": "x"})
        bad_role = await client.post("/api/images/jobs", json={"inputs": [{"role": "cat", "path": "/files/uploads/bag.jpg"}]})
        outside = await client.post("/api/images/jobs", json={"inputs": [{"role": "char", "path": "/files/../x.jpg"}]})
    assert r.status_code == 422
    assert r.json()["detail"] == "Mẫu «Mặc thử» cần ảnh Trang phục"
    assert bad_role.status_code == 422 and "không hợp lệ" in bad_role.json()["detail"]
    assert outside.status_code == 400
    assert calls() == []


@pytest.mark.asyncio
async def test_job_count_three_puts_three_checked_images_in_library(api):
    module, client, respond, calls = api
    respond("writer", WRITER)
    respond("check", check_reply(5))
    async with client:
        r = await client.post("/api/images/jobs", json={"inputs": FOUR_ROLES, "count": 3})
        assert r.status_code == 200, r.text
        job = r.json()["job"]
        events = await wait_job(module, job["id"])
        listed = (await client.get("/api/images")).json()
        filtered = (await client.get("/api/images", params={"template": "sheet"})).json()
        found = (await client.get("/api/images", params={"q": "túi ảnh 3"})).json()
    shown = [e["data"] for e in events if e["event"] == "image"]
    images = [e["data"] for e in events if e["event"] == "check"]
    assert len(shown) == 3 and all(ev["pending"] is True and ev["pass"] is None for ev in shown)
    # ảnh hiện trước rồi mới tự kiểm (không chặn ảnh chờ model xem lại)
    kinds = [(e["event"], e["data"].get("i")) for e in events if e["event"] in ("image", "check")]
    assert all(kinds.index(("image", k)) < kinds.index(("check", k)) for k in range(3))
    assert len(images) == 3
    for ev in images:
        assert ev["pass"] is True and "retried" not in ev
        assert [c["n"] for c in ev["checks"]] == [0, 1, 2, 3, 4, 5]
        assert ev["checks"][2]["role"] == "outfit"
    assert events[-1]["event"] == "done" and len(events[-1]["data"]["images"]) == 3
    index = json.loads((module.DATA / "images" / "index.json").read_text())
    assert len(index) == 3 == len(listed) == len(found) and filtered == []
    for entry in index:
        assert (module.DATA / "images" / f"{entry['id']}.png").is_file()
        assert {"id", "file", "template", "prompt", "summary_vi", "inputs", "checks", "aspect", "size", "created",
                "account", "job"} <= set(entry)
        assert entry["template"] == "combo" and entry["job"] == job["id"] and entry["size"] == [96, 64]
        assert entry["inputs"][1] == {"n": 2, "role": "outfit", "mode": "worn", "path": "/files/uploads/pants-worn.jpg"}
    assert len(calls("writer")) == 1 and len(calls("gen")) == 3 and len(calls("check")) == 3
    gen = calls("gen")[0]
    assert {"ref-1.jpg", "ref-5.jpg"} <= set(gen["files"]) and "take only the clothes" in gen["prompt"]
    assert {"result.png", "ref-1.jpg"} <= set(calls("check")[0]["files"])


@pytest.mark.asyncio
async def test_failed_self_check_does_not_regenerate(api):
    """#156: tự kiểm trượt chỉ báo nhận xét, không tự tạo lại (người dùng bấm Tạo lại)."""
    module, client, respond, calls = api
    respond("check", check_reply(1, ok=False, fix="Give her left hand five natural fingers."))
    async with client:
        r = await client.post("/api/images/jobs", json={"inputs": FOUR_ROLES[:1], "prompt": "Character sheet.", "count": 1})
        events = await wait_job(module, r.json()["job"]["id"])
    [image] = [e["data"] for e in events if e["event"] == "check"]
    assert image["pass"] is False and "retried" not in image
    assert image["checks"][0]["ok"] is False and image["checks"][0]["note"] == "tay trái 6 ngón"
    assert len(calls("gen")) == 1 and len(calls("check")) == 1 and calls("writer") == []
    assert "Fix from the previous attempt" not in calls("gen")[0]["prompt"]
    assert image["image"]["template"] == "sheet" and image["image"]["attempts"] == 1
    assert events[-1]["event"] == "done"


@pytest.mark.asyncio
async def test_library_delete_to_kol_and_import(api):
    module, client, respond, calls = api
    png = (module.DATA / "uploads" / "bag.jpg").read_bytes()
    async with client:
        r = await client.post("/api/images/import", files=[("file", ("tui.jpg", png, "image/jpeg"))])
        assert r.status_code == 200, r.text
        [entry] = r.json()
        assert entry["template"] == "import" and (module.DATA / "images" / f"{entry['id']}.png").is_file()
        kol = await client.post(f"/api/images/{entry['id']}/to-kol", json={"name": "Linh"})
        assert kol.status_code == 200, kol.text
        assert kol.json()["name"] == "Linh" and (await client.get("/api/kols")).json()[0]["id"] == kol.json()["id"]
        assert (module.DATA / kol.json()["image"].removeprefix("/files/")).is_file()
        assert (await client.delete(f"/api/images/{entry['id']}")).status_code == 200
        assert (await client.get("/api/images")).json() == []
        assert (await client.delete(f"/api/images/{entry['id']}")).status_code == 404
        assert (await client.get("/api/images/jobs/0123456789/events")).status_code == 404
    assert not (module.DATA / "images" / f"{entry['id']}.png").exists()


@pytest.mark.asyncio
async def test_cancel_job_kills_agy_and_emits_cancelled(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("FAKE_AGY_SLOW", "30")
    async with client:
        r = await client.post("/api/images/jobs", json={"inputs": FOUR_ROLES[:1], "prompt": "Character sheet.", "count": 2})
        jid = r.json()["job"]["id"]
        for _ in range(200):
            if len(calls("gen")) == 2:
                break
            await asyncio.sleep(0.05)
        pids = [c["pid"] for c in calls("gen")]
        assert len(pids) == 2
        stop = await client.delete(f"/api/images/jobs/{jid}")
        assert stop.status_code == 200, stop.text
        assert stop.json() == {"ok": True, "status": "cancelled"}
        events = await wait_job(module, jid, timeout=5)
        again = await client.delete(f"/api/images/jobs/{jid}")
        missing = await client.delete("/api/images/jobs/0123456789")
    assert events[-1]["event"] == "cancelled" and events[-1]["data"]["images"] == []
    assert again.status_code == 200 and again.json()["status"] == "cancelled"
    assert missing.status_code == 404
    for pid in pids:
        for _ in range(40):
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                break
            await asyncio.sleep(0.05)
        else:
            raise AssertionError(f"agy {pid} vẫn chạy")
    index = module.DATA / "images" / "index.json"
    assert not index.exists() or json.loads(index.read_text()) == []


# ─── #142: báo rõ khi công cụ ảnh từ chối, thang lùi, viết prompt qua phiên giữ sẵn ───────────────────────────

REFUSAL = "I can't create this image: it shows a real person in swimwear, which goes against the safety policy."
LOOK = [{"role": "char", "path": "/files/uploads/model.jpg"},
        {"role": "outfit", "path": "/files/uploads/pants-worn.jpg", "mode": "product"}]


def image_gen():
    return sys.modules["image_gen"]


@pytest.mark.parametrize("sensitive", [False, True])
@pytest.mark.asyncio
async def test_refusal_fails_with_reason_and_quote_and_no_second_attempt(api, monkeypatch, sensitive):
    """#156: không còn thang lùi: bị từ chối thì job failed ngay, trích câu công cụ trả, đúng 1 lượt tạo."""
    module, client, respond, calls = api
    monkeypatch.setenv("FAKE_GEN_FAIL", "9")
    monkeypatch.setenv("FAKE_GEN_REPLY", REFUSAL)
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook.",
                                                        "sensitive": sensitive})
        jid = r.json()["job"]["id"]
        events = await wait_job(module, jid)
        job = (await client.get(f"/api/images/jobs/{jid}")).json()
    [card] = [e["data"] for e in events if e["event"] == "error" and "i" in e["data"]]
    assert card["kind"] == "refusal" and card["quote"] == REFUSAL
    assert "Công cụ ảnh từ chối" in card["error"] and f"«{REFUSAL}»" in card["error"] and "lùi" not in card["error"]
    assert events[-1]["event"] == "error" and "Công cụ ảnh từ chối" in events[-1]["data"]["error"]
    assert job["status"] == "failed" and f"«{REFUSAL}»" in job["error"]
    assert not [e for e in events if e["event"] == "step" and e["data"].get("phase") == "fallback"]
    assert len(calls("gen")) == 1 and calls("check") == []


@pytest.mark.asyncio
async def test_no_file_without_refusal_is_a_tool_error(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("FAKE_GEN_FAIL", "9")
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook."})
        events = await wait_job(module, r.json()["job"]["id"])
    [card] = [e["data"] for e in events if e["event"] == "error" and "i" in e["data"]]
    assert card["kind"] == "tool" and "không trả file ảnh" in card["error"] and "«done»" in card["error"]
    assert len(calls("gen")) == 1
    G = image_gen()
    timeout = G.no_image_error("AGYXT quá thời gian", failed=True)
    assert timeout.kind == "timeout" and "quá giờ" in str(timeout)
    assert G.no_image_error("Xin lỗi, tôi không thể tạo ảnh này vì chính sách an toàn.").kind == "refusal"
    quota = G.no_image_error("Failed to generate image due to quota exhaustion: 429 RESOURCE_EXHAUSTED - You have "
                             "exhausted your capacity on this model.")
    assert quota.kind == "quota" and "hết lượt" in str(quota)


def test_no_fallback_ladder_left():
    sys.path.insert(0, str(ROOT))
    import image_gen as G
    for name in ("FALLBACK_STEPS", "fallback_plan", "ladder_on", "fix_prompt"):
        assert not hasattr(G, name), name
    base = (ROOT / "skills" / "image" / "_base.md").read_text()
    assert "fallback-" not in base and "Thang lùi" not in base


# ─── #156: chọn nơi tạo ảnh AGY / Muse (Muse giả: chặn HTTP tới engine, không gọi Muse thật) ─────────────────

def fake_muse(monkeypatch, png: bytes, fail: str = ""):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.method == "POST" and request.url.path == "/v1/images/edits":
            if fail:
                return httpx.Response(500, json={"error": {"message": fail, "type": "api_error"}})
            return httpx.Response(200, json={"created": 1, "data": [{"url": "http://muse.test/v1/media/muse_1.png"}]})
        if request.method == "GET" and request.url.path == "/v1/media/muse_1.png":
            return httpx.Response(200, content=png, headers={"content-type": "image/png"})
        return httpx.Response(404)

    monkeypatch.setattr(image_gen(), "MUSE_URL", "http://muse.test")
    monkeypatch.setattr(image_gen(), "MUSE_TRANSPORT", httpx.MockTransport(handler))
    return seen


@pytest.mark.asyncio
async def test_muse_engine_sends_prompt_and_reference_images_and_saves_to_library(api, monkeypatch):
    module, client, respond, calls = api
    respond("check", check_reply(2))
    png = Path(os.environ["FAKE_IMG"]).read_bytes()
    seen = fake_muse(monkeypatch, png)
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook.",
                                                        "aspect": "4:5", "engine": "muse"})
        assert r.status_code == 200, r.text
        assert r.json()["job"]["engine"] == "muse"
        events = await wait_job(module, r.json()["job"]["id"])
    assert events[-1]["event"] == "done", events
    assert calls("gen") == []  # không gọi generate_image của agy
    post = next(x for x in seen if x.method == "POST")
    body = json.loads(post.content)
    assert body["model"] == "muse-image" and body["aspect_ratio"] == "4:5" and body["response_format"] == "url"
    assert body["prompt"] == "Lookbook."  # đúng prompt (đã sửa) người dùng gửi, không bọc lời dặn agy
    uploads = module.DATA / "uploads"
    assert [i["name"] for i in body["images"]] == ["ref-1.jpg", "ref-2.jpg"]
    assert [base64.b64decode(i["b64"]) for i in body["images"]] == [(uploads / "model.jpg").read_bytes(),
                                                                    (uploads / "pants-worn.jpg").read_bytes()]
    assert all(i["mime"] == "image/jpeg" for i in body["images"])
    [image] = [e["data"] for e in events if e["event"] == "image"]
    entry = image["image"]
    assert entry["engine"] == "muse" and entry["model"] == "muse-image"
    assert entry["template"] == "look" and entry["aspect"] == "4:5" and entry["prompt"] == body["prompt"]
    assert entry["inputs"][0] == {"n": 1, "role": "char", "path": LOOK[0]["path"]} and entry["size"] == [96, 64]
    assert (module.DATA / "images" / f"{entry['id']}.png").read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    assert len(calls("check")) == 1  # tự kiểm vẫn chạy (không bật Bỏ tự kiểm)


@pytest.mark.asyncio
async def test_muse_error_fails_with_quote_and_no_retry(api, monkeypatch):
    module, client, respond, calls = api
    msg = "Chưa có tài khoản Muse nào đang LIVE. Vui lòng thêm hoặc kiểm tra tài khoản ở mục [Tài khoản Muse]."
    seen = fake_muse(monkeypatch, b"", fail=msg)
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook.",
                                                        "engine": "muse", "skip_check": True})
        jid = r.json()["job"]["id"]
        events = await wait_job(module, jid)
        job = (await client.get(f"/api/images/jobs/{jid}")).json()
    [card] = [e["data"] for e in events if e["event"] == "error" and "i" in e["data"]]
    assert card["kind"] == "tool" and card["error"].startswith("Ảnh 1: Muse") and f"«{msg}»" in card["error"]
    assert job["status"] == "failed" and len([x for x in seen if x.method == "POST"]) == 1 and calls("gen") == []


@pytest.mark.asyncio
async def test_agy_is_the_default_engine(api):
    module, client, respond, calls = api
    async with client:
        r = await client.post("/api/images/jobs", json={"inputs": FOUR_ROLES[:1], "prompt": "Sheet.", "skip_check": True})
        assert r.json()["job"]["engine"] == "agy"
        events = await wait_job(module, r.json()["job"]["id"])
        bad = await client.post("/api/images/jobs", json={"inputs": FOUR_ROLES[:1], "engine": "dalle"})
    [image] = [e["data"] for e in events if e["event"] == "image"]
    assert image["image"]["engine"] == "agy" and len(calls("gen")) == 1
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_writer_and_describer_go_through_warm_sessions_and_writer_gets_no_images(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("FLOWFIT_AGY_SESSION", "1")
    respond("writer", WRITER)
    S = sys.modules["agy_session"]
    try:
        async with client:
            assert (await client.post("/api/images/warm")).json() == {"ok": True}
            outs = [await client.post("/api/images/prompt", json={"inputs": FOUR_ROLES}) for _ in range(3)]
    finally:
        await asyncio.gather(*image_gen()._background, return_exceptions=True)
        await S.close_all()
    assert all(o.status_code == 200 for o in outs), outs[0].text
    writers = calls("writer")
    assert len(writers) == 3 and {w["mode"] for w in writers} == {"session:writer"}
    assert writers[0]["files"] == [] and writers[0]["model"] == image_gen().WRITER_MODEL
    assert len({w["pid"] for w in writers[:3]}) <= 1 + 3 // S.WRITER_TURNS
    describes = calls("describe")
    assert len(describes) == 5 and {d["mode"] for d in describes} == {"session:describe"}  # lần 2, 3 dùng cache
    assert outs[0].json()["summary_vi"].startswith("Giữ mặt ảnh 1")


@pytest.mark.asyncio
async def test_slow_writer_still_waits_for_ai_and_never_uses_a_template_prompt(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("FLOWFIT_IMAGE_WRITER_DEADLINE", "0.5")  # biến cũ không còn tác dụng
    monkeypatch.setenv("FAKE_WRITER_SLOW", "1.5")
    look = fenced({"scene": "Fashion lookbook triptych of the person from reference image 1 wearing the trousers from "
                            "reference image 2 in all three panels, soft key light, warm beige seamless studio.",
                   "summary_vi": "Giữ mặt ảnh 1 · mặc quần ảnh 2, ba dáng.", "rubric": RUBRIC_OK})
    respond("writer", look)
    respond("check", check_reply(2))
    async with client:
        r = await client.post("/api/images/prompt", json={"template": "look", "inputs": LOOK, "note": "nền biển"})
        job = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK})
        events = await wait_job(module, job.json()["job"]["id"])
    assert r.status_code == 200, r.text
    out = r.json()
    assert "fallback" not in out and "notice" not in out and out["seconds"] >= 1.5
    assert out["summary_vi"] == "Giữ mặt ảnh 1 · mặc quần ảnh 2, ba dáng."
    assert not hasattr(image_gen(), "template_prompt") and not hasattr(image_gen(), "WRITER_DEADLINE")
    [written] = [e["data"] for e in events if e["event"] == "step" and e["data"].get("prompt")]
    assert "fallback" not in written and "dựng sẵn" not in json.dumps(events, ensure_ascii=False)
    assert written["rubric"] == RUBRIC_OK and events[-1]["event"] == "done"
    phases = [e["data"].get("phase") for e in events if e["event"] == "step"]
    assert phases.index("write") < phases.index("gen")


@pytest.mark.asyncio
async def test_writer_error_is_reported_not_replaced(api):
    module, client, respond, calls = api
    respond("writer", "không phải JSON")
    async with client:
        r = await client.post("/api/images/prompt", json={"template": "look", "inputs": LOOK})
        stream = await client.post("/api/images/prompt/stream", json={"template": "look", "inputs": LOOK})
    assert r.status_code == 502 and "agy lỗi khi viết prompt" in r.json()["detail"]
    lines = [json.loads(x) for x in stream.text.splitlines()]
    assert "error" in lines[-1] and "agy lỗi khi viết prompt" in lines[-1]["error"]
    assert not any("result" in x for x in lines)


@pytest.mark.asyncio
async def test_prompt_stream_reports_view_then_write_then_result(api):
    module, client, respond, calls = api
    respond("writer", WRITER)
    async with client:
        r = await client.post("/api/images/prompt/stream", json={"inputs": FOUR_ROLES})
        again = await client.post("/api/images/prompt/stream", json={"inputs": FOUR_ROLES})
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/x-ndjson")
    lines = [json.loads(x) for x in r.text.splitlines()]
    phases = [x.get("phase") for x in lines[:-1]]
    assert phases[0] == "view" and phases[-1] == "write" and lines[-2]["text"].startswith("AI đang viết prompt")
    assert lines[-1]["result"]["template"] == "combo" and "Reference image 5" in lines[-1]["result"]["prompt"]
    assert [x for x in lines if x.get("phase") == "view"][-1]["done"] == 5
    second = [json.loads(x) for x in again.text.splitlines()]
    assert [x.get("phase") for x in second[:-1]] == ["write"]  # mô tả đã có cache: không xem ảnh lại
    assert len(calls("describe")) == 5


@pytest.mark.asyncio
async def test_drop_describes_in_background_and_caches_by_image_hash_and_role(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("FAKE_DESCRIBE_SLOW", "0.3")
    respond("writer", WRITER)
    async with client:
        first = await client.post("/api/images/describe", json={"inputs": FOUR_ROLES[:2]})
        assert first.status_code == 200 and [x["status"] for x in first.json()] == ["pending", "pending"]
        await asyncio.gather(*list(image_gen()._described.values()))
        done = await client.post("/api/images/describe", json={"inputs": FOUR_ROLES[:2]})
        as_product = await client.post("/api/images/describe", json={"inputs": [{**FOUR_ROLES[1], "mode": "product"}]})
        await asyncio.gather(*list(image_gen()._described.values()))
        r = await client.post("/api/images/prompt", json={"inputs": FOUR_ROLES})
    assert [x["status"] for x in done.json()] == ["done", "done"]
    assert as_product.json() == [{"n": 1, "status": "pending"}]  # cùng ảnh, vai trò khác: mô tả lại
    cache = sorted((module.DATA / "images" / "describe").glob("*.json"))
    assert len(cache) == 3 + 3 and {p.stem.split("-", 1)[1] for p in cache} >= {"char", "outfit.worn", "outfit.product"}
    assert r.status_code == 200, r.text
    assert len(calls("describe")) == 3 + 3  # lúc viết prompt chỉ mô tả 3 ảnh chưa có cache
    [w] = calls("writer")
    assert not [f for f in w["files"] if f.startswith("ref")]
    take = r.json()["roles"][0]["take"]
    assert re.match(r"món [0-9a-f]{6}: giữ mặt", take)


@pytest.mark.asyncio
async def test_cancelled_prompt_keeps_describing_in_background(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("FAKE_DESCRIBE_SLOW", "0.5")
    G = image_gen()
    tpl, inputs, aspect = G.plan(module.DATA, G.PromptIn(template="look", inputs=LOOK))
    cache = module.DATA / "images" / "describe"
    task = asyncio.get_running_loop().create_task(G.write_prompt(tpl, inputs, "", aspect, 1, False, cache))
    await asyncio.sleep(0.1)
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    await asyncio.gather(*list(G._described.values()))
    assert len(list(cache.glob("*.json"))) == 2 and calls("writer") == []


@pytest.mark.asyncio
async def test_rubric_below_two_or_missing_reference_gets_one_rewrite(api):
    module, client, respond, calls = api
    weak = fenced({"scene": "Fashion lookbook triptych of the person from reference image 1 in three poses, warm beige "
                            "seamless studio, soft light, editorial photography.",
                   "summary_vi": "x", "rubric": {**RUBRIC_OK, "lighting": 1}})
    fixed = fenced({"scene": "Fashion lookbook triptych of the person from reference image 1 wearing the trousers from "
                             "reference image 2, large softbox key light from the left, warm beige seamless studio.",
                    "summary_vi": "Giữ mặt ảnh 1 · mặc quần ảnh 2.", "rubric": RUBRIC_OK, "fixed": "thêm ảnh 2, đèn"})
    respond("writer", weak, fixed)
    async with client:
        r = await client.post("/api/images/prompt", json={"template": "look", "inputs": LOOK})
    assert r.status_code == 200, r.text
    first, second = calls("writer")
    assert "rubric roles: scene chưa gọi reference image 2" in second["prompt"]
    assert "rubric còn dưới 2 ở lighting" in second["prompt"] or "reference image 2" in second["prompt"]
    assert r.json()["attempts"] == 2 and "softbox" in r.json()["prompt"]


def test_check_prompt_does_not_carry_the_prompt_rubric():
    G = image_gen() if "image_gen" in sys.modules else None
    if G is None:
        sys.path.insert(0, str(ROOT))
        import image_gen as G  # noqa: N813
    text = G.check_prompt({"name": "x"}, [], [], "p")
    assert "TỰ KIỂM ẢNH" in text and "RUBRIC" not in text and "```rubric" not in text
    assert "roles:" in G.rubric_text() and "template:" in G.rubric_text()


@pytest.mark.asyncio
async def test_skip_check_switch_does_not_ask_the_model_to_review_images(api):
    module, client, respond, calls = api
    async with client:
        r = await client.post("/api/images/jobs", json={"inputs": FOUR_ROLES[:1], "prompt": "Character sheet.", "count": 2,
                                                         "skip_check": True})
        events = await wait_job(module, r.json()["job"]["id"])
    images = [e["data"] for e in events if e["event"] == "image"]
    assert len(images) == 2 and all(x["pass"] is None and x["checks"] == [] for x in images)
    assert all(x["image"]["check_skipped"] is True for x in images)
    assert calls("check") == [] and len(calls("gen")) == 2
    assert not [e for e in events if e["event"] == "step" and e["data"].get("phase") == "check"]


# ─── #156: AIDancing (web giả, không gọi image.aidancing.net trong test) ─────────────────────────────────────

SWAP = [{"role": "char", "path": "/files/uploads/model.jpg"},
        {"role": "outfit", "path": "/files/uploads/pants-worn.jpg", "mode": "product"}]


def fake_aidancing(monkeypatch, png: bytes, final: str = "COMPLETED", polls_before_done: int = 1):
    import aidancing
    seen, state = [], {"polls": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.method == "POST" and request.url.path == "/jobs":
            return httpx.Response(200, json={"jobUid": "u1"}, headers={"set-cookie": "AIF_UID=abc; Path=/"})
        if request.method == "GET" and request.url.path == "/jobs":
            assert request.headers.get("cookie") == "AIF_UID=abc"  # giữ cookie web đặt ở lượt POST
            state["polls"] += 1
            status = final if state["polls"] > polls_before_done else "PENDING"
            return httpx.Response(200, json=[{"jobUid": "khac", "status": "COMPLETED", "outputUrl": "/files/9"},
                                             {"jobUid": "u1", "status": status, "outputUrl": "/files/123" if status == "COMPLETED" else None,
                                              "type": request.url.params["type"]}])
        if request.method == "GET" and request.url.path == "/files/123":
            return httpx.Response(200, content=png, headers={"content-type": "image/png"})
        return httpx.Response(404)

    monkeypatch.setattr(aidancing, "BASE", "https://ai.test")
    monkeypatch.setattr(aidancing, "TRANSPORT", httpx.MockTransport(handler))
    monkeypatch.setattr(aidancing, "POLL", 0.01)
    return seen, state


def test_edit_and_swap_templates_are_short_vietnamese_aidancing_templates():
    sys.path.insert(0, str(ROOT))
    import image_gen as G
    by = {t["id"]: t for t in G.load_templates()}
    assert by["edit"]["aidancing"] == "EDIT_IMAGE" and by["edit"]["needs"] == ["char"] and by["edit"]["group"] == "nguoi-mau"
    assert by["swap"]["aidancing"] == "OUTFIT_SWAP" and by["swap"]["needs"] == ["char", "outfit"]
    assert by["swap"]["max"] == {"char": 1, "outfit": 1} and by["swap"]["group"] == "nguoi-mau"
    assert not [t for t in by.values() if t.get("aidancing") and t["id"] not in ("edit", "swap")]
    scene = "Thay thế trang phục của nhân vật trong ảnh 1 bằng áo sơ mi trong ảnh 2, giữ nguyên mặt và nền."
    assert G.validate_writer({"scene": scene, "summary_vi": "Đổi áo", "rubric": dict.fromkeys(G.RUBRIC, 1)}, 2, False,
                             strict=True, short=True) == []
    assert G.validate_writer({"scene": "Đổi áo ảnh 1.", "summary_vi": "x", "rubric": dict.fromkeys(G.RUBRIC, 2)}, 2, False,
                             short=True)  # thiếu ảnh 2


@pytest.mark.asyncio
async def test_swap_writer_prompt_is_the_short_scene_only(api):
    module, client, respond, calls = api
    scene = "Thay thế trang phục của nhân vật trong ảnh 1 bằng chiếc quần trong ảnh 2, giữ nguyên khuôn mặt, tóc và nền."
    respond("writer", fenced({"rubric": RUBRIC_OK, "scene": scene, "summary_vi": "Mặc quần ảnh 2 cho người ảnh 1."}))
    async with client:
        r = await client.post("/api/images/prompt", json={"template": "swap", "inputs": SWAP})
        tpls = (await client.get("/api/images/templates")).json()
    assert r.status_code == 200, r.text
    assert r.json()["prompt"] == scene and [x["n"] for x in r.json()["roles"]] == [1, 2]
    assert {t["id"]: t.get("aidancing") for t in tpls}["swap"] == "OUTFIT_SWAP"


@pytest.mark.asyncio
async def test_aidancing_swap_posts_person_then_outfit_polls_and_saves_to_library(api, monkeypatch):
    module, client, respond, calls = api
    png = Path(os.environ["FAKE_IMG"]).read_bytes()
    seen, state = fake_aidancing(monkeypatch, png, polls_before_done=2)
    prompt = "Thay thế trang phục của nhân vật trong ảnh 1 bằng trang phục trong ảnh 2"
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "swap", "inputs": SWAP, "prompt": prompt,
                                                        "engine": "aidancing", "skip_check": True})
        assert r.status_code == 200, r.text
        events = await wait_job(module, r.json()["job"]["id"])
    assert events[-1]["event"] == "done", events
    assert calls("gen") == [] and state["polls"] == 3
    post = seen[0]
    assert post.headers["origin"] == "https://ai.test" and post.headers["referer"] == "https://ai.test/outfit-swap"
    body = post.content
    uploads = module.DATA / "uploads"
    assert b'name="type"\r\n\r\nOUTFIT_SWAP' in body and prompt.encode() in body
    i1, i2 = body.index(b'name="image1"'), body.index(b'name="image2"')
    assert i1 < i2 and (uploads / "model.jpg").read_bytes() in body[i1:i2] and (uploads / "pants-worn.jpg").read_bytes() in body[i2:]
    assert all(x.url.params.get("type") == "OUTFIT_SWAP" for x in seen if x.url.path == "/jobs" and x.method == "GET")
    [image] = [e["data"] for e in events if e["event"] == "image"]
    entry = image["image"]
    assert entry["engine"] == "aidancing" and entry["model"] == "OUTFIT_SWAP" and entry["template"] == "swap"
    assert entry["prompt"] == prompt and entry["size"] == [96, 64] and entry["aspect"] == "9:16"
    assert (module.DATA / "images" / f"{entry['id']}.png").is_file()


@pytest.mark.asyncio
async def test_aidancing_failed_job_reports_and_does_not_retry(api, monkeypatch):
    module, client, respond, calls = api
    seen, state = fake_aidancing(monkeypatch, b"", final="FAILED")
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "edit", "inputs": SWAP[:1], "prompt": "Đổi áo ảnh 1 thành màu đỏ.",
                                                        "engine": "aidancing", "skip_check": True})
        jid = r.json()["job"]["id"]
        events = await wait_job(module, jid)
        job = (await client.get(f"/api/images/jobs/{jid}")).json()
    [card] = [e["data"] for e in events if e["event"] == "error" and "i" in e["data"]]
    assert "AIDancing báo lỗi (FAILED)" in card["error"] and job["status"] == "failed"
    assert len([x for x in seen if x.method == "POST"]) == 1
    assert b'name="type"\r\n\r\nEDIT_IMAGE' in seen[0].content and b'name="image2"' not in seen[0].content


@pytest.mark.asyncio
async def test_aidancing_only_for_edit_and_swap(api):
    module, client, respond, calls = api
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "sheet", "inputs": SWAP[:1], "prompt": "x",
                                                        "engine": "aidancing"})
    assert r.status_code == 422 and "AIDancing" in r.json()["detail"]
    assert calls() == []


@pytest.mark.asyncio
async def test_generate_one_takes_image_from_agy_brain(api, tmp_path):
    """#207: agy chỉ gọi generate_image (agent `imagegen`), ảnh nằm trong brain/ → app lấy đúng ảnh tạo, không lấy
    ảnh tham chiếu trong .user_uploaded; một lệnh agy, state tạm được dọn."""
    module, client, respond, calls = api
    G = image_gen()
    ref = module.DATA / "uploads" / "bag.jpg"
    dest = tmp_path / "out.png"
    await G.generate_one("A bag on a table.", {"ref-1.jpg": ref}, dest)
    assert dest.read_bytes() == (tmp_path / "fake.png").read_bytes()
    [gen] = calls("gen")
    assert "generate_image" in gen["prompt"] and "result.png" not in gen["prompt"] and "/ref-1.jpg" in gen["prompt"]
    assert not list(Path(G.tempfile.gettempdir()).glob("kolagy_*/.agy-state/antigravity-cli/brain/conv-1"))
