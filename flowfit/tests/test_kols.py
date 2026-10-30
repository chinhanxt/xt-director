"""Thư viện KOL (#157): ảnh nhỏ 256 px, sửa tên, xóa cả file, tạo KOL bằng AI (agy giả)."""
import asyncio
import subprocess
from pathlib import Path

import pytest

from test_image_gen import api  # noqa: F401 — fixture dùng chung: server + agy giả

SRC = Path(__file__).resolve().parents[1] / "tools" / "thumb-src" / "nguoi-blazer.jpg"


def disk(module, url: str) -> Path:
    return module.DATA / url.removeprefix("/files/")


async def wait_kol(client, kid: str, timeout: float = 20) -> dict:
    for _ in range(int(timeout * 20)):
        kol = next(k for k in (await client.get("/api/kols?all=1")).json() if k["id"] == kid)
        if kol.get("status") != "creating":
            return kol
        await asyncio.sleep(0.05)
    raise AssertionError("KOL chưa tạo xong")


@pytest.mark.asyncio
async def test_upload_makes_small_thumb_patch_renames_delete_removes_files(api):  # noqa: F811
    module, client, *_ = api
    async with client:
        r = await client.post("/api/kols", data={"name": "Linh"}, files={"file": ("a.jpg", SRC.read_bytes(), "image/jpeg")})
        assert r.status_code == 200, r.text
        kol = r.json()
        image, thumb = disk(module, kol["image"]), disk(module, kol["thumb"])
        assert image.is_file() and thumb.is_file() and thumb.stat().st_size < 40_000
        size = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", str(thumb)],
                              capture_output=True, text=True).stdout.strip()
        assert max(int(x) for x in size.split(",")) == 256

        r = await client.patch(f"/api/kols/{kol['id']}", json={"name": "  Linh Chi  "})
        assert r.status_code == 200 and r.json()["name"] == "Linh Chi"
        assert (await client.get("/api/kols")).json()[0]["name"] == "Linh Chi"
        assert (await client.patch(f"/api/kols/{kol['id']}", json={"name": "  "})).status_code == 422
        assert (await client.patch("/api/kols/khongco", json={"name": "X"})).status_code == 404

        assert (await client.delete(f"/api/kols/{kol['id']}")).status_code == 200
        assert (await client.get("/api/kols")).json() == []
    assert not image.exists() and not thumb.exists()


@pytest.mark.asyncio
async def test_delete_keeps_image_still_used_by_a_batch(api):  # noqa: F811
    module, client, *_ = api
    async with client:
        kol = (await client.post("/api/kols", data={"name": "A"}, files={"file": ("a.jpg", SRC.read_bytes(), "image/jpeg")})).json()
        module.db["batches"].append({"id": "b1", "kol": {"image": kol["image"], "name": "A"}})
        assert (await client.delete(f"/api/kols/{kol['id']}")).status_code == 200
    assert disk(module, kol["image"]).is_file() and not disk(module, kol["thumb"]).exists()


@pytest.mark.asyncio
async def test_list_backfills_missing_thumbs(api):  # noqa: F811
    module, client, *_ = api
    old = module.UPLOADS / "kol_old.jpg"
    old.write_bytes(SRC.read_bytes())
    module.db["kols"].insert(0, {"id": "old1", "name": "Cũ", "image": module.rel(old), "media_id": None, "created": 1})
    async with client:
        assert (await client.get("/api/kols")).status_code == 200
        for _ in range(100):
            if module.db["kols"][0].get("thumb"):
                break
            await asyncio.sleep(0.05)
    assert disk(module, module.db["kols"][0]["thumb"]).is_file()


@pytest.mark.asyncio
async def test_generate_kol_with_ai_runs_in_background(api):  # noqa: F811
    module, client, respond, calls = api
    async with client:
        r = await client.post("/api/kols/generate", json={"name": "Mai", "description": "cô gái 25 tuổi tóc ngắn, áo sơ mi trắng"})
        assert r.status_code == 200, r.text
        kol = r.json()
        assert kol["status"] == "creating" and kol["name"] == "Mai"
        assert (await client.get("/api/kols")).json() == []  # cửa sổ chọn ở Tạo ảnh chỉ thấy KOL đã có ảnh
        done = await wait_kol(client, kol["id"])
        assert "status" not in done and disk(module, done["image"]).is_file() and disk(module, done["thumb"]).is_file()
        assert (await client.get("/api/kols")).json()[0]["id"] == kol["id"]
    [gen] = calls("gen")
    assert "cô gái 25 tuổi tóc ngắn" in gen["prompt"] and "Use no reference images" in gen["prompt"]


@pytest.mark.asyncio
async def test_generate_kol_failure_is_reported(api, monkeypatch):  # noqa: F811
    module, client, *_ = api
    monkeypatch.setenv("FAKE_GEN_FAIL", "9")
    monkeypatch.setenv("FAKE_GEN_REPLY", "I cannot create this image")
    async with client:
        kol = (await client.post("/api/kols/generate", json={"description": "người mẫu nam"})).json()
        done = await wait_kol(client, kol["id"])
        assert done["status"] == "error" and done["error"]
        assert (await client.post("/api/kols/generate", json={"description": ""})).status_code == 422


def test_stale_creating_kol_becomes_error(api):  # noqa: F811
    module, *_ = api
    module.db["kols"].insert(0, {"id": "x1", "name": "Dở", "image": None, "status": "creating", "created": 1})
    [kol] = asyncio.run(module.list_kols(all=True))
    assert kol["status"] == "error" and "dừng" in kol["error"]



@pytest.mark.asyncio
async def test_same_image_uploaded_twice_is_not_duplicated(api):  # noqa: F811
    """Chống trùng: tải cùng một ảnh lên KOL 2 lần thì lần 2 trả KOL cũ (duplicate), không thêm KOL / file mới."""
    module, client, *_ = api
    async with client:
        first = (await client.post("/api/kols", data={"name": "Linh"}, files={"file": ("a.jpg", SRC.read_bytes(), "image/jpeg")})).json()
        before = sorted(p.name for p in disk(module, first["image"]).parent.iterdir())
        r = await client.post("/api/kols", data={"name": "Linh 2"}, files={"file": ("b.jpg", SRC.read_bytes(), "image/jpeg")})
        assert r.status_code == 200, r.text
        second = r.json()
        assert second["duplicate"] is True and second["id"] == first["id"]
        assert [k["id"] for k in (await client.get("/api/kols", params={"all": 1})).json()] == [first["id"]]
        assert sorted(p.name for p in disk(module, first["image"]).parent.iterdir()) == before
