"""Phân tích bản dựng Hậu kỳ (#79): lời từng chữ (Whisper) + khoảng lặng, đứng hình (auto-editor) cho từng clip.

analysis.json = {clips: [{index, src, hash, words: [{w, t0, t1}], segments: [{t0, t1, text}], cuts: [{t0, t1, kind}]}]}
Mọi mốc giờ tính trên file gốc của clip (cả file, không chỉ đoạn in–out), nên cắt/tách clip không cần phân tích lại;
clip chỉ được phân tích lại khi nội dung file đổi (hash).
Thêm nhóm chữ phụ đề (caption.from_words) theo luật captions.md: không tách từ ghép, không để nhóm/dòng kết thúc
bằng hư từ, tiểu từ cuối câu dính chữ trước.
"""
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable

import whisper_asr

MIN_GAP = 0.4  # khoảng lặng / đứng hình ngắn hơn thì không đề xuất cắt
EDGE = 0.03  # chừa mỗi đầu khoảng cắt, để không lẹm hơi đầu/cuối tiếng
PAD = 0.05  # khoảng cắt cách chữ Whisper ít nhất chừng này (mốc Whisper lệch 30–200 ms)
STILL = 'motion:0.02'  # khung gần như không đổi so với khung trước

# Luật nhóm chữ và ngắt dòng (skills/post/captions.md)
COMPOUNDS = {'giỏ hàng', 'mọi người', 'chất liệu', 'váy lụa', 'đi làm', 'đi chơi', 'màu đen', 'size m', 'không phải',
             'rất là'}
# Từ ghép hai âm tiết từ từ điển pyvi (MIT, © 2016 Viet-Trung Tran) — assets/vi_compounds.txt (#100)
_DICT = Path(__file__).with_name('assets') / 'vi_compounds.txt'
if _DICT.is_file():
    COMPOUNDS |= {l.strip().lower() for l in _DICT.read_text(encoding='utf-8').splitlines() if l.strip() and not l.startswith('#')}
FUNCTION = {'của', 'và', 'với', 'thì', 'là', 'mà', 'cho', 'để', 'những', 'các', 'một', 'cái', 'chiếc', 'rất', 'quá',
            'đã', 'đang', 'sẽ', 'không'}
CLASSIFIERS = {'cái', 'chiếc', 'đôi'}
PARTICLES = {'nè', 'nha', 'á', 'luôn', 'nhé', 'ha', 'đó'}
LIMITS = {'K01': (3, 6), 'K02': (2, 5), 'K04': (6, 10), 'K06': (2, 5), 'K14': (2, 5)}  # (ít nhất, nhiều nhất) âm tiết
DEFAULT_LIMIT = (4, 7)
TWO_LINES = 7  # nhóm dài hơn chừng này âm tiết thì xuống 2 dòng
BREAK_GAP = 0.15  # ngắt nhóm ở khoảng ngừng ≥ 150 ms
MUSIC = re.compile(r'[♪♫♬♩]|^[\[(].*[\])]$')


def key(w: str) -> str:
    return w.lower().strip('.,!?…:;"\'“”')


def stream_types(path: Path) -> set[str]:
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', str(path)],
                       capture_output=True, text=True)
    return set(r.stdout.split())


def spans(path: Path, edit: str, timeout: float = 600) -> list[tuple[float, float]]:
    """Các khoảng auto-editor coi là 'không có' theo phép đo edit (audio = lặng, motion = đứng hình), tính bằng giây."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / 'timeline.json'
        r = subprocess.run([sys.executable, '-m', 'auto_editor', str(path), '--edit', edit, '--export', 'v1',
                            '-tb', '100', '-m', '0s', '-o', str(out), '--no-open', '--progress', 'none'],
                           capture_output=True, text=True, timeout=timeout)
        if r.returncode and 'Timeline is empty' in (r.stderr or r.stdout):
            return []  # #153: cả clip bị coi là 'không có' (vd video ảnh tĩnh): không đề xuất cắt, không làm hỏng chép lời
        if r.returncode or not out.is_file():
            lines = (r.stderr or r.stdout).strip().splitlines() or ['không rõ lỗi']
            raise RuntimeError(f'auto-editor lỗi ({path.name}): {lines[-1][-300:]}')
        chunks = json.loads(out.read_text())['chunks']
    return [(a / 100, b / 100) for a, b, speed in chunks if speed != 1.0 and (b - a) / 100 >= MIN_GAP]


def detect(path: Path) -> list[dict]:
    """Khoảng lặng và đứng hình ≥ MIN_GAP, chừa EDGE mỗi đầu, xếp theo thời gian."""
    kinds = stream_types(path)
    found = [(a, b, 'silence') for a, b in (spans(path, 'audio') if 'audio' in kinds else [])]
    found += [(a, b, 'still') for a, b in (spans(path, STILL) if 'video' in kinds else [])]
    return sorted(({'t0': round(a + EDGE, 3), 't1': round(b - EDGE, 3), 'kind': k} for a, b, k in found),
                  key=lambda c: c['t0'])


def clean_words(words: list[dict], cuts: list[dict]) -> list[dict]:
    """Bỏ token nhạc / ký tự lỗi và chữ Whisper bịa trong khoảng lặng."""
    silence = [c for c in cuts if c['kind'] == 'silence']
    out = []
    for w in words:
        text = w['w'].strip()
        if not text or MUSIC.search(text) or not any(ch.isalnum() for ch in text):
            continue
        mid = (w['t0'] + w['t1']) / 2
        if any(c['t0'] <= mid <= c['t1'] for c in silence):
            continue
        out.append({'w': text, 't0': w['t0'], 't1': w['t1']})
    return out


def guard(cuts: list[dict], words: list[dict]) -> list[dict]:
    """Thu khoảng cắt để cách mọi chữ ít nhất PAD; còn ngắn hơn MIN_GAP thì bỏ."""
    out = []
    for c in cuts:
        t0, t1 = c['t0'], c['t1']
        for w in words:
            if w['t0'] - PAD < t1 and w['t1'] + PAD > t0:
                if (w['t0'] + w['t1']) / 2 <= (t0 + t1) / 2:
                    t0 = max(t0, w['t1'] + PAD)
                else:
                    t1 = min(t1, w['t0'] - PAD)
        if t1 - t0 >= MIN_GAP:
            out.append({**c, 't0': round(t0, 3), 't1': round(t1, 3)})
    return out


def file_hash(path: Path) -> str:
    h = hashlib.sha1()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def analyze(paths: list[Path], say: Callable[[str], None] = lambda text: None) -> list[dict]:
    """Phân tích các file (một lần nạp Whisper cho tất cả): [{words, segments, cuts}]."""
    say(f'Đang chép lời {len(paths)} clip…')
    heard = whisper_asr.run(paths)
    out = []
    for i, (path, h) in enumerate(zip(paths, heard), 1):
        say(f'Đang tìm khoảng lặng và đứng hình clip {i}/{len(paths)}…')
        cuts = detect(path)
        words = clean_words(h.get('words') or [], cuts)
        silence = [c for c in cuts if c['kind'] == 'silence']
        segments = [{'t0': s['start'], 't1': s['end'], 'text': s['text']} for s in h.get('segments') or []
                    if not any(c['t0'] <= (s['start'] + s['end']) / 2 <= c['t1'] for c in silence)]
        out.append({'words': words, 'segments': segments, 'cuts': guard(cuts, words)})
    return out


def cache_of(target: Path) -> Path:
    """#153: lời đã chép dùng chung mọi bản dựng (data/post/_asr/<băm file>.json): chọn lại video đã chép thì hiện ngay."""
    return target.parent.parent / '_asr'


def _known(hashes: list[str], target: Path) -> dict:
    old = json.loads(target.read_text()) if target.is_file() else {'clips': []}
    known = {c['hash']: c for c in old['clips']}
    cache = cache_of(target)
    for h in hashes:
        f = cache / f'{h}.json'
        if h not in known and f.is_file():
            try:
                known[h] = json.loads(f.read_text())
            except (OSError, ValueError):
                pass
    return known


def _write(srcs: list[str], hashes: list[str], known: dict, target: Path) -> dict:
    result = {'clips': [{'index': i, 'src': src, 'hash': h, 'words': known[h]['words'],
                         'segments': known[h]['segments'], 'cuts': known[h]['cuts']}
                        for i, (src, h) in enumerate(zip(srcs, hashes))]}
    tmp = target.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(result, ensure_ascii=False, indent=1))
    tmp.replace(target)
    return result


def reuse(sources: list[Path], srcs: list[str], target: Path) -> dict | None:
    """Mọi clip đã chép (analysis.json cũ hoặc cache chung): ghi target, trả kết quả; còn clip mới thì None (không chạy
    Whisper — gọi được ngoài khoá việc nặng)."""
    hashes = [file_hash(p) for p in sources]
    known = _known(hashes, target)
    return _write(srcs, hashes, known, target) if all(h in known for h in hashes) else None


def analyze_edit(sources: list[Path], srcs: list[str], target: Path, say: Callable[[str], None] = lambda t: None) -> dict:
    """Phân tích mọi clip của bản dựng, dùng lại kết quả cũ của file chưa đổi (cả của bản dựng khác); ghi target."""
    hashes = [file_hash(p) for p in sources]
    known = _known(hashes, target)
    todo = list(dict.fromkeys(h for h in hashes if h not in known))
    if todo:
        paths = [sources[hashes.index(h)] for h in todo]
        cache = cache_of(target)
        cache.mkdir(parents=True, exist_ok=True)
        for h, found in zip(todo, analyze(paths, say)):
            known[h] = found
            tmp = cache / f'{h}.json.tmp'
            tmp.write_text(json.dumps(found, ensure_ascii=False))
            tmp.replace(cache / f'{h}.json')
    else:
        say('Các clip chưa đổi, dùng lại kết quả phân tích cũ.')
    return _write(srcs, hashes, known, target)


# --- Nhóm chữ phụ đề ---

def units(words: list[dict]) -> list[list[dict]]:
    """Gộp âm tiết thành đơn vị không được tách: từ ghép, lượng từ + danh từ; tiểu từ, và hư từ đứng cuối câu / cuối
    lời ("đẹp quá!", "đẹp không?"), dính chữ trước cùng câu."""
    out, i = [], 0
    while i < len(words):
        u = [words[i]]
        while i + len(u) < len(words) and not ends_sentence(u[-1]):
            nxt = words[i + len(u)]
            if f'{key(u[-1]["w"])} {key(nxt["w"])}' in COMPOUNDS or key(u[-1]['w']) in CLASSIFIERS:
                u.append(nxt)
            else:
                break
        out.append(u)
        i += len(u)
    merged = []
    for k, u in enumerate(out):
        final = len(u) == 1 and key(u[0]['w']) in FUNCTION and (ends_sentence(u[0]) or k == len(out) - 1)
        if merged and len(u) == 1 and (key(u[0]['w']) in PARTICLES or final) and not ends_sentence(merged[-1][-1]):
            merged[-1] = merged[-1] + u
        else:
            merged.append(u)
    return merged


def ends_sentence(w: dict) -> bool:
    return w['w'].rstrip().endswith(('.', '?', '!', '…'))


def is_function(u: list[dict]) -> bool:
    return key(u[-1]['w']) in FUNCTION


def size(units_: list[list[dict]]) -> int:
    return sum(len(u) for u in units_)


def sentences(us: list[list[dict]]) -> list[list[list[dict]]]:
    """Chia đơn vị theo câu: câu kết ở chữ có dấu . ? ! … hoặc ở cuối lời."""
    out, cur = [], []
    for u in us:
        cur.append(u)
        if ends_sentence(u[-1]):
            out.append(cur)
            cur = []
    return out + ([cur] if cur else [])


def group(words: list[dict], style: str = '') -> list[list[list[dict]]]:
    """Chia chữ thành nhóm phụ đề (mỗi nhóm là danh sách đơn vị) theo giới hạn âm tiết của kiểu.

    Dấu kết câu luôn đóng nhóm; luật "không kết thúc bằng hư từ" chỉ áp chỗ ngắt giữa câu."""
    lo, hi = LIMITS.get(style, DEFAULT_LIMIT)
    return [g for sent in sentences(units(words)) for g in split_sentence(sent, lo, hi)]


def split_sentence(us: list[list[dict]], lo: int, hi: int) -> list[list[list[dict]]]:
    """Chia một câu thành nhóm bằng quy hoạch động trên chỗ ngắt giữa các đơn vị.

    Chi phí: mỗi nhóm +5 (ít nhóm hơn thì tốt); nhóm ngoài [lo, hi] âm tiết bị phạt (nhóm 1 âm tiết phạt nặng); ngắt ngay sau hư từ gần như cấm;
    ngắt ở khoảng ngừng ≥ BREAK_GAP hoặc sau dấu phẩy được thưởng. Câu luôn là một khối: dấu kết câu chỉ ở cuối."""
    n = len(us)
    if n == 0:
        return []
    sizes = [len(u) for u in us]

    def group_cost(i: int, j: int) -> float:  # nhóm us[i:j]
        sz = sum(sizes[i:j])
        if sz > hi:
            return 0 if j - i == 1 else 50 + 10 * (sz - hi)  # một đơn vị dài hơn hi thì đành chịu
        if sz == 1 and n > 1:
            return 40
        return 0 if sz >= lo else 6 * (lo - sz)

    def break_cost(j: int) -> float:  # ngắt sau us[j - 1]
        u = us[j - 1]
        if is_function(u):
            return 1000
        gap = us[j][0]['t0'] - u[-1]['t1']
        return -(3 if u[-1]['w'].endswith(',') else 0) - (2 if gap >= BREAK_GAP else 0)

    best = [0.0] + [float('inf')] * n
    back = [0] * (n + 1)
    for j in range(1, n + 1):
        for i in range(j - 1, -1, -1):
            if sum(sizes[i:j]) > hi and j - i > 1:
                break
            fill = 0.1 * max(0, hi - sum(sizes[i:j])) if j < n else 0  # nhóm đầu đầy hơn nhóm sau
            c = best[i] + 5 + group_cost(i, j) + fill + (break_cost(i) if i > 0 else 0)
            if c < best[j]:
                best[j], back[j] = c, i
    out, j = [], n
    while j > 0:
        out.insert(0, us[back[j]:j])
        j = back[j]
    return out


def lines(g: list[list[dict]]) -> list[list[list[dict]]]:
    """Nhóm dài thì xuống 2 dòng ở chỗ cân nhất, không sau hư từ, ưu tiên sau dấu phẩy, dòng dưới ≤ 1,3 dòng trên."""
    if size(g) <= TWO_LINES or len(g) < 2:
        return [g]
    best, score = None, None
    for k in range(1, len(g)):
        if is_function(g[k - 1]):
            continue
        top, bottom = (len(text(g[:k])), len(text(g[k:])))
        s = abs(top - bottom) + (100 if bottom > 1.3 * top else 0) - (20 if g[k - 1][-1]['w'].endswith(',') else 0)
        if score is None or s < score:
            best, score = k, s
    return [g] if best is None else [g[:best], g[best:]]


def text(units_: list[list[dict]]) -> str:
    return ' '.join(w['w'] for u in units_ for w in u)


def captions(words: list[dict], style: str = '') -> list[dict]:
    """Phụ đề [{t0, t1, text, words}] từ chữ Whisper (mốc trên timeline), một nhóm mỗi lúc."""
    out = []
    for g in group(words, style):
        flat = [w for u in g for w in u]
        t0, t1 = flat[0]['t0'], flat[-1]['t1']
        if not out and t0 < 0.1 < t1:  # nhóm đầu không hiện đúng 0,0 s
            t0 = 0.1
        body = '\n'.join(text(line) for line in lines(g)).rstrip('.,;:')
        out.append({'t0': round(t0, 3), 't1': round(t1, 3), 'text': body,
                    'words': [{'w': w['w'], 't0': w['t0'], 't1': w['t1']} for w in flat]})
    return out
