"""Biên nhận bản Xuất MP4 của Hậu kỳ (#158).

Lúc Xuất (render bản cuối, không phải nháp) ghi receipt.json + cover.jpg cạnh file MP4.
Tab Đăng bài chỉ nhận video có biên nhận khớp sha256: "bản đã duyệt" = bản Xuất của Hậu kỳ.
#190: video ngoài Hậu kỳ (Thư viện / tải từ máy) được chép vào picks/<sha>/video.mp4 kèm biên nhận
lúc chọn (sha256, nguồn, thời gian) — người dùng đã xác nhận "Video chưa qua Hậu kỳ, vẫn đăng?".
"""
import json
import logging
import shutil
import subprocess
import time
from pathlib import Path

from fastapi import HTTPException

from post_plan import digest

RECEIPT, COVER = 'receipt.json', 'cover.jpg'
MISSING = 'Video này chưa được Xuất MP4 từ Hậu kỳ nên chưa đăng được. Vào Hậu kỳ, bấm Xuất MP4 rồi chọn lại.'
CHANGED = 'Video đã đổi sau khi Xuất. Vào Hậu kỳ, bấm Xuất MP4 lại rồi chọn bản mới.'
logger = logging.getLogger(__name__)


def make_cover(video: Path, dst: Path) -> bool:
    """Ảnh bìa = khung đại diện (bộ lọc thumbnail của ffmpeg tránh khung đen đầu video)."""
    tmp = dst.with_name(dst.stem + '.tmp.jpg')
    try:
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(video), '-vf', 'thumbnail=48,scale=360:-2',
                        '-frames:v', '1', '-q:v', '3', str(tmp)], check=True, capture_output=True, timeout=120)
        if tmp.stat().st_size == 0: return False
        tmp.replace(dst)
        return True
    except (OSError, subprocess.SubprocessError):
        tmp.unlink(missing_ok=True)
        return False


def record(job: dict, final: Path) -> dict | None:
    """Gọi khi job render của bản dựng xong. Bản nháp không có biên nhận; lỗi ở đây không làm hỏng bản xuất."""
    if job.get('draft'): return None
    try:
        final = Path(final)
        receipt = {'kind': 'hau-ky-export', 'file': final.name, 'sha256': digest(final), 'edit': job.get('edit'),
                   'job': job.get('id'), 'exported_at': time.time()}
        make_cover(final, final.parent / COVER)
        tmp = final.parent / (RECEIPT + '.tmp')
        tmp.write_text(json.dumps(receipt, ensure_ascii=False, indent=1))
        tmp.replace(final.parent / RECEIPT)
        return receipt
    except Exception:
        logger.exception('Không ghi được biên nhận bản xuất')
        return None


PICK_KINDS = ('library', 'upload')


def record_pick(data: Path, src: Path, kind: str, name: str) -> dict:
    """Chép video đã chọn vào picks/<sha256[:16]>/video.mp4 + receipt.json + cover.jpg. Cùng nội dung thì dùng lại."""
    assert kind in PICK_KINDS
    sha = digest(src)
    folder = Path(data) / 'picks' / sha[:16]
    video, receipt_file = folder / 'video.mp4', folder / RECEIPT
    old = _read(receipt_file) if _plain(receipt_file) else {}
    if old.get('sha256') != sha or not _plain(video) or digest(video) != sha:
        folder.mkdir(parents=True, exist_ok=True)
        tmp = folder / 'video.tmp'
        shutil.copyfile(src, tmp)
        if digest(tmp) != sha:
            tmp.unlink(missing_ok=True)
            raise HTTPException(409, 'Video đổi trong lúc chọn, chọn lại')
        tmp.replace(video)
        old = {'kind': kind, 'file': video.name, 'name': name, 'sha256': sha, 'picked_at': time.time()}
        tmp = folder / (RECEIPT + '.tmp')
        tmp.write_text(json.dumps(old, ensure_ascii=False, indent=1))
        tmp.replace(receipt_file)
    cover = folder / COVER
    has_cover = _plain(cover) or make_cover(video, cover)
    rel = folder.relative_to(data).as_posix()
    return {'source': f'/files/{rel}/video.mp4', 'kind': old['kind'], 'title': old.get('name') or name,
            'sha256': sha, 'size': video.stat().st_size, 'picked_at': old.get('picked_at'),
            'cover': f'/files/{rel}/{COVER}' if has_cover else None}


def _plain(path: Path) -> bool:
    return path.is_file() and not path.is_symlink()


def _read(path: Path) -> dict:
    try: return json.loads(path.read_text())
    except (OSError, ValueError): return {}


def source(data: Path, url: str) -> dict:
    """URL bản xuất (/files/post/<bản dựng>/render-<job>/<file>.mp4, có thể kèm tiền tố /flowfit)
    → {path, video_sha256, qa_sha256 (= sha256 của biên nhận), cover}. Không có biên nhận khớp → 409."""
    rel = url.split('?', 1)[0].removeprefix('/flowfit').removeprefix('/files/')
    parts = Path(rel).parts
    export = len(parts) == 4 and parts[0] == 'post' and parts[2].startswith('render-')
    pick = len(parts) == 3 and parts[0] == 'picks' and parts[2] == 'video.mp4' and not parts[1].startswith('.')
    if rel == url or not (export or pick) or '..' in parts or not rel.lower().endswith('.mp4'):
        raise HTTPException(409, MISSING)
    root = (Path(data) / parts[0]).resolve()
    video = Path(data) / rel
    if not _plain(video) or not video.resolve().is_relative_to(root):
        raise HTTPException(409, MISSING)
    receipt_file = video.parent / RECEIPT
    receipt = _read(receipt_file) if _plain(receipt_file) else {}
    if receipt.get('file') != video.name or not receipt.get('sha256') or (pick and receipt.get('kind') not in PICK_KINDS):
        raise HTTPException(409, MISSING)
    sha = digest(video)
    if sha != receipt['sha256']:
        raise HTTPException(409, CHANGED)
    cover = video.parent / COVER
    if not _plain(cover): cover = video.parent / COVER if make_cover(video, cover) else None
    return {'path': video.resolve(), 'video_sha256': sha, 'qa_sha256': digest(receipt_file), 'cover': cover}


def exports(data: Path) -> list[dict]:
    """Các bản Xuất còn trên đĩa, mới nhất trước; thiếu ảnh bìa thì dựng lại để danh sách không có ô trống."""
    found = []
    for receipt_file in (Path(data) / 'post').glob('*/render-*/' + RECEIPT):
        receipt = _read(receipt_file)
        video = receipt_file.parent / str(receipt.get('file') or '')
        if receipt_file.is_symlink() or not receipt.get('file') or not _plain(video): continue
        folder = receipt_file.parent
        cover = folder / COVER
        has_cover = _plain(cover) or make_cover(video, cover)
        rel = folder.relative_to(data)
        edit = _read(folder.parent / 'edit.json')
        found.append({'source': f'/files/{rel.as_posix()}/{video.name}', 'edit': receipt.get('edit'),
                      'job': receipt.get('job'), 'title': str((edit.get('meta') or {}).get('title') or ''),
                      'exported_at': receipt.get('exported_at'), 'sha256': receipt.get('sha256'),
                      'size': video.stat().st_size,
                      'cover': f'/files/{rel.as_posix()}/{COVER}' if has_cover else None})
    return sorted(found, key=lambda e: e.get('exported_at') or 0, reverse=True)


def forget(data: Path, sha: str) -> int:
    """Thư viện xoá video (#203): bỏ biên nhận Xuất có cùng sha256 để Đăng bài không còn liệt kê. Giữ file video."""
    n = 0
    for receipt_file in (Path(data) / 'post').glob('*/render-*/' + RECEIPT):
        if receipt_file.is_symlink():
            continue
        if _read(receipt_file).get('sha256') == sha:
            receipt_file.unlink(missing_ok=True)
            n += 1
    return n
