"""FlowFit — dịch vụ Python chạy kèm EM BÔNG (FastAPI, chỉ nghe 127.0.0.1).

Mỗi sản phẩm = 1 video. Dịch vụ này giữ phần không cần Google Flow:
  1. AI đạo diễn (AGYXT) xem ảnh + skill chủ đề → kịch bản N cảnh.
  2. Cảnh chờ clip từ nguồn tạo media (Muse, nối ở giai đoạn sau) hoặc clip nhập từ máy (flow_import).
  3. Đủ clip → ghép (re-encode, bỏ khung trùng ở chỗ nối, fade audio 30ms) → video hoàn chỉnh.
Chạy: KOL_DATA_DIR=flowfit/data .venv/bin/uvicorn server:app --host 127.0.0.1 --port <cổng>
"""
import asyncio
import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import traceback
import uuid
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import director as AI
import continuity
from post_plan import write_json
from studio_agent import Runtime, create_router, local_upload
from project_names import display_name, short_title
from script_templates import create_router as script_router
from flow_import import create_router as flow_import_router
from post_render import create_router as post_router
import image_gen
import showcase
from image_gen import create_router as image_router
from post_agent import warm_all as post_agent_warm
from skill_select import create_router as skills_router
from video_references import VideoReferences
import export_receipt
from publishing import Publishing
from local_actions import local_actions
from parent_watch import watch_parent
import agy_session

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("KOL_DATA_DIR", str(ROOT / "data"))).resolve()
UPLOADS = DATA / "uploads"
OUT = DATA / "out"
DB_PATH = DATA / "db.json"
for d in (UPLOADS, OUT):
    d.mkdir(parents=True, exist_ok=True)

PORT = int(os.environ.get("KOL_STUDIO_PORT", "8300"))
FPS = 24

# ─── DB ───────────────────────────────────────────────────────────────────────

def load_db() -> dict:
    if DB_PATH.exists():
        d = json.loads(DB_PATH.read_text())
        if d.get("version") == 2:
            return d
        shutil.copy(DB_PATH, DB_PATH.with_name("db.v1.json"))  # dữ liệu bản cũ giữ lại, không dùng nữa
        return {"version": 2, "kols": d.get("kols", []), "batches": []}
    return {"version": 2, "kols": [], "batches": []}


db = load_db()


def save_db():
    tmp = DB_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(db, ensure_ascii=False, indent=1))
    tmp.replace(DB_PATH)


def find(items, id_):
    return next((x for x in items if x["id"] == id_), None)


def now() -> float:
    return time.time()


def new_id() -> str:
    return uuid.uuid4().hex[:10]


def rel(p: Path) -> str:
    return "/files/" + str(p.relative_to(DATA))


def absf(url: str) -> Path:
    return DATA / url.split("?")[0].removeprefix("/files/")


def log(v: dict, msg: str):
    v.setdefault("log", []).append(f"{time.strftime('%H:%M:%S')} {msg}")
    v["log"] = v["log"][-60:]


# ─── Ảnh / video tiện ích ─────────────────────────────────────────────────────

def ff(*args):
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg: {r.stderr[-400:]}")


def probe_duration(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                          str(path)], capture_output=True, text=True).stdout.strip()
    return float(out or 0)


def normalize_image(src: Path, dst: Path):
    """JPEG RGB nền trắng (PNG trong suốt), cạnh dài ≤ 1536."""
    try:
        ff("-i", str(src), "-filter_complex",
           "[0:v]scale='if(gt(iw,ih),min(1536,iw),-2)':'if(gt(iw,ih),-2,min(1536,ih))',format=rgba[i];"
           "color=white:s=16x16[c];[c][i]scale2ref[c2][i2];[c2][i2]overlay=format=auto,format=yuvj420p",
           "-frames:v", "1", "-q:v", "2", str(dst))
    except RuntimeError as e:
        raise HTTPException(400, f"Không đọc được ảnh: {e}")


def last_frame(video: Path, dst: Path):
    ff("-sseof", "-0.3", "-i", str(video), "-update", "1", "-q:v", "2", str(dst))


def contact_sheet(video: Path, dst: Path, n: int = 6):
    dur = probe_duration(video) or 4
    ff("-i", str(video), "-vf", f"fps={n / dur:.4f},scale=360:-2,tile=3x{(n + 2) // 3}", "-frames:v", "1",
       "-q:v", "3", str(dst))


def assemble(segments: list[tuple[Path, str]], dst: Path):
    """Ghép re-encode. join của từng đoạn (so với đoạn trước):
      trim — nối liền (khung đầu trùng khung cuối đoạn trước → bỏ 1 khung)
      cut  — cắt thẳng (match cut)
      fade — hoà 0.25s (đoạn được chạy lại riêng nên không còn nối khớp khung)
    Audio: fade 30ms ở mỗi chỗ nối, hoà 0.25s với join fade."""
    fr, xd = 1 / FPS, 0.25
    inputs, fc = [], []
    durs = []
    # clip khác cỡ: xfade / concat đòi cùng cỡ → đưa hết về cỡ clip đầu (phủ kín, cắt giữa)
    sizes = [subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                             "stream=width,height", "-of", "csv=p=0", str(p)],
                            capture_output=True, text=True, check=True).stdout.strip() for p, _ in segments]
    w, h = sizes[0].split(",")
    fit = (f"scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h},setsar=1,"
           if len(set(sizes)) > 1 else "")
    for i, (path, join) in enumerate(segments):
        inputs += ["-i", str(path)]
        skip = i > 0 and join == "trim"
        d = probe_duration(path) - (fr if skip else 0)
        durs.append(d)
        fc.append(f"[{i}:v]{'trim=start_frame=1,' if skip else ''}setpts=PTS-STARTPTS,{fit}fps={FPS},format=yuv420p,"
                  f"settb=1/{FPS}[v{i}]")
        fc.append(f"[{i}:a]{f'atrim=start={fr:.5f},' if skip else ''}asetpts=PTS-STARTPTS,aresample=48000,"
                  f"afade=t=in:d=0.03,afade=t=out:st={max(0, d - 0.03):.3f}:d=0.03[a{i}]")
    vcur, acur, total = "v0", "a0", durs[0]
    for i in range(1, len(segments)):
        join = segments[i][1]
        if join == "fade":
            fc.append(f"[{vcur}][v{i}]xfade=transition=fade:duration={xd}:offset={total - xd:.4f}[vx{i}]")
            fc.append(f"[{acur}][a{i}]acrossfade=d={xd}[ax{i}]")
            total += durs[i] - xd
        else:
            fc.append(f"[{vcur}][{acur}][v{i}][a{i}]concat=n=2:v=1:a=1[vc{i}][ax{i}]")
            fc.append(f"[vc{i}]settb=1/{FPS}[vx{i}]")
            total += durs[i]
        vcur, acur = f"vx{i}", f"ax{i}"
    ff(*inputs, "-filter_complex", ";".join(fc), "-map", f"[{vcur}]", "-map", f"[{acur}]", "-c:v", "libx264",
       "-crf", "17", "-preset", "medium", "-r", str(FPS), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
       str(dst))


async def save_upload(file: UploadFile, prefix: str) -> Path:
    raw = UPLOADS / f"{prefix}_{new_id()}_raw{Path(file.filename or 'x.jpg').suffix or '.jpg'}"
    raw.write_bytes(await file.read())
    dst = raw.with_name(raw.name.replace("_raw", "")).with_suffix(".jpg")
    await asyncio.to_thread(normalize_image, raw, dst)
    raw.unlink(missing_ok=True)
    return dst


# ─── Trạng thái worker ────────────────────────────────────────────────────────

state = {"busy": None, "agy_waiting": 0}  # agy_waiting: lệnh Kịch bản AI đang chờ tới lượt agy


def all_videos():
    for b in db["batches"]:
        for v in b["videos"]:
            yield b, v


def ref_list(b, v) -> list[tuple[str, str, dict | None]]:
    """Ảnh tham chiếu theo thứ tự cố định = 'reference image 1..N' trong prompt."""
    out = [("ref1_kol.jpg", "KOL (gương mặt + dáng người)", b.get("kol"))]
    for i, img in enumerate(v["product"]["images"]):
        out.append((f"ref{len(out) + 1}_product.jpg", "sản phẩm" + (" (góc khác)" if i else " (ảnh chính)"), img))
    for img in b.get("shared", []):
        out.append((f"ref{len(out) + 1}_scene.jpg", "bối cảnh / tham khảo phong cách", img))
    return out


def continuity_profile(b, v):
    references = []
    for name, _, item in ref_list(b, v):
        if item:
            path = absf(item['image']).resolve()
            if not path.is_relative_to(DATA) or not path.is_file():
                raise ValueError('Ảnh continuity phải nằm trong dữ liệu Studio')
            references.append(('character' if '_kol.' in name else 'product' if '_product.' in name else 'setting', path))
    context = continuity.profile(b, v, references)
    v['continuity'] = context
    folder = OUT / b['id']
    folder.mkdir(exist_ok=True)
    write_json(folder / f'{v["id"]}.continuity.json', context)
    return context


# ─── Các bước xử lý ───────────────────────────────────────────────────────────

async def step_direct(b, v):
    v["status"] = "directing"
    log(v, "AI đạo diễn đang xem ảnh và viết kịch bản…")
    save_db()
    manifest = [(name, role, absf(o["image"]) if o else None) for name, role, o in ref_list(b, v)]
    prompt = b['prompt']
    if b.get('reference_analysis'):
        prompt += '\nVideo mẫu: chỉ học phong cách, giữ yêu cầu user và ảnh sản phẩm/người mẫu. ' + json.dumps(b['reference_analysis'], ensure_ascii=False)
    sensitive = bool(b.get("sensitive"))
    sb = await AI.direct(b["skill_id"], prompt, manifest, b["scenes"], b["duration"], b["aspect"],
                         v["product"].get("name", ""), sensitive=sensitive)
    v["storyboard"] = {k: sb.get(k) for k in ("kol_bible", "product_bible", "product_name_vi", "setting",
                                              "title", "caption") + (("sensitive_group",) if sensitive else ())}
    v["scenes"] = [{
        "idx": i, "purpose": s.get("purpose", ""), "transition": s["transition"],
        "keyframe_prompt": s.get("keyframe_prompt", ""), "video_prompt": s["video_prompt"],
        "dialogue": s.get("dialogue", ""), "end_state": s.get("end_state", ""),
        "status": "pending", "img_attempts": 0, "vid_attempts": 0, "candidates": [],
        "image": None, "start_media_id": None, "video": None, "operation": None,
        "qc_image": None, "qc_video": None, "error": "",
    } for i, s in enumerate(sb["scenes"])]
    v["status"] = "producing"
    continuity_profile(b, v)
    log(v, f"Kịch bản xong: {v['storyboard'].get('title', '')}")
    save_db()



def joins(v) -> list[tuple[Path, str]]:
    segs = []
    for i, s in enumerate(v["scenes"]):
        if i == 0:
            join = "cut"
        elif s["transition"] == "match_cut":
            join = "cut"
        else:
            join = "trim" if s.get("chain_src") == v["scenes"][i - 1]["video"] else "fade"
        segs.append((absf(s["video"]), join))
    return segs


async def step_assemble(b, v):
    v["status"] = "assembling"
    save_db()
    dst = OUT / b["id"] / f"final_{v['id']}.mp4"
    tmp = dst.with_name(f"{dst.stem}_{new_id()}.tmp.mp4")
    try:
        await asyncio.to_thread(assemble, joins(v), tmp)
        tmp.replace(dst)
    finally:
        tmp.unlink(missing_ok=True)
    v["final"] = rel(dst) + f"?v={int(now())}"
    v.pop('post_id', None)
    v["final_stale"] = False
    v["status"] = "done"
    log(v, "Đã ghép video hoàn chỉnh")
    save_db()


async def step_replan(b, v, s):
    req = s.pop("redo_request")
    s["status"] = "replanning"
    log(v, f"Cảnh {s['idx'] + 1}: AI đang xem lại theo góp ý «{req['feedback'] or 'không ghi'}»")
    save_db()
    v['storyboard']['continuity'] = continuity_profile(b, v)
    files = {name: (role, absf(o["image"])) for name, role, o in ref_list(b, v) if o}
    if s.get("image"):
        files["current_start_frame.jpg"] = ("ảnh khung đầu hiện tại của cảnh", absf(s["image"]))
    if s.get("video"):
        sheet = absf(s["video"]).with_suffix(".sheet.jpg")
        if not sheet.exists():
            await asyncio.to_thread(contact_sheet, absf(s["video"]), sheet)
        files["current_video_frames.jpg"] = ("các khung hình của video hiện tại, trái→phải, trên→dưới", sheet)
    try:
        plan = await AI.replan(b["skill_id"], v["storyboard"], v["scenes"], s["idx"], req["feedback"], files,
                               req["target"], b["duration"], sensitive=bool(b.get("sensitive")))
    except AI.DirectorError as e:
        s["status"] = "done" if s.get("video") else "pending"
        s["error"] = f"AI không lập được kế hoạch sửa: {e}"
        save_db()
        return
    s["pending_complaint"] = {"kind": plan["redo"], "text": req["feedback"]} if req["feedback"].strip() else None
    s["history"] = (s.get("history") or []) + [{
        "feedback": req["feedback"], "redo": plan["redo"], "diagnosis": plan.get("diagnosis"), "changes": plan.get("changes"),
        "image": s.get("image"), "video": s.get("video"), "at": now()}]
    s["diagnosis"] = plan.get("diagnosis", "")
    s["video_prompt"] = plan["video_prompt"]
    s["dialogue"] = plan.get("dialogue", s.get("dialogue", ""))
    s["end_state"] = plan.get("end_state") or s.get("end_state", "")
    s["qc_video"], s["error"] = None, ""
    s["vid_attempts"] = 0
    if plan["redo"] == "image":
        s["keyframe_prompt"] = plan.get("keyframe_prompt") or s["keyframe_prompt"]
        s.update({"status": "pending", "img_attempts": 0, "candidates": [], "qc_image": None, "approved": True})
    else:
        s["status"] = "ready" if s.get("start_media_id") else "pending"
    log(v, f"Cảnh {s['idx'] + 1}: AI chẩn đoán — {s['diagnosis']}")
    reset_after(v, s["idx"], req.get("rechain", True))
    continuity_profile(b, v)
    save_db()


def reset_after(v, idx: int, rechain: bool):
    continuity.invalidate(v, idx, rechain)



def next_step():
    """Chọn 1 bước làm được ngay. Lô cũ trước; trong lô, video theo thứ tự.
    Cảnh chưa có clip thì chờ nguồn tạo media — dịch vụ này không tự tạo ảnh/video."""
    for b in reversed(db["batches"]):
        if b.get("paused"):
            continue
        for v in b["videos"]:
            if v["status"] in ("done", "failed", "review", "assembling"):
                continue
            if v["status"] in ("queued", "directing"):
                return step_direct, (b, v)
            for x in v["scenes"]:
                if (x.get("redo_request") and x["status"] not in ("rendering", "keyframe", "qc_image", "qc_video")
                        and all(p["status"] == "done" and not p.get("redo_request") for p in v["scenes"][:x["idx"]])):
                    return step_replan, (b, v, x)
            if all(s["status"] == "done" for s in v["scenes"]):
                if b.get("auto_assemble") and v["status"] == "producing":
                    return step_assemble, (b, v)
                if v["status"] == "producing":
                    v["status"] = "review"  # người dùng xem các cảnh rồi tự bấm Ghép
                    log(v, "Các cảnh đã xong — chờ bạn xem và bấm Ghép video")
                    save_db()
    return None


async def run_step(fn, args):
    v = args[1]
    s = args[2] if len(args) > 2 else None
    state["busy"] = v["id"]
    try:
        await fn(*args)
    except Exception as e:
        msg = str(e)
        traceback.print_exc()
        v["errors"] = v.get("errors", 0) + 1
        log(v, f"Lỗi: {msg[:300]}")
        if s:
            s["error"] = msg[:400]
        if fn is step_direct:
            v["status"] = "failed" if v["errors"] >= 2 else "queued"
        elif fn is step_assemble or v["errors"] >= 8:
            v["status"] = "failed"
        if v["status"] == "failed":
            v["error"] = msg[:400]
        save_db()
    finally:
        state["busy"] = None


async def worker():
    for _, v in all_videos():  # khôi phục sau restart: bước dở dang chạy lại
        if v["status"] == "directing":
            v["status"] = "queued"
        if v["status"] == "assembling":
            v["status"] = "review"
        for s in v.get("scenes", []):
            if s["status"] == "replanning":
                s["status"] = "done" if s.get("video") else "pending"
    save_db()
    while True:
        try:
            st = next_step()
            if st:
                await run_step(*st)
                continue
        except Exception:
            traceback.print_exc()
        await asyncio.sleep(2)


@asynccontextmanager
async def lifespan(app):
    await publishing.recover()
    publishing.start_scheduler()
    tasks = [asyncio.create_task(worker()), asyncio.create_task(flow_import.watch()), asyncio.create_task(watch_parent())]
    await showcase_router.resume()  # #214: job Khoe đồ dở dang (clip Muse đang chạy, ghép dở)
    if 'PYTEST_CURRENT_TEST' not in os.environ:
        tasks.append(asyncio.create_task(post_agent_warm()))  # nạp sẵn phiên agy + model nhúng ngay khi app mở
    yield
    await agy_session.close_all()  # trước tiên: tắt app thì kill phiên agy giữ sẵn (#106)
    for t in tasks:
        t.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    await references.close()
    await publishing.close()


app = FastAPI(lifespan=lifespan)
app.middleware('http')(local_actions)
references = VideoReferences(DATA)
# #158: "bản đã duyệt" = bản Xuất MP4 của Hậu kỳ (có biên nhận sha256); bật / tắt ở Cài đặt, tắt mặc định
publishing = Publishing(DATA, lambda source: export_receipt.source(DATA, source),
                        enabled=os.environ.get('FLOWFIT_PUBLISH_ENABLED', '0') == '1',
                        exports=lambda: export_receipt.exports(DATA))
app.include_router(references.router)
app.include_router(publishing.router)
app.include_router(script_router(DATA))
flow_import = flow_import_router(db, save_db, OUT, rel, new_id, now, log, step_assemble, absf=absf)
app.include_router(flow_import)
post = post_router(DATA, assemble, probe_duration, rel, absf)
app.include_router(post)
showcase_router = showcase.create_router(DATA, post.edits)  # #214 Khoe đồ nhanh: ghép bằng hàm bản dựng của Hậu kỳ
app.include_router(showcase_router)
app.include_router(image_router(DATA, lambda src, name: kol_from_image(src, name)))
app.include_router(skills_router())  # #161 trang Quản lý skill
app.mount("/files", StaticFiles(directory=DATA), name="files")


# ─── API ──────────────────────────────────────────────────────────────────────

@app.get("/api/status")
async def status():
    active = sum(1 for b, v in all_videos() if not b.get("paused") and v["status"] not in ("done", "failed"))
    return {"active": active, "busy": state["busy"], "agy_waiting": state["agy_waiting"]}


@app.get("/api/skills")
async def skills():
    return [{k: s[k] for k in ("id", "name", "category", "desc", "default_scenes", "allow_match_cut")}
            for s in AI.load_skills()]


class StoryboardIn(BaseModel):
    skill_id: str
    prompt: str = ""
    kol_image: str | None = None
    product_images: list[str] = []
    product_name: str = ""
    clips: int = 3
    duration: int = 8
    aspect: str = "9:16"
    model: str | None = None
    sensitive: bool = False  # Chế độ nhạy cảm (18+, #122)


@app.post("/api/storyboard")
async def write_storyboard(body: StoryboardIn):
    """Đạo diễn AI viết storyboard (mỗi clip một prompt) từ ảnh đã tải lên + skill. Chưa lưu vào lô nào."""
    try:
        AI.get_skill(body.skill_id)
    except AI.DirectorError as e:
        raise HTTPException(400, str(e))
    if not 1 <= body.clips <= 6:
        raise HTTPException(400, "Số clip 1–6")
    if not body.product_images:
        raise HTTPException(400, "Cần ít nhất 1 ảnh sản phẩm")
    kol = local_upload(DATA, body.kol_image) if body.kol_image else None
    manifest = [("ref1_kol.jpg", "KOL (gương mặt + dáng người)", kol)]
    for i, url in enumerate(body.product_images[:3]):
        manifest.append((f"ref{len(manifest) + 1}_product.jpg", "sản phẩm" + (" (góc khác)" if i else " (ảnh chính)"),
                         local_upload(DATA, url)))
    try:
        return await AI.direct(body.skill_id, body.prompt, manifest, body.clips, body.duration, body.aspect,
                               body.product_name, model=body.model, sensitive=body.sensitive)
    except AI.DirectorError as e:
        raise HTTPException(502, str(e))


class AgyImage(BaseModel):
    name: str
    b64: str


class AgyTextIn(BaseModel):
    prompt: str
    images: list[AgyImage] = []
    model: str | None = None
    timeout: int | None = None


@app.post("/api/agy/text")
async def agy_text(body: AgyTextIn):
    """Một lệnh agy văn bản (Kịch bản AI của app) qua run_agy: chung khóa với storyboard / QC,
    workspace tạm + --gemini_dir riêng, xóa sạch khi xong → {response}."""
    if not body.prompt.strip():
        raise HTTPException(400, "Thiếu prompt cho agy")
    with tempfile.TemporaryDirectory(prefix="agytext_") as folder:
        files = {}
        for img in body.images[:7]:
            if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", img.name):
                raise HTTPException(400, f"Tên ảnh không hợp lệ: {img.name}")
            try:
                data = base64.b64decode(img.b64, validate=True)
            except ValueError:
                raise HTTPException(400, f"Dữ liệu ảnh {img.name} hỏng")
            files[img.name] = Path(folder) / img.name
            files[img.name].write_bytes(data)
        timeout = None if body.timeout is None else max(30, min(600, body.timeout))
        started = False

        def on_start():
            nonlocal started
            started = True
            state["agy_waiting"] -= 1

        state["agy_waiting"] += 1
        try:
            text = await AI.run_agy(body.prompt, files, body.model or AI.AGY_MODELS[0], timeout=timeout, on_start=on_start)
        except (AI.DirectorError, json.JSONDecodeError) as e:
            raise HTTPException(502, str(e))
        except Exception as e:  # lỗi lạ: trả tiếng Việt, không lộ traceback
            raise HTTPException(500, f"agy gặp lỗi không rõ ({type(e).__name__}), thử lại sau")
        finally:
            if not started:
                state["agy_waiting"] -= 1
    return {"response": text}


class QcIn(BaseModel):
    clip: str
    kol_image: str | None = None
    product_images: list[str] = []
    prompt: str = ""
    feedback: str = ""
    faceless: bool = False
    model: str | None = None
    dialogue: str | None = None  # None = không có storyboard: thoại tự do
    audio_mode: Literal["on", "nodialogue", "off"] = "on"


@app.post("/api/qc")
async def qc_clip(body: QcIn):
    """Chấm QC một clip Muse: AI xem clip thật + contact sheet 6 khung + ảnh KOL / sản phẩm
    → {pass, score, issues, fix, transcript, sheet}."""
    video = absf(body.clip) if body.clip.startswith("/files/") else Path(body.clip).expanduser()
    if not video.is_absolute() or not video.is_file():
        raise HTTPException(400, f"Không thấy clip: {body.clip}")
    refs = {}
    if body.kol_image:
        refs["ref1_kol.jpg"] = local_upload(DATA, body.kol_image)
    for url in body.product_images[:3]:
        refs[f"ref{len(refs) + 1}_product.jpg"] = local_upload(DATA, url)
    sheet = DATA / "qc" / f"{new_id()}.jpg"
    sheet.parent.mkdir(parents=True, exist_ok=True)
    try:
        await asyncio.to_thread(contact_sheet, video.resolve(), sheet)
    except RuntimeError as e:
        raise HTTPException(400, f"Không đọc được clip: {e}")
    try:
        qc = await AI.qc_video(sheet, refs, body.prompt, body.faceless, body.feedback, model=body.model,
                               clip=video.resolve(), dialogue=body.dialogue, audio_mode=body.audio_mode)
    except AI.DirectorError as e:
        raise HTTPException(502, "AI QC thất bại: " + str(e).removeprefix("AI đạo diễn thất bại: "))
    return {"issues": "", "fix": "", **qc, "sheet": rel(sheet)}


# ─── Thư viện KOL (#157) ──────────────────────────────────────────────────────

KOL_THUMB = 256  # cạnh dài ảnh nhỏ cho lưới thẻ / cửa sổ chọn
KOL_GEN_PROMPT = (
    "Photorealistic portrait photo of one fictional adult person who will be a recurring brand presenter (KOL). "
    "Look: {desc}. Upper body, facing the camera, face fully visible and sharp, natural friendly expression, "
    "soft even studio light, plain light background, vertical 3:4 frame. No text, no logo, no watermark.")
kol_jobs: dict[str, asyncio.Task] = {}
kol_backfill: dict[str, asyncio.Task] = {}


def kol_thumb(src: Path) -> Path:
    """Ảnh nhỏ JPEG cạnh dài 256 px cạnh ảnh gốc (`kol_x.jpg` → `kol_x_thumb.jpg`)."""
    dst = src.with_name(f"{src.stem}_thumb.jpg")
    ff("-i", str(src), "-vf", f"scale='if(gt(iw,ih),{KOL_THUMB},-2)':'if(gt(iw,ih),-2,{KOL_THUMB})'",
       "-frames:v", "1", "-q:v", "5", str(dst))
    return dst


def kol_owned(url: str | None) -> Path | None:
    """File ảnh do thư viện KOL tạo (uploads/kol_*), chỉ những file này mới được xóa theo KOL."""
    if not url:
        return None
    p = absf(url).resolve()
    return p if p.parent == UPLOADS.resolve() and p.name.startswith("kol_") else None


def new_kol(image: Path, name: str) -> dict:
    thumb = kol_thumb(image)
    return {"id": new_id(), "name": name.strip() or "KOL", "image": rel(image), "thumb": rel(thumb),
            "media_id": None, "created": now()}


def file_sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def find_dup_kol(src_sha: str, img: Path) -> dict | None:
    """Chống trùng KOL: cùng ảnh nguồn (src_sha) hoặc cùng ảnh đã chuẩn hoá (img_sha, tính bù cho KOL cũ)."""
    img_sha = file_sha(img)
    changed = False
    hit = None
    for kol in db["kols"]:
        if kol.get("src_sha") == src_sha:
            hit = kol
            break
        if "img_sha" not in kol:
            try:
                kol["img_sha"] = file_sha(absf(kol["image"]))
                changed = True
            except (HTTPException, OSError):
                kol["img_sha"] = ""
        if kol["img_sha"] == img_sha:
            hit = kol
            break
    if changed:
        save_db()
    return hit


def add_or_dup(path: Path, name: str, src_sha: str) -> dict:
    """Thêm KOL; ảnh đã có thì xoá bản vừa tạo và trả KOL cũ kèm duplicate=True."""
    dup = find_dup_kol(src_sha, path)
    if dup:
        if absf(dup["image"]) != path:
            path.unlink(missing_ok=True)
        return {**dup, "duplicate": True}
    kol = new_kol(path, name)
    kol.update(src_sha=src_sha, img_sha=file_sha(path))
    db["kols"].insert(0, kol)
    save_db()
    return kol


def backfill_thumb(kol: dict):
    try:
        kol["thumb"] = rel(kol_thumb(absf(kol["image"])))
        save_db()
    except (RuntimeError, HTTPException, OSError):
        pass


@app.get("/api/kols")
async def list_kols(all: bool = False):
    """Mặc định chỉ KOL đã có ảnh (cửa sổ chọn ở Tạo ảnh / Sản xuất); `all=1` thêm KOL đang tạo / lỗi (tab KOL)."""
    for k in db["kols"]:
        if k.get("status") == "creating" and k["id"] not in kol_jobs:
            k.update(status="error", error="Bị dừng giữa chừng (ứng dụng đã tắt). Xóa rồi tạo lại.")
        if k.get("image") and not k.get("thumb") and k["id"] not in kol_backfill:
            task = asyncio.get_running_loop().create_task(asyncio.to_thread(backfill_thumb, k))
            kol_backfill[k["id"]] = task
    return [k for k in db["kols"] if all or (k.get("image") and not k.get("status"))]


@app.post("/api/kols")
async def add_kol(name: str = Form(...), file: UploadFile = File(...)):
    raw = await file.read()
    await file.seek(0)
    path = await save_upload(file, "kol")
    return await asyncio.to_thread(add_or_dup, path, name, hashlib.sha256(raw).hexdigest())


def kol_from_image(src: Path, name: str) -> dict:
    """Kho ảnh (#123): chép ảnh vào thư viện KOL (chạy trong thread)."""
    dst = UPLOADS / f"kol_{new_id()}.jpg"
    normalize_image(src, dst)
    return add_or_dup(dst, name, file_sha(src))


class KolGenIn(BaseModel):
    name: str = Field("", max_length=80)
    description: str = Field(..., min_length=3, max_length=1500)


async def run_kol_gen(kol: dict, prompt: str):
    files: list[Path] = []
    try:
        with tempfile.TemporaryDirectory(prefix="kolgen_") as tmp:
            out = Path(tmp) / "kol.png"
            await image_gen.generate_one(prompt, {}, out)
            dst = UPLOADS / f"kol_{new_id()}.jpg"
            files.append(dst)
            await asyncio.to_thread(normalize_image, out, dst)
            thumb = await asyncio.to_thread(kol_thumb, dst)
            files.append(thumb)
        kol.update(image=rel(dst), thumb=rel(thumb))
        kol.pop("status", None)
    except asyncio.CancelledError:
        for f in files:
            f.unlink(missing_ok=True)
        raise
    except Exception as exc:  # noqa: BLE001 — báo rõ trên thẻ KOL
        traceback.print_exception(exc)
        kol.update(status="error", error=str(exc) or type(exc).__name__)
    if find(db["kols"], kol["id"]) is None:  # đã xóa lúc đang tạo
        for f in files:
            f.unlink(missing_ok=True)
        return
    save_db()


@app.post("/api/kols/generate")
async def generate_kol(body: KolGenIn):
    """Tạo KOL bằng AI (agy generate_image, không ảnh tham chiếu). Chạy nền; thẻ ở trạng thái `creating` tới khi xong."""
    desc = " ".join(body.description.split())
    kol = {"id": new_id(), "name": body.name.strip() or "KOL mới", "image": None, "thumb": None, "media_id": None,
           "created": now(), "status": "creating", "description": desc}
    db["kols"].insert(0, kol)
    save_db()
    task = asyncio.get_running_loop().create_task(run_kol_gen(kol, KOL_GEN_PROMPT.format(desc=desc)))
    kol_jobs[kol["id"]] = task
    task.add_done_callback(lambda _t: kol_jobs.pop(kol["id"], None))
    return kol


class KolPatch(BaseModel):
    name: str = Field(..., max_length=80)


@app.patch("/api/kols/{kid}")
async def rename_kol(kid: str, body: KolPatch):
    kol = find(db["kols"], kid)
    if kol is None:
        raise HTTPException(404, "Không có KOL này")
    if not body.name.strip():
        raise HTTPException(422, "Tên KOL không được trống")
    kol["name"] = body.name.strip()
    save_db()
    return kol


@app.delete("/api/kols/{kid}")
async def del_kol(kid: str):
    kol = find(db["kols"], kid)
    db["kols"] = [k for k in db["kols"] if k["id"] != kid]
    save_db()
    if kol is None:
        return {"ok": True}
    task = kol_jobs.get(kid)
    if task is not None and not task.done():
        task.cancel()
    used = {(b.get("kol") or {}).get("image") for b in db["batches"]}  # lô cũ còn dùng ảnh thì giữ file ảnh lớn
    for key in ("image", "thumb"):
        p = kol_owned(kol.get(key))
        if p and not (key == "image" and kol[key] in used):
            p.unlink(missing_ok=True)
    return {"ok": True}


@app.post("/api/uploads")
async def upload(file: UploadFile = File(...)):
    path = await save_upload(file, "img")
    return {"image": rel(path)}


class ProductIn(BaseModel):
    images: list[str]
    name: str = ""


class BatchIn(BaseModel):
    name: str = ""
    prompt: str = ""
    skill_id: str
    scenes: int = 3
    duration: int = 8
    aspect: str = "9:16"
    resolution: str = "720p"
    model: str = "omni_flash"
    kol_id: str | None = None
    model_image: str | None = None
    reference_id: str | None = Field(default=None, pattern=r'^[a-f0-9]{12}$')
    auto_assemble: bool = False
    strict_qc: bool = False
    agent_session_id: str | None = None
    shared: list[str] = []
    approve_first: bool = False
    sensitive: bool = False  # Chế độ nhạy cảm (18+, #122): đạo diễn + Làm lại cảnh dùng cùng cờ
    products: list[ProductIn]


def skill_name(skill_id: str) -> str:
    return next((s["name"] for s in AI.load_skills() if s["id"] == skill_id), skill_id)


@app.post("/api/batches")
async def create_batch(body: BatchIn):
    if body.agent_session_id:
        previous = next((b for b in db["batches"] if b.get("agent_session_id") == body.agent_session_id), None)
        if previous:
            return previous
    try:
        AI.get_skill(body.skill_id)
    except AI.DirectorError as e:
        raise HTTPException(400, str(e))
    if not body.products or (body.skill_id != "study" and not all(p.images for p in body.products)):
        raise HTTPException(400, "Cần ít nhất 1 sản phẩm có ảnh")
    for url in body.shared + [im for p in body.products for im in p.images]:
        local_upload(DATA, url)
    if body.model_image:
        local_upload(DATA, body.model_image)
        if body.kol_id:
            raise HTTPException(400, "Chọn ảnh người mẫu hoặc KOL có sẵn, không chọn cả hai")
    if body.reference_id:
        references.context(body.reference_id)
    if not 1 <= body.scenes <= 6:
        raise HTTPException(400, "Số cảnh 1–6")
    if body.model == "veo":
        body.duration = 8
    kol = None
    if body.model_image:
        kol = {"image": body.model_image, "media_id": None, "name": "Người mẫu của bạn"}
    if body.kol_id:
        k = find(db["kols"], body.kol_id)
        if not k:
            raise HTTPException(400, "KOL không tồn tại")
        kol = {"image": k["image"], "media_id": k.get("media_id"), "name": k["name"]}
    batch = {
        "id": time.strftime("%m%d-%H%M") + "-" + new_id()[:4],
        "name": body.name.strip() or short_title(body.prompt),
        "auto_name": not body.name.strip() or bool(body.agent_session_id),
        "created": now(), "paused": False, "kol": kol,
        "shared": [{"image": i, "media_id": None} for i in body.shared],
        **body.model_dump(exclude={"products", "name", "kol_id", "model_image", "shared"}),
        "videos": [{
            "id": new_id(), "status": "queued", "error": "", "final": None, "storyboard": None, "scenes": [],
            "product": {"name": p.name, "images": [{"image": i, "media_id": None} for i in p.images[:3]]},
            "log": [],
        } for p in body.products],
    }
    if body.reference_id:
        references.snapshot(body.reference_id, OUT / batch['id'])
        batch['reference_analysis'] = references.context(body.reference_id)
    db["batches"].insert(0, batch)
    save_db()
    return batch


@app.get("/api/batches")
async def list_batches():
    out = []
    for b in db["batches"]:
        vs = b["videos"]
        out.append({
            "id": b["id"], "name": b["name"], "display_name": display_name(b), "created": b["created"], "paused": b.get("paused"),
            "skill": skill_name(b["skill_id"]),
            "videos": len(vs), "done": sum(v["status"] == "done" for v in vs),
            "failed": sum(v["status"] == "failed" for v in vs),
            "cover": next((s["image"] for v in vs for s in v["scenes"] if s.get("image")),
                          next((im["image"] for v in vs for im in v["product"]["images"]), None)),
        })
    return out


def get_batch(bid):
    b = find(db["batches"], bid)
    if not b:
        raise HTTPException(404, "Không tìm thấy lô")
    return b


@app.get("/api/batches/{bid}")
async def batch_detail(bid: str):
    b = get_batch(bid)
    return {**b, "display_name": display_name(b), "skill": skill_name(b["skill_id"]), "busy": state["busy"]}


@app.post("/api/batches/{bid}/pause")
async def pause(bid: str, paused: bool = True):
    b = get_batch(bid)
    b["paused"] = paused
    if not paused and b.get("auto_assemble"):
        # A user explicitly resuming after adding quota may retry immediately.
        # Never clear Google's unusual-activity cooldown here.
        if b.get("blocked_kind") == "quota":
            state["video_block_until"] = 0
            state["video_block_reason"] = ""
        b["blocked_kind"] = ""
        for v in b["videos"]:
            if v["status"] != "failed":
                v["error"] = ""
    save_db()
    return {"ok": True}


@app.post("/api/batches/{bid}/retry-failed")
async def retry_failed(bid: str):
    b = get_batch(bid)
    for v in b["videos"]:
        if v["status"] != "failed":
            continue
        v["status"], v["error"], v["errors"] = ("queued" if not v["scenes"] else "producing"), "", 0
        for s in v["scenes"]:
            if s["status"] == "failed":
                s["img_attempts"], s["vid_attempts"], s["error"] = 0, 0, ""
                s["status"] = "ready" if s.get("start_media_id") else "pending"
    b["paused"] = False
    save_db()
    return {"ok": True}


@app.post("/api/batches/{bid}/videos/{vid}/remake")
async def remake(bid: str, vid: str):
    """Làm lại video từ đầu (AI viết kịch bản mới)."""
    b = get_batch(bid)
    v = find(b["videos"], vid)
    if not v:
        raise HTTPException(404)
    if any(s["status"] == "rendering" for s in v["scenes"]):
        raise HTTPException(409, "Video đang render, đợi xong rồi làm lại")
    v.update({"status": "queued", "error": "", "errors": 0, "final": None, "storyboard": None, "scenes": []})
    log(v, "Làm lại từ đầu")
    save_db()
    return {"ok": True}


def get_video(bid, vid):
    b = get_batch(bid)
    v = find(b["videos"], vid)
    if not v:
        raise HTTPException(404, "Không tìm thấy video")
    return b, v


def get_scene(v, idx: int):
    if not 0 <= idx < len(v["scenes"]):
        raise HTTPException(404, "Không có cảnh này")
    return v["scenes"][idx]


class RedoIn(BaseModel):
    feedback: str = ""
    target: str = "auto"   # auto | image | video
    rechain: bool = True   # các cảnh sau nối lại cho liền mạch


@app.post("/api/batches/{bid}/videos/{vid}/scenes/{idx}/redo")
async def redo_scene(bid: str, vid: str, idx: int, body: RedoIn):
    b, v = get_video(bid, vid)
    s = get_scene(v, idx)
    continuity.assert_idle(v, idx, body.rechain)
    if s["status"] in ("rendering", "keyframe", "qc_image", "qc_video", "replanning"):
        raise HTTPException(409, "Cảnh đang chạy, đợi xong rồi làm lại")
    s["redo_request"] = body.model_dump()
    v["final_stale"] = bool(v.get("final"))
    v["errors"] = 0
    v["status"] = "producing"
    b["paused"] = False
    log(v, f"Cảnh {idx + 1}: bạn yêu cầu chạy lại")
    save_db()
    return {"ok": True}


class SceneEdit(BaseModel):
    keyframe_prompt: str | None = None
    video_prompt: str | None = None
    dialogue: str | None = None
    redo: str = "video"      # image | video
    rechain: bool = True


@app.post("/api/batches/{bid}/videos/{vid}/scenes/{idx}/edit")
async def edit_scene(bid: str, vid: str, idx: int, body: SceneEdit):
    """Sửa tay prompt/thoại rồi chạy lại (không qua AI)."""
    b, v = get_video(bid, vid)
    s = get_scene(v, idx)
    continuity.assert_idle(v, idx, body.rechain)
    if s["status"] in ("rendering", "keyframe", "qc_image", "qc_video", "replanning"):
        raise HTTPException(409, "Cảnh đang chạy, đợi xong rồi sửa")
    for k in ("keyframe_prompt", "video_prompt", "dialogue"):
        if getattr(body, k) is not None:
            s[k] = getattr(body, k)
    if body.dialogue is not None and body.dialogue.strip() and "Vietnamese" in s["video_prompt"]:
        s["video_prompt"] = re.sub(r'(Vietnamese:\s*)"[^"]*"', lambda m: m.group(1) + '"' + body.dialogue.strip() + '"',
                                   s["video_prompt"])
    s["qc_video"], s["error"], s["vid_attempts"] = None, "", 0
    if body.redo == "image" and s["transition"] != "continue":
        s.update({"status": "pending", "img_attempts": 0, "candidates": [], "qc_image": None, "approved": True})
    else:
        s["status"] = "ready" if s.get("start_media_id") else "pending"
    reset_after(v, idx, body.rechain)
    continuity_profile(b, v)
    b["paused"] = False
    log(v, f"Cảnh {idx + 1}: bạn sửa prompt và chạy lại {body.redo}")
    save_db()
    return {"ok": True}


@app.post("/api/batches/{bid}/videos/{vid}/scenes/{idx}/approve")
async def approve_scene(bid: str, vid: str, idx: int):
    b, v = get_video(bid, vid)
    s = get_scene(v, idx)
    if s["status"] == "approve":
        s["status"], s["approved"] = "ready", True
        save_db()
    return {"ok": True}


@app.post("/api/batches/{bid}/videos/{vid}/assemble")
async def assemble_video(bid: str, vid: str):
    b, v = get_video(bid, vid)
    if v["status"] == "assembling":
        raise HTTPException(409, "Video đang ghép, đợi xong rồi thử lại")
    if not v["scenes"] or any(s["status"] != "done" for s in v["scenes"]):
        raise HTTPException(409, "Chưa đủ cảnh để ghép")
    try:
        await step_assemble(b, v)
    except Exception as e:
        v["status"] = "review"
        save_db()
        raise HTTPException(500, f"Ghép lỗi: {e}")
    return {"ok": True, "final": v["final"]}


@app.delete("/api/batches/{bid}")
async def delete_batch(bid: str):
    b = get_batch(bid)
    db["batches"].remove(b)
    save_db()
    shutil.rmtree(OUT / bid, ignore_errors=True)
    return {"ok": True}


@app.get("/api/batches/{bid}/zip")
async def batch_zip(bid: str):
    b = get_batch(bid)
    tmp = Path(tempfile.gettempdir()) / f"kol-{bid}.zip"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as z:
        for i, v in enumerate(b["videos"], 1):
            sb = v.get("storyboard") or {}
            name = "".join(c for c in (v["product"].get("name") or sb.get("product_name_vi") or "video")
                           if c.isalnum() or c in " -_").strip() or "video"
            if v.get("final"):
                z.write(absf(v["final"]), f"{i:02d}_{name}.mp4")
                z.writestr(f"{i:02d}_{name}_caption.txt", sb.get("caption") or "")
    return FileResponse(tmp, filename=f"{b['name']}.zip", media_type="application/zip")


app.include_router(create_router(Runtime(DATA, create_batch, BatchIn, get_batch, redo_scene, RedoIn, state, save_db,
                                         reference_context=references.context)))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
