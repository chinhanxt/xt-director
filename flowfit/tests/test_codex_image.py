"""#205: nơi tạo ảnh Codex (codex giả = script trả JSONL + ghi ảnh vào generated_images), xoay vòng hồ sơ, đăng nhập."""
import asyncio
import base64
import json
import os
import stat
import sys
import time
from pathlib import Path

import pytest

from test_image_gen import LOOK, api, wait_job  # noqa: F401 — fixture dùng chung (FlowFit giả, agy giả)

SECRET_TOKEN = "sk-SECRETxSECRETxSECRET"
ACCESS = "eyJhbGciOiJub25lIn0.eyJzZWNyZXQiOiJ4In0.SECRETSIG"

# codex giả. exec: ghi calls.jsonl (CODEX_HOME, -i, stdin); chế độ theo file <CODEX_HOME>/mode:
# ok (mặc định) = ảnh vào generated_images/<thread>/, quota = sự kiện error hết lượt, noimg = chỉ trả lời chữ.
# app-server (#211): JSON-RPC theo dòng; <CODEX_HOME>/rl.json = rateLimits trả về, "hang" = không trả lời,
# "revoked" = lỗi token; model/list trả 2 model. Mặc định Plus còn 100%.
# login --device-auth: in link + mã, chờ file <CODEX_HOME>/go rồi ghi auth.json giả (không đăng nhập thật).
FAKE_CODEX = f"""#!{sys.executable}
import json, os, shutil, sys, time, uuid
home = os.environ["CODEX_HOME"]
args = sys.argv[1:]
if args[:1] == ["app-server"]:
    rl_file = os.path.join(home, "rl.json")
    rl = open(rl_file).read().strip() if os.path.exists(rl_file) else ""
    for line in sys.stdin:
        msg = json.loads(line)
        if "id" not in msg:
            continue
        if msg["method"] == "initialize":
            out = {{"result": {{"userAgent": "fake"}}}}
        elif rl == "hang":
            time.sleep(60)
        elif rl == "revoked":
            out = {{"error": {{"code": -32603, "message": "unexpected status 401 Unauthorized: token_revoked {SECRET_TOKEN}"}}}}
        elif msg["method"] == "model/list":
            out = {{"result": {{"data": [{{"id": "gpt-6.1-sol", "model": "gpt-6.1-sol", "displayName": "GPT-6.1-Sol", "isDefault": True,
                                         "supportedReasoningEfforts": [{{"reasoningEffort": "low"}}, {{"reasoningEffort": "high"}}],
                                         "defaultReasoningEffort": "low"}},
                                        {{"id": "gpt-6-luna", "model": "gpt-6-luna", "displayName": "GPT-6-Luna", "isDefault": False}}]}}}}
        else:
            limits = json.loads(rl) if rl else {{"primary": {{"usedPercent": 0, "windowDurationMins": 300, "resetsAt": 4102444800}},
                                                   "secondary": {{"usedPercent": 0, "windowDurationMins": 10080, "resetsAt": 4102444800}},
                                                   "planType": "plus"}}
            out = {{"result": {{"rateLimits": limits}}}}
        print(json.dumps({{"jsonrpc": "2.0", "id": msg["id"], **out}}), flush=True)
    sys.exit(0)
if args[:1] == ["login"]:
    print("Follow these steps to sign in with ChatGPT using device code authorization:", flush=True)
    print("   \\x1b[94mhttps://auth.openai.com/codex/device\\x1b[0m", flush=True)
    print("2. Enter this one-time code \\x1b[90m(expires in 15 minutes)\\x1b[0m", flush=True)
    print("   \\x1b[94mAB12-CD34E\\x1b[0m", flush=True)
    while not os.path.exists(os.path.join(home, "go")):
        time.sleep(0.05)
    open(os.path.join(home, "auth.json"), "w").write(open(os.environ["FAKE_AUTH"]).read())
    print("Successfully logged in", flush=True)
    sys.exit(0)
prompt = sys.stdin.read()
refs = [args[i + 1] for i, a in enumerate(args) if a == "-i"]
with open(os.environ["FAKE_CODEX_CALLS"], "a") as f:
    f.write(json.dumps({{"home": home, "args": args, "refs": [os.path.basename(r) for r in refs],
                        "ref_bytes": [open(r, "rb").read().hex() for r in refs], "prompt": prompt}}) + "\\n")
mode = open(os.path.join(home, "mode")).read().strip() if os.path.exists(os.path.join(home, "mode")) else "ok"
tid = str(uuid.uuid4())
print(json.dumps({{"type": "thread.started", "thread_id": tid}}), flush=True)
print(json.dumps({{"type": "turn.started"}}), flush=True)
if mode == "quota":
    msg = "You've hit your usage limit. Upgrade to Pro or try again in 2 hours 30 minutes."
    print(json.dumps({{"type": "error", "message": msg}}), flush=True)
    print(json.dumps({{"type": "turn.failed", "error": {{"message": msg}}}}), flush=True)
    sys.stderr.write("auth {SECRET_TOKEN} Bearer {ACCESS}\\n")
    sys.exit(1)
if mode == "noimg":
    print(json.dumps({{"type": "item.completed", "item": {{"type": "agent_message", "text": "I couldn\u2019t generate the image because the built-in image generation tool isn\u2019t available in this session. I didn\u2019t run shell commands or create files."}}}}), flush=True)
    sys.exit(0)
out = os.path.join(home, "generated_images", tid)
os.makedirs(out, exist_ok=True)
shutil.copy(os.environ["FAKE_IMG"], os.path.join(out, "exec-1.png"))
print(json.dumps({{"type": "item.completed", "item": {{"type": "agent_message", "text": "Done."}}}}), flush=True)
print(json.dumps({{"type": "turn.completed", "usage": {{}}}}), flush=True)
"""


def jwt(claims: dict) -> str:
    enc = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")  # noqa: E731
    return f"{enc({'alg': 'none'})}.{enc(claims)}.SIG"


def auth_json(email: str, plan: str) -> str:
    claims = {"email": email, "https://api.openai.com/auth": {"chatgpt_plan_type": plan}}
    return json.dumps({"OPENAI_API_KEY": SECRET_TOKEN, "tokens": {"id_token": jwt(claims), "access_token": ACCESS,
                                                                  "refresh_token": "rt-SECRETREFRESH"}})


@pytest.fixture
def codex(api, tmp_path, monkeypatch):
    module, client, respond, calls = api
    cx = sys.modules["codex_image"]
    bin_ = tmp_path / "codex"
    bin_.write_text(FAKE_CODEX)
    bin_.chmod(bin_.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setenv("FLOWFIT_CODEX_BIN", str(bin_))
    monkeypatch.setenv("FAKE_CODEX_CALLS", str(tmp_path / "codex_calls.jsonl"))
    root = tmp_path / "codex_profiles"
    monkeypatch.setattr(cx, "PROFILES_ROOT", root)
    monkeypatch.setattr(cx, "_stores", {})

    def profile(name: str, email: str, plan: str = "plus", mode: str = "ok", rl=None) -> Path:
        home = root / name
        home.mkdir(parents=True, exist_ok=True)
        (home / "auth.json").write_text(auth_json(email, plan))
        (home / "mode").write_text(mode)
        if rl is not None:
            (home / "rl.json").write_text(rl if isinstance(rl, str) else json.dumps(rl))
        return home

    def codex_calls() -> list[dict]:
        p = tmp_path / "codex_calls.jsonl"
        return [json.loads(x) for x in p.read_text().splitlines()] if p.exists() else []

    return module, client, profile, codex_calls, cx


async def add(client, home: Path, label: str = "") -> dict:
    r = await client.post("/api/images/codex/profiles", json={"path": str(home), "label": label})
    assert r.status_code == 200, r.text
    return r.json()


def no_secret(text: str):
    for s in (SECRET_TOKEN, ACCESS, "SECRETSIG", "rt-SECRETREFRESH", "id_token", "access_token"):
        assert s not in text, s


@pytest.mark.asyncio
async def test_profiles_api_shows_email_plan_toggle_delete_and_never_tokens(codex):
    module, client, profile, _, cx = codex
    a = profile("acc1", "a@x.com", "plus")
    b = profile("acc 6", "b@x.com", "free")
    async with client:
        p1 = await add(client, a)
        p2 = await add(client, b, "Sáu")
        dup = await client.post("/api/images/codex/profiles", json={"path": str(a)})
        missing = await client.post("/api/images/codex/profiles", json={"path": str(a) + "-khong-co"})
        off = await client.patch(f"/api/images/codex/profiles/{p2['id']}", json={"enabled": False})
        listing = await client.get("/api/images/codex/profiles")
        stored = (module.DATA / "codex_profiles.json").read_text()
        gone = await client.delete(f"/api/images/codex/profiles/{p1['id']}")
        after = (await client.get("/api/images/codex/profiles")).json()
    assert dup.status_code == 409 and missing.status_code == 422
    assert p1["label"] == "acc1" and p1["email"] == "a@x.com" and p1["plan"] == "plus" and p1["status"] == "ready"
    assert p2["label"] == "Sáu" and p2["plan"] == "free"
    assert off.json()["status"] == "off"
    body = listing.json()
    assert body["total"] == 2 and body["ready"] == 1
    no_secret(listing.text + stored)
    assert gone.status_code == 200 and [p["label"] for p in after["profiles"]] == ["Sáu"]
    assert (a / "auth.json").exists()  # xoá khỏi app không đụng thư mục hồ sơ


@pytest.mark.asyncio
async def test_codex_job_puts_image_in_library_with_refs_in_order_via_stdin(codex):
    module, client, profile, codex_calls, cx = codex
    home = profile("acc1", "a@x.com")
    async with client:
        await add(client, home)
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook.",
                                                        "aspect": "9:16", "engine": "codex", "skip_check": True})
        assert r.status_code == 200, r.text
        events = await wait_job(module, r.json()["job"]["id"])
        listing = (await client.get("/api/images/codex/profiles")).json()
    assert events[-1]["event"] == "done", events
    [call] = codex_calls()
    assert call["home"] == str(home.resolve())
    uploads = module.DATA / "uploads"
    assert call["refs"] == ["ref-1.jpg", "ref-2.jpg"]
    assert [bytes.fromhex(h) for h in call["ref_bytes"]] == [(uploads / "model.jpg").read_bytes(),
                                                             (uploads / "pants-worn.jpg").read_bytes()]
    assert "Lookbook." in call["prompt"] and "exactly ONCE" in call["prompt"] and "9:16" in call["prompt"]
    assert "Reference image 1 = attached image 1 (ref-1.jpg)" in call["prompt"]
    [image] = [e["data"]["image"] for e in events if e["event"] == "image"]
    assert image["engine"] == "codex" and image["account"] == "acc1" and image["prompt"] == "Lookbook."
    assert (module.DATA / "images" / f"{image['id']}.png").read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    assert listing["profiles"][0]["uses"] == 1
    assert any(e["data"].get("profile") == "acc1" for e in events if e["event"] == "step")


@pytest.mark.asyncio
async def test_quota_profile_rests_until_reset_and_next_profile_draws(codex):
    module, client, profile, codex_calls, cx = codex
    p1 = profile("acc1", "a@x.com", mode="quota")
    p2 = profile("acc5", "b@x.com")
    async with client:
        await add(client, p1)
        await add(client, p2)
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook.",
                                                        "engine": "codex", "skip_check": True})
        events = await wait_job(module, r.json()["job"]["id"])
        listing = await client.get("/api/images/codex/profiles")
    assert events[-1]["event"] == "done", events
    assert [c["home"] for c in codex_calls()] == [str(p1.resolve()), str(p2.resolve())]
    rows = {p["label"]: p for p in listing.json()["profiles"]}
    assert rows["acc1"]["status"] == "resting" and "hết lượt" in rows["acc1"]["error"]
    assert 2.4 * 3600 < rows["acc1"]["rest_until"] - time.time() <= 2.5 * 3600 + 5
    assert rows["acc5"]["status"] == "ready" and listing.json()["ready"] == 1
    [image] = [e["data"]["image"] for e in events if e["event"] == "image"]
    assert image["account"] == "acc5"
    no_secret(listing.text + (module.DATA / "images" / "jobs" / f"{r.json()['job']['id']}.jsonl").read_text())


@pytest.mark.asyncio
async def test_all_profiles_out_fails_with_reason_and_no_token_in_log(codex):
    module, client, profile, codex_calls, cx = codex
    async with client:
        await add(client, profile("acc1", "a@x.com", mode="quota"))
        await add(client, profile("acc2", "f@x.com", "free", mode="noimg"))
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook.",
                                                        "engine": "codex", "skip_check": True})
        jid = r.json()["job"]["id"]
        events = await wait_job(module, jid)
        job = (await client.get(f"/api/images/jobs/{jid}")).json()
        first = len(codex_calls())
        again = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "Lookbook.",
                                                            "engine": "codex", "skip_check": True})
        events2 = await wait_job(module, again.json()["job"]["id"])
    assert job["status"] == "failed" and "Hết hồ sơ Codex" in job["error"]
    assert "acc1: Hồ sơ Codex hết lượt" in job["error"] and "usage limit" in job["error"]
    assert "acc2: Hồ sơ Codex không có công cụ tạo ảnh" in job["error"]
    assert first == 2  # mỗi hồ sơ một lần, không thử lại
    no_secret(json.dumps(events, ensure_ascii=False) + job["error"])
    # lượt sau: acc1 đang nghỉ, acc2 lỗi lần trước vẫn được thử (xếp cuối)
    assert len(codex_calls()) == 3 and events2[-1]["event"] == "error"


@pytest.mark.asyncio
async def test_no_profile_ready_fails_with_hint(codex):
    module, client, profile, codex_calls, cx = codex
    async with client:
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "x",
                                                        "engine": "codex", "skip_check": True})
        jid = r.json()["job"]["id"]
        await wait_job(module, jid)
        job = (await client.get(f"/api/images/jobs/{jid}")).json()
    assert job["status"] == "failed" and "Chưa có hồ sơ Codex nào sẵn sàng" in job["error"] and codex_calls() == []


@pytest.mark.asyncio
async def test_parallel_images_use_different_profiles(codex):
    module, client, profile, codex_calls, cx = codex
    async with client:
        await add(client, profile("acc1", "a@x.com"))
        await add(client, profile("acc5", "b@x.com"))
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "x", "count": 2,
                                                        "engine": "codex", "skip_check": True})
        events = await wait_job(module, r.json()["job"]["id"])
    assert events[-1]["event"] == "done"
    assert sorted(e["data"]["image"]["account"] for e in events if e["event"] == "image") == ["acc1", "acc5"]


def test_parse_reset_reads_in_and_at_forms():
    cx = __import__("codex_image")
    now = time.mktime((2026, 10, 30, 21, 0, 0, 0, 0, -1))
    assert cx.parse_reset("try again in 1 day 2 hours.", now) == now + 26 * 3600
    assert cx.parse_reset("Try again at 9:41 PM.", now) == now + 41 * 60
    assert cx.parse_reset("try again at 8:00 PM", now) == now + 23 * 3600  # đã qua: sang hôm sau
    assert cx.parse_reset("try again at Nov 2nd, 2026 9:41 PM.", now) == time.mktime((2026, 11, 2, 21, 41, 0, 0, 0, -1))
    assert cx.parse_reset("limit reached", now) is None


@pytest.mark.asyncio
async def test_login_shows_device_code_then_adds_profile_and_registers_switcher(codex, tmp_path, monkeypatch):
    module, client, profile, codex_calls, cx = codex
    root = cx.PROFILES_ROOT
    root.mkdir(parents=True)
    (root / "profiles.json").write_text(json.dumps({"active_profile": "acc1", "profiles": [
        {"id": "6", "name": "acc mua", "alias": "acc mua", "email": "m@x.com", "dir": str(root / "acc mua"),
         "created_at": 1}]}))
    fake_auth = tmp_path / "fake_auth.json"
    fake_auth.write_text(auth_json("new@x.com", "plus"))
    monkeypatch.setenv("FAKE_AUTH", str(fake_auth))
    async with client:
        bad = await client.post("/api/images/codex/login", json={"label": "../x"})
        r = await client.post("/api/images/codex/login", json={"label": "acc7"})
        st = r.json()
        assert st["status"] == "waiting" and st["url"] == "https://auth.openai.com/codex/device" and st["code"] == "AB12-CD34E"
        (root / "acc7" / "go").write_text("1")
        for _ in range(100):
            st = (await client.get(f"/api/images/codex/login/{st['id']}")).json()
            if st["status"] != "waiting":
                break
            await asyncio.sleep(0.05)
        listing = await client.get("/api/images/codex/profiles")
    assert bad.status_code == 422
    assert st["status"] == "done" and st["profile"]
    [p] = listing.json()["profiles"]
    assert p["label"] == "acc7" and p["email"] == "new@x.com" and p["plan"] == "plus" and p["status"] == "ready"
    meta = json.loads((root / "profiles.json").read_text())
    assert meta["profiles"][-1] == {"id": "7", "name": "acc7", "alias": "acc7", "email": "new@x.com",
                                    "dir": str(root / "acc7"), "created_at": meta["profiles"][-1]["created_at"]}
    no_secret(json.dumps(st) + listing.text)


@pytest.mark.asyncio
async def test_login_cancel_kills_codex_and_removes_new_empty_folder(codex):
    module, client, profile, codex_calls, cx = codex
    async with client:
        st = (await client.post("/api/images/codex/login", json={"label": "acc8"})).json()
        assert (cx.PROFILES_ROOT / "acc8").is_dir()
        c = (await client.delete(f"/api/images/codex/login/{st['id']}")).json()
        for _ in range(100):
            if not (cx.PROFILES_ROOT / "acc8").exists():
                break
            await asyncio.sleep(0.05)
        listing = (await client.get("/api/images/codex/profiles")).json()
    assert c["status"] == "cancelled" and not (cx.PROFILES_ROOT / "acc8").exists() and listing["total"] == 0


@pytest.mark.asyncio
async def test_login_timeout_fails(codex, monkeypatch):
    module, client, profile, codex_calls, cx = codex
    monkeypatch.setattr(cx, "LOGIN_TIMEOUT", 1)
    async with client:
        st = (await client.post("/api/images/codex/login", json={"label": "acc9"})).json()
        for _ in range(100):
            st = (await client.get(f"/api/images/codex/login/{st['id']}")).json()
            if st["status"] != "waiting":
                break
            await asyncio.sleep(0.05)
    assert st["status"] == "failed" and "chưa đăng nhập xong" in st["error"]


def win(used: float, mins: int, reset: float) -> dict:
    return {"usedPercent": used, "windowDurationMins": mins, "resetsAt": int(reset)}


@pytest.mark.asyncio
async def test_quota_reads_primary_secondary_reset_and_token_error(codex):
    module, client, profile, codex_calls, cx = codex
    soon, later = time.time() + 3600, time.time() + 5 * 86400
    async with client:
        await add(client, profile("plus1", "a@x.com", rl={"primary": win(25, 300, soon), "secondary": win(4, 10080, later),
                                                          "planType": "plus"}))
        await add(client, profile("free1", "f@x.com", "free", rl={"primary": win(10, 10080, later), "planType": "free"}))
        await add(client, profile("dead", "d@x.com", rl="revoked"))
        r = await client.get("/api/images/codex/profiles")
    rows = {p["label"]: p for p in r.json()["profiles"]}
    q = rows["plus1"]["quota"]
    assert q["plan"] == "plus"
    assert q["primary"] == {"label": "Quota 5h", "left": 75.0, "resets_at": int(soon)}
    assert q["secondary"] == {"label": "Quota Tuần", "left": 96.0, "resets_at": int(later)}
    f = rows["free1"]["quota"]
    assert f["plan"] == "free" and f["primary"]["label"] == "Quota Tuần" and "secondary" not in f
    assert rows["dead"]["quota"] == {"error": "Cần đăng nhập lại"}
    no_secret(r.text)


@pytest.mark.asyncio
async def test_quota_timeout_does_not_hang_listing_and_is_cached(codex, monkeypatch):
    module, client, profile, codex_calls, cx = codex
    monkeypatch.setattr(cx, "QUOTA_TIMEOUT", 0.8)
    async with client:
        await add(client, profile("slow", "s@x.com", rl="hang"))
        await add(client, profile("ok", "o@x.com"))
        t0 = time.time()
        r = await client.get("/api/images/codex/profiles")
        took = time.time() - t0
        t1 = time.time()
        await client.get("/api/images/codex/profiles")  # cache: không đọc lại
        cached = time.time() - t1
    rows = {p["label"]: p for p in r.json()["profiles"]}
    assert took < 4, took
    assert cached < 0.5, cached
    assert "Không đọc được quota" in rows["slow"]["quota"]["error"]
    assert rows["ok"]["quota"]["primary"]["left"] == 100.0


@pytest.mark.asyncio
async def test_quota_empty_5h_rests_until_reset_and_more_quota_draws_first(codex):
    module, client, profile, codex_calls, cx = codex
    soon, later = time.time() + 3600, time.time() + 5 * 86400
    out = profile("out", "o@x.com", rl={"primary": win(100, 300, soon), "secondary": win(50, 10080, later)})
    low = profile("low", "l@x.com", rl={"primary": win(80, 300, soon), "secondary": win(10, 10080, later)})
    high = profile("high", "h@x.com", rl={"primary": win(5, 300, soon), "secondary": win(10, 10080, later)})
    async with client:
        for h in (out, low, high):
            await add(client, h)
        r = await client.post("/api/images/jobs", json={"template": "look", "inputs": LOOK, "prompt": "x",
                                                        "engine": "codex", "skip_check": True})
        events = await wait_job(module, r.json()["job"]["id"])
        listing = (await client.get("/api/images/codex/profiles")).json()
    assert events[-1]["event"] == "done", events
    assert [c["home"] for c in codex_calls()] == [str(high.resolve())]
    rows = {p["label"]: p for p in listing["profiles"]}
    assert rows["out"]["status"] == "resting" and abs(rows["out"]["rest_until"] - int(soon)) < 2


@pytest.mark.asyncio
async def test_model_setting_adds_m_flag_and_default_omits_it(codex):
    module, client, profile, codex_calls, cx = codex
    async with client:
        await add(client, profile("acc1", "a@x.com"))
        models = (await client.get("/api/images/codex/models")).json()
        job = {"template": "look", "inputs": LOOK, "prompt": "x", "engine": "codex", "skip_check": True}
        await wait_job(module, (await client.post("/api/images/jobs", json=job)).json()["job"]["id"])
        put = await client.put("/api/images/codex/settings", json={"model": "gpt-6-luna", "effort": "high"})
        bad = await client.put("/api/images/codex/settings", json={"model": "x; rm -rf"})
        bad_effort = await client.put("/api/images/codex/settings", json={"effort": "hi gh"})
        await wait_job(module, (await client.post("/api/images/jobs", json=job)).json()["job"]["id"])
        back = await client.put("/api/images/codex/settings", json={"model": ""})
        await wait_job(module, (await client.post("/api/images/jobs", json=job)).json()["job"]["id"])
        got = (await client.get("/api/images/codex/settings")).json()
    assert [m["id"] for m in models["models"]] == ["gpt-6.1-sol", "gpt-6-luna"] and models["models"][0]["default"]
    assert models["models"][0]["efforts"] == ["low", "high"] and models["models"][0]["default_effort"] == "low"
    assert put.json() == {"model": "gpt-6-luna", "effort": "high"} and bad.status_code == 422
    assert bad_effort.status_code == 422 and back.json() == {"model": "", "effort": ""}
    first, second, third = [c["args"] for c in codex_calls()]
    assert "-m" not in first and "-m" not in third and "-c" not in first and "-c" not in third
    assert second[second.index("-c") + 1] == 'model_reasoning_effort="high"'
    assert second[second.index("-m") + 1] == "gpt-6-luna"
    assert got == {"model": "", "effort": ""}
