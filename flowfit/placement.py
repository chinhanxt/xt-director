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


def box_around(block: str, bbox: dict, margin: float = 0.2) -> dict:
    """Khung hiệu ứng theo bbox vật {x0, y0, x1, y1} (tỉ lệ khung). Vòng khoanh / làm nổi: bao vật, lớn hơn 15–25%
    (motion.md mục 2); mũi tên: đầu mũi (góc trên phải của khối) chạm góc dưới trái của vật, thân từ vùng trống."""
    x0, y0, x1, y1 = bbox['x0'], bbox['y0'], bbox['x1'], bbox['y1']
    bw, bh = max(x1 - x0, 0.02), max(y1 - y0, 0.02)
    if block == 'fx-arrow':
        nat = post_hf.block_meta()['fx-arrow']['box']
        tip = (x0 + 0.1 * bw, y1 - 0.1 * bh)
        b = {'x': tip[0] - nat['w'] / 2, 'y': tip[1] + nat['h'] / 2, 'w': nat['w'], 'h': nat['h'], 'rot': 0.0}
        return {k: r3(clamp(v, 0, 1)) if k in ('x', 'y') else r3(v) for k, v in b.items()}
    k = 1 + margin
    return {'x': r3((x0 + x1) / 2), 'y': r3((y0 + y1) / 2), 'w': r3(min(1.5, bw * k)), 'h': r3(min(1.5, bh * k)),
            'rot': 0.0}


LOCATE_PROMPT = """Ảnh `khung.jpg` là một khung hình video dọc 9:16 (toạ độ: góc trên trái 0,0 · góc dưới phải 1,1).
Tìm vật: "{thing}". Trả về DUY NHẤT một khối ```json:
{{"found": true/false, "x0": 0..1, "y0": 0..1, "x1": 0..1, "y1": 0..1}}
x0, y0 = góc trên trái, x1, y1 = góc dưới phải của khung bao sát vật (tỉ lệ bề rộng / chiều cao ảnh).
"sản phẩm" = món hàng chính đang được giới thiệu. Không thấy thì "found": false."""


def valid_bbox(d) -> list[str]:
    if not isinstance(d, dict) or not isinstance(d.get('found'), bool):
        return ['cần trường found true/false']
    if not d['found']:
        return []
    try:
        x0, y0, x1, y1 = (float(d[k]) for k in ('x0', 'y0', 'x1', 'y1'))
    except (KeyError, TypeError, ValueError):
        return ['cần x0, y0, x1, y1 là số 0..1']
    if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
        return ['cần 0 ≤ x0 < x1 ≤ 1 và 0 ≤ y0 < y1 ≤ 1']
    return []


GRID_STEP, GRID_MAX, GRID_COLS = 1.5, 16, 4  # #168: lưới dò cả video, ~1 khung / 1,5 s, tối đa 16 ô, 4 cột

GRID_PROMPT = """Ảnh `luoi.jpg` là lưới {n} ô, mỗi ô là một khung hình của CÙNG một video dọc 9:16, xếp theo thời gian (trái
sang phải, trên xuống dưới). Góc trên trái mỗi ô có nhãn "số ô · mốc giờ". Tìm vật: "{thing}" trong từng ô.
"sản phẩm" = món hàng chính đang được giới thiệu. Trả về DUY NHẤT một khối ```json:
{{"cells": [{{"cell": số ô 1..{n}, "x0": 0..1, "y0": 0..1, "x1": 0..1, "y1": 0..1}}, ...]}}
Chỉ liệt kê ô THẤY vật; x0, y0 = góc trên trái, x1, y1 = góc dưới phải khung bao sát vật, tính theo tỉ lệ của RIÊNG ô đó
(góc trên trái ô 0,0 · góc dưới phải ô 1,1). Không ô nào có thì "cells": []."""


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
            if not isinstance(c, dict) or not isinstance(c.get('cell'), int) or not 1 <= c['cell'] <= n:
                return [f'mỗi phần tử cells cần "cell" là số nguyên 1..{n}']
            if valid_bbox({**c, 'found': True}):
                return [f'ô {c["cell"]}: cần 0 ≤ x0 < x1 ≤ 1 và 0 ≤ y0 < y1 ≤ 1']
        return []
    return check


def span(cells: list[dict], n: int, dur: float) -> Optional[tuple[float, float, dict]]:
    """(t0, t1, bbox) theo đoạn ô liền nhau dài nhất có vật (bằng nhau thì đoạn sớm hơn); bbox = trung bình các ô."""
    by = {}
    for c in cells:
        by.setdefault(int(c['cell']), c)
    runs, run = [], []
    for k in range(1, n + 1):
        if k in by:
            run.append(k)
        elif run:
            runs.append(run)
            run = []
    if run:
        runs.append(run)
    if not runs:
        return None
    best = max(runs, key=len)
    step = dur / n
    bbox = {k: r3(sum(float(by[i][k]) for i in best) / len(best)) for k in ('x0', 'y0', 'x1', 'y1')}
    return r3((best[0] - 1) * step), r3(best[-1] * step), bbox


VERB_SAY = {'fx-circle': 'khoanh', 'fx-arrow': 'chỉ mũi tên vào', 'fx-spotlight': 'làm nổi'}


def vn(t: float) -> str:
    return f'{t:.1f}'.replace('.', ',')


async def plan(edit, text: str, at: Optional[float], frame: Callable[[float], Awaitable],
               locate: Callable[[object, str], Awaitable[Optional[dict]]],
               scan: Optional[Callable[[str], Awaitable[Optional[tuple[float, float, dict]]]]] = None
               ) -> Optional[tuple[list[dict], str]]:
    """(ops, câu trả lời) cho câu đặt vị trí; None khi câu không phải việc đặt vị trí (để bộ chọn skill làm).
    frame(t) → ảnh khung hình ở mốc timeline t; locate(ảnh, vật) → bbox hoặc None; scan(vật) → (t0, t1, bbox) của đoạn
    có vật trên cả video (#168, 1 lượt xem lưới khung) hoặc None."""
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
        got = await scan(thing) if scan else None
        if not got:
            where = 'trong video' if scan else f'trong khung ở {vn(at or 0.0)} s'
            return [], (f'Không thấy {thing} {where}, chưa đặt {name.lower()}. Thử gọi tên khác (vd. "túi", "giày") '
                        'hoặc dời đầu đọc tới chỗ có vật rồi nói lại.')
        t0, t1, bbox = got
        return [{'op': 'fx.add', 't0': t0, 't1': t1, 'block': block, 'box': box_around(block, bbox)}], \
            f'Đã {VERB_SAY.get(block, "thêm " + name.lower() + " vào")} {thing} ở {vn(t0)}–{vn(t1)} s.'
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
    return [box_op(kind, index, new)], f'Đã dời {say} tới x {new["x"]:.2f}, y {new["y"]:.2f}, rộng {new["w"]:.2f}.'
