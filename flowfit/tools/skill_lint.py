"""Lint skill theo `docs/skills/CHUAN-VIET-SKILL.md` (#161).

Chạy: `.venv/bin/python tools/skill_lint.py [--warn image,post/styles] [--json]` trong flowfit/.
Lỗi (error) → mã thoát 1. Khu trong `--warn` chỉ cảnh báo (skill của thẻ khác chưa chuẩn hoá).
Kiểm: thiếu trường, khu sai, id trùng / khác tên file, mô tả mơ hồ / quá ngắn / quá dài, triggers / ví dụ ít,
thân quá dài, tham chiếu mục thư viện / thao tác / công thức không có thật, mô tả hoặc trigger trùng lặp.
"""
import json
import re
import sys
from pathlib import Path

FLOWFIT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(FLOWFIT))
import skill_select as SS  # noqa: E402

REQUIRED = ('id', 'name', 'area', 'description', 'triggers', 'inputs', 'outputs', 'examples')
MAX_LINES = 200
DESC_MIN, DESC_MAX = 40, 320
MIN_TRIGGERS, MIN_EXAMPLES = 3, 2
WHEN = re.compile(r'(?<!\w)(khi|dùng cho|dùng để|hợp|lúc|nếu|mỗi khi|mọi video|luôn)(?!\w)', re.I)
VAGUE = re.compile(r'^(skill|mẫu|công thức)?\s*(hay|tốt|đẹp|chung|khác|linh tinh|nhiều thứ|các thứ)\W*$', re.I)
OP_PREFIX = ('audio', 'broll', 'caption', 'clip', 'fx', 'join', 'meta', 'overlay', 'sfx', 'text', 'track')
ITEM_PREFIX = ('noi', 'chu', 'phu-de', 'nhac', 'sfx', 'mau', 'kieu', 'am', 'nhanh', 'hieu-ung')
FILE_EXT = ('json', 'jsonl', 'md', 'py', 'js', 'html', 'css', 'mp4', 'png', 'wav', 'txt')


def known() -> dict:
    """Tên thật: thao tác (Literal của post_edit), mục thư viện (library.json), công thức (recipes/, audio/)."""
    ops = set(re.findall(r"Literal\['([a-z_]+\.[a-z_]+)'\]", (FLOWFIT / 'post_edit.py').read_text()))
    lib = json.loads((SS.SKILLS / 'post' / 'library.json').read_text())
    items = {it['id'] for it in lib['items']}
    blocks = {str(it.get('block')) for it in lib['items'] if it.get('block')}
    recipes = {p.stem for d in ('recipes', 'audio') for p in (SS.SKILLS / 'post' / d).glob('*.md')}
    return {'ops': ops, 'items': items | blocks, 'recipes': recipes}


def issue(level: str, key: str, msg: str) -> dict:
    return {'level': level, 'key': key, 'msg': msg}


def refs(key: str, body: str, names: dict) -> list[dict]:
    out = []
    for tok in sorted(set(re.findall(r'`([^`\s]+)`', body))):
        m = re.fullmatch(r'([a-z]+)\.([a-z_]+)', tok)
        if m and m.group(1) in OP_PREFIX and m.group(2) not in FILE_EXT and tok not in names['ops']:
            out.append(issue('error', key, f'thao tác `{tok}` không có trong post_edit.py'))
        elif re.fullmatch(r'R-[a-z0-9-]+', tok) and tok not in names['recipes']:
            out.append(issue('error', key, f'công thức `{tok}` không có trong recipes/'))
        elif (re.fullmatch(r'(%s)-[a-z0-9-]+' % '|'.join(ITEM_PREFIX), tok) and key.startswith('post/')
              and tok not in names['items'] and tok not in names['recipes']):
            out.append(issue('warn', key, f'mục thư viện `{tok}` không có trong library.json'))
    for tok in sorted(set(re.findall(r'"item":\s*"([^"]+)"', body))):
        if '<' not in tok and tok not in names['items']:
            out.append(issue('error', key, f'mục thư viện "{tok}" không có trong library.json'))
    return out


def lint_skill(key: str, text: str, names: dict | None = None) -> list[dict]:
    """Lint một file (key = đường dẫn trong skills/ bỏ .md). Dùng cho CLI và trang Quản lý skill lúc lưu."""
    names = names or known()
    out = []
    lines = text.count('\n') + 1
    if lines > MAX_LINES:
        out.append(issue('error', key, f'dài {lines} dòng (tối đa {MAX_LINES}): tách chi tiết ra file tham chiếu `_*.md`'))
    name = Path(key).name
    if name.startswith('_') or name == 'README':
        if not text.lstrip().startswith('#'):
            out.append(issue('error', key, 'sổ tay `_*.md` phải mở bằng tiêu đề `# ...`'))
        return out + refs(key, text, names)
    meta, body = SS.front(text)
    if not meta:
        return out + [issue('error', key, 'thiếu front matter `---` (id, name, area, description, triggers, ...)')]
    for f in REQUIRED:
        if not meta.get(f):
            out.append(issue('error', key, f'thiếu trường `{f}`'))
    if meta.get('id') and meta['id'] != name:
        out.append(issue('error', key, f'id `{meta["id"]}` khác tên file `{name}`'))
    area = meta.get('area')
    if area and area not in SS.AREAS:
        out.append(issue('error', key, f'area `{area}` không hợp lệ ({" | ".join(SS.AREAS)})'))
    elif area and area != SS.area_of(key):
        out.append(issue('error', key, f'area `{area}` không khớp thư mục (cần `{SS.area_of(key)}`)'))
    for legacy, new in (('desc', 'description'), ('when', 'description')):
        if legacy in meta:
            out.append(issue('error', key, f'trường cũ `{legacy}`: gộp vào `{new}`'))
    desc = meta.get('description', '')
    if desc:
        if len(desc) < DESC_MIN or VAGUE.match(desc):
            out.append(issue('error', key, 'mô tả mơ hồ / quá ngắn: nói skill làm gì và khi nào dùng'))
        if len(desc) > DESC_MAX:
            out.append(issue('error', key, f'mô tả dài {len(desc)} ký tự (tối đa {DESC_MAX}): chi tiết để trong thân'))
        if not WHEN.search(desc):
            out.append(issue('error', key, 'mô tả thiếu "khi nào dùng" (ví dụ: "Dùng khi ...")'))
    if meta.get('triggers') and len(SS.split_list(meta['triggers'])) < MIN_TRIGGERS:
        out.append(issue('error', key, f'triggers cần ít nhất {MIN_TRIGGERS} cụm (tiếng Việt + tiếng Anh)'))
    if meta.get('examples') and len(SS.split_list(meta['examples'], '|')) < MIN_EXAMPLES:
        out.append(issue('error', key, f'examples cần ít nhất {MIN_EXAMPLES} câu, tách bằng `|`'))
    if meta.get('load') not in (None, 'select', 'always'):
        out.append(issue('error', key, '`load` chỉ nhận select | always'))
    return out + refs(key, body, names)


def duplicates(skills: dict[str, dict]) -> list[dict]:
    out, desc, ids, trig = [], {}, {}, {}
    for key, s in skills.items():
        ids.setdefault((s['area'], s['id']), []).append(key)
        if s['description']:
            desc.setdefault(SS.fold(s['description']), []).append(key)
        for t in {SS.fold(t) for t in s['triggers']}:
            trig.setdefault((s['area'], t), []).append(key)
    for (area, sid), keys in ids.items():
        if len(keys) > 1:
            out += [issue('error', k, f'id `{sid}` trùng trong khu {area}: {", ".join(keys)}') for k in keys]
    for keys in desc.values():
        if len(keys) > 1:
            out += [issue('error', k, f'mô tả trùng nguyên văn với {", ".join(x for x in keys if x != k)}') for k in keys]
    for (area, t), keys in trig.items():
        if len(keys) > 3:
            out += [issue('warn', k, f'trigger "{t}" dùng ở {len(keys)} skill khu {area}: quá chung, tầng luật khó chọn')
                    for k in keys]
    return out


def lint_all(root: Path | None = None, warn: tuple[str, ...] = ()) -> list[dict]:
    root = root or SS.SKILLS
    names = known()
    out = []
    for p in sorted(root.rglob('*.md')):
        key = p.relative_to(root).with_suffix('').as_posix()
        out += lint_skill(key, p.read_text(), names)
    out += duplicates(SS.catalog(root))
    for it in out:
        if it['level'] == 'error' and any(it['key'] == w or it['key'].startswith(w.rstrip('/') + '/') for w in warn):
            it['level'] = 'warn'
    return out


def main(argv: list[str]) -> int:
    warn = ()
    if '--warn' in argv:
        warn = tuple(x for x in argv[argv.index('--warn') + 1].split(',') if x)
    found = lint_all(warn=warn)
    if '--json' in argv:
        print(json.dumps(found, ensure_ascii=False, indent=1))
    else:
        for it in found:
            print(f"{it['level']:5} {it['key']}: {it['msg']}")
    errors = sum(it['level'] == 'error' for it in found)
    files = len(list(SS.SKILLS.rglob('*.md')))
    print(f'skill_lint: {files} file, {errors} lỗi, {len(found) - errors} cảnh báo'
          + (f' (chỉ cảnh báo cho: {", ".join(warn)})' if warn else ''))
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
