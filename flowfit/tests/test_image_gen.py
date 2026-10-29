"""Dịch vụ tạo ảnh bằng agy (#123): skill ảnh, /api/images/prompt, /jobs (song song, tự kiểm, tạo lại 1 lần), kho ảnh."""
import asyncio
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
              "banner", "info"}

# agy giả: lệnh generate_image thì chép ảnh mẫu thành result.png trong cwd (FAKE_GEN_FAIL lần đầu: không file, trả
# câu FAKE_GEN_REPLY); lệnh viết prompt / tự kiểm thì trả lần lượt từng câu trong writer.json / check.json.
# --input-format stream-json: phiên giữ sẵn (#142), ảnh đọc từ khối "# ĐƯỜNG DẪN ẢNH" (đường dẫn tuyệt đối).
FAKE_AGY = f"""#!{sys.executable}
import json, os, re, shutil, sys, time
folder = os.environ["FAKE_AGY_DIR"]
calls = os.path.join(folder, "calls.jsonl")
model = sys.argv[sys.argv.index("--model") + 1]

def answer(prompt, files, mode):
    kind = "gen" if "IMAGE PROMPT:" in prompt else "check" if "TỰ KIỂM" in prompt else "writer"
    seen = [json.loads(l) for l in open(calls)] if os.path.exists(calls) else []
    n = sum(1 for c in seen if c["kind"] == kind)
    with open(calls, "a") as f:
        f.write(json.dumps({{"kind": kind, "model": model, "prompt": prompt, "files": files, "pid": os.getpid(),
                            "mode": mode}}) + "\\n")
    if kind == "gen":
        time.sleep(float(os.environ.get("FAKE_AGY_SLOW") or 0))
        if n < int(os.environ.get("FAKE_GEN_FAIL") or 0):
            return os.environ.get("FAKE_GEN_REPLY", "done")
        shutil.copy(os.environ["FAKE_IMG"], "result.png")
        return "done"
    if kind == "writer":
        time.sleep(float(os.environ.get("FAKE_WRITER_SLOW") or 0))
    replies = json.load(open(os.path.join(folder, kind + ".json")))
    return replies[min(n, len(replies) - 1)]

if "-p" in sys.argv:
    text = answer(sys.argv[sys.argv.index("-p") + 1], sorted(os.listdir(".")), "oneshot")
    print(json.dumps({{"status": "SUCCESS", "response": text}}))
    sys.exit(0)
assert sys.argv[sys.argv.index("--agent") + 1] == "viewer"
for line in sys.stdin:
    prompt = json.loads(line)["message"]["content"]
    if prompt == "ok":
        text = "ok"
    else:
        found = re.findall(r"^- `([^`]+)`: (/.+)$", prompt, re.M)
        assert found and all(os.path.isfile(path) for _, path in found), found
        text = answer(prompt, sorted(name for name, _ in found), "session")
    print(json.dumps({{"event": "result", "result": {{"status": "SUCCESS", "response": text}}}}), flush=True)
"""


def fenced(data) -> str:
    return "```json\n" + json.dumps(data, ensure_ascii=False) + "\n```"


WRITER = fenced({
    "items": [
        {"n": 1, "en": "young woman with long black hair", "vi": "cô gái tóc đen dài"},
        {"n": 2, "en": "wide-leg beige linen trousers", "vi": "quần ống suông lanh be"},
        {"n": 3, "en": "black leather shoulder bag", "vi": "túi kẹp nách da đen"},
        {"n": 4, "en": "gold hoop earrings", "vi": "bông tai vàng"},
        {"n": 5, "en": "tortoiseshell sunglasses", "vi": "kính mát đồi mồi"},
    ],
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
    for name in ("model", "pants-worn", "bag", "earrings", "glasses"):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(img), str(uploads / f"{name}.jpg")], check=True)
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


def test_thirteen_templates_with_full_front_matter():
    sys.path.insert(0, str(ROOT))
    import image_gen
    templates = image_gen.load_templates()
    assert len(templates) == 13
    assert {t["id"] for t in templates} == MOCKUP_IDS
    for t in templates:
        assert {"id", "name", "group", "aspect", "needs", "desc"} <= set(t), t["id"]
        assert t["name"] and t["desc"], t["id"]
        assert t["group"] in {"video", "san-pham", "quang-cao"}, t["id"]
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
    assert len(rows) == 13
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
    assert extra.json()["detail"] == "Mẫu «Bảng nhân vật nhiều góc» không dùng ảnh Trang phục, Sản phẩm"
    assert many.status_code == 422 and many.json()["detail"] == "Mẫu «Infographic tính năng» nhận tối đa 1 ảnh Sản phẩm"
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
    assert {"ref-1.jpg", "ref-2.jpg", "ref-3.jpg", "ref-4.jpg", "ref-5.jpg"} <= set(call["files"])
    assert "Kết hợp nhiều ảnh" in call["prompt"] and "phố cà phê buổi sáng" in call["prompt"]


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
async def test_jobs_rejects_missing_required_role_in_vietnamese(api):
    module, client, respond, calls = api
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": FOUR_ROLES[:1], "prompt": "x"})
        bad_role = await client.post("/api/images/jobs", json={"inputs": [{"role": "cat", "path": "/files/uploads/bag.jpg"}]})
        outside = await client.post("/api/images/jobs", json={"inputs": [{"role": "char", "path": "/files/../x.jpg"}]})
    assert r.status_code == 422
    assert r.json()["detail"] == "Mẫu «Người mẫu mặc sản phẩm» cần ảnh Trang phục"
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
    images = [e["data"] for e in events if e["event"] == "image"]
    assert len(images) == 3
    for ev in images:
        assert ev["pass"] is True and ev["retried"] is False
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
async def test_failed_self_check_regenerates_exactly_once(api):
    module, client, respond, calls = api
    respond("check", check_reply(1, ok=False, fix="Give her left hand five natural fingers."), check_reply(1, ok=False))
    async with client:
        r = await client.post("/api/images/jobs", json={"inputs": FOUR_ROLES[:1], "prompt": "Character sheet.", "count": 1})
        events = await wait_job(module, r.json()["job"]["id"])
    [image] = [e["data"] for e in events if e["event"] == "image"]
    assert image["retried"] is True and image["pass"] is False
    gens = calls("gen")
    assert len(gens) == 2 and len(calls("check")) == 2 and calls("writer") == []
    assert "Give her left hand five natural fingers." in gens[1]["prompt"]
    assert "Fix from the previous attempt" not in gens[0]["prompt"]
    assert image["image"]["template"] == "sheet" and image["image"]["attempts"] == 2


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


@pytest.mark.asyncio
async def test_refusal_without_file_shows_vietnamese_error_with_quote_and_tries_the_ladder(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("FAKE_GEN_FAIL", "9")
    monkeypatch.setenv("FAKE_GEN_REPLY", REFUSAL)
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook."})
        events = await wait_job(module, r.json()["job"]["id"])
    [card] = [e["data"] for e in events if e["event"] == "error" and "i" in e["data"]]
    assert card["kind"] == "refusal" and card["quote"] == REFUSAL
    assert "Công cụ ảnh từ chối" in card["error"] and f"«{REFUSAL}»" in card["error"]
    assert "Đã lùi bậc 1 và bậc 2 vẫn không có ảnh" in card["error"]
    assert events[-1]["event"] == "error" and "Công cụ ảnh từ chối" in events[-1]["data"]["error"]
    steps = [e["data"] for e in events if e["event"] == "step" and e["data"].get("phase") == "fallback"]
    assert [s["fallback"] for s in steps] == [1, 2] and steps[0]["quote"] == REFUSAL
    assert "Lùi bậc 1" in steps[0]["text"] and "Công cụ ảnh từ chối" in steps[0]["error"]
    assert len(calls("gen")) == 3 and calls("check") == []


@pytest.mark.asyncio
async def test_sensitive_refusal_runs_step_one_without_the_real_person_and_records_it(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("FAKE_GEN_FAIL", "1")
    monkeypatch.setenv("FAKE_GEN_REPLY", REFUSAL)
    respond("check", check_reply(1))
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook.",
                                                        "sensitive": True})
        events = await wait_job(module, r.json()["job"]["id"])
    assert events[-1]["event"] == "done", events
    first, step1 = calls("gen")
    assert {"ref-1.jpg", "ref-2.jpg"} <= set(first["files"])
    assert "ref-2.jpg" not in step1["files"] and "ref-1.jpg" in step1["files"]  # chỉ còn ảnh trang phục, đánh số lại
    assert "keep this exact person" not in step1["prompt"] and "Reference image 1 = outfit" in step1["prompt"]
    assert "fictional adult woman" in step1["prompt"] and "Everyone in the image is an adult" in step1["prompt"]
    assert "reference images, in this order: ref-1.jpg." in step1["prompt"]
    [image] = [e["data"] for e in events if e["event"] == "image"]
    assert image["fallback"] == 1 and image["image"]["fallback"] == 1
    assert image["image"]["inputs"] == [{"n": 1, "role": "outfit", "mode": "product", "path": LOOK[1]["path"]}]
    [check] = calls("check")
    assert "model.jpg" not in json.dumps(check) and [c["n"] for c in image["checks"]] == [0, 1]
    [fb] = [e["data"] for e in events if e["event"] == "step" and e["data"].get("phase") == "fallback"]
    assert fb["fallback"] == 1 and "Công cụ ảnh từ chối" in fb["error"]


@pytest.mark.asyncio
async def test_no_file_without_refusal_is_a_tool_error_and_does_not_fall_back(api, monkeypatch):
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
    assert not G.ladder_on(timeout, True) and G.ladder_on(G.no_image_error("done"), True)
    assert not G.ladder_on(G.no_image_error("done"), False)
    assert G.no_image_error("Xin lỗi, tôi không thể tạo ảnh này vì chính sách an toàn.").kind == "refusal"
    quota = G.no_image_error("Failed to generate image due to quota exhaustion: 429 RESOURCE_EXHAUSTED - You have "
                             "exhausted your capacity on this model.")
    assert quota.kind == "quota" and "hết lượt" in str(quota) and not G.ladder_on(quota, True)


def test_fallback_scenes_follow_swimwear_rules():
    sys.path.insert(0, str(ROOT))
    import director
    import image_gen as G
    texts = [G.block("fallback-model"), G.block("fallback-mannequin"), *G.block_map("fallback-who").values()]
    assert director.refusal_words(*texts, group="swimwear") == []
    assert "{who}" in G.block("fallback-model") and "ghost mannequin" in G.block("fallback-mannequin")


@pytest.mark.asyncio
async def test_writer_goes_through_one_warm_session_for_many_prompts(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setenv("FLOWFIT_AGY_SESSION", "1")
    monkeypatch.setattr(sys.modules["agy_session"], "VIEWER_TURNS", 20)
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
    assert len(writers) == 3 and {w["mode"] for w in writers} == {"session"}
    assert len({w["pid"] for w in writers}) == 1  # một tiến trình agy cho nhiều lần viết
    assert writers[0]["files"] == ["ref-1.jpg", "ref-2.jpg", "ref-3.jpg", "ref-4.jpg", "ref-5.jpg"]
    assert writers[0]["model"] == image_gen().WRITER_MODEL and outs[0].json()["summary_vi"].startswith("Giữ mặt ảnh 1")


@pytest.mark.asyncio
async def test_slow_writer_falls_back_to_template_prompt_and_says_so(api, monkeypatch):
    module, client, respond, calls = api
    monkeypatch.setattr(image_gen(), "WRITER_DEADLINE", 0.5)
    monkeypatch.setenv("FAKE_WRITER_SLOW", "5")
    respond("writer", WRITER)
    respond("check", check_reply(2))
    async with client:
        r = await client.post("/api/images/prompt", json={"template": "look", "inputs": LOOK, "note": "nền biển"})
        job = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK})
        events = await wait_job(module, job.json()["job"]["id"])
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["fallback"] is True and "quá 0.5 giây" in out["notice"] and "prompt dựng sẵn" in out["notice"]
    assert out["prompt"].startswith("Reference image 1 = character") and "Fashion lookbook triptych" in out["prompt"]
    assert "[" not in out["prompt"] and "warm beige seamless studio" in out["prompt"] and "nền biển" in out["prompt"]
    assert out["seconds"] < 3
    [written] = [e["data"] for e in events if e["event"] == "step" and e["data"].get("prompt")]
    assert written["phase"] == "write" and written["fallback"] is True and "prompt dựng sẵn" in written["text"]
    assert events[-1]["event"] == "done"
