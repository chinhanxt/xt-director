"""Nơi tạo ảnh thứ 3 của tab Tạo ảnh (#156): AIDancing (https://image.aidancing.net), miễn phí, đổi đồ nhanh.

Chỉ 2 loại (mẫu `edit`, `swap` trong skills/image, front matter `aidancing:`):
- EDIT_IMAGE: `prompt` + `image1` (ảnh nhân vật).
- OUTFIT_SWAP: `prompt` + `image1` (người) + `image2` (trang phục).
POST /jobs (multipart) → {"jobUid"}; GET /jobs?type=… (3 giây/lần, tối đa TIMEOUT giây) tới khi đúng jobUid COMPLETED
→ GET outputUrl (/files/<id>). Một client cho cả lượt: cookie web đặt (nếu có) được giữ. Không tự thử lại.
"""
import asyncio
import os
import time
from pathlib import Path

import httpx

BASE = os.environ.get('FLOWFIT_AIDANCING_URL', 'https://image.aidancing.net')
TIMEOUT = int(os.environ.get('FLOWFIT_AIDANCING_TIMEOUT', '180'))
POLL = float(os.environ.get('FLOWFIT_AIDANCING_POLL', '3'))
TRANSPORT = None  # test thay bằng web giả (httpx.MockTransport)
PAGES = {'EDIT_IMAGE': '/edit-image', 'OUTFIT_SWAP': '/outfit-swap'}
IMAGES = {'EDIT_IMAGE': 1, 'OUTFIT_SWAP': 2}
UA = ('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36')
FAILED = ('FAILED', 'ERROR', 'CANCELLED', 'CANCELED', 'REJECTED')


class AidancingError(Exception):
    """`kind`: tool | timeout | refusal; `quote`: câu web trả."""

    def __init__(self, kind: str, message: str, quote: str = ''):
        super().__init__(message)
        self.kind = kind
        self.quote = quote


def _quote(text: str, limit: int = 220) -> str:
    one = ' '.join(str(text or '').split())
    return one if len(one) <= limit else one[:limit - 1] + '…'


def mime_of(p: Path) -> str:
    """MIME ảnh theo đuôi file (png / webp, còn lại jpeg); image_gen + showcase dùng chung."""
    return {'.png': 'image/png', '.webp': 'image/webp'}.get(p.suffix.lower(), 'image/jpeg')


def _said(r: httpx.Response) -> str:
    try:
        d = r.json()
        return _quote(d.get('message') or d.get('error') or d.get('detail') or r.text) if isinstance(d, dict) else _quote(r.text)
    except ValueError:
        return _quote(r.text)


async def generate(kind: str, prompt: str, images: list[Path], dest: Path) -> dict:
    """Một lượt AIDancing; ảnh kết quả ghi vào `dest` (định dạng web trả). Trả {seconds, job, url}."""
    if kind not in PAGES:
        raise AidancingError('tool', f'AIDancing không có loại {kind}')
    if len(images) != IMAGES[kind]:
        raise AidancingError('tool', f'AIDancing {kind} cần đúng {IMAGES[kind]} ảnh, đang có {len(images)}')
    started = time.time()
    headers = {'Origin': BASE, 'Referer': BASE + PAGES[kind], 'User-Agent': UA, 'Accept': 'application/json, */*'}
    files = [(f'image{k}', (p.name, p.read_bytes(), mime_of(p))) for k, p in enumerate(images, 1)]
    try:
        async with httpx.AsyncClient(base_url=BASE, transport=TRANSPORT, headers=headers, timeout=60,
                                     follow_redirects=True) as client:
            r = await client.post('/jobs', data={'type': kind, 'prompt': prompt}, files=files)
            uid = (r.json() if r.status_code < 300 else {}).get('jobUid') if r.content else None
            if r.status_code >= 300 or not uid:
                said = _said(r)
                raise AidancingError('tool', f'AIDancing không nhận lượt tạo (HTTP {r.status_code}). Web trả: «{said}»', said)
            out = ''
            while True:
                await asyncio.sleep(POLL)
                p = await client.get('/jobs', params={'type': kind})
                rows = p.json() if p.status_code == 200 else []
                job = next((x for x in rows if isinstance(x, dict) and x.get('jobUid') == uid), None) \
                    if isinstance(rows, list) else None
                status = str((job or {}).get('status') or '').upper()
                if status == 'COMPLETED' and job.get('outputUrl'):
                    out = job['outputUrl']
                    break
                if status in FAILED:
                    said = _quote(job.get('error') or job.get('message') or job.get('title') or status)
                    raise AidancingError('tool', f'AIDancing báo lỗi ({status}). Web trả: «{said}»', said)
                if time.time() - started > TIMEOUT:
                    last = status or ('không thấy lượt trong danh sách' if job is None else 'chưa có trạng thái')
                    raise AidancingError('timeout', f'AIDancing quá {TIMEOUT} giây chưa xong (trạng thái: {last}).', last)
            got = await client.get(out)
            if got.status_code != 200 or not got.content:
                raise AidancingError('tool', f'AIDancing xong nhưng không tải được ảnh {out} (HTTP {got.status_code}).')
    except httpx.HTTPError as exc:
        raise AidancingError('tool', f'Không gọi được AIDancing ({BASE}): {exc}') from exc
    dest.write_bytes(got.content)
    return {'seconds': round(time.time() - started, 1), 'job': uid, 'url': str(httpx.URL(BASE).join(out))}
