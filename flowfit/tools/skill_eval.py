"""Bộ đánh giá bộ chọn skill (#161): `tests/skill_eval.jsonl` → top-1 / top-3 + độ trễ tầng (a)+(b).

Chạy: `.venv/bin/python tools/skill_eval.py [--old] [--miss] [--json]` trong flowfit/.
`--old` đo thêm bộ chọn cũ (skill_router.Semantic, chỉ công thức Hậu kỳ) trên cùng các câu nó phủ được.
Mỗi dòng: {"text", "area", "group"?, "expect": [key đúng, ...]}. `group` = "" (skill chủ đề) hoặc tên thư mục.
"""
import json
import statistics
import sys
import tempfile
import time
from pathlib import Path

FLOWFIT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(FLOWFIT))
import skill_select as SS  # noqa: E402

EVAL = FLOWFIT / 'tests' / 'skill_eval.jsonl'


def rows() -> list[dict]:
    return [json.loads(line) for line in EVAL.read_text().splitlines() if line.strip()]


def p95(xs: list[float]) -> float:
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(round(0.95 * (len(xs) - 1))))] if xs else 0.0


def run(data: list[dict]) -> dict:
    cats = {}
    for r in data:  # dựng index + nạp model trước khi đo (lần đầu ~vài giây, có cache đĩa)
        key = (r['area'], r.get('group'))
        if key not in cats:
            cats[key] = SS.candidates(r['area'], None if r.get('group') is None else (r['group'],))
            SS.select('khởi động', items=cats[key])
    top1 = top3 = 0
    ms, miss = [], []
    for r in data:
        items = cats[(r['area'], r.get('group'))]
        t = time.perf_counter()
        out = SS.select(r['text'], items=items, gate=False)
        ms.append((time.perf_counter() - t) * 1000)
        keys = [p['key'] for p in out['picks']]
        ok1, ok3 = bool(keys[:1]) and keys[0] in r['expect'], any(k in r['expect'] for k in keys[:3])
        top1 += ok1
        top3 += ok3
        if not ok1:
            miss.append({'text': r['text'], 'expect': r['expect'], 'got': keys[:3], 'tier': out['tier']})
    n = len(data)
    return {'n': n, 'top1': top1 / n, 'top3': top3 / n, 'p50_ms': statistics.median(ms), 'p95_ms': p95(ms),
            'miss': miss}


def run_old(data: list[dict]) -> dict | None:
    """Bộ chọn cũ (#94 tầng 2): một vector / công thức trên name + when + Khi dùng, chỉ recipes/ + audio/."""
    import skill_router as SR
    items = SR.recipes()
    known = {f'post/recipes/{i}' for i in items} | {f'post/audio/{i}' for i in items}
    cover = [r for r in data if r['area'] == 'hau-ky' and any(e in known for e in r['expect'])]
    if not cover:
        return None
    sem = SR.Semantic(Path(tempfile.mkdtemp()) / 'old')
    sem.search('khởi động', items)
    top1 = top3 = 0
    ms = []
    for r in cover:
        t = time.perf_counter()
        ids = sem.search(r['text'], items)
        ms.append((time.perf_counter() - t) * 1000)
        keys = [f"post/{items[i]['path'].parent.name}/{i}" for i in ids]
        top1 += bool(keys) and keys[0] in r['expect']
        top3 += any(k in r['expect'] for k in keys[:3])
    n = len(cover)
    return {'n': n, 'top1': top1 / n, 'top3': top3 / n, 'p50_ms': statistics.median(ms), 'p95_ms': p95(ms)}


def main(argv: list[str]) -> int:
    data = rows()
    new = run(data)
    old = run_old(data) if '--old' in argv else None
    if '--json' in argv:
        print(json.dumps({'new': new, 'old': old}, ensure_ascii=False, indent=1))
        return 0
    print(f"skill_select: {new['n']} câu · top-1 {new['top1']:.1%} · top-3 {new['top3']:.1%} · "
          f"(a)+(b) p50 {new['p50_ms']:.1f} ms · p95 {new['p95_ms']:.1f} ms")
    if old:
        print(f"bộ chọn cũ (chỉ công thức Hậu kỳ, {old['n']} câu phủ được): top-1 {old['top1']:.1%} · "
              f"top-3 {old['top3']:.1%} · p50 {old['p50_ms']:.1f} ms · p95 {old['p95_ms']:.1f} ms")
    if '--miss' in argv:
        for m in new['miss']:
            print(f"  sai top-1 [{m['tier']}] {m['text']!r}: cần {m['expect']} · ra {m['got']}")
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
