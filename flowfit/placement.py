"""Agent đặt vị trí (#154, skill skills/post/placement.md): câu chỉ vị trí ("dời chữ lên trên", "góc trên phải",
"to hơn") đổi `box` không cần xem ảnh; câu chỉ vật ("khoanh tròn vào sản phẩm", "mũi tên chỉ vào túi") lấy khung hình
ở mốc đó, hỏi model xem ảnh bbox của vật rồi đặt `box` của hiệu ứng theo bbox (có lề).

Toạ độ: tỉ lệ khung 0–1, box = {x, y (tâm), w, h, rot}. Hàm thuần, phần gọi model / ffmpeg truyền vào từ post_agent."""
import re
import unicodedata
from typing import Awaitable, Callable, Optional

import post_hf

# Vùng an toàn 9:16 (placement.md): trên chừa thanh trạng thái / tab TikTok, dưới chừa tên + mô tả, phải chừa cột nút
SAFE = {'top': 0.08, 'bottom': 0.80, 'left': 0.04, 'right': 0.96, 'rail': 0.86, 'rail_from': 0.42}
STEP = 0.15  # "lên / xuống / sang" dời chừng này
GROW = 1.25  # "to hơn" nhân chừng này, "nhỏ lại" chia
TEXT_W = {True: 930 / 1080, False: 860 / 1080}  # bề rộng khung chữ mặc định (post_hf.TEXT_W)
TEXT_Y = {'top-band': 518 / 1920, 'top': 0.15, 'center': 0.47, 'bottom': 0.57}  # tâm chữ theo pos (post_hf.CSS)
OBJ_BLOCK = (  # cụm gọi vật → khối hiệu ứng
    (r'khoanh(?:\s+tròn)?|vòng\s+(?:tròn|khoanh)|vẽ\s+vòng|circle', 'fx-circle'),
    (r'mũi\s+tên(?:\s+chỉ)?|chỉ\s+vào|arrow', 'fx-arrow'),
    (r'làm\s+nổi|soi\s+đèn|spotlight|rọi', 'fx-spotlight'),
)
OBJ = re.compile(r'(' + '|'.join(p for p, _ in OBJ_BLOCK) + r')\s*(?:vào|quanh|lên|tới|tại|ngay|cho)?\s+(.+)', re.I)
FILLER = re.compile(r'\b(nha|nhé|nhe|giúp|giùm|hộ|đi|với|luôn|em|anh|chị|mình|cái|chiếc|đôi|bộ|con|này|đó|kia|ạ|á)\b')
TARGET_WORDS = {'text': r'chữ|hook|tiêu\s+đề|title|dòng\s+chữ|nhãn|cta|giá',
                'overlay': r'ảnh|hình\s+chồng|lớp\s+chồng|video\s+chồng|overlay',
                'fx': r'hiệu\s+ứng|vòng|khoanh|mũi\s+tên|tem|đếm\s+ngược|lấp\s+lánh|spotlight|làm\s+nổi'}
MOVES = (  # (cụm, việc) — kiểm theo thứ tự, cụm dài trước
    (r'góc\s+trên\s+(?:bên\s+)?phải', 'top-right'), (r'góc\s+trên\s+(?:bên\s+)?trái', 'top-left'),
    (r'góc\s+dưới\s+(?:bên\s+)?phải', 'bottom-right'), (r'góc\s+dưới\s+(?:bên\s+)?trái', 'bottom-left'),
    (r'(?:ra\s+|vào\s+|về\s+)?(?:chính\s+)?giữa(?:\s+khung)?', 'center'),
    (r'to\s+(?:hơn|lên|ra)|lớn\s+(?:hơn|lên)|phóng\s+to|bự\s+hơn', 'bigger'),
    (r'nhỏ\s+(?:lại|hơn|đi)|thu\s+nhỏ|bé\s+lại', 'smaller'),
    (r'(?:lên|dời\s+lên|đưa\s+lên|kéo\s+lên)(?:\s+trên)?(?:\s+cùng)?|phía\s+trên', 'up'),
    (r'(?:xuống|dời\s+xuống|đưa\s+xuống|kéo\s+xuống)(?:\s+dưới)?|phía\s+dưới', 'down'),
    (r'(?:sang|qua|dời\s+sang|về)\s+(?:bên\s+)?trái', 'left'), (r'(?:sang|qua|dời\s+sang|về)\s+(?:bên\s+)?phải', 'right'),
)


VERB = re.compile(r'\b(dời|đưa|kéo|đặt|chuyển|để|cho|làm|ra|vào|về|lên|xuống|chút|xíu|một|hơn|nữa|lại|tí|cái|giúp|nha|nhé|'
                  r'nhe|đi|với|luôn|em|anh|chị|mình|ạ|á|này|đó|chỗ|khung|trên|dưới|bên|phía|sang|qua)\b')
JOIN = re.compile(r'[,;]|\b(rồi|và|thêm|xoá|xóa|bỏ|nhạc|tiếng|âm\s+thanh|phụ\s+đề|cắt|nối)\b')


def norm(text: str) -> str:
    return unicodedata.normalize('NFC', text or '').lower().strip()


def clamp(v: float, a: float, b: float) -> float:
    return min(b, max(a, v))


def r3(v: float) -> float:
    return round(v, 3)


def default_box(kind: str, item) -> Optional[dict]:
    """Chỗ hiện tại của một mục chưa có box (cùng số với khung chọn trên xem trước, post-canvas.js)."""
    box = getattr(item, 'box', None)
    if box is not None:
        return box.model_dump()
    if kind == 'fx':
        meta = post_hf.block_meta().get(item.block) or {}
        return None if meta.get('fullframe') or not meta.get('box') else {**meta['box'], 'rot': 0.0}
    if kind == 'overlay':
        return {'x': item.x, 'y': item.y, 'w': item.w, 'h': r3(item.w * 1080 / 1920), 'rot': getattr(item, 'rot', 0.0)}
    role = post_hf.text_role(item)
    pos = item.pos if item.pos in ('top', 'center', 'middle', 'bottom') else {'hook': 'top', 'cta': 'bottom'}.get(role, 'center')
    pos = 'center' if pos == 'middle' else pos
    band = role == 'hook' and pos == 'top'
    return {'x': 0.5, 'y': r3(TEXT_Y['top-band' if band else pos]), 'w': r3(TEXT_W[band]),
            'h': 0.12 if role == 'hook' else 0.06, 'rot': 0.0}


def fit(box: dict) -> dict:
    """Giữ khung trong vùng an toàn (placement.md); khung lớn hơn vùng thì đặt giữa vùng."""
    w, h = clamp(box['w'], 0.02, 1.5), clamp(box['h'], 0.02, 1.5)
    top, bottom = SAFE['top'] + h / 2, SAFE['bottom'] - h / 2
    y = clamp(box['y'], top, bottom) if top <= bottom else (SAFE['top'] + SAFE['bottom']) / 2
    right = SAFE['rail'] if y + h / 2 > SAFE['rail_from'] else SAFE['right']
    lo, hi = SAFE['left'] + w / 2, right - w / 2
    x = clamp(box['x'], lo, hi) if lo <= hi else (SAFE['left'] + right) / 2
    return {'x': r3(clamp(x, 0, 1)), 'y': r3(clamp(y, 0, 1)), 'w': r3(w), 'h': r3(h), 'rot': box.get('rot', 0.0)}


def shift(b: dict, old: dict, new: dict) -> dict:
    """#174: dời / co một key theo đúng thay đổi old → new của box chung."""
    return in_frame({'x': b['x'] + new['x'] - old['x'], 'y': b['y'] + new['y'] - old['y'],
                     'w': b['w'] * new['w'] / old['w'], 'h': b['h'] * new['h'] / old['h'], 'rot': new.get('rot', 0.0)})


def moves(text: str) -> list[str]:
    low, out = norm(text), []
    for pat, what in MOVES:
        if re.search(pat, low):
            out.append(what)
            low = re.sub(pat, ' ', low)
    if any('-' in a for a in out):  # "dời lên góc trên phải": góc đã nói đủ chỗ, bỏ lên / xuống / sang lẻ
        out = [a for a in out if a not in ('up', 'down', 'left', 'right')]
    return out


def nudge(box: dict, acts: list[str]) -> dict:
    b = dict(box)
    for a in acts:
        if a in ('bigger', 'smaller'):
            k = GROW if a == 'bigger' else 1 / GROW
            b['w'], b['h'] = b['w'] * k, b['h'] * k
        elif a == 'center':
            b['x'], b['y'] = 0.5, 0.5
        elif a == 'up':
            b['y'] -= STEP
        elif a == 'down':
            b['y'] += STEP
        elif a == 'left':
            b['x'] -= STEP
        elif a == 'right':
            b['x'] += STEP
        else:  # góc
            v, hz = a.split('-')
            b['y'] = 0.0 if v == 'top' else 1.0
            b['x'] = 0.0 if hz == 'left' else 1.0
    return fit(b)


def active(items, at: Optional[float]):
    """(index, mục) đang hiện ở mốc at, không có thì mục mới nhất."""
    pairs = list(enumerate(items))
    if at is not None:
        now = [p for p in pairs if p[1].t0 - 1e-3 <= at < p[1].t1]
        if now:
            return now[-1]
    return pairs[-1] if pairs else None


def target(edit, text: str, at: Optional[float]) -> Optional[tuple[str, int, object]]:
    """Mục câu chỉ vị trí nói tới: (loại, index, mục). Không nói rõ thì hiệu ứng đặt được đang hiện, rồi chữ."""
    low = norm(text)
    placeable = [f for f in edit.fx if default_box('fx', f)]
    kinds = [k for k, pat in TARGET_WORDS.items() if re.search(pat, low)] or ['fx', 'text', 'overlay']
    for kind in kinds:
        if kind == 'text':
            hooks = [(i, t) for i, t in enumerate(edit.texts) if post_hf.text_role(t) == 'hook']
            hit = hooks[-1] if re.search('hook', low) and hooks else active(edit.texts, at)
        elif kind == 'fx':
            want = next((b for pat, b in OBJ_BLOCK if re.search(pat, low)), None)
            pool = [(i, f) for i, f in enumerate(edit.fx) if f in placeable and (want is None or f.block == want)]
            hit = active([f for _, f in pool], at)
            hit = pool[hit[0]] if hit else None
        else:
            hit = active(edit.overlays, at)
        if hit:
            return kind, hit[0], hit[1]
    return None


def only_placement(text: str) -> bool:
    """Câu chỉ nói vị trí của một mục gọi tên rõ ("dời chữ lên trên", "tem sang góc trên phải"): bỏ cụm vị trí, tên
    mục, từ đệm thì không còn gì. "nhạc nhỏ lại", "thêm chữ rồi dời lên" → False (để bộ chọn skill / model lớn)."""
    low = norm(text)
    if JOIN.search(low) or not any(re.search(p, low) for p in TARGET_WORDS.values()):
        return False
    for pat, _ in MOVES:
        low = re.sub(pat, ' ', low)
    for pat in TARGET_WORDS.values():
        low = re.sub(pat, ' ', low)
    return not VERB.sub(' ', low).strip(' .,!?')


def box_op(kind: str, index: int, box: dict) -> dict:
    return {'op': f'{kind}.update', 'index': index, 'box': box}


def object_ask(text: str) -> Optional[tuple[str, str]]:
    """("fx-circle", "sản phẩm") cho câu chỉ vật; None khi không phải."""
    m = OBJ.search(norm(text))
    if not m or JOIN.search(m.group(2)) or len(m.group(2).split()) > 6:  # câu nhiều việc: để model lớn làm
        return None
    block = next(b for pat, b in OBJ_BLOCK if re.fullmatch(pat, m.group(1)))
    thing = re.sub(r'\s+', ' ', FILLER.sub(' ', m.group(2))).strip(' .,!?')
    rest = thing
    for pat, _ in MOVES:  # "khoanh to hơn", "mũi tên sang trái": câu chỉ vị trí, không phải vật
        rest = re.sub(pat, ' ', rest)
    return (block, thing) if thing and rest.strip(' .,!?') else None


def in_frame(box: dict) -> dict:
    """#174: kẹp box trong khung (mép 0–1): cỡ tối đa cả khung, tâm dời vào để không tràn mép."""
    w, h = r3(min(box['w'], 1.0)), r3(min(box['h'], 1.0))  # làm tròn trước: tâm kẹp theo đúng cỡ đã lưu
    return {**box, 'x': clamp(r3(box['x']), w / 2, 1 - w / 2), 'y': clamp(r3(box['y']), h / 2, 1 - h / 2),
            'w': w, 'h': h}


ASPECT = 2.5  # #182: vòng khoanh / làm nổi co giãn dọc so với ngang (so với hình tự nhiên của khối) tối đa chừng này


def box_around(block: str, bbox: dict, margin: float = 0.2) -> dict:
    """Khung hiệu ứng theo bbox vật {x0, y0, x1, y1} (tỉ lệ khung). Vòng khoanh / làm nổi: bao vật, lớn hơn 15–25%
    (motion.md mục 2); mũi tên: đầu mũi (góc trên phải của khối) chạm góc dưới trái của vật, thân từ vùng trống."""
    x0, y0, x1, y1 = bbox['x0'], bbox['y0'], bbox['x1'], bbox['y1']
    bw, bh = max(x1 - x0, 0.02), max(y1 - y0, 0.02)
    if block == 'fx-arrow':
        nat = post_hf.block_meta()['fx-arrow']['box']
        tip = (x0 + 0.1 * bw, y1 - 0.1 * bh)
        b = {'x': tip[0] - nat['w'] / 2, 'y': tip[1] + nat['h'] / 2, 'w': nat['w'], 'h': nat['h'], 'rot': 0.0}
        return in_frame(b)
    k = 1 + margin
    w, h = bw * k, bh * k
    nat = (post_hf.block_meta().get(block) or {}).get('box')
    if nat:  # #182: vật cao / dẹt: nới cạnh ngắn cho tỉ lệ co giãn dọc / ngang ≤ ASPECT, vòng không méo thành vệt
        sx, sy = w / nat['w'], h / nat['h']
        w, h = max(w, sy / ASPECT * nat['w']), max(h, sx / ASPECT * nat['h'])
    return in_frame({'x': (x0 + x1) / 2, 'y': (y0 + y1) / 2, 'w': w, 'h': h, 'rot': 0.0})


LOCATE_PROMPT = """Ảnh `khung.jpg` là một khung hình video dọc 9:16. Tìm vật: "{thing}". Trả về DUY NHẤT một khối ```json:
{{"found": true/false, "box_2d": [ymin, xmin, ymax, xmax]}}
box_2d = khung bao sát vật, chuẩn hoá 0–1000 trên toàn ảnh (góc trên trái 0,0 · góc dưới phải 1000,1000).
"sản phẩm" = món hàng chính đang được giới thiệu. Không thấy thì "found": false, bỏ box_2d."""


def good_box_2d(b) -> bool:
    return (isinstance(b, list) and len(b) == 4 and all(isinstance(v, (int, float)) for v in b)
            and 0 <= b[0] < b[2] <= 1000 and 0 <= b[1] < b[3] <= 1000)


def valid_bbox(d) -> list[str]:
    """#174: một khung dùng box_2d như lưới (toạ độ tỉ lệ kiểu x0..y1 model hay lẫn trục)."""
    if not isinstance(d, dict) or not isinstance(d.get('found'), bool):
        return ['cần trường found true/false']
    if d['found'] and not good_box_2d(d.get('box_2d')):
        return ['cần "box_2d": [ymin, xmin, ymax, xmax] số 0..1000, ymin < ymax, xmin < xmax']
    return []


def frame_bbox(d: dict) -> Optional[dict]:
    """Câu trả lời một khung (đã qua valid_bbox) → bbox {x0, y0, x1, y1} tỉ lệ khung; None khi không thấy."""
    if not d.get('found'):
        return None
    y0, x0, y1, x1 = (float(v) / 1000 for v in d['box_2d'])
    return {'x0': r3(x0), 'y0': r3(y0), 'x1': r3(x1), 'y1': r3(y1)}


CELL_MAX, CELL_MIN = 0.85, 0.03  # #182: box trong ô rộng / cao hơn = gần cả khung (đo clip thật: 0,9–1,0), nhỏ hơn = vật không rõ: bỏ ô
GRID_STEP, GRID_MAX, GRID_COLS = 1.5, 16, 4  # #168: lưới dò cả video, ~1 khung / 1,5 s, tối đa 16 ô, 4 cột

GRID_PROMPT = """Ảnh `luoi.jpg` là lưới {n} ô ({cols} cột × {rows} hàng), mỗi ô là một khung hình của CÙNG một video dọc
9:16, xếp theo thời gian (trái sang phải, trên xuống dưới). Góc trên trái mỗi ô có nhãn "số ô · mốc giờ". Tìm vật:
"{thing}" trong từng ô. "sản phẩm" = món hàng chính đang được giới thiệu. Trả về DUY NHẤT một khối ```json:
{{"cells": [{{"cell": số ô 1..{n}, "box_2d": [ymin, xmin, ymax, xmax]}}, ...]}}
box_2d = khung bao sát vật, chuẩn hoá 0–1000 trên TOÀN ẢNH luoi.jpg (góc trên trái ảnh 0,0 · góc dưới phải 1000,1000),
không phải trên riêng ô. Mỗi ô thấy vật: một phần tử. Không ô nào có thì "cells": []."""


def grid_shape(n: int) -> tuple[int, int]:
    cols = min(GRID_COLS, n)
    return cols, -(-n // cols)


def grid_times(dur: float) -> list[float]:
    """Mốc giữa của từng ô: chia đều video thành n đoạn (~GRID_STEP giây, 1..GRID_MAX đoạn)."""
    n = int(clamp(round(dur / GRID_STEP), 1, GRID_MAX))
    return [r3((i + 0.5) * dur / n) for i in range(n)]


def valid_grid(n: int) -> Callable[[object], list[str]]:
    def check(d) -> list[str]:
        cells = d.get('cells') if isinstance(d, dict) else None
        if not isinstance(cells, list):
            return ['cần trường cells là danh sách']
        for c in cells:
            if not good_box_2d(c.get('box_2d') if isinstance(c, dict) else None):
                return ['mỗi phần tử cells cần "box_2d": [ymin, xmin, ymax, xmax] số 0..1000, ymin < ymax, xmin < xmax']
        return []
    return check


def grid_cells(cells: list[dict], n: int) -> list[dict]:
    """#174: box_2d trên toàn lưới → {cell, x0, y0, x1, y1} theo tỉ lệ của riêng ô chứa tâm khung (đo thật 30/10: model
    trả toạ độ "theo ô" thì lẫn trục y theo cả lưới; toạ độ trên toàn ảnh thì đúng)."""
    cols, rows = grid_shape(n)
    out = []
    for c in cells:
        y0, x0, y1, x1 = (float(v) / 1000 for v in c['box_2d'])
        col, row = int(clamp((x0 + x1) / 2 * cols, 0, cols - 1)), int(clamp((y0 + y1) / 2 * rows, 0, rows - 1))
        k = row * cols + col + 1
        if k > n:
            continue
        rel = lambda v, i, m: r3(clamp(v * m - i, 0, 1))  # noqa: E731
        box = {'cell': k, 'x0': rel(x0, col, cols), 'y0': rel(y0, row, rows), 'x1': rel(x1, col, cols),
               'y1': rel(y1, row, rows)}
        w, h = box['x1'] - box['x0'], box['y1'] - box['y0']
        if CELL_MIN <= w <= CELL_MAX and CELL_MIN <= h <= CELL_MAX:
            out.append(box)
    return out


def runs_of(cells: list[dict], n: int) -> list[list[int]]:
    """Các đoạn số ô liền nhau có vật, theo thời gian."""
    have = {int(c['cell']) for c in cells}
    runs, run = [], []
    for k in range(1, n + 1):
        if k in have:
            run.append(k)
        elif run:
            runs.append(run)
            run = []
    return runs + [run] if run else runs


def span(cells: list[dict], n: int, dur: float) -> Optional[tuple[float, float, dict]]:
    """(t0, t1, bbox) theo đoạn ô liền nhau dài nhất có vật (bằng nhau thì đoạn sớm hơn); bbox = trung bình các ô."""
    by = {}
    for c in cells:
        by.setdefault(int(c['cell']), c)
    runs = runs_of(cells, n)
    if not runs:
        return None
    best = max(runs, key=len)
    step = dur / n
    bbox = {k: r3(sum(float(by[i][k]) for i in best) / len(best)) for k in ('x0', 'y0', 'x1', 'y1')}
    return r3((best[0] - 1) * step), r3(best[-1] * step), bbox


SAME_SHOT, STILL = 0.3, 0.08  # #174: hai ô liền nhau IoU bbox < 0,3 = đã cắt cảnh; tâm lệch ≤ 8 % khung = vật đứng yên


def bbox_iou(a: dict, b: dict) -> float:
    ix = max(0.0, min(a['x1'], b['x1']) - max(a['x0'], b['x0']))
    iy = max(0.0, min(a['y1'], b['y1']) - max(a['y0'], b['y0']))
    inter = ix * iy
    area = lambda r: (r['x1'] - r['x0']) * (r['y1'] - r['y0'])  # noqa: E731
    return inter / max(area(a) + area(b) - inter, 1e-9)


def track(cells: list[dict], n: int, dur: float, block: str,
          cut_at: Optional[Callable[[float, float], float]] = None,
          run: Optional[list[int]] = None) -> Optional[tuple[float, float, dict, list[dict]]]:
    """#174: (t0, t1, box, keys) cho vòng khoanh bám vật, lấy từ các ô lưới đã có (không thêm lượt model).
    Đoạn ô liền nhau dài nhất có vật (như span); chia cảnh ở chỗ bbox hai ô liền nhau khác hẳn (IoU < SAME_SHOT), mốc
    cắt = cut_at(mốc ô trước, mốc ô sau) (mặc định giữa hai ô). Mỗi cảnh: vật đứng yên thì 1 key bbox trung bình (khỏi
    rung theo sai số model), vật chạy thì 1 key mỗi ô. Mọi box kẹp trong khung. box = key đầu (bản cũ đọc box).
    run = số các ô của đoạn cần dựng (#182, tracks); không truyền thì đoạn dài nhất."""
    runs = runs_of(cells, n)
    if not runs:
        return None
    run = run or max(runs, key=len)
    by = {}
    for c in cells:
        by.setdefault(int(c['cell']), c)
    step = dur / n
    t0, t1 = r3((run[0] - 1) * step), r3(run[-1] * step)
    mid = lambda k: r3((k - 0.5) * step)  # noqa: E731
    shots = [[run[0]]]
    for a, b in zip(run, run[1:]):
        if bbox_iou(by[a], by[b]) < SAME_SHOT:
            shots.append([b])
        else:
            shots[-1].append(b)
    keys = []
    for s, shot in enumerate(shots):
        start = t0 if s == 0 else r3((cut_at or (lambda a, b: (a + b) / 2))(mid(shot[0] - 1), mid(shot[0])))
        boxes = [box_around(block, by[k]) for k in shot]
        avg = in_frame({k: sum(b[k] for b in boxes) / len(boxes) for k in ('x', 'y', 'w', 'h', 'rot')})
        if all(abs(b['x'] - avg['x']) <= STILL and abs(b['y'] - avg['y']) <= STILL for b in boxes):
            keys.append({'t': start, 'box': avg, 'cut': s > 0})
            continue
        keys.append({'t': start, 'box': boxes[0], 'cut': s > 0})
        keys += [{'t': mid(k), 'box': b} for k, b in zip(shot, boxes) if mid(k) > start + 1e-3]
    return t0, t1, keys[0]['box'], keys


def tracks(cells: list[dict], n: int, dur: float, block: str,
           cut_at: Optional[Callable[[float, float], float]] = None) -> list[tuple[float, float, dict, list[dict]]]:
    """#182: một vòng khoanh (track) cho mỗi đoạn ô liền nhau có vật; đoạn không có vật thì không vẽ vòng. Đoạn chỉ một
    ô (dễ là model nhận nhầm) bỏ, trừ khi nó là đoạn dài nhất."""
    runs = runs_of(cells, n)
    best = max(runs, key=len) if runs else None
    return [track(cells, n, dur, block, cut_at, r) for r in runs if len(r) >= 2 or r is best]


VERB_SAY = {'fx-circle': 'khoanh', 'fx-arrow': 'chỉ mũi tên vào', 'fx-spotlight': 'làm nổi'}


def vn(t: float) -> str:
    return f'{t:.1f}'.replace('.', ',')


async def plan(edit, text: str, at: Optional[float], frame: Callable[[float], Awaitable],
               locate: Callable[[object, str], Awaitable[Optional[dict]]],
               scan: Optional[Callable[[str, str], Awaitable[Optional[tuple]]]] = None
               ) -> Optional[tuple[list[dict], str]]:
    """(ops, câu trả lời) cho câu đặt vị trí; None khi câu không phải việc đặt vị trí (để bộ chọn skill làm).
    frame(t) → ảnh khung hình ở mốc timeline t; locate(ảnh, vật) → bbox hoặc None; scan(vật, khối) → (t0, t1, box, keys)
    của đoạn có vật trên cả video (#168 1 lượt xem lưới khung, #174 keys theo cảnh) hoặc None."""
    ask = object_ask(text)
    if ask:
        block, thing = ask
        same = [(i, f) for i, f in enumerate(edit.fx) if f.block == block]
        hit = active([f for _, f in same], at)
        hit = same[hit[0]] if hit else None
        name = (post_hf.block_meta().get(block) or {}).get('name') or block
        if hit:
            t = hit[1].t0 + min(hit[1].t1 - hit[1].t0, 1.0) / 2
            bbox = await locate(await frame(t), thing)
            if not bbox:
                return [], f'Không thấy {thing} trong khung ở {vn(t)} s, chưa dời {name.lower()}.'
            return [box_op('fx', hit[0], box_around(block, bbox))], f'Đã dời {name.lower()} vào {thing}.'
        bbox = await locate(await frame(at), thing) if at and at > 0.05 else None  # đầu đọc ở 0: dò cả video luôn
        if bbox:
            t0 = round(at, 3)
            return [{'op': 'fx.add', 't0': t0, 't1': round(t0 + 3.0, 3), 'block': block,
                     'box': box_around(block, bbox)}], f'Đã thêm {name.lower()} vào {thing} ở {vn(t0)} s.'
        got = await scan(thing, block) if scan else None
        got = [got] if isinstance(got, tuple) else got  # #182: scan trả các đoạn có vật (tracks)
        if not got:
            where = 'trong video' if scan else f'trong khung ở {vn(at or 0.0)} s'
            return [], (f'Không thấy {thing} {where}, chưa đặt {name.lower()}. Thử gọi tên khác (vd. "túi", "giày") '
                        'hoặc dời đầu đọc tới chỗ có vật rồi nói lại.')
        ops = []
        for t0, t1, box, keys in got:
            op = {'op': 'fx.add', 't0': t0, 't1': t1, 'block': block, 'box': box}
            if len(keys) > 1:  # #174: vật đổi chỗ giữa các cảnh: vòng bám theo
                op['keys'] = keys
            ops.append(op)
        when = ', '.join(f'{vn(t0)}–{vn(t1)} s' for t0, t1, *_ in got)
        return ops, f'Đã {VERB_SAY.get(block, "thêm " + name.lower() + " vào")} {thing} ở {when}.'
    acts = moves(text)
    if not acts or not only_placement(text):
        return None
    hit = target(edit, text, at)
    if not hit:
        return None
    kind, index, item = hit
    box = default_box(kind, item)
    if box is None:
        return None
    new = nudge(box, acts)
    say = {'text': 'chữ', 'fx': 'hiệu ứng', 'overlay': 'lớp chồng'}[kind]
    op = box_op(kind, index, new)
    if kind == 'fx' and getattr(item, 'keys', None):  # #174: dời / co cả vòng bám vật, giữ keys
        op['keys'] = [{'t': k.t, 'cut': k.cut, 'box': shift(k.box.model_dump(), box, new)} for k in item.keys]
    return [op], f'Đã dời {say} tới x {new["x"]:.2f}, y {new["y"]:.2f}, rộng {new["w"]:.2f}.'
