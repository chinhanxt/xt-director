import asyncio
import importlib
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException


@pytest.fixture
def setup(monkeypatch, tmp_path):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    mod = importlib.import_module("studio_agent")
    (tmp_path / "uploads").mkdir()
    (tmp_path / "uploads" / "product.jpg").write_bytes(b"image")
    (tmp_path / "uploads" / "model.jpg").write_bytes(b"model")
    created = []

    async def create(body):
        created.append(body)
        return {"id": "batch-one", "paused": False, "videos": [{"id": "video", "status": "queued"}]}

    class Body:
        def __init__(self, **kw): self.__dict__.update(kw)

    batch = {"id": "batch-one", "paused": False, "videos": [{"id": "video", "status": "done",
             "product": {"name": "Áo"}, "scenes": [{"idx": 0, "purpose": "Mở đầu", "status": "done"}]}]}
    redo = AsyncMock()
    rt = mod.Runtime(tmp_path, create, Body, lambda bid: batch, redo, Body, {}, lambda: None)
    service = mod.SessionService(rt)
    s = service.create(mod.SessionIn(products=[{"images": ["/files/uploads/product.jpg"]}],
                                     model_image="/files/uploads/model.jpg"))
    return mod, service, s, created, redo, batch


@pytest.mark.asyncio
async def test_complete_brief_is_ready_for_muse_flow_without_batch(setup, monkeypatch):
    mod, service, s, created, _, _ = setup
    monkeypatch.setattr(mod.planner, "interpret", AsyncMock(return_value={"goal": "Review áo", "skill_id": "review",
                        "total_seconds": 30, "aspect": "16:9", "dialogue": "none"}))
    msg = mod.MessageIn(text="Review áo 30 giây ngang không thoại", request_id="request-1")
    result = await service.message(s["id"], msg)
    await service.message(s["id"], msg)
    assert not created
    assert result["status"] == "ready" and result["batch_id"] is None
    assert result["messages"][-1]["text"] == "Brief đã đủ. Bấm Tạo luồng để chạy trên Muse."
    assert sum("Tạo luồng" in m["text"] for m in result["messages"]) == 1
    restored = mod.SessionService(service.rt)
    assert restored.get(s["id"])["status"] == "ready"


@pytest.mark.asyncio
async def test_brief_without_product_images_asks_for_them_first(setup, monkeypatch):
    mod, service, _, created, _, _ = setup
    session = service.create(mod.SessionIn())
    monkeypatch.setattr(mod.planner, "interpret", AsyncMock(return_value={"goal": "Review áo", "skill_id": "review",
                        "total_seconds": 20, "aspect": "9:16", "dialogue": "vi"}))
    result = await service.message(session["id"], mod.MessageIn(text="Review áo 20 giây dọc", request_id="no-image-1"))
    assert result["status"] == "collecting" and not created
    assert "ảnh sản phẩm" in result["messages"][-1]["text"]
    with pytest.raises(HTTPException) as e:
        service.handoff(service.get(session["id"]))
    assert e.value.status_code == 409


@pytest.mark.asyncio
async def test_feedback_after_flow_created_points_to_flow_row(setup, monkeypatch):
    mod, service, s, created, redo, _ = setup
    monkeypatch.setattr(mod.planner, "interpret", AsyncMock(return_value={"goal": "Review áo", "skill_id": "review",
                        "total_seconds": 20, "aspect": "9:16", "dialogue": "vi"}))
    await service.message(s["id"], mod.MessageIn(text="Review áo 20 giây dọc", request_id="flow-request-1"))
    service.handoff(service.get(s["id"]))
    interpret, revision = AsyncMock(), AsyncMock()
    monkeypatch.setattr(mod.planner, "interpret", interpret)
    monkeypatch.setattr(mod.planner, "revision", revision)
    result = await service.message(s["id"], mod.MessageIn(text="Cảnh 2 tối quá", request_id="flow-request-2"))
    assert "Góp ý" in result["messages"][-1]["text"] and "Làm lại" in result["messages"][-1]["text"]
    assert result["flowed"] and result["status"] == "ready"
    assert not interpret.called and not revision.called and not redo.called and not created


@pytest.mark.asyncio
async def test_reference_reaches_planner_and_batch_without_changing_image_roles(setup, monkeypatch):
    mod, service, _, created, _, _ = setup
    reference = {'style': {'pacing': 'Nhanh'}, 'source': {'duration': 8}}
    service.rt.reference_context = lambda rid: reference
    session = service.create(mod.SessionIn(products=[{'images': ['/files/uploads/product.jpg']}],
                                           reference_id='a'*12))
    interpret = AsyncMock(return_value={'goal': 'Review áo', 'skill_id': 'review',
                                      'total_seconds': 20, 'aspect': '16:9', 'dialogue': 'vi'})
    monkeypatch.setattr(mod.planner, 'interpret', interpret)
    await service.message(session['id'], mod.MessageIn(text='Review 20 giây ngang tiếng Việt', request_id='reference-one'))
    assert interpret.await_args.kwargs['reference'] == reference
    assert list(interpret.await_args.args[2]) == ['product_1_1.jpg']
    assert service.get(session['id'])['status'] == 'ready' and not created


def test_reference_not_ready_prevents_creating_session(setup):
    mod, service, _, _, _, _ = setup
    def pending(rid):
        raise HTTPException(409, 'Video mẫu đang đọc')
    service.rt.reference_context = pending
    count = len(service.sessions)
    with pytest.raises(HTTPException, match='409'):
        service.create(mod.SessionIn(reference_id='b'*12))
    assert len(service.sessions) == count


@pytest.mark.asyncio
async def test_partial_prompt_never_starts_media(setup, monkeypatch):
    mod, service, s, created, _, _ = setup
    monkeypatch.setattr(mod.planner, "interpret", AsyncMock(return_value={"goal": "Review áo", "skill_id": "review"}))
    result = await service.message(s["id"], mod.MessageIn(text="Review áo", request_id="request-1"))
    assert not created
    assert result["status"] == "collecting"
    assert "total_seconds" in result["plan"]["missing"]
    assert "Khung" in result["messages"][-1]["text"]


@pytest.mark.asyncio
async def test_only_user_can_delegate(setup, monkeypatch):
    mod, service, s, created, _, _ = setup
    monkeypatch.setattr(mod.planner, "interpret", AsyncMock(return_value={"goal": "Review áo", "skill_id": "review", "autonomous": True}))
    await service.message(s["id"], mod.MessageIn(text="Review áo", request_id="request-1"))
    assert not created
    result = await service.message(s["id"], mod.MessageIn(text="Toàn quyền bạn quyết định", request_id="request-2"))
    assert result["status"] == "ready" and result["autonomous"] and not created


def test_attachment_traversal_and_remote_url_rejected(setup):
    mod, service, _, _, _, _ = setup
    for path in ["/files/uploads/../../db.json", "https://evil/x.jpg", "/files/out/video.mp4"]:
        with pytest.raises(HTTPException): service.attachment(path)


@pytest.mark.asyncio
async def test_feedback_routes_to_existing_scene(setup, monkeypatch):
    mod, service, s, _, redo, _ = setup
    service.get(s["id"])["batch_id"] = "batch-one"
    monkeypatch.setattr(mod.planner, "revision", AsyncMock(return_value={"targets": [{"video_id": "video", "idx": 0,
                        "target": "video", "feedback": "Xoay chậm hơn"}], "question": ""}))
    await service.message(s["id"], mod.MessageIn(text="Sửa cảnh 1 xoay chậm", request_id="request-1"))
    assert redo.await_count == 1
    assert redo.await_args.args[:3] == ("batch-one", "video", 0)
    assert redo.await_args.args[3].rechain


@pytest.mark.asyncio
async def test_caption_feedback_uses_post_tools_without_regenerating_scenes(setup, monkeypatch):
    mod, service, s, created, redo, batch = setup
    service.get(s['id'])['batch_id'] = 'batch-one'
    service.rt.post_video = AsyncMock(return_value={'id': 'post-job'})
    monkeypatch.setattr(mod.planner, 'revision', AsyncMock(return_value={
        'action': 'postprocess', 'video_ids': ['video'], 'targets': [], 'question': ''}))
    await service.message(s['id'], mod.MessageIn(text='Thêm phụ đề tiếng Việt', request_id='post-request-1'))
    service.rt.post_video.assert_awaited_once_with('batch-one', 'video', 'Thêm phụ đề tiếng Việt')
    assert not redo.called and not created


@pytest.mark.asyncio
async def test_rebuild_preserves_previously_generated_character(setup, monkeypatch):
    mod, service, s, created, _, batch = setup
    session = service.get(s['id'])
    session.update(batch_id='batch-one')
    session['assets']['model_image'] = None
    batch['kol'] = {'image': '/files/uploads/model.jpg', 'generated': True}
    monkeypatch.setattr(mod.planner, 'revision', AsyncMock(return_value={'action': 'rebuild'}))
    monkeypatch.setattr(mod.planner, 'interpret', AsyncMock(return_value={'goal': 'Review áo', 'skill_id': 'review',
                        'total_seconds': 30, 'aspect': '9:16', 'dialogue': 'vi'}))
    result = await service.message(s['id'], mod.MessageIn(text='Đổi cấu trúc thành 30 giây', request_id='rebuild-request'))
    assert result['assets']['model_image'] == '/files/uploads/model.jpg'
    assert result['status'] == 'ready' and not created


@pytest.mark.asyncio
async def test_rebuild_before_character_exists_does_not_crash(setup, monkeypatch):
    mod, service, s, _, _, batch = setup
    session = service.get(s['id']); session['batch_id'] = 'batch-one'
    session['assets']['model_image'] = None
    batch['kol'] = None
    monkeypatch.setattr(mod.planner, 'revision', AsyncMock(return_value={'action': 'rebuild'}))
    monkeypatch.setattr(service, 'plan', AsyncMock())
    await service.message(s['id'], mod.MessageIn(text='Đổi cấu trúc', request_id='rebuild-no-model'))
    assert service.plan.await_count == 1


@pytest.mark.asyncio
async def test_invalid_revision_is_validated_before_any_mutation(setup, monkeypatch):
    mod, service, s, _, redo, _ = setup
    service.get(s["id"])["batch_id"] = "batch-one"
    monkeypatch.setattr(mod.planner, "revision", AsyncMock(return_value={"targets": [
        {"video_id": "video", "idx": 0, "feedback": "Sửa"}, {"video_id": "other", "idx": 12, "feedback": "Sai"}]}))
    with pytest.raises(HTTPException):
        await service.message(s["id"], mod.MessageIn(text="Sửa cảnh", request_id="request-1"))
    assert not redo.called


@pytest.mark.asyncio
async def test_independent_revision_targets_are_not_discarded(setup, monkeypatch):
    mod, service, s, _, redo, batch = setup
    batch["videos"][0]["scenes"] += [{"idx": 1, "purpose": "Chi tiết", "status": "done"},
                                     {"idx": 2, "purpose": "Kết", "status": "done"}]
    service.get(s["id"])["batch_id"] = "batch-one"
    monkeypatch.setattr(mod.planner, "revision", AsyncMock(return_value={"targets": [
        {"video_id": "video", "idx": 0, "feedback": "Đổi câu mở"},
        {"video_id": "video", "idx": 2, "feedback": "Đổi câu kết"}]}))
    await service.message(s["id"], mod.MessageIn(text="Sửa cảnh 1 và 3", request_id="request-1"))
    assert [c.args[2] for c in redo.await_args_list] == [0, 2]


@pytest.mark.asyncio
async def test_full_structure_change_keeps_previous_version(setup, monkeypatch):
    mod, service, s, created, redo, _ = setup
    service.get(s["id"])["batch_id"] = "batch-one"
    monkeypatch.setattr(mod.planner, "revision", AsyncMock(return_value={"action": "rebuild", "targets": [], "question": ""}))
    monkeypatch.setattr(mod.planner, "interpret", AsyncMock(return_value={"goal": "Review áo", "skill_id": "review",
                        "total_seconds": 30, "aspect": "16:9", "dialogue": "none"}))
    result = await service.message(s["id"], mod.MessageIn(text="Đổi thành video ngang 30 giây", request_id="request-1"))
    assert result["status"] == "ready" and result["brief"]["aspect"] == "16:9" and not created
    assert result["versions"][0]["batch_id"] == "batch-one" and not redo.called


@pytest.mark.asyncio
async def test_revoking_delegation_does_not_promote_defaults_into_requirements(setup, monkeypatch):
    mod, service, s, created, _, _ = setup
    fake = AsyncMock(return_value={"goal": "Review áo", "skill_id": "review"})
    monkeypatch.setattr(mod.planner, "interpret", fake)
    await service.message(s["id"], mod.MessageIn(text="Toàn quyền bạn quyết định", request_id="request-1"))
    result = await service.message(s["id"], mod.MessageIn(text="Không giao toàn quyền, hỏi tôi trước", request_id="request-2"))
    assert not result["autonomous"] and not result["plan"]["ready"]
    assert "total_seconds" not in fake.await_args.args[1]
    assert not created


@pytest.mark.asyncio
async def test_concurrent_message_is_rejected(setup, monkeypatch):
    mod, service, s, _, _, _ = setup
    lock = service.locks.setdefault(s["id"], asyncio.Lock())
    await lock.acquire()
    try:
        with pytest.raises(HTTPException) as e:
            await service.message(s["id"], mod.MessageIn(text="Review", request_id="request-1"))
        assert e.value.status_code == 409
    finally:
        lock.release()
