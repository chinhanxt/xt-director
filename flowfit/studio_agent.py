"""Persistent conversation sessions; the existing worker remains the sole media executor."""
import asyncio
import json
import logging
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import brief_agent as planner
from project_names import short_title, display_name

logger = logging.getLogger(__name__)


@dataclass
class Runtime:
    data: Path
    create_batch: Callable
    batch_model: type
    get_batch: Callable
    redo_scene: Callable
    redo_model: type
    state: dict
    save_db: Callable
    post_video: Callable | None = None
    public_batch: Callable | None = None
    reference_context: Callable | None = None


class Product(BaseModel):
    name: str = Field(default="", max_length=200)
    images: list[str] = Field(default_factory=list, max_length=3)


class SessionIn(BaseModel):
    products: list[Product] = Field(default_factory=list, max_length=20)
    model_image: str | None = None
    context_images: list[str] = Field(default_factory=list, max_length=2)
    reference_id: str | None = Field(default=None, pattern=r'^[a-f0-9]{12}$')


class MessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=6000)
    request_id: str = Field(min_length=8, max_length=80)


def local_upload(data: Path, value: str) -> Path:
    prefix = "/files/uploads/"
    if not value.startswith(prefix) or "?" in value or "#" in value or "\\" in value:
        raise HTTPException(400, "Ảnh phải là ảnh đã tải lên Studio")
    path = (data / "uploads" / value[len(prefix):]).resolve()
    if not path.is_relative_to((data / "uploads").resolve()) or not path.is_file():
        raise HTTPException(400, "Không tìm thấy ảnh tải lên hợp lệ")
    return path


class SessionService:
    def __init__(self, runtime: Runtime):
        self.rt = runtime
        self.path = runtime.data / "agent_sessions.json"
        self.sessions = json.loads(self.path.read_text()) if self.path.exists() else {}
        self.locks = {}
        for s in self.sessions.values():
            if s.get("status") == "thinking":
                s["status"] = "collecting"
                s["error"] = "Phiên phân tích bị gián đoạn. Gửi lại yêu cầu để tiếp tục."

    def save(self):
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.sessions, ensure_ascii=False, indent=1))
        tmp.replace(self.path)

    def attachment(self, value: str) -> Path:
        return local_upload(self.rt.data, value)

    def get(self, sid: str) -> dict:
        if sid not in self.sessions:
            raise HTTPException(404, "Không tìm thấy hội thoại")
        return self.sessions[sid]

    def public(self, s: dict) -> dict:
        out = {k: v for k, v in s.items() if k != "requests"}
        out["title"] = short_title(s["title"])
        if s.get("batch_id"):
            try:
                b = self.rt.get_batch(s["batch_id"])
                if self.rt.public_batch:
                    b = self.rt.public_batch(b)
                out["batch"] = {**b, "display_name":display_name(b)}
                out["title"] = display_name(b)
                vs = b["videos"]
                out["status"] = ("done" if all(v["status"] == "done" for v in vs) else
                                 "blocked" if b.get("paused") or any(v["status"] in ("failed", "post_failed") for v in vs) else "producing")
            except HTTPException:
                out["status"] = "blocked"
                out["error"] = "Lô sản xuất đã bị xóa. Tạo hội thoại mới để sản xuất lại."
        return out

    def create(self, body: SessionIn) -> dict:
        assets = body.model_dump()
        self.reference(body.reference_id)
        for p in assets["products"]:
            if not p["images"]:
                raise HTTPException(400, "Mỗi sản phẩm cần ít nhất một ảnh")
            for im in p["images"]:
                self.attachment(im)
        for im in [*assets["context_images"], *([assets["model_image"]] if assets["model_image"] else [])]:
            self.attachment(im)
        sid = uuid.uuid4().hex[:12]
        s = {"id": sid, "created": time.time(), "title": "Video mới", "assets": assets, "messages": [],
             "brief": {}, "requirements": {}, "plan": None, "autonomous": False, "status": "collecting", "batch_id": None,
             "requests": {}, "error": "", "versions": []}
        self.sessions[sid] = s
        self.save()
        return self.public(s)

    def reference(self, reference_id):
        if not reference_id:
            return None
        if not self.rt.reference_context:
            raise HTTPException(503, 'Phân tích video mẫu chưa sẵn sàng')
        return self.rt.reference_context(reference_id)

    def say(self, s: dict, text: str, role="assistant"):
        s["messages"].append({"role": role, "text": text, "created": time.time()})

    def files(self, s: dict) -> dict[str, Path]:
        out = {}
        for i, p in enumerate(s["assets"]["products"]):
            for j, im in enumerate(p["images"]):
                out[f"product_{i + 1}_{j + 1}.jpg"] = self.attachment(im)
        if s["assets"]["model_image"]:
            out["model_reference.jpg"] = self.attachment(s["assets"]["model_image"])
        for i, im in enumerate(s["assets"]["context_images"]):
            out[f"context_{i + 1}.jpg"] = self.attachment(im)
        return out

    async def start(self, s: dict):
        if s["batch_id"]:
            return  # persisted link makes start idempotent
        plan = s["plan"]
        if not plan or not plan["ready"]:
            raise HTTPException(409, "Cần trả lời các thông tin còn thiếu trước")
        if not s["assets"]["products"] and s["brief"]["skill_id"] != "study":
            self.say(s, "Cần ảnh sản phẩm để giữ đúng chi tiết. Thêm ảnh bằng nút đính kèm rồi gửi tiếp.")
            s["status"] = "collecting"
            return
        if self.rt.state.get("flow") is not True:
            s["status"] = "ready"
            self.say(s, "Brief đã đủ. Mở Google Flow và bật Flow Bridge, rồi bấm Bắt đầu sản xuất.")
            return
        assets, brief = s["assets"], s["brief"]
        notes = "\n".join(m["text"] for m in s["messages"] if m["role"] == "user")
        prompt = notes + "\n\nBrief đã thống nhất: " + json.dumps(brief, ensure_ascii=False)
        prompt += ("\nKHÔNG CÓ THOẠI: dialogue rỗng ở mọi cảnh; không nói hoặc thuyết minh." if brief["dialogue"] == "none"
                   else "\nThoại tiếng Việt, bám đúng nội dung user cung cấp và ngân sách từng cảnh.")
        body = self.rt.batch_model(name=s["title"], prompt=prompt, skill_id=brief["skill_id"],
                                   **{k: v for k, v in plan["settings"].items() if k != "actual_seconds"},
                                   model_image=assets["model_image"], shared=assets["context_images"],
                                   products=assets["products"] or [{"name": brief["goal"], "images": []}],
                                   auto_assemble=True, strict_qc=True,
                                   reference_id=assets.get('reference_id'),
                                   agent_session_id=f"{s['id']}:{len(s.get('versions', []))}")
        # create_batch does not yield before linking the in-memory result.
        b = await self.rt.create_batch(body)
        s.update(batch_id=b["id"], status="producing", error="")
        self.save()
        self.say(s, f"Bắt đầu sản xuất {len(b['videos'])} video, khoảng {plan['settings']['actual_seconds']} giây/video, "
                 f"khung {brief['aspect']}. Tôi sẽ kiểm tra và tự ghép khi các cảnh đạt yêu cầu.")

    async def refine(self, s: dict):
        b = self.rt.get_batch(s["batch_id"])
        if any(v["status"] not in ("done", "review", "failed") for v in b["videos"]):
            self.say(s, "Video đang xử lý. Đợi xong rồi gửi góp ý để tránh đổi cảnh đang chạy.")
            return
        plan = await planner.revision(s["messages"], b)
        if plan.get('action') == 'postprocess' and self.rt.post_video:
            ids = plan.get('video_ids') or ([b['videos'][0]['id']] if len(b['videos']) == 1 else [])
            if not ids or any(id not in {v['id'] for v in b['videos']} for id in ids):
                self.say(s, 'Bạn muốn hậu kỳ video nào trong dự án?')
                return
            for id in dict.fromkeys(ids):
                await self.rt.post_video(b['id'], id, s['messages'][-1]['text'])
            self.say(s, 'Đã giao AGYXT hậu kỳ. Xem tiến độ và bản xuất ở mục Hậu kỳ của video.')
            return
        if plan.get("action") == "rebuild" and not plan.get("question"):
            if not s['assets'].get('model_image') and (b.get('kol') or {}).get('image'):
                s['assets']['model_image'] = b['kol']['image']
            s.setdefault("versions", []).append({"batch_id": b["id"], "created": time.time(),
                                                   "brief": dict(s["brief"])})
            s["batch_id"] = None
            self.say(s, "Yêu cầu này thay đổi cấu trúc video. Tôi sẽ dựng bản mới với ảnh tham chiếu hiện có và giữ lại bản trước.")
            await self.plan(s)
            return
        if plan.get("question") or not plan.get("targets"):
            self.say(s, plan.get("question") or "Bạn muốn sửa video nào, cảnh nào và thay đổi điều gì?")
            return
        targets = []
        for item in plan["targets"]:
            v = next((v for v in b["videos"] if v["id"] == item.get("video_id")), None)
            idx = item.get("idx")
            if not v or type(idx) is not int or not 0 <= idx < len(v["scenes"]) or not item.get("feedback"):
                raise HTTPException(422, "AI chọn cảnh không hợp lệ; chưa sửa hay render cảnh nào")
            target = item.get("target", "auto")
            if target not in ("auto", "image", "video"):
                raise HTTPException(422, "Phần sửa cảnh không hợp lệ")
            targets.append((v, idx, target, str(item["feedback"])))
        # Retain every explicit target. The worker applies them in dependency order.
        chosen = {}
        for item in targets:
            key = (item[0]["id"], item[1])
            if key in chosen:
                old = chosen[key]
                item = (item[0], item[1], "auto", old[3] + ". " + item[3])
            chosen[key] = item
        for v, idx, target, feedback in chosen.values():
            await self.rt.redo_scene(b["id"], v["id"], idx,
                                     self.rt.redo_model(feedback=feedback, target=target, rechain=True))
        s["status"] = "producing"
        self.say(s, "Đã chuyển góp ý để sửa " + ", ".join(f"cảnh {i + 1}" for _, i, _, _ in chosen.values())
                 + ". Các cảnh phụ thuộc sẽ được nối lại và tự ghép thành bản mới; bản trước vẫn giữ đến khi ghép xong.")

    async def plan(self, s: dict):
        reference = self.reference(s['assets'].get('reference_id'))
        options = {'reference': reference} if reference else {}
        s["requirements"] = await planner.interpret(s["messages"], s.get("requirements", s["brief"]), self.files(s), **options)
        s["plan"] = planner.resolve(s["requirements"], s["autonomous"])
        s["brief"] = s["plan"]["brief"]
        s["title"] = short_title(str(s["brief"].get("goal") or s["messages"][-1]["text"]))
        if s["plan"]["ready"]:
            s["status"] = "ready"
            await self.start(s)
        else:
            s["status"] = "collecting"
            self.say(s, "Để dựng đúng ý, bạn cho biết thêm:\n" + "\n".join("• " + q for q in s["plan"]["questions"])
                     + "\nBạn có thể trả lời một lần, hoặc nói ‘Toàn quyền bạn quyết định’.")

    async def message(self, sid: str, body: MessageIn) -> dict:
        s = self.get(sid)
        lock = self.locks.setdefault(sid, asyncio.Lock())
        if lock.locked():
            raise HTTPException(409, "Agent đang xử lý yêu cầu trước, vui lòng đợi")
        async with lock:
            if s["requests"].get(body.request_id) == "done":
                return self.public(s)
            if not any(m.get("request_id") == body.request_id for m in s["messages"]):
                self.say(s, body.text.strip(), "user")
                s["messages"][-1]["request_id"] = body.request_id
            s["autonomous"] = planner.autonomy_after(body.text, s["autonomous"])
            s.update(status="thinking", error="")
            self.save()
            try:
                if s["batch_id"]:
                    await self.refine(s)
                else:
                    await self.plan(s)
                s["requests"][body.request_id] = "done"
            except (planner.AI.DirectorError, ValueError, TypeError, OSError) as exc:
                logger.exception("Agent analysis failed for session %s", sid)
                s.update(status="collecting", error="AI chưa phân tích được yêu cầu. Nội dung đã lưu; thử gửi lại.")
                self.say(s, s["error"])
                self.save()
                raise HTTPException(502, s["error"]) from exc
            finally:
                if s["status"] == "thinking":
                    s["status"] = "collecting"
                self.save()
            return self.public(s)


def create_router(runtime: Runtime) -> APIRouter:
    router = APIRouter(prefix="/api/agent", tags=["studio-agent"])
    service = SessionService(runtime)

    @router.get("/sessions")
    async def sessions():
        out = []
        for s in reversed(list(service.sessions.values())):
            title = short_title(s["title"])
            if s.get("batch_id"):
                try:
                    title = display_name(runtime.get_batch(s["batch_id"]))
                except HTTPException:
                    pass
            out.append({**{k:s[k] for k in ("id", "created", "status", "batch_id")}, "title":title})
        return out

    @router.post("/sessions")
    async def create(body: SessionIn):
        return service.create(body)

    @router.get("/sessions/{sid}")
    async def get(sid: str):
        return service.public(service.get(sid))

    @router.post("/sessions/{sid}/messages")
    async def message(sid: str, body: MessageIn):
        return await service.message(sid, body)

    @router.put("/sessions/{sid}/assets")
    async def assets(sid: str, body: SessionIn):
        s = service.get(sid)
        if s["batch_id"] or service.locks.get(sid, asyncio.Lock()).locked():
            raise HTTPException(409, "Ảnh đã gắn với phiên sản xuất; tạo hội thoại mới nếu muốn đổi sản phẩm/người mẫu")
        # Validate without creating a second session.
        for value in [im for p in body.products for im in p.images] + body.context_images + ([body.model_image] if body.model_image else []):
            service.attachment(value)
        if any(not p.images for p in body.products):
            raise HTTPException(400, "Mỗi sản phẩm cần ảnh")
        service.reference(body.reference_id)
        s["assets"] = body.model_dump()
        service.save()
        return service.public(s)

    @router.post("/sessions/{sid}/start")
    async def start(sid: str):
        s = service.get(sid)
        lock = service.locks.setdefault(sid, asyncio.Lock())
        if lock.locked():
            raise HTTPException(409, "Agent đang xử lý")
        async with lock:
            await service.start(s)
            service.save()
            return service.public(s)

    return router
