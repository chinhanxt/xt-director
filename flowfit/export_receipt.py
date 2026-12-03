"""Biên nhận bản Xuất MP4 của Hậu kỳ (#158).

Lúc Xuất (render bản cuối, không phải nháp) ghi receipt.json + cover.jpg cạnh file MP4.
Tab Đăng bài chỉ nhận video có biên nhận khớp sha256: "bản đã duyệt" = bản Xuất của Hậu kỳ.
#190: video ngoài Hậu kỳ (Thư viện / tải từ máy) được chép vào picks/<sha>/video.mp4 kèm biên nhận
lúc chọn (sha256, nguồn, thời gian) — người dùng đã xác nhận "Video chưa qua Hậu kỳ, vẫn đăng?".
#231: sổ biên nhận theo sha256 (<data>/export-ledger/<sha256>.json): bản sao byte-giống-hệt của bản Xuất (vd. trong
Thư viện) vẫn là "Đã qua Hậu kỳ" khi thư mục bản dựng đã xoá. CLI ghi tay một file:
    python -m export_receipt ledger-add <file.mp4> --data <thư mục data FlowFit> [--edit <id>] [--job <id>] [--title <tên>]
"""
import argparse
import hashlib
import json
import logging
import re
import subprocess
import time
from pathlib import Path

from fastapi import HTTPException

from post_plan import digest, write_json

RECEIPT, COVER, LEDGER = 'receipt.json', 'cover.jpg', 'export-ledger'
SHA = re.compile(r'^[0-9a-f]{64}$')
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
                   'job': job.get('id'), 'exported_at': time.time(), 'size': final.stat().st_size}
        make_cover(final, final.parent / COVER)
        write_json(final.parent / RECEIPT, receipt)
        try:  # final = <data>/post/<bản dựng>/render-<job>/<file>.mp4
            ledger_put(final.parents[3], receipt, title=_title(final.parents[1]), size=receipt['size'])
        except Exception:
            logger.exception('Không ghi được sổ biên nhận bản xuất')
        return receipt
    except Exception:
        logger.exception('Không ghi được biên nhận bản xuất')
        return None


def _title(edit_folder: Path) -> str:
    return str((_read(Path(edit_folder) / 'edit.json').get('meta') or {}).get('title') or '')


def ledger_put(data: Path, receipt: dict, *, title: str = '', size: int | None = None) -> dict:
    """Ghi <data>/export-ledger/<sha256>.json = {kind, sha256, edit, job, title, exported_at, file, size}."""
    sha = str(receipt.get('sha256') or '')
    if not SHA.match(sha): raise ValueError('sha256 không hợp lệ')
    entry = {'kind': 'hau-ky-export', 'sha256': sha, 'edit': receipt.get('edit'), 'job': receipt.get('job'),
             'title': title, 'exported_at': receipt.get('exported_at') or time.time(), 'file': receipt.get('file'),
             'size': size}
    folder = Path(data) / LEDGER
    folder.mkdir(parents=True, exist_ok=True)
    write_json(folder / f'{sha}.json', entry)
    _index.pop(_key(data), None)
    return entry


def ledger_add(data: Path, path: Path, *, edit: str | None = None, job: str | None = None, title: str = '',
               exported_at: float | None = None) -> dict:
    """Ghi tay 1 bản Xuất đã có (vd. video cuối trong Thư viện mà thư mục bản dựng đã mất) vào sổ biên nhận."""
    path = Path(path)
    if not _plain(path): raise FileNotFoundError(path)
    return ledger_put(data, {'sha256': digest(path), 'edit': edit, 'job': job, 'file': path.name,
                             'exported_at': exported_at or path.stat().st_mtime}, title=title, size=path.stat().st_size)


_backfilled: set[str] = set()
_index: dict[str, tuple[int, dict[str, dict]]] = {}  # data → (mtime_ns thư mục sổ, sha256 → entry)


def _key(data: Path) -> str:
    return str(Path(data).resolve())


def ledger_backfill(data: Path, edit_folder: Path | None = None) -> int:
    """Chép biên nhận cạnh bản render (post/<bản dựng>/render-*/receipt.json) vào sổ, entry đã có thì giữ.
    edit_folder = None: cả post/ (1 lần mỗi tiến trình, gọi lười từ ledger_get)."""
    data = Path(data)
    n = 0
    for receipt_file in (Path(edit_folder) if edit_folder else data / 'post').glob(
            ('' if edit_folder else '*/') + 'render-*/' + RECEIPT):
        receipt = _read(receipt_file)
        sha = str(receipt.get('sha256') or '')
        if receipt_file.is_symlink() or not SHA.match(sha) or (data / LEDGER / f'{sha}.json').is_file(): continue
        video = receipt_file.parent / str(receipt.get('file') or '')
        try:
            size = video.stat().st_size if receipt.get('file') and _plain(video) else receipt.get('size')
            ledger_put(data, receipt, title=_title(receipt_file.parent.parent), size=size)
            n += 1
        except (OSError, ValueError):
            logger.exception('Không chép được biên nhận %s vào sổ', receipt_file)
    return n


def _ensure_backfill(data: Path):
    key = _key(data)
    if key not in _backfilled:
        _backfilled.add(key)
        ledger_backfill(data)


def ledger_entries(data: Path) -> dict[str, dict]:
    """sha256 → entry của mọi bản Xuất trong sổ (đã chép biên nhận cũ vào sổ)."""
    data = Path(data)
    _ensure_backfill(data)
    try: stamp = (data / LEDGER).stat().st_mtime_ns
    except OSError: stamp = -1
    got = _index.get(_key(data))
    if got and got[0] == stamp: return got[1]
    out = {}
    for f in (data / LEDGER).glob('*.json'):
        entry = _read(f) if _plain(f) else {}
        if entry.get('sha256') == f.stem and SHA.match(f.stem): out[f.stem] = entry
    _index[_key(data)] = (stamp, out)
    return out


def ledger_get(data: Path, sha: str) -> dict | None:
    if not SHA.match(str(sha or '')): return None
    _ensure_backfill(data)
    f = Path(data) / LEDGER / f'{sha}.json'
    entry = _read(f) if _plain(f) else {}
    return entry if entry.get('sha256') == sha else None


PICK_KINDS = ('library', 'upload')
APPROVED = 'hau-ky-export'  # #231: video chọn (Thư viện / Máy) có sha256 trong sổ = bản Xuất Hậu kỳ


def _stat_mark(path: Path) -> list[int]:
    st = path.stat()
    return [st.st_size, st.st_mtime_ns]


def _copy_hashed(src: Path, dst: Path) -> str:
    """Chép src → dst, băm sha256 ngay lúc chép (đọc src một lượt)."""
    h = hashlib.sha256()
    with Path(src).open('rb') as fi, dst.open('wb') as fo:
        for block in iter(lambda: fi.read(1024 * 1024), b''):
            h.update(block)
            fo.write(block)
    return h.hexdigest()


def record_pick(data: Path, src: Path, kind: str, name: str, sha: str | None = None) -> dict:
    """Chép video đã chọn vào picks/<sha256[:16]>/video.mp4 + receipt.json + cover.jpg. Cùng nội dung thì dùng lại.
    sha256 có trong sổ biên nhận → kind = 'hau-ky-export' (+ edit, job, title của bản Xuất). `sha`: sha256 đã biết của
    src (Đăng bài cache theo tên, cỡ, mtime), khỏi băm lại; bản sao cũ cùng cỡ + mtime như biên nhận ghi thì không băm lại."""
    assert kind in PICK_KINDS
    sha = sha if SHA.match(str(sha or '')) else digest(src)
    ledger = ledger_get(data, sha)
    if ledger: kind = APPROVED
    folder = Path(data) / 'picks' / sha[:16]
    video, receipt_file = folder / 'video.mp4', folder / RECEIPT
    old = _read(receipt_file) if _plain(receipt_file) else {}
    same = old.get('sha256') == sha and _plain(video) and (
        old.get('stat') == _stat_mark(video) or digest(video) == sha)
    if not same or (old.get('kind') == APPROVED) != bool(ledger):  # có / mất trong sổ từ lần chọn trước: ghi lại
        folder.mkdir(parents=True, exist_ok=True)
        if not same:
            tmp = folder / 'video.tmp'
            if _copy_hashed(src, tmp) != sha:
                tmp.unlink(missing_ok=True)
                raise HTTPException(409, 'Video đổi trong lúc chọn, chọn lại')
            tmp.replace(video)
        old = {'kind': kind, 'file': video.name, 'name': name, 'sha256': sha, 'picked_at': time.time(),
               'stat': _stat_mark(video)}
        if ledger: old.update(edit=ledger.get('edit'), job=ledger.get('job'), title=ledger.get('title') or '')
        write_json(receipt_file, old)
    cover = folder / COVER
    has_cover = _plain(cover) or make_cover(video, cover)
    rel = folder.relative_to(data).as_posix()
    return {'source': f'/files/{rel}/video.mp4', 'kind': old['kind'], 'title': old.get('title') or old.get('name') or name,
            'name': old.get('name') or name, 'edit': old.get('edit'), 'sha256': sha, 'size': video.stat().st_size, 'picked_at': old.get('picked_at'),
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
    if receipt.get('file') != video.name or not receipt.get('sha256') or (pick and receipt.get('kind') not in (*PICK_KINDS, APPROVED)):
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
    """Thư viện xoá video (#203): bỏ biên nhận Xuất có cùng sha256 (cạnh bản render + sổ biên nhận #231) để Đăng bài
    không còn liệt kê / không còn coi là đã qua Hậu kỳ. Giữ file video."""
    n = 0
    entry = Path(data) / LEDGER / f'{sha}.json'
    if SHA.match(str(sha or '')) and _plain(entry):
        entry.unlink(missing_ok=True)
        _index.pop(_key(data), None)
        n += 1
    for receipt_file in (Path(data) / 'post').glob('*/render-*/' + RECEIPT):
        if receipt_file.is_symlink():
            continue
        if _read(receipt_file).get('sha256') == sha:
            receipt_file.unlink(missing_ok=True)
            n += 1
    return n


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog='python -m export_receipt')
    sub = ap.add_subparsers(dest='cmd', required=True)
    add = sub.add_parser('ledger-add', help='ghi 1 file MP4 vào sổ biên nhận Hậu kỳ (theo sha256)')
    add.add_argument('file')
    add.add_argument('--data', required=True, help='thư mục data của FlowFit (app: <repo>/data/flowfit)')
    add.add_argument('--edit')
    add.add_argument('--job')
    add.add_argument('--title', default='')
    a = ap.parse_args(argv)
    print(json.dumps(ledger_add(Path(a.data), Path(a.file), edit=a.edit, job=a.job, title=a.title), ensure_ascii=False))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
