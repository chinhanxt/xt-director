"""OCR chữ trên hình video mẫu (#173), chạy máy, CPU: nội dung + vị trí + cỡ + màu chữ / nền nhãn.

- Dò dòng chữ: RapidOCR (Apache-2.0) chỉ bước det (PP-OCRv6 det small, ONNX), không dùng rec của nó: bộ chữ PP-OCR
  không có ặ / ọ / ỏ / ạ… nên đọc tiếng Việt mất dấu.
- Đọc chữ: mô hình nhận dạng `latin_g2` của EasyOCR (Apache-2.0, có đủ chữ tiếng Việt) xuất ONNX + lượng tử int8,
  nằm ở `assets/ocr/vi_rec.onnx` (cách xuất: `tools/export_vi_ocr.py`). Chạy bằng onnxruntime, giải CTC tham lam,
  chỉ giữ ký tự tiếng Việt + số + dấu như EasyOCR `Reader(['vi'])`.
- Mỗi hộp đọc 2 kiểu: ảnh xám, và ảnh tách theo từng cụm màu trong hộp (chữ vàng viền đen trên nền rối chỉ đọc đúng
  khi tách theo màu mực). Màu chữ = cụm cho lần đọc tin nhất; viền tối quanh mực = màu viền; viền ngoài hộp đều màu
  = nền nhãn.
"""
import json
import math
from functools import lru_cache
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
MODEL = ROOT / 'assets' / 'ocr' / 'vi_rec.onnx'
CHARS = ROOT / 'assets' / 'ocr' / 'vi_rec.json'
WIDTH = 720           # khung đưa vào OCR: rộng 720 px (video nhỏ thì phóng lên, chữ nhỏ vẫn đọc được)
MIN_CONF = 0.35


@lru_cache(maxsize=1)
def detector():
    from rapidocr import RapidOCR
    return RapidOCR(params={'Global.log_level': 'error', 'Global.use_cls': False, 'Global.use_rec': False,
                            'Det.limit_side_len': 640, 'Det.limit_type': 'max'})


@lru_cache(maxsize=1)
def recognizer():
    import onnxruntime as ort
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.log_severity_level = 3
    data = json.loads(CHARS.read_text())
    return ort.InferenceSession(str(MODEL), opts, providers=['CPUExecutionProvider']), data['chars'], data['ignore']


def read_line(gray: np.ndarray) -> tuple[str, float]:
    """Một dòng chữ (ảnh xám uint8) → (chữ, độ tin trung bình). Như EasyOCR: cao 64 px, (x/255 − 0,5) / 0,5."""
    import cv2
    session, chars, ignore = recognizer()
    h, w = gray.shape
    width = max(16, min(2000, math.ceil(64 * w / max(h, 1))))
    img = cv2.resize(gray, (width, 64), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    x = ((img / 255 - .5) / .5)[None, None]
    logits = session.run(None, {'x': x})[0][0]
    p = np.exp(logits - logits.max(1, keepdims=True))
    p /= p.sum(1, keepdims=True)
    p[:, ignore] = 0
    p /= np.maximum(p.sum(1, keepdims=True), 1e-9)
    idx, best = p.argmax(1), p.max(1)
    out, conf, prev = [], [], 0
    for i, s in zip(idx, best):
        if i and i != prev:
            out.append(chars[i - 1])
            conf.append(s)
        prev = i
    text = ' '.join(''.join(out).split())
    return text, float(np.exp(np.log(np.maximum(conf, 1e-6)).mean())) if conf else 0.0


def hexcolor(rgb) -> str:
    return '#%02X%02X%02X' % tuple(int(round(min(255, max(0, v)))) for v in rgb)


def kmeans(px: np.ndarray, k: int = 3, iters: int = 8) -> np.ndarray:
    """Tâm cụm màu (k-means đơn giản, khởi tạo theo độ sáng)."""
    luma = px @ np.array([.299, .587, .114])
    centers = px[np.argsort(luma)[np.linspace(0, len(px) - 1, k).astype(int)]].copy()
    for _ in range(iters):
        lab = np.linalg.norm(px[:, None] - centers[None], axis=2).argmin(1)
        for j in range(k):
            if (lab == j).any():
                centers[j] = px[lab == j].mean(0)
    return centers


def ink_mask(crop: np.ndarray, color) -> np.ndarray:
    """Ảnh xám: điểm gần màu `color` thành tối, còn lại sáng (chữ đen trên nền trắng cho bộ đọc)."""
    return np.clip(np.linalg.norm(crop.astype(np.float32) - np.asarray(color, np.float32), axis=2) * 2, 0, 255).astype(np.uint8)


def grow(mask: np.ndarray, r: int) -> np.ndarray:
    out = mask.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dy * dy + dx * dx <= r * r:
                out |= np.roll(np.roll(mask, dy, 0), dx, 1)
    return out


def ring_of(rgb: np.ndarray, box, pad: int) -> np.ndarray:
    x0, y0, x1, y1 = box
    H, W = rgb.shape[:2]
    a0, b0, a1, b1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)
    return np.concatenate([rgb[b0:b0 + 2, a0:a1].reshape(-1, 3), rgb[b1 - 2:b1, a0:a1].reshape(-1, 3),
                           rgb[b0:b1, a0:a0 + 2].reshape(-1, 3), rgb[b0:b1, a1 - 2:a1].reshape(-1, 3)]).astype(np.float32)


def read_box(rgb: np.ndarray, gray: np.ndarray, box) -> dict:
    """Đọc một hộp chữ: thử ảnh xám và ảnh "tách theo màu" của từng cụm màu trong hộp; giữ lần đọc tin nhất.
    Màu chữ = cụm cho lần đọc tốt nhất (chữ có viền / nền rối đọc đúng hơn hẳn khi tách theo màu mực)."""
    x0, y0, x1, y1 = box
    crop = rgb[y0:y1, x0:x1]
    px = crop.reshape(-1, 3).astype(np.float32)[::max(1, crop.shape[0] * crop.shape[1] // 4000)]
    ring = ring_of(rgb, box, max(3, (y1 - y0) // 6))
    bg = np.median(ring, 0)
    centers = [c for c in kmeans(px) if np.linalg.norm(c - bg) > 50]
    f32 = crop.astype(np.float32)
    reads = [(*read_line(gray[y0:y1, x0:x1]), None)] + [(*read_line(ink_mask(crop, c)), c) for c in centers]
    text, conf, _ = max(reads, key=lambda r: r[1])
    def shape(c):
        hit = np.linalg.norm(f32 - c, axis=2) < 60
        return float(hit.any(0).mean()), float(hit.mean())  # phủ bao nhiêu cột, chiếm bao nhiêu diện tích
    # mực chữ = cụm đọc tốt, trải gần hết bề ngang dòng (dải nền chỉ phủ một khúc) và chiếm ít chỗ nhất
    # (nền / hộp nhãn đảo màu cũng đọc được nhưng phủ gần hết hộp)
    good = [(c, *shape(c)) for t, cf, c in reads if c is not None and cf >= conf - .05]
    spread = [g for g in good if g[1] >= .6 and g[2] < .6]
    fill = (min(spread, key=lambda g: g[2])[0] if spread else
            max(kmeans(px), key=lambda c: np.linalg.norm(c - bg)))
    near = np.linalg.norm(f32 - fill, axis=2) < 60
    for _ in range(3):  # tâm cụm bị điểm viền / khử răng cưa kéo lệch: lấy lại trung vị điểm mực vài lượt
        if not near.any():
            break
        fill = np.median(f32[near], 0)
        near = np.linalg.norm(f32 - fill, axis=2) < 60
    if spread:  # đọc lại bằng màu mực đã tinh chỉnh (tâm cụm lệch làm ảnh tách màu nhoè)
        again, cf = read_line(ink_mask(crop, fill))
        if cf > conf:
            text, conf = again, cf
    inner, grown = grow(near, 1), grow(near, 4)
    weights = np.array([.299, .587, .114])
    rest = f32[~grown]
    box_bg = None
    if len(rest) > .4 * near.size and float((rest @ weights).std()) < 45:
        inside = np.median(rest, 0)
        if np.linalg.norm(inside - bg) > 30 or float(np.linalg.norm(ring - bg, axis=1).mean()) > 40:
            box_bg = inside  # hộp nhãn: phần không phải chữ đều màu và khác cảnh quanh hộp
    edge = f32[grown & ~inner]  # vành 2–4 px quanh mực (bỏ 1 px khử răng cưa)
    luma = edge @ weights if len(edge) else np.array([255.0])
    stroke = None
    if len(edge) and (luma < 70).mean() > .5 and float(np.asarray(fill) @ weights) > 110:
        dark = np.median(edge[luma < 70], 0)
        if box_bg is None or np.linalg.norm(dark - box_bg) > 40:
            stroke = hexcolor(dark)
    return {'text': text, 'conf': conf, 'color': hexcolor(fill), 'stroke': stroke,
            'box_bg': hexcolor(box_bg) if box_bg is not None else None}


def tidy(text: str) -> str:
    """Hoa / thường như dòng chữ: đa số chữ hoa thì viết hoa cả dòng (bộ đọc hay lẫn c / o / ờ hoa – thường);
    'I' đầu một từ chữ thường là 'l' (Iạnh → lạnh)."""
    up = sum(c.isupper() for c in text)
    if up >= .6 * max(1, letters(text)):
        return text.upper()
    return ' '.join('l' + w[1:] if len(w) > 1 and w[0] == 'I' and w[1:].islower() else w for w in text.split())


def letters(text: str) -> int:
    return sum(c.isalpha() for c in text)


def read_frame(rgb: np.ndarray) -> list[dict]:
    """Một khung RGB (uint8, rộng WIDTH) → các dòng chữ: text, conf, box (tỉ lệ khung), màu."""
    import cv2
    H, W = rgb.shape[:2]
    det = detector()(rgb[..., ::-1].copy(), use_cls=False, use_rec=False)
    boxes = det.boxes if det is not None and det.boxes is not None else []
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    lines = []
    for quad in boxes:
        q = np.asarray(quad)
        x0, y0 = np.floor(q.min(0)).astype(int)
        x1, y1 = np.ceil(q.max(0)).astype(int)
        x0, y0, x1, y1 = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
        if x1 - x0 < 8 or y1 - y0 < 6:
            continue
        got = read_box(rgb, gray, (x0, y0, x1, y1))
        if got['conf'] < MIN_CONF or letters(got['text']) < 2:
            continue
        lines.append({**got, 'text': tidy(got['text']), 'conf': round(got['conf'], 3),
                      'box': [round(x0 / W, 4), round(y0 / H, 4), round(x1 / W, 4), round(y1 / H, 4)]})
    return lines


def band(cy: float) -> str:
    return 'top' if cy < .35 else 'bottom' if cy > .65 else 'center'


def key(text: str) -> str:
    return ''.join(c for c in text.lower() if c.isalnum())


def same(a: dict, b: dict) -> bool:
    """Cùng một dòng chữ ở hai khung: cùng dải, hộp chồng nhau, chữ đọc ra gần giống (bộ đọc có thể sai vài ký tự)."""
    from difflib import SequenceMatcher
    ax0, ay0, ax1, ay1 = a['box']
    bx0, by0, bx1, by1 = b['box']
    overlap = max(0, min(ay1, by1) - max(ay0, by0)) > .5 * min(ay1 - ay0, by1 - by0) and min(ax1, bx1) > max(ax0, bx0)
    return a['pos'] == b['pos'] and overlap and SequenceMatcher(None, key(a['text']), key(b['text'])).ratio() >= .6


def ocr(frames: list[tuple[float, np.ndarray]]) -> list[dict]:
    """Các khung (giây, RGB) → dòng chữ đã gộp qua các khung: text, t0, t1, pos, size (cao / khung), box, color,
    stroke, box_bg, conf. Cùng một dòng ở nhiều khung thì giữ lần đọc tin nhất, t0 / t1 = khung đầu / cuối thấy nó."""
    found: list[dict] = []
    for t, rgb in frames:
        for line in read_frame(rgb):
            cy = (line['box'][1] + line['box'][3]) / 2
            item = {**line, 't0': round(t, 3), 't1': round(t, 3), 'pos': band(cy),
                    'size': round(line['box'][3] - line['box'][1], 4)}
            old = next((x for x in found if same(x, item)), None)
            if old is None:
                found.append({**item, 'reads': [(item['text'], item['conf'])]})
                continue
            t0, t1, reads = min(old['t0'], item['t0']), max(old['t1'], item['t1']), old['reads']
            if item['conf'] > old['conf']:
                old.clear()
                old.update(item)
            old.update(t0=t0, t1=t1, reads=[*reads, (item['text'], item['conf'])])
    for line in found:
        line['text'] = vote(line.pop('reads'))
    return sorted(found, key=lambda x: (x['t0'], x['box'][1]))


def vote(reads: list[tuple[str, float]]) -> str:
    """Gộp các lần đọc một dòng ở nhiều khung: chuỗi chữ (bỏ dấu cách) được nhiều độ tin nhất thắng; dấu cách đặt ở chỗ
    ≥ 1/3 số lần đọc ra chuỗi đó có cách (chữ in hoa đậm hay dính cách ở lần đọc này, rời ở lần khác)."""
    score: dict[str, float] = {}
    for text, conf in reads:
        k = text.replace(' ', '')
        score[k] = score.get(k, 0) + conf
    win = max(score, key=score.get)
    same = [t for t, _ in reads if t.replace(' ', '') == win]
    gaps: dict[int, int] = {}
    for text in same:
        n = 0
        for c in text:
            if c == ' ':
                gaps[n] = gaps.get(n, 0) + 1
            else:
                n += 1
    out = []
    for i, c in enumerate(win):
        if i and gaps.get(i, 0) * 3 >= len(same):
            out.append(' ')
        out.append(c)
    return ''.join(out)


def read_video(source, times: list[float]) -> list[dict]:
    """OCR video mẫu tại các mốc (giữa mỗi shot + hook): khung rộng WIDTH px."""
    import style_measure
    return ocr([(t, style_measure.grab(source, t, WIDTH)) for t in times])
