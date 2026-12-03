"""System 1 (#161): bộ chọn skill nhanh chung cho mọi agent (Hậu kỳ, Đạo diễn, Tạo ảnh, Video mẫu).

Danh mục: mọi file `skills/**/*.md` có front matter theo `docs/skills/CHUAN-VIET-SKILL.md` (bỏ `_*.md`, README).
Tầng (a) luật: triggers / tên / id khớp nguyên cụm trên câu đã bỏ dấu (~1 ms).
Tầng (b) nhúng: multilingual-e5-small ONNX đang có (skill_router.Semantic), mỗi skill nhiều vector
         (mô tả, triggers, từng ví dụ), điểm skill = vector gần nhất; cộng thưởng tầng (a); cổng ngưỡng.
Tầng (c) chỉ khi hai skill đầu sát điểm và agent đưa hàm `rerank` (model nhẹ): hỏi lại thứ tự.
Trả [{id, key, area, score, tier, why}]. Agent chỉ nạp skill được chọn (+ `_base`). Lỗi / thiếu model → bỏ tầng (b).
Mỗi lần chọn ghi một dòng vào `<DATA>/router-stats.jsonl` (câu, skill, điểm, tầng, ms).
"""
import hashlib
import json
import os
import re
import threading
import time
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SKILLS = Path(os.environ.get('FLOWFIT_SKILLS_DIR') or ROOT / 'skills')  # e2e trỏ vào bản chép tạm
AREAS = {'dao-dien': 'Đạo diễn', 'hau-ky': 'Hậu kỳ', 'tao-anh': 'Tạo ảnh', 'video-mau': 'Video mẫu'}
# khu theo thư mục (file chưa ghi `area` vẫn vào đúng khu; lint báo nếu `area` khác thư mục)
FOLDER_AREA = (('post/styles', 'video-mau'), ('post', 'hau-ky'), ('image', 'tao-anh'), ('', 'dao-dien'))
TOP_K = 5
GATE = 0.80        # điểm tầng (b) dưới ngưỡng này: không chắc, trả rỗng để agent nạp mặc định (fail-open)
CLOSE = 0.012      # hai skill đầu cách nhau dưới chừng này: mơ hồ → tầng (c) nếu agent cho phép
BONUS = 0.06       # thưởng tầng (a) cộng vào điểm nhúng (cụm trigger dài hơn thưởng nhiều hơn, tối đa x1)
SURE = 1.6         # tầng (a) thắng thẳng khi cụm khớp dài gấp chừng này skill thứ hai


def data_dir() -> Path:
    return Path(os.environ.get('KOL_DATA_DIR', str(ROOT / 'data'))).resolve()


def fold(text: str) -> str:
    """Thường hoá + bỏ dấu ("Đồ bơi" = "do boi" = "đồ  bơi"): người dùng hay gõ không dấu."""
    low = unicodedata.normalize('NFD', str(text).lower().replace('đ', 'd'))
    low = ''.join(c for c in low if not unicodedata.combining(c))
    return ' '.join(re.sub(r'[^\w%]+', ' ', low).split())


def front(text: str) -> tuple[dict, str]:
    """Front matter `khoá: giá trị` một dòng (cùng kiểu các parser cũ của director / image_gen / skill_router)."""
    m = re.match(r'---\n(.*?)\n---\n?(.*)$', text, re.S)
    if not m:
        return {}, text
    meta = {}
    for line in m.group(1).splitlines():
        if ':' in line and not line.startswith((' ', '\t', '#')):
            k, v = line.split(':', 1)
            meta[k.strip()] = v.strip()
    return meta, m.group(2)


def split_list(value: str, sep: str = ',') -> list[str]:
    value = (value or '').strip()
    if value.startswith('[') and value.endswith(']'):
        value = value[1:-1]
    return [x.strip().strip('"\'') for x in value.split(sep) if x.strip().strip('"\'')]


def area_of(rel: str) -> str:
    for prefix, area in FOLDER_AREA:
        if not prefix or rel == prefix or rel.startswith(prefix + '/'):
            return area
    return 'dao-dien'


def indexable(path: Path) -> bool:
    return path.suffix == '.md' and not path.name.startswith('_') and path.name != 'README.md'


def parse(path: Path, root: Path | None = None) -> dict:
    root = root or SKILLS
    rel = path.relative_to(root).with_suffix('').as_posix()
    meta, body = front(path.read_text())
    return {
        'key': rel, 'id': meta.get('id') or path.stem, 'name': meta.get('name') or path.stem,
        'area': meta.get('area') or area_of(rel), 'group': str(Path(rel).parent) if '/' in rel else '',
        'description': meta.get('description') or meta.get('desc') or meta.get('when') or '',
        'triggers': split_list(meta.get('triggers', '')), 'examples': split_list(meta.get('examples', ''), '|'),
        'load': meta.get('load', 'select'), 'path': path, 'meta': meta, 'body': body,
    }


def catalog(root: Path | None = None) -> dict[str, dict]:
    """key (đường dẫn trong skills/ bỏ .md) → skill. Đọc lại mỗi lần: sửa file là có hiệu lực ngay."""
    root = root or SKILLS
    paths = [p for p in sorted(root.rglob('*.md')) if indexable(p)]
    stamp = (str(root), tuple((str(p), p.stat().st_mtime_ns) for p in paths))
    if _catalog.get('stamp') != stamp:  # đọc lại khi có file thêm / sửa / xoá
        _catalog.update(stamp=stamp, items={s['key']: s for s in (parse(p, root) for p in paths)})
    return dict(_catalog['items'])


_catalog: dict = {}


# --- bật / tắt ---

def off_path() -> Path:
    return data_dir() / 'skills-off.json'


def disabled() -> set[str]:
    p = off_path()
    try:
        return set(json.loads(p.read_text()))
    except (OSError, ValueError):
        return set()


def set_off(key: str, off: bool) -> set[str]:
    keys = disabled() - {key} | ({key} if off else set())
    off_path().parent.mkdir(parents=True, exist_ok=True)
    off_path().write_text(json.dumps(sorted(keys), ensure_ascii=False))
    return keys


def candidates(area: str | None = None, groups: tuple[str, ...] | None = None, root: Path | None = None) -> dict[str, dict]:
    """Skill được chọn trong khu: bỏ skill tắt và skill `load: always` (luôn nạp, không cần chọn)."""
    off = disabled()
    return {k: s for k, s in catalog(root).items()
            if (area is None or s['area'] == area) and (groups is None or s['group'] in groups)
            and k not in off and s['load'] != 'always'}


# --- Tầng (a): triggers ---

def _phrases(s: dict) -> list[str]:
    return list(dict.fromkeys(p for p in map(fold, [*s['triggers'], s['name']]) if len(p) >= 3))


def rule_hits(text: str, items: dict[str, dict]) -> dict[str, tuple[int, list[str]]]:
    """key → (độ dài cụm khớp, các cụm khớp). Cụm dài khớp trước, phần đã khớp không tính lại cho skill đó."""
    q = f' {fold(text)} '
    out = {}
    for key, s in items.items():
        rest, hit = q, []
        for ph in sorted(_phrases(s), key=len, reverse=True):
            if f' {ph} ' in rest:
                hit.append(ph)
                rest = rest.replace(f' {ph} ', ' | ')
        if hit:
            out[key] = (sum(len(h) for h in hit), hit)
    return out


# --- Tầng (b): nhúng ---

class Index:
    """Nhiều vector mỗi skill; cache ra đĩa theo băm nội dung, làm lại khi skill đổi."""

    def __init__(self, cache: Path):
        import skill_router as SR
        self.sem = SR.Semantic(cache)  # dùng lại model + tokenizer + session ONNX của bộ chọn Hậu kỳ
        self.cache = cache
        self.key, self.owners, self.vectors = None, [], None
        self.lock = threading.Lock()

    @staticmethod
    def passages(s: dict) -> list[str]:
        out = [f"{s['name']}. {s['description']}"]
        if s['triggers']:
            out.append(', '.join(s['triggers']))
        return out + s['examples']

    def build(self, items: dict[str, dict]):
        import numpy as np
        rows = [(k, f'passage: {p}') for k, s in items.items() for p in self.passages(s)]
        import skill_router as SR
        key = hashlib.sha1((SR.EMBED_REPO + json.dumps(rows, ensure_ascii=False)).encode()).hexdigest()
        if key == self.key:
            return
        npz, meta = self.cache.with_suffix('.npz'), self.cache.with_suffix('.json')
        if npz.is_file() and meta.is_file() and json.loads(meta.read_text()).get('key') == key:
            self.owners, self.vectors = json.loads(meta.read_text())['owners'], np.load(npz)['v']
        else:
            texts = [t for _, t in rows]
            self.owners = [k for k, _ in rows]
            self.vectors = np.concatenate([self.sem.embed(texts[a:a + 32]) for a in range(0, len(texts), 32)])
            self.cache.parent.mkdir(parents=True, exist_ok=True)
            np.savez(npz, v=self.vectors)
            meta.write_text(json.dumps({'key': key, 'owners': self.owners}))
        self.key = key

    def scores(self, text: str, items: dict[str, dict]) -> dict[str, float]:
        with self.lock:
            self.build(items)
            sims = self.vectors @ self.sem.embed([f'query: {text}'])[0]
        out: dict[str, float] = {}
        for owner, sim in zip(self.owners, sims.tolist()):
            if owner in items and sim > out.get(owner, -1):
                out[owner] = sim
        return out


_index: dict[str, Index] = {}


def index_for(items: dict[str, dict]) -> Index:
    """Một index cho mỗi khu (cache riêng), dùng chung giữa các lần gọi."""
    import skill_router as SR
    areas = '+'.join(sorted({s['area'] for s in items.values()})) or 'none'
    key = (areas, SR.EMBED_REPO, str(data_dir()))
    if key not in _index:
        _index[key] = Index(data_dir() / 'skill-embed' / areas)
    return _index[key]


# --- chọn ---

def _why(s: dict, hits: list[str] | None, tier: str) -> str:
    if hits:
        return 'khớp ' + ', '.join(f'"{h}"' for h in hits[:3])
    return f"gần nghĩa {s['name']}" if tier != 'c' else 'model nhẹ xếp lại'


def select(text: str, area: str | None = None, *, k: int = TOP_K, groups: tuple[str, ...] | None = None,
           items: dict[str, dict] | None = None, semantic: bool = True, gate: bool = True,
           log: str | None = None) -> dict:
    """{picks: [{id, key, area, score, tier, why}], tier, ms, ambiguous}. `log` = tên agent → ghi router-stats."""
    items = candidates(area, groups) if items is None else items
    t0 = time.perf_counter()
    hits = rule_hits(text, items)
    ms = {'a': round((time.perf_counter() - t0) * 1000, 2)}
    ranked = sorted(hits, key=lambda key: -hits[key][0])
    picks, tier = [], 'a'
    sure = ranked and (len(ranked) == 1 or hits[ranked[0]][0] >= SURE * hits[ranked[1]][0])
    sims = None
    if semantic and items and not sure:
        t1 = time.perf_counter()
        try:
            sims = index_for(items).scores(text, items)
        except Exception:  # noqa: BLE001 — model nhúng chưa tải / hỏng: chỉ còn tầng (a)
            sims = None
        ms['b'] = round((time.perf_counter() - t1) * 1000, 2)
    if sims:
        tier = 'b'
        best = max(hits.values(), key=lambda h: h[0])[0] if hits else 1
        score = {key: sims[key] + (BONUS * hits[key][0] / best if key in hits else 0) for key in sims}
        order = sorted(score, key=lambda key: -score[key])
        if gate and score[order[0]] < GATE:
            order = []
        picks = [{'key': key, 'score': round(score[key], 4), 'tier': 'a' if key in hits else 'b'} for key in order[:k]]
    else:
        top = hits[ranked[0]][0] if ranked else 1
        picks = [{'key': key, 'score': round(min(1.0, hits[key][0] / top), 4), 'tier': 'a'} for key in ranked[:k]]
    for p in picks:
        s = items[p['key']]
        p.update(id=s['id'], area=s['area'], name=s['name'],
                 why=_why(s, hits.get(p['key'], (0, None))[1], p['tier']))
    ambiguous = tier == 'b' and len(picks) > 1 and picks[0]['score'] - picks[1]['score'] < CLOSE
    out = {'picks': picks, 'tier': tier, 'ms': ms, 'ambiguous': ambiguous, 'semantic': sims is not None}
    if log:
        record(log, area, text, out)
    return out


async def select_async(text: str, area: str | None = None, *, rerank=None, log: str | None = None, **kw) -> dict:
    """Như select(), thêm tầng (c): mơ hồ và có `rerank(prompt) -> str` (model nhẹ) thì hỏi xếp lại top-k.
    Lỗi / trả sai → giữ thứ tự tầng (b)."""
    import asyncio
    out = await asyncio.to_thread(select, text, area, **kw)
    if rerank and out['ambiguous']:
        t = time.perf_counter()
        try:
            order = parse_rerank(await rerank(rerank_prompt(text, out['picks'])), out['picks'])
        except Exception:  # noqa: BLE001 — tầng (c) không bao giờ chặn
            order = None
        out['ms']['c'] = round((time.perf_counter() - t) * 1000, 1)
        if order:
            out['picks'] = order
            out['tier'] = 'c'
    if log:
        record(log, area, text, out)
    return out


def rerank_prompt(text: str, picks: list[dict]) -> str:
    lines = '\n'.join(f"- {p['key']}: {p['name']}" for p in picks)
    return (f'Yêu cầu của người dùng: «{text}»\nSkill gợi ý:\n{lines}\n'
            'Xếp lại các key trên từ hợp nhất tới ít hợp nhất. Trả DUY NHẤT JSON {"order": ["key", ...]}.')


def parse_rerank(reply: str, picks: list[dict]) -> list[dict] | None:
    m = re.search(r'\{.*\}', reply or '', re.S)
    order = json.loads(m.group(0)).get('order') if m else None
    by_key = {p['key']: p for p in picks}
    keys = [k for k in order or [] if k in by_key]
    if not keys:
        return None
    out = [dict(by_key[k], tier='c', why='model nhẹ xếp lại') for k in dict.fromkeys(keys)]
    return out + [p for p in picks if p['key'] not in keys]


def stats_path() -> Path:
    return data_dir() / 'router-stats.jsonl'


def record(agent: str, area: str | None, text: str, out: dict):
    row = {'at': time.time(), 'agent': agent, 'area': area, 'text': text[:200], 'tier': out['tier'],
           'picks': [{'key': p['key'], 'score': p['score'], 'tier': p['tier']} for p in out['picks']], 'ms': out['ms']}
    try:
        stats_path().parent.mkdir(parents=True, exist_ok=True)
        with stats_path().open('a') as f:
            f.write(json.dumps(row, ensure_ascii=False) + '\n')
    except OSError:
        pass


def usage() -> dict[str, dict]:
    """key → {count, last}: số lần skill đứng đầu lượt chọn + lần gần nhất (từ router-stats.jsonl)."""
    out: dict[str, dict] = {}
    try:
        lines = stats_path().read_text().splitlines()
    except OSError:
        return out
    for line in lines:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        for p in (row.get('picks') or [])[:1]:
            u = out.setdefault(p['key'], {'count': 0, 'last': 0})
            u['count'] += 1
            u['last'] = max(u['last'], row.get('at') or 0)
    return out


def pick_keys(text: str, area: str, *, groups: tuple[str, ...] | None = None, k: int = TOP_K, log: str | None = None,
              min_score: float = 0.0) -> list[str]:
    """Tiện cho agent: chỉ lấy danh sách key đã chọn."""
    return [p['key'] for p in select(text, area, groups=groups, k=k, log=log)['picks'] if p['score'] >= min_score]


# --- API trang Quản lý skill (`/api/skills/...`; `/api/skills` cũ của Đạo diễn giữ nguyên) ---

def _file(key: str) -> Path:
    root = SKILLS
    path = (root / f'{key}.md').resolve()
    if not path.is_relative_to(root.resolve()) or not path.is_file():
        from fastapi import HTTPException
        raise HTTPException(404, f'Không có skill {key}')
    return path


def _lint(key: str, text: str) -> list[dict]:
    from tools import skill_lint
    return skill_lint.lint_skill(key, text)


def create_router():
    from fastapi import APIRouter, HTTPException
    from pydantic import BaseModel

    router = APIRouter(prefix='/api/skills')

    class FileIn(BaseModel):
        key: str
        text: str

    class ToggleIn(BaseModel):
        key: str
        off: bool

    class TryIn(BaseModel):
        text: str
        area: str | None = None

    @router.get('/catalog')
    def list_skills():
        from tools import skill_lint
        off, used = disabled(), usage()
        found = {}
        for it in skill_lint.lint_all():
            found.setdefault(it['key'], []).append(it)
        items = [{'key': k, 'id': s['id'], 'name': s['name'], 'area': s['area'], 'group': s['group'],
                  'description': s['description'], 'triggers': s['triggers'], 'load': s['load'], 'off': k in off,
                  'uses': used.get(k, {}).get('count', 0), 'last': used.get(k, {}).get('last') or None,
                  'lint': found.get(k, [])} for k, s in catalog().items()]
        return {'areas': AREAS, 'items': items}

    @router.get('/file')
    def read_file(key: str):
        return {'key': key, 'text': _file(key).read_text(), 'lint': _lint(key, _file(key).read_text())}

    @router.put('/file')
    def write_file(body: FileIn):
        path = _file(body.key)
        issues = _lint(body.key, body.text)
        if any(i['level'] == 'error' for i in issues):
            raise HTTPException(422, {'message': 'Skill chưa đúng chuẩn, chưa lưu', 'lint': issues})
        path.write_text(body.text if body.text.endswith('\n') else body.text + '\n')
        return {'ok': True, 'lint': issues}

    @router.post('/toggle')
    def toggle(body: ToggleIn):
        if body.key not in catalog():
            raise HTTPException(404, f'Không có skill {body.key}')
        return {'key': body.key, 'off': body.key in set_off(body.key, body.off)}

    @router.post('/try')
    def try_text(body: TryIn):
        if body.area and body.area not in AREAS:
            raise HTTPException(422, f'Khu {body.area} không có')
        return select(body.text, body.area, gate=False)

    return router
