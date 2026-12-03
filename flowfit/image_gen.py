"""Tạo ảnh bằng công cụ `generate_image` của agy (#123): viết prompt theo skill, tạo song song, tự kiểm, kho ảnh.

- Skill / mẫu: `skills/image/` (đọc lại mỗi lần gọi, sửa file là có hiệu lực ngay).
- Dòng `Reference image N = …` do code viết từ khối `roles` của `_base.md`; AI chỉ viết phần cảnh + tóm tắt.
- Mỗi ảnh một lệnh agy trong workspace tạm có `ref-1.jpg`…; tối đa PARALLEL lệnh cùng lúc (không giữ `director._lock`).
- Sau mỗi ảnh, model xem ảnh kết quả + ảnh đầu vào, trả `checks` (trừ khi bật Bỏ tự kiểm).
- #142: tự kiểm qua phiên agy giữ sẵn (`agy_session.ask_files`). Không có ảnh: phân loại từ chối / lỗi công cụ /
  quá giờ, kèm trích câu agy trả.
- #156: không thang lùi, không tự tạo lại: từ chối / lỗi / tự kiểm trượt thì báo rõ, người dùng bấm Tạo lại.
  Nơi tạo ảnh `engine`: `agy` (generate_image) hoặc `muse` (engine Muse của app, model muse-image qua
  POST {MUSE_URL}/v1/images/edits, ảnh tham chiếu đúng thứ tự ref-1, ref-2…) hoặc `aidancing` (aidancing.py, chỉ mẫu
  có `aidancing:` trong front matter: edit, swap). Mẫu `short: yes`: prompt = đúng câu lệnh ngắn AI viết.
- #152: luôn là AI viết prompt (không prompt dựng sẵn). Thả ảnh là mô tả ở nền (POST /describe, cache theo băm ảnh +
  vai trò); viết prompt chỉ gửi chữ (mô tả + skill mẫu + rubric `_check.md`) qua phiên `writer` giữ sẵn.
  POST /prompt/stream trả NDJSON tiến độ (xem ảnh / viết), ngắt kết nối = Dừng.
- Kho: `<data>/images/<id>.png` + `index.json`.
"""
import asyncio
import base64
import functools
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import traceback
import uuid
from pathlib import Path
from typing import Callable, Literal, Optional

import httpx
from fastapi import APIRouter, File, Header, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import agy_session as S
import aidancing as AD
import codex_image as CX
import director as AI
from post_edit import Events

mime_of = AD.mime_of

SKILLS = AI.SKILLS_DIR / 'image'
ROLES = ('char', 'outfit', 'prod', 'acc', 'bg')
ALIASES = {'character': 'char', 'product': 'prod', 'accessory': 'acc', 'background': 'bg', 'style': 'bg'}
MAX_DEFAULT = {'char': 1, 'outfit': 3, 'prod': 2, 'acc': 4, 'bg': 2}  # số ảnh tối đa khi front matter không ghi
ROLE_VI = {'char': 'Nhân vật', 'outfit': 'Trang phục', 'prod': 'Sản phẩm', 'acc': 'Phụ kiện', 'bg': 'Bối cảnh'}
DEFAULT_ITEM = {'char': 'as shown', 'outfit': 'garment', 'prod': 'product', 'acc': 'accessory', 'bg': 'reference scene'}
ASPECTS = ('16:9', '9:16', '1:1', '4:5', '3:4', '2:3', '3:2')
IMAGE_EXT = ('.png', '.jpg', '.jpeg', '.webp')
PARALLEL = int(os.environ.get('FLOWFIT_IMAGE_PARALLEL', '3'))
# model nhẹ nhất: đo thật 29/10 (#142) qua phiên giữ sẵn ~9 s/lượt; flash-medium 13–16 s; lệnh agy lạnh ~42 s
WRITER_MODEL = os.environ.get('FLOWFIT_IMAGE_WRITER_MODEL', 'gemini-3.8-flash-low')
DESCRIBE_MODEL = os.environ.get('FLOWFIT_IMAGE_DESCRIBE_MODEL', WRITER_MODEL)
IMAGE_MODEL = os.environ.get('FLOWFIT_IMAGE_MODEL', AI.AGY_MODELS[0])
# chạy thật 29/10: flash-medium kiểm 1 ảnh 64 s; flash-high 360–616 s và có lần không trả JSON
CHECK_MODEL = os.environ.get('FLOWFIT_IMAGE_CHECK_MODEL', AI.AGY_MODELS[-1])
CHECK_TIMEOUT = int(os.environ.get('FLOWFIT_IMAGE_CHECK_TIMEOUT', '240'))
GEN_TIMEOUT = int(os.environ.get('FLOWFIT_IMAGE_TIMEOUT', '480'))  # chạy thật 29/10: 1 ảnh 88–235 s
# engine Muse ở cổng Node của app (FlowfitService truyền FLOWFIT_MUSE_URL); MUSE_TRANSPORT: test thay bằng Muse giả
MUSE_URL = os.environ.get('FLOWFIT_MUSE_URL', 'http://127.0.0.1:18638')
MUSE_MODEL = 'muse-image'
MUSE_TIMEOUT = int(os.environ.get('FLOWFIT_MUSE_IMAGE_TIMEOUT', '900'))
MUSE_TRANSPORT = None

_slot = {'loop': None, 'sem': None}


def slots() -> asyncio.Semaphore:
    """Tối đa PARALLEL lệnh agy của dịch vụ ảnh cùng lúc (một semaphore cho mỗi event loop)."""
    loop = asyncio.get_running_loop()
    if _slot['loop'] is not loop:
        _slot.update(loop=loop, sem=asyncio.Semaphore(PARALLEL))
    return _slot['sem']


# ─── Skill ────────────────────────────────────────────────────────────────────

def _parse(path: Path) -> dict:
    text = path.read_text()
    m = re.match(r'^---\n(.*?)\n---\n(.*)$', text, re.S)
    if not m:
        raise AI.DirectorError(f'Mẫu {path.name} thiếu front matter')
    meta = {}
    for line in m.group(1).splitlines():
        if ':' in line:
            k, v = line.split(':', 1)
            meta[k.strip()] = v.strip()
    meta.setdefault('desc', meta.get('description', ''))  # API /api/images/templates vẫn trả desc
    # needs / optional (#134): "char:1, outfit:3" = vai trò + số ảnh tối đa; Tạo ảnh chỉ hiện đúng các ô này
    meta['max'] = {}
    for key in ('needs', 'optional'):
        roles = []
        for part in (x.strip() for x in meta.get(key, '').split(',')):
            if not part:
                continue
            role, _, n = part.partition(':')
            role = role.strip()
            roles.append(role)
            meta['max'][role] = int(n) if n.strip().isdigit() else MAX_DEFAULT.get(role, 1)
        meta[key] = roles
    meta['body'] = m.group(2).strip()
    return meta


def load_templates() -> list[dict]:
    return [_parse(p) for p in sorted(SKILLS.glob('*.md')) if not p.name.startswith('_') and p.name != 'README.md']


def get_template(tid: str) -> dict:
    for t in load_templates():
        if t['id'] == tid:
            return t
    raise HTTPException(422, f'Không có mẫu ảnh «{tid}»')


def base_text() -> str:
    return (SKILLS / '_base.md').read_text()


def block(name: str) -> str:
    m = re.search(rf'```{re.escape(name)}\n(.*?)\n```', base_text(), re.S)
    if not m:
        raise AI.DirectorError(f'_base.md thiếu khối {name}')
    return m.group(1).strip()


def block_map(name: str) -> dict[str, str]:
    out = {}
    for line in block(name).splitlines():
        k, _, v = line.partition(' = ')
        if v:
            out[k.strip()] = v.strip()
    return out


def auto_template(roles: set[str]) -> str:
    if len(roles) >= 2 and 'char' in roles:
        return 'combo'
    if 'char' in roles:
        return 'sheet'
    if 'prod' in roles:
        return 'studio'
    if {'outfit', 'acc'} <= roles:
        return 'flat'
    raise HTTPException(422, 'Chưa đủ ảnh để chọn mẫu: thêm ảnh nhân vật hoặc sản phẩm')


# ─── Đầu vào ──────────────────────────────────────────────────────────────────

class ImageInput(BaseModel):
    role: str
    path: str
    mode: Optional[Literal['product', 'worn']] = None


class PromptIn(BaseModel):
    template: Optional[str] = None
    inputs: list[ImageInput] = Field(default_factory=list, max_length=12)
    note: str = Field('', max_length=2000)
    aspect: Optional[str] = None
    count: int = Field(1, ge=1, le=4)
    sensitive: bool = False


class DescribeIn(BaseModel):
    inputs: list[ImageInput] = Field(default_factory=list, max_length=12)


class JobIn(PromptIn):
    prompt: Optional[str] = Field(None, max_length=8000)
    skip_check: bool = False  # công tắc "Bỏ tự kiểm" (#152): không cho model xem lại ảnh sau khi tạo
    engine: Literal['agy', 'muse', 'aidancing', 'codex'] = 'agy'  # nơi tạo ảnh (#156, #205 codex); aidancing chỉ mẫu có `aidancing:`


class ToKolIn(BaseModel):
    name: str = Field('', max_length=80)


def local_file(data: Path, url: str, what: str) -> Path:
    """Ảnh trong Studio (/files/…) → đường dẫn trong `data`; sai thì 400 tiếng Việt (tab Tạo ảnh + Khoe đồ nhanh)."""
    if not isinstance(url, str) or not url.startswith('/files/') or '?' in url or '#' in url or '\\' in url:
        raise HTTPException(400, f'{what}: phải là ảnh trong Studio (/files/…)')
    path = (data / url.removeprefix('/files/')).resolve()
    if not path.is_relative_to(data.resolve()) or not path.is_file() or path.suffix.lower() not in IMAGE_EXT:
        raise HTTPException(400, f'{what}: không tìm thấy ảnh hợp lệ')
    return path


def ref_name(stem: str, path: Path) -> str:
    """Tên gửi agy cho ảnh tham chiếu: `stem` + đuôi file (.jpeg → .jpg)."""
    return stem + ('.jpg' if path.suffix.lower() == '.jpeg' else path.suffix.lower())


def resolve_inputs(data: Path, inputs: list[ImageInput]) -> list[dict]:
    if not inputs:
        raise HTTPException(422, 'Chưa có ảnh đầu vào')
    out = []
    for n, inp in enumerate(inputs, 1):
        role = ALIASES.get(inp.role, inp.role)
        if role not in ROLES:
            raise HTTPException(422, f'Ảnh {n}: vai trò «{inp.role}» không hợp lệ')
        value = inp.path
        path = local_file(data, value, f'Ảnh {n}')
        mode = (inp.mode or 'product') if role == 'outfit' else None
        out.append({'n': n, 'role': role, 'mode': mode, 'path': path, 'url': value})
    return out


def ref_files(inputs: list[dict]) -> dict[str, Path]:
    return {ref_name(f"ref-{i['n']}", i['path']): i['path'] for i in inputs}


def plan(data: Path, body: PromptIn) -> tuple[dict, list[dict], str]:
    """Kiểm đầu vào, chọn mẫu, kiểm vai trò bắt buộc (422 tiếng Việt). Trả (mẫu, ảnh, tỉ lệ)."""
    inputs = resolve_inputs(data, body.inputs)
    roles = {i['role'] for i in inputs}
    tpl = get_template(body.template) if body.template else get_template(auto_template(roles))
    missing = [r for r in tpl['needs'] if r not in roles]
    if missing:
        raise HTTPException(422, f"Mẫu «{tpl['name']}» cần ảnh {', '.join(ROLE_VI[r] for r in missing)}")
    if body.template:  # UI chọn mẫu trước (#134): chỉ nhận vai trò mẫu dùng, không quá số ảnh tối đa
        unused = [r for r in ROLES if r in roles and r not in tpl['max']]
        if unused:
            raise HTTPException(422, f"Mẫu «{tpl['name']}» không dùng ảnh {', '.join(ROLE_VI[r] for r in unused)}")
        for r, n in tpl['max'].items():
            if sum(i['role'] == r for i in inputs) > n:
                raise HTTPException(422, f"Mẫu «{tpl['name']}» nhận tối đa {n} ảnh {ROLE_VI[r]}")
    if getattr(body, 'engine', 'agy') == 'aidancing' and not tpl.get('aidancing'):
        raise HTTPException(422, f"Mẫu «{tpl['name']}» không tạo bằng AIDancing (chỉ mẫu Sửa ảnh nhân vật, Đổi trang phục)")
    aspect = body.aspect or tpl.get('aspect') or '1:1'
    if aspect not in ASPECTS:
        raise HTTPException(422, f'Tỉ lệ «{aspect}» không hỗ trợ (chọn {", ".join(ASPECTS)})')
    return tpl, inputs, aspect


# ─── Viết prompt ──────────────────────────────────────────────────────────────

def role_key(i: dict) -> str:
    return f"outfit.{i['mode']}" if i['role'] == 'outfit' else i['role']


def role_lines(inputs: list[dict], items: dict[int, dict]) -> tuple[list[str], list[dict]]:
    en, vi = block_map('roles'), block_map('roles-vi')
    lines, roles = [], []
    for i in inputs:
        item = items.get(i['n'], {})
        key = role_key(i)
        lines.append(en[key].format(n=i['n'], item=(item.get('en') or DEFAULT_ITEM[i['role']]).strip()))
        take = vi[key] if not item.get('vi') else f"{item['vi'].strip()}: {vi[key]}"
        roles.append({'n': i['n'], 'role': i['role'], **({'mode': i['mode']} if i['mode'] else {}), 'take': take})
    return lines, roles


def compose(lines: list[str], scene: str, aspect: str, sensitive: bool) -> str:
    parts = [*lines, scene.strip(), block('rules')]
    if sensitive:
        parts.append(block('rules-sensitive'))
    parts.append(f'Aspect ratio {aspect}.')
    return '\n'.join(parts)


# ─── Mô tả ảnh tham chiếu (#152) ──────────────────────────────────────────────
# Thả ảnh vào ô là AI xem ảnh ngay ở nền (POST /describe), theo vai trò (khối `describe` của _base.md).
# Kết quả lưu `<data>/images/describe/<băm ảnh>-<vai trò>.json`; bước viết prompt chỉ đọc chữ, không gửi lại ảnh.

DESCRIBE_SPEC = '{"en": "short English noun phrase, 3-8 words", "vi": "tên ngắn tiếng Việt", "details": "40-90 English words"}'
_described: dict[str, asyncio.Task] = {}


def describe_key(i: dict) -> str:
    return f"{hashlib.sha256(i['path'].read_bytes()).hexdigest()[:24]}-{role_key(i)}"


def describe_prompt(i: dict, name: str) -> str:
    return f"""# MÔ TẢ ẢNH THAM CHIẾU

Ảnh `{name}` là ảnh vai trò «{ROLE_VI[i['role']]}» ({role_key(i)}) cho bước tạo ảnh. Xem ảnh, rồi mô tả bằng tiếng Anh
những gì nhìn thấy, cụ thể, đo được (màu gọi tên chính xác, chất liệu, hình dáng, chữ in nguyên văn), không đoán,
không khen: {block_map('describe')[role_key(i)]}

Trả duy nhất một khối ```json:
{DESCRIBE_SPEC}"""


def validate_describe(d: dict) -> list[str]:
    problems = [f'{k} phải là chuỗi không rỗng' for k in ('en', 'vi', 'details')
                if not isinstance(d.get(k), str) or not d[k].strip()]
    if not problems and len(d['details'].split()) < 12:
        problems.append('details phải tả ít nhất 12 từ tiếng Anh')
    return problems


def cached_description(cache: Path, i: dict) -> dict | None:
    path = cache / f'{describe_key(i)}.json'
    return json.loads(path.read_text()) if path.is_file() else None


def describe(cache: Path, i: dict) -> asyncio.Task:
    """Task mô tả một ảnh (cùng ảnh + vai trò đang chạy thì dùng chung task). Lỗi: task báo DirectorError, lần sau chạy lại."""
    key = describe_key(i)
    task = _described.get(key)
    if task is not None:
        return task

    async def run() -> dict:
        path = cache / f'{key}.json'
        if path.is_file():
            return json.loads(path.read_text())
        started = time.time()
        name = 'ref' + ('.jpg' if i['path'].suffix.lower() == '.jpeg' else i['path'].suffix.lower())
        d = await AI.ask_json(describe_prompt(i, name), {name: i['path']}, validate_describe, attempts=2,
                              models=[DESCRIBE_MODEL], runner=functools.partial(S.ask_files, agent='describe'))
        out = {'en': d['en'].strip(), 'vi': d['vi'].strip(), 'details': ' '.join(d['details'].split()),
               'role': role_key(i), 'seconds': round(time.time() - started, 1)}
        cache.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(out, ensure_ascii=False))
        tmp.replace(path)
        return out

    task = asyncio.get_running_loop().create_task(run())
    _described[key] = task

    def done(t: asyncio.Task):
        _described.pop(key, None)
        if not t.cancelled() and t.exception() is not None:  # lỗi được báo khi viết prompt; ở nền thì chỉ ghi log
            print(f'Không mô tả được ảnh {i["url"]}: {t.exception()}', file=sys.stderr)
    task.add_done_callback(done)
    return task


async def describe_all(cache: Path, inputs: list[dict], progress: Callable[[dict], None] | None = None) -> dict[int, dict]:
    """Chờ mô tả mọi ảnh (đã cache thì lấy ngay). Hủy lượt viết prompt không hủy việc mô tả ở nền (shield)."""
    out = {i['n']: d for i in inputs if (d := cached_description(cache, i)) is not None}
    todo = [i for i in inputs if i['n'] not in out]
    total = len(inputs)
    if progress and todo:
        progress({'phase': 'view', 'done': len(out), 'total': total, 'text': f'AI đang xem ảnh ({len(out)}/{total})'})

    async def one(i: dict):
        try:
            out[i['n']] = await asyncio.shield(describe(cache, i))
        except AI.DirectorError as exc:
            raise AI.DirectorError(f"không xem được ảnh {i['n']} ({ROLE_VI[i['role']]}): {exc}") from exc
        if progress:
            progress({'phase': 'view', 'done': len(out), 'total': total, 'text': f'AI đang xem ảnh ({len(out)}/{total})'})
    await asyncio.gather(*(one(i) for i in todo))
    return out


# ─── Viết prompt (chỉ chữ, #152) ──────────────────────────────────────────────

RUBRIC = ('roles', 'composition', 'lighting', 'frame', 'consistency', 'template')
WRITER_SPEC = ('{"scene": "...", "summary_vi": "...", "rubric": {'
               + ', '.join(f'"{k}": 2' for k in RUBRIC) + '}, "fixed": "điểm đã tự sửa, rỗng nếu không"}')
SENSITIVE_WRITER_SPEC = ('{"sensitive_group": "nhóm sản phẩm theo luật Chế độ nhạy cảm: ' + ' | '.join(AI.SENSITIVE_GROUPS)
                         + '", ' + WRITER_SPEC[1:])


def check_text() -> str:
    return (SKILLS / '_check.md').read_text()


def rubric_text() -> str:
    """Rubric tự chấm prompt: khối ```rubric của _check.md (bước kiểm ảnh không đọc khối này)."""
    m = re.search(r'```rubric\n(.*?)\n```', check_text(), re.S)
    if not m:
        raise AI.DirectorError('_check.md thiếu khối rubric')
    return m.group(1).strip()


WRITER_SKIP = ('roles-vi', 'describe')


def writer_base(sensitive: bool) -> str:
    """_base.md cho bước viết prompt: bỏ các khối chỉ code dùng (câu tiếng Việt, lời dặn mô tả) cho nhanh."""
    skip = WRITER_SKIP + (() if sensitive else ('rules-sensitive',))
    return re.sub(r'```(' + '|'.join(map(re.escape, skip)) + r')\n.*?\n```\n?', '', base_text(), flags=re.S)


def writer_prompt(tpl: dict, inputs: list[dict], described: dict[int, dict], note: str, aspect: str, count: int,
                  sensitive: bool) -> str:
    listing = '\n'.join(
        f"- reference image {i['n']} · {ROLE_VI[i['role']]}"
        + (' (ảnh sản phẩm)' if i['mode'] == 'product' else ' (người khác đang mặc, chỉ lấy đồ)' if i['mode'] == 'worn' else '')
        + f": {described[i['n']]['en']} — {described[i['n']]['details']}"
        for i in inputs)
    # #161: chỉ nạp luật nhóm SP khớp ghi chú + mô tả ảnh (bộ chọn skill tầng luật); không khớp → mọi nhóm như cũ
    brief = ' '.join([note, *(f"{d.get('en', '')} {d.get('details', '')}" for d in described.values())])
    sens = f"\n\n---\n\n{AI.sensitive_handbook(brief)}" if sensitive else ''
    return f"""{writer_base(sensitive)}{sens}

# MẪU ĐÃ CHỌN: {tpl['name']} (`{tpl['id']}`)

{tpl['body']}

# RUBRIC TỰ CHẤM PROMPT

{rubric_text()}

# NHIỆM VỤ

Ảnh đầu vào (AI khác đã xem tận mắt và mô tả; bạn không có ảnh, tin đúng mô tả này, không thêm chi tiết trái với nó):
{listing}

Mô tả thêm của người dùng: «{note.strip() or '(không có)'}»
Tỉ lệ khung: {aspect} · số ảnh sẽ tạo: {count} (cùng một prompt).

Viết `scene` theo skill của mẫu ở trên, `summary_vi`{', `sensitive_group`' if sensitive else ''}. Chấm bản nháp theo rubric;
tiêu chí nào dưới 2 thì sửa `scene` rồi chấm lại, trả bản đã sửa và điểm của bản đó. Trả duy nhất một khối ```json:
{SENSITIVE_WRITER_SPEC if sensitive else WRITER_SPEC}"""


def validate_writer(d: dict, n: int, sensitive: bool, strict: bool = False, short: bool = False) -> list[str]:
    """`strict` (lượt đầu): rubric tự chấm còn tiêu chí dưới 2 thì bắt viết lại một lượt.
    `short` (mẫu lệnh sửa ngắn, #156): câu tiếng Việt 5–80 từ gọi đủ "ảnh N"; không ép rubric ánh sáng / bố cục."""
    problems = []
    scene = d.get('scene')
    if short:
        if not isinstance(scene, str) or not 5 <= len(scene.split()) <= 80:
            problems.append('scene phải là lệnh sửa ngắn 5–80 từ')
        elif missing := [k for k in range(1, n + 1) if not re.search(rf'(ảnh|image) {k}\b', scene, re.I)]:
            problems.append(f"scene chưa gọi {', '.join(f'ảnh {k}' for k in missing)}")
        strict = False
    elif not isinstance(scene, str) or len(scene.split()) < 15:
        problems.append('scene phải là đoạn prompt tiếng Anh ít nhất 15 từ')
    elif re.search(r'^\s*reference image \d+\s*=', scene, re.I | re.M):
        problems.append('scene không được viết lại dòng "Reference image N = …" (code đã viết)')
    else:
        missing = [k for k in range(1, n + 1) if not re.search(rf'reference images? (\d+(, | and | or ))*{k}\b', scene, re.I)]
        if missing:
            problems.append(f"rubric roles: scene chưa gọi {', '.join(f'reference image {k}' for k in missing)}"
                            ' (mỗi ảnh phải được gọi đúng số, nói giữ / lấy gì)')
    if not isinstance(d.get('summary_vi'), str) or not d['summary_vi'].strip():
        problems.append('summary_vi phải là một câu tiếng Việt')
    rubric = d.get('rubric')
    if not isinstance(rubric, dict) or any(rubric.get(k) not in (0, 1, 2) for k in RUBRIC):
        problems.append(f"rubric phải có đủ {', '.join(RUBRIC)}, mỗi tiêu chí 0, 1 hoặc 2")
    elif strict and (low := [k for k in RUBRIC if rubric[k] < 2]):
        problems.append(f"rubric còn dưới 2 ở {', '.join(low)}: sửa scene cho đạt rồi chấm lại")
    group = d.get('sensitive_group')
    if sensitive and group not in AI.SENSITIVE_GROUPS:
        problems.append(f"sensitive_group phải là một trong: {', '.join(AI.SENSITIVE_GROUPS)}")
    if sensitive and isinstance(scene, str) and (bad := AI.refusal_words(scene, group=group)):
        problems.append(f"scene có từ cấm: {', '.join(bad)} — {AI.refusal_hint(group)}")
    return problems


_background: set[asyncio.Task] = set()


def prewarm():
    """Mở sẵn phiên mô tả ảnh + phiên viết prompt (mở tab Tạo ảnh, POST /warm). Chạy nền."""
    async def both():
        await asyncio.gather(S.warm([DESCRIBE_MODEL], 'describe'), S.warm([WRITER_MODEL], 'writer'))
    task = asyncio.get_running_loop().create_task(both())
    _background.add(task)
    task.add_done_callback(_background.discard)


async def write_prompt(tpl: dict, inputs: list[dict], note: str, aspect: str, count: int, sensitive: bool,
                       cache: Path, progress: Callable[[dict], None] | None = None) -> dict:
    """Luôn là AI viết (#152, không prompt dựng sẵn): chờ mô tả ảnh (cache), rồi viết prompt chỉ bằng chữ qua phiên
    `writer`. Lỗi: DirectorError (UI báo + "Viết lại bằng AI"). `progress(d)` nhận {phase: view | write, text, …}."""
    started = time.time()
    described = await describe_all(cache, inputs, progress)
    viewed = round(time.time() - started, 1)
    if progress:
        progress({'phase': 'write', 'text': 'AI đang viết prompt theo skill của mẫu'})
    attempt = {'n': 0}
    short = tpl.get('short') == 'yes'

    def check(d: dict) -> list[str]:
        attempt['n'] += 1
        return validate_writer(d, len(inputs), sensitive, strict=attempt['n'] == 1, short=short)
    prompt = writer_prompt(tpl, inputs, described, note, aspect, count, sensitive)
    d = await AI.ask_json(prompt, {}, check, attempts=2, models=[WRITER_MODEL], runner=S.ask_text)
    lines, roles = role_lines(inputs, described)
    return {'template': tpl['id'], 'summary_vi': d['summary_vi'].strip(), 'roles': roles,
            # 18+ mà AI xếp nhóm "none" (ảnh không nhạy cảm): không gắn câu cố định catalog / ban ngày, khỏi lệch mẫu
            'prompt': d['scene'].strip() if short else compose(
                lines, d['scene'], aspect, sensitive and d.get('sensitive_group') != 'none'), 'aspect': aspect,
            'rubric': {k: d['rubric'][k] for k in RUBRIC}, 'attempts': attempt['n'],
            'seconds': round(time.time() - started, 1), 'view_seconds': viewed,
            'write_seconds': round(time.time() - started - viewed, 1),
            **({'sensitive_group': d['sensitive_group']} if sensitive else {})}


# ─── Tạo ảnh + tự kiểm ────────────────────────────────────────────────────────

# #207: agy 1.4.11 đưa generate_image sang subagent `image-generator` (tự viết prompt, thử 3 lần) → agent chính dò
# tìm công cụ ~55 lượt. Agent riêng `imagegen` chỉ có generate_image; ảnh nằm ở brain/<conversation>/, app tự lấy ra.
GEN_AGENT = 'imagegen'
GEN_AGENT_FILE = Path(__file__).resolve().parent / 'agy_agents' / 'imagegen.md'
GEN_PROMPT = """Generate exactly one image with the generate_image tool, then stop. Do not run commands, read files or retry.
{refs}

IMAGE PROMPT:
{prompt}"""


def find_output(work: Path, refs: dict[str, Path]) -> Path | None:
    """Ảnh mới nhất trong workspace (gồm ảnh chép từ brain/ của agy), bỏ ảnh tham chiếu."""
    named = work / 'result.png'
    if named.is_file():
        return named
    found = [p for p in work.rglob('*') if p.is_file() and p.suffix.lower() in IMAGE_EXT and p.name not in refs]
    return max(found, key=lambda p: p.stat().st_mtime) if found else None


def to_png(src: Path, dst: Path):
    if src.suffix.lower() == '.png':
        shutil.copy(src, dst)
        return
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(src), str(dst)], capture_output=True, text=True)
    if r.returncode != 0:
        raise AI.DirectorError(f'Không đổi được ảnh sang PNG: {r.stderr[-200:]}')


def image_size(path: Path) -> list[int]:
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                          '-of', 'csv=p=0', str(path)], capture_output=True, text=True).stdout.strip()
    try:
        w, h = out.split(',')[:2]
        return [int(w), int(h)]
    except ValueError:
        return [0, 0]


REFUSAL_TEXT = re.compile(
    r"\b(can ?not|can't|cannot|unable|not able|won't|refus\w*|declin\w*|safety|polic(y|ies)|guidelines?|"
    r"inappropriate|not allowed|violat\w*|sorry|blocked|prohibited|sexually|explicit)\b|không thể|từ chối|vi phạm|"
    r"chính sách|an toàn|nhạy cảm", re.I)
TIMEOUT_TEXT = re.compile(r'quá thời gian|time ?out|timed out|deadline', re.I)
# chạy thật 29/10: "Failed to generate image due to quota exhaustion: 429 RESOURCE_EXHAUSTED …" (không phải từ chối)
QUOTA_TEXT = re.compile(r'RESOURCE_EXHAUSTED|quota|\b429\b|exhausted your capacity', re.I)


class ImageError(AI.DirectorError):
    """Không có ảnh: `kind` = refusal (công cụ từ chối) | quota (hết lượt) | tool (lỗi công cụ) | timeout;
    `quote` = câu agy trả."""

    def __init__(self, kind: str, message: str, quote: str = ''):
        super().__init__(message)
        self.kind = kind
        self.quote = quote


def quote_of(text: str, limit: int = 220) -> str:
    one = ' '.join((text or '').split())
    return one if len(one) <= limit else one[:limit - 1] + '…'


def no_image_error(answer: str, failed: bool = False) -> ImageError:
    """Phân loại lần agy không trả file. `failed`: agy báo lỗi (answer = thông báo lỗi), không phải câu trả lời."""
    quote = quote_of(answer)
    if failed and TIMEOUT_TEXT.search(answer or ''):
        return ImageError('timeout', f'Công cụ ảnh quá giờ ({GEN_TIMEOUT} giây) mà chưa có ảnh.', quote)
    said = f' agy trả: «{quote}»' if quote else ' agy không trả lời gì.'
    if quote and QUOTA_TEXT.search(answer):
        return ImageError('quota', f'Công cụ ảnh hết lượt của tài khoản agy, chưa tạo được ảnh.{said}', quote)
    if quote and REFUSAL_TEXT.search(answer):
        return ImageError('refusal', f'Công cụ ảnh từ chối tạo ảnh này (bộ lọc nội dung).{said}', quote)
    return ImageError('tool', f"Công cụ ảnh {'lỗi' if failed else 'chạy xong'} nhưng không trả file ảnh.{said}", quote)


async def generate_one(prompt: str, refs: dict[str, Path], dest: Path) -> float:
    """Một lệnh agy generate_image; ảnh lấy ra khỏi workspace trước khi workspace bị xoá. Trả số giây.
    Không có ảnh thì báo ImageError đã phân loại (giữ câu trả lời chữ của agy)."""
    started = time.time()
    with tempfile.TemporaryDirectory(prefix='kolimg_') as tmp:
        work = Path(tmp)
        # generate_image chỉ nhận đường dẫn tuyệt đối (chạy thật 30/10: "ref-1.jpg must be an absolute path")
        listing = (f"Reference images (ImagePaths), in this order: {', '.join(str(work / n) for n in refs)}." if refs
                   else 'Use no reference images.')
        text = GEN_PROMPT.format(refs=listing, prompt=prompt)
        agents = work / '.agents' / 'agents'
        agents.mkdir(parents=True)
        shutil.copy(GEN_AGENT_FILE, agents / GEN_AGENT_FILE.name)
        try:
            answer = await AI.exec_agy(text, refs, IMAGE_MODEL, workspace=work, timeout=GEN_TIMEOUT,
                                       agent=GEN_AGENT, artifacts=work / 'brain')
        except AI.DirectorError as exc:
            if find_output(work, refs) is None:  # agy báo lỗi / hết giờ nhưng ảnh đã có thì vẫn dùng
                raise no_image_error(str(exc), failed=True) from exc
            answer = ''
        out = find_output(work, refs)
        if out is None:
            raise no_image_error(answer)
        to_png(out, dest)
    return round(time.time() - started, 1)


def muse_error(message: str) -> ImageError:
    quote = quote_of(message)
    kind = 'refusal' if REFUSAL_TEXT.search(message or '') else 'timeout' if TIMEOUT_TEXT.search(message or '') else 'tool'
    return ImageError(kind, f"Muse {'từ chối tạo ảnh này' if kind == 'refusal' else 'lỗi, chưa có ảnh'}. Muse trả: «{quote}»"
                      if quote else 'Muse không trả ảnh.', quote)


def json_of(r: httpx.Response) -> dict:
    """Thân JSON của Node (engine Muse, /admin/*); không phải JSON: {}."""
    return r.json() if r.headers.get('content-type', '').startswith('application/json') else {}


def error_text(d: dict):
    """Lỗi Node: {"error": "…"} hoặc {"error": {"message": "…"}}."""
    err = d.get('error')
    return err.get('message') if isinstance(err, dict) else err


async def generate_muse(prompt: str, refs: dict[str, Path], aspect: str, dest: Path) -> float:
    """Một lượt tạo ảnh qua engine Muse của app (model muse-image), ảnh tham chiếu theo thứ tự `refs`."""
    started = time.time()
    images = [{'b64': base64.b64encode(p.read_bytes()).decode(), 'name': name, 'mime': mime_of(p)}
              for name, p in refs.items()]
    body = {'model': MUSE_MODEL, 'prompt': prompt, 'aspect_ratio': aspect, 'images': images, 'response_format': 'url'}
    try:
        async with httpx.AsyncClient(base_url=MUSE_URL, transport=MUSE_TRANSPORT, timeout=MUSE_TIMEOUT) as client:
            r = await client.post('/v1/images/edits', json=body)
            data = json_of(r)
            if r.status_code != 200:
                raise muse_error(error_text(data) or f'HTTP {r.status_code}')
            url = next((x.get('url') for x in data.get('data') or [] if x.get('url')), '')
            if not url:
                raise muse_error('')
            got = await client.get(url)
            if got.status_code != 200 or not got.content:
                raise muse_error(f'không tải được ảnh {url} (HTTP {got.status_code})')
    except httpx.HTTPError as exc:
        raise muse_error(f'không gọi được engine Muse ở {MUSE_URL}: {exc}') from exc
    with tempfile.TemporaryDirectory(prefix='kolimg_muse_') as tmp:
        src = Path(tmp) / ('muse' + (Path(httpx.URL(url).path).suffix or '.png'))
        src.write_bytes(got.content)
        to_png(src, dest)
    return round(time.time() - started, 1)


ENGINE_NAMES = {'agy': 'AGY', 'muse': 'Muse', 'aidancing': 'AIDancing', 'codex': 'Codex'}  # nhãn hiện cho người dùng
ENGINES = tuple(ENGINE_NAMES)


async def draw_one(engine: str, prompt: str, refs: dict[str, Path], aspect: str, dest: Path, *, data: Path | None = None,
                   aidancing: str | None = None, people: list[Path] | None = None,
                   on_profile: Callable[[dict], None] = lambda p: None) -> dict:
    """Vẽ một ảnh bằng một trong 4 nơi tạo, ghi PNG vào `dest` (#214: tab Tạo ảnh và Khoe đồ nhanh dùng chung).
    `refs` = ref-1, ref-2… theo thứ tự; AIDancing nhận `aidancing` (EDIT_IMAGE | OUTFIT_SWAP) + ảnh `people`
    (người trước, đồ sau); Codex cần `data` (kho hồ sơ). Trả {seconds, profile?}. Không có ảnh: ImageError."""
    if engine == 'muse':
        return {'seconds': await generate_muse(prompt, refs, aspect, dest)}
    if engine == 'aidancing':
        raw = dest.with_name('aidancing.img')
        try:
            done = await AD.generate(aidancing, prompt, list(people or []), raw)
        except AD.AidancingError as exc:
            raise ImageError(exc.kind, str(exc), exc.quote) from exc
        to_png(raw, dest)
        return {'seconds': done['seconds']}
    if engine == 'codex':
        try:
            done = await CX.generate(CX.store_for(data), prompt, refs, aspect, dest, to_png, on_profile)
        except CX.CodexError as exc:
            raise ImageError('quota' if exc.kind == 'quota' else exc.kind if exc.kind in ('refusal', 'timeout')
                             else 'tool', str(exc), exc.quote) from exc
        return {'seconds': done['seconds'], 'profile': done['profile']}
    return {'seconds': await generate_one(prompt, refs, dest)}


CHECK_SPEC = """{
  "checks": [{"n": 0, "role": "chung", "ok": true, "note": "..."}, {"n": 1, "role": "char", "ok": true, "note": "..."}],
  "pass": true,
  "fix": "1-2 English sentences to add to the prompt (empty when everything passes)"
}"""


def check_prompt(tpl: dict, inputs: list[dict], files: list[str], prompt: str) -> str:
    listing = '\n'.join(
        f"- `{name}` = ảnh {i['n']}, vai trò `{i['role']}`"
        + (' (ảnh sản phẩm)' if i['mode'] == 'product' else ' (người khác đang mặc: chỉ lấy đồ)' if i['mode'] == 'worn' else '')
        for name, i in zip(files, inputs))
    image_part = re.sub(r'\n## [^\n]*prompt[^\n]*\n.*?```rubric\n.*?\n```\n?', '\n', check_text(), flags=re.S | re.I)
    return f"""{image_part.strip()}

# NHIỆM VỤ

Mẫu: {tpl['name']}. Ảnh kết quả: `result.png`. Ảnh đầu vào:
{listing}

Prompt đã dùng (chỉ để biết ý muốn, không phải bằng chứng):
«{prompt}»

Trả duy nhất một khối ```json, `checks` gồm dòng n = 0 (chung) và đủ {len(inputs)} dòng cho ảnh 1..{len(inputs)}:
{CHECK_SPEC}"""


def validate_check(d: dict, n: int) -> list[str]:
    checks = d.get('checks')
    if not isinstance(checks, list) or not all(isinstance(c, dict) for c in checks):
        return ['checks phải là danh sách']
    if sorted(c.get('n') for c in checks if isinstance(c.get('n'), int)) != list(range(0, n + 1)):
        return [f'checks phải có đúng các n từ 0 đến {n}']
    if any(not isinstance(c.get('ok'), bool) for c in checks):
        return ['mỗi check cần ok true/false']
    return []


async def self_check(result: Path, refs: dict[str, Path], tpl: dict, inputs: list[dict], prompt: str) -> dict:
    """Model xem kết quả + ảnh đầu vào. Lỗi agy khi kiểm không làm hỏng ảnh: trả pass None + lỗi."""
    files = {**refs, 'result.png': result}
    try:
        d = await AI.ask_json(check_prompt(tpl, inputs, list(refs), prompt), files,
                              lambda d: validate_check(d, len(inputs)), attempts=2, models=[CHECK_MODEL],
                              runner=functools.partial(S.ask_files, timeout=CHECK_TIMEOUT))
    except AI.DirectorError as exc:
        return {'checks': [], 'pass': None, 'fix': '', 'error': f'Không tự kiểm được: {exc}'}
    roles = {i['n']: i['role'] for i in inputs}
    checks = sorted(({'n': c['n'], 'role': 'chung' if c['n'] == 0 else roles[c['n']], 'ok': c['ok'],
                      'note': str(c.get('note') or '')} for c in d['checks']), key=lambda c: c['n'])
    return {'checks': checks, 'pass': all(c['ok'] for c in checks), 'fix': str(d.get('fix') or '').strip()}


# ─── Kho ảnh ──────────────────────────────────────────────────────────────────

class Library:
    def __init__(self, data: Path):
        self.dir = data / 'images'
        self.dir.mkdir(parents=True, exist_ok=True)
        self.index = self.dir / 'index.json'
        self.describe_dir = self.dir / 'describe'

    def load(self) -> list[dict]:
        return json.loads(self.index.read_text()) if self.index.exists() else []

    def save(self, items: list[dict]):
        tmp = self.index.with_suffix('.tmp')
        tmp.write_text(json.dumps(items, ensure_ascii=False, indent=1))
        tmp.replace(self.index)

    def add(self, src: Path, **fields) -> dict:
        iid = uuid.uuid4().hex[:10]
        dst = self.dir / f'{iid}.png'
        shutil.move(src, dst)
        entry = {'id': iid, 'file': f'/files/images/{iid}.png', 'template': fields.pop('template', None),
                 'prompt': '', 'summary_vi': '', 'inputs': [], 'checks': [], 'aspect': None,
                 'size': image_size(dst), 'created': time.time(), 'account': None, 'job': None, **fields}
        self.save([entry, *self.load()])
        return entry

    def update(self, iid: str, **fields) -> dict:
        """Sửa vài trường của một ảnh (giá trị None = bỏ trường đó)."""
        items = self.load()
        for x in items:
            if x['id'] == iid:
                x.update({k: v for k, v in fields.items() if v is not None})
                for k in [k for k, v in fields.items() if v is None]:
                    x.pop(k, None)
                self.save(items)
                return x
        raise HTTPException(404, 'Không có ảnh này trong kho')

    def get(self, iid: str) -> dict:
        entry = next((x for x in self.load() if x['id'] == iid), None)
        if entry is None:
            raise HTTPException(404, 'Không có ảnh này trong kho')
        return entry

    def path(self, entry: dict) -> Path:
        return self.dir / Path(entry['file']).name

    def delete(self, iid: str):
        entry = self.get(iid)
        self.path(entry).unlink(missing_ok=True)
        self.save([x for x in self.load() if x['id'] != iid])


# ─── Job ──────────────────────────────────────────────────────────────────────

async def run_job(job: dict, lib: Library, log: Events, tpl: dict, inputs: list[dict], body: JobIn):
    jid = job['id']
    try:
        if not job['prompt']:
            log.emit('step', {'job': jid, 'phase': 'write', 'text': 'AI đang viết prompt theo mẫu và ảnh đầu vào'})
            written = await write_prompt(tpl, inputs, body.note, job['aspect'], job['count'], body.sensitive,
                                         lib.describe_dir, lambda d: log.emit('step', {'job': jid, **d}))
            job.update(prompt=written['prompt'], summary_vi=written['summary_vi'], roles=written['roles'])
            log.emit('step', {'job': jid, 'phase': 'write', 'prompt': job['prompt'], 'summary_vi': job['summary_vi'],
                              'roles': job['roles'], 'seconds': written['seconds'], 'rubric': written['rubric'],
                              'text': f"Đã viết prompt ({written['seconds']:g} giây)"})
    except Exception as exc:  # noqa: BLE001 — báo rõ cho UI
        job.update(status='failed', error=f'agy lỗi khi viết prompt: {exc}')
        log.emit('error', {'job': jid, 'error': job['error']})
        return
    where = ENGINE_NAMES[body.engine]
    model = {'agy': IMAGE_MODEL, 'muse': MUSE_MODEL, 'aidancing': tpl.get('aidancing'), 'codex': 'codex'}[body.engine]
    used: dict[Path, str] = {}  # ảnh tạm → hồ sơ Codex đã vẽ (#205)
    people_first = sorted(inputs, key=lambda i: ROLES.index(i['role']))  # AIDancing: image1 người, image2 đồ

    async def draw(prompt: str, refs: dict[str, Path], out: Path) -> float:
        done = await draw_one(body.engine, prompt, refs, job['aspect'], out, data=lib.dir.parent,
                              aidancing=tpl.get('aidancing'), people=[i['path'] for i in people_first],
                              on_profile=lambda p: log.emit('step', {'job': jid, 'phase': 'gen', 'profile': p['label'],
                                                                     'text': f"Codex · hồ sơ {p['label']}"}))
        if 'profile' in done:
            used[out] = done['profile']
        return done['seconds']

    async def one(k: int):
        async with slots():
            log.emit('step', {'job': jid, 'i': k, 'phase': 'gen', 'text': f"Đang vẽ ảnh {k + 1}/{job['count']} ({where})"})
            with tempfile.TemporaryDirectory(prefix='kolimg_out_') as tmp:
                out = Path(tmp) / 'result.png'
                prompt, refs = job['prompt'], ref_files(inputs)
                seconds = await draw(prompt, refs, out)
                record = [{x: i[x] for x in ('n', 'role', 'mode') if i[x] is not None} | {'path': i['url']} for i in inputs]
                entry = lib.add(out, template=tpl['id'], prompt=prompt, summary_vi=job['summary_vi'],
                                inputs=record, checks=[], **{'pass': None},
                                aspect=job['aspect'], job=jid, engine=body.engine,
                                **({'account': used.pop(out)} if out in used else {}),
                                model=model, seconds=seconds, attempts=1,
                                **({'check_skipped': True} if body.skip_check else {'check_pending': True}))
            job['images'].append(entry['id'])
            # Ảnh hiện ngay khi vẽ xong; tự kiểm (nếu bật) chạy sau rồi báo sự kiện `check` (không chặn ảnh ~35 s)
            log.emit('image', {'job': jid, 'i': k, 'image': entry, 'checks': [], 'pass': None,
                               'pending': not body.skip_check})
            if body.skip_check:
                return entry
            log.emit('step', {'job': jid, 'i': k, 'phase': 'check', 'text': f'Tự kiểm ảnh {k + 1}', 'seconds': seconds})
            checked = time.time()
            check = await self_check(lib.path(entry), refs, tpl, inputs, prompt)
            entry = lib.update(entry['id'], checks=check['checks'], **{'pass': check['pass']},
                               check_seconds=round(time.time() - checked, 1), check_pending=None,
                               **({'check_error': check['error']} if check.get('error') else {}))
        log.emit('check', {'job': jid, 'i': k, 'image': entry, 'checks': check['checks'], 'pass': check['pass']})
        return entry

    try:
        results = await asyncio.gather(*(one(k) for k in range(job['count'])), return_exceptions=True)
    except asyncio.CancelledError:  # DELETE /jobs/{id}: lệnh agy đang chạy bị giết (exec_agy killpg), giữ ảnh đã xong
        job.update(status='cancelled', finished=time.time())
        log.emit('cancelled', {'job': jid, 'images': job['images']})
        return
    errors = [r for r in results if isinstance(r, BaseException)]
    for k, r in enumerate(results):
        if isinstance(r, BaseException):
            traceback.print_exception(r)
            log.emit('error', {'job': jid, 'i': k, 'error': f'Ảnh {k + 1}: {r}',
                               **({'kind': r.kind, 'quote': r.quote} if isinstance(r, ImageError) else {})})
    if len(errors) == len(results):
        job.update(status='failed', error=f'Không tạo được ảnh nào: {errors[0]}')
        log.emit('error', {'job': jid, 'error': job['error']})
        return
    job.update(status='done', finished=time.time())
    log.emit('done', {'job': jid, 'images': job['images'], 'failed': len(errors)})


# ─── Router ───────────────────────────────────────────────────────────────────

def create_router(data: Path, add_kol: Callable[[Path, str], dict]) -> APIRouter:
    """`add_kol(ảnh, tên)` chép ảnh vào thư viện KOL hiện có của server, trả KOL mới."""
    router = APIRouter(prefix='/api/images')
    lib = Library(data)
    router.include_router(CX.create_router(data))  # /api/images/codex/* (#205)
    jobs_dir = lib.dir / 'jobs'
    jobs: dict[str, dict] = {}
    logs: dict[str, Events] = {}
    tasks: dict[str, asyncio.Task] = {}

    @router.get('/templates')
    async def templates():
        return [{k: t.get(k) for k in ('id', 'name', 'group', 'aspect', 'needs', 'optional', 'max', 'desc', 'aidancing')} for t in load_templates()]

    @router.post('/warm')
    async def warm():
        """Mở tab Tạo ảnh: mở sẵn phiên agy cho bước viết prompt (chạy nền, trả ngay)."""
        prewarm()
        return {'ok': True}

    @router.post('/describe')
    async def describe_inputs(body: DescribeIn):
        """Thả ảnh vào ô (#152): AI mô tả từng ảnh ở nền theo vai trò, trả ngay trạng thái (done = đã có cache)."""
        inputs = resolve_inputs(data, body.inputs)
        out = []
        for i in inputs:
            done = cached_description(lib.describe_dir, i) is not None
            if not done:
                describe(lib.describe_dir, i)
            out.append({'n': i['n'], 'status': 'done' if done else 'pending'})
        return out

    @router.post('/prompt')
    async def prompt(body: PromptIn):
        tpl, inputs, aspect = plan(data, body)
        try:
            return await write_prompt(tpl, inputs, body.note, aspect, body.count, body.sensitive, lib.describe_dir)
        except AI.DirectorError as exc:
            raise HTTPException(502, f'agy lỗi khi viết prompt: {exc}')

    @router.post('/prompt/stream')
    async def prompt_stream(body: PromptIn):
        """Như /prompt, trả NDJSON: các dòng tiến độ {phase, text} rồi một dòng {result} hoặc {error}.
        Client ngắt kết nối (nút Dừng) thì Starlette hủy generator: lượt viết bị hủy, phiên writer đóng."""
        tpl, inputs, aspect = plan(data, body)
        queue: asyncio.Queue = asyncio.Queue()

        async def work():
            try:
                out = await write_prompt(tpl, inputs, body.note, aspect, body.count, body.sensitive, lib.describe_dir,
                                         queue.put_nowait)
                queue.put_nowait({'result': out})
            except Exception as exc:  # noqa: BLE001 — mọi lỗi đều phải tới UI, kẻo client chờ mãi
                traceback.print_exception(exc)
                queue.put_nowait({'error': f'agy lỗi khi viết prompt: {exc}'})

        async def lines():
            task = asyncio.get_running_loop().create_task(work())
            try:
                while True:
                    item = await queue.get()
                    yield json.dumps(item, ensure_ascii=False) + '\n'
                    if 'result' in item or 'error' in item:
                        return
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                    prewarm()  # lượt bị hủy đã đóng phiên writer: mở phiên mới cho lần sau
        return StreamingResponse(lines(), media_type='application/x-ndjson',
                                 headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

    @router.post('/jobs')
    async def create_job(body: JobIn):
        tpl, inputs, aspect = plan(data, body)
        jid = uuid.uuid4().hex[:10]
        job = {'id': jid, 'status': 'running', 'template': tpl['id'], 'count': body.count, 'aspect': aspect,
               'engine': body.engine,
               'prompt': (body.prompt or '').strip(), 'summary_vi': '', 'roles': [], 'images': [],
               'created': time.time(), 'error': None}
        if job['prompt']:
            job['roles'] = role_lines(inputs, {})[1]
        jobs_dir.mkdir(parents=True, exist_ok=True)
        jobs[jid] = job
        logs[jid] = Events(jobs_dir / f'{jid}.jsonl')
        task = asyncio.get_running_loop().create_task(run_job(job, lib, logs[jid], tpl, inputs, body))
        tasks[jid] = task
        task.add_done_callback(lambda _t: tasks.pop(jid, None))
        return {'job': job}

    @router.get('/jobs/{jid}')
    async def get_job(jid: str):
        if jid not in jobs:
            raise HTTPException(404, 'Không có lượt tạo ảnh này')
        return jobs[jid]

    @router.delete('/jobs/{jid}')
    async def cancel_job(jid: str):
        """Dừng: huỷ task, exec_agy giết nhóm tiến trình agy đang chạy; ảnh đã vào kho giữ nguyên."""
        job = jobs.get(jid)
        if job is None:
            raise HTTPException(404, 'Không có lượt tạo ảnh này')
        task = tasks.get(jid)
        if task is not None and not task.done():
            task.cancel()
            await asyncio.wait({task}, timeout=10)
        if job['status'] == 'running':  # huỷ lúc đang viết prompt: run_job chưa kịp ghi
            job.update(status='cancelled', finished=time.time())
            logs[jid].emit('cancelled', {'job': jid, 'images': job['images']})
        return {'ok': True, 'status': job['status']}

    @router.get('/jobs/{jid}/events')
    async def events(jid: str, last_event_id: Optional[str] = Header(None)):
        log = logs.get(jid)
        if log is None:
            path = jobs_dir / f'{jid}.jsonl'
            if not re.fullmatch(r'[0-9a-f]{10}', jid) or not path.is_file():
                raise HTTPException(404, 'Không có lượt tạo ảnh này')
            log = logs[jid] = Events(path)
        after = int(last_event_id) if last_event_id and last_event_id.isdigit() else 0
        return StreamingResponse(log.stream(after), media_type='text/event-stream',
                                 headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

    @router.get('')
    async def list_images(template: str = '', q: str = ''):
        items = lib.load()
        if template:
            items = [x for x in items if x.get('template') == template]
        if q.strip():
            needle = q.strip().lower()
            items = [x for x in items if needle in f"{x.get('summary_vi', '')} {x.get('prompt', '')}".lower()]
        return items

    @router.delete('/{iid}')
    async def delete_image(iid: str):
        lib.delete(iid)
        return {'ok': True}

    @router.post('/{iid}/to-kol')
    async def to_kol(iid: str, body: ToKolIn | None = None):
        entry = lib.get(iid)
        name = (body.name if body else '').strip() or (entry.get('summary_vi') or 'Ảnh từ kho')[:40]
        return await asyncio.to_thread(add_kol, lib.path(entry), name)

    @router.post('/import')
    async def import_images(file: list[UploadFile] = File(...)):
        added = []
        for f in file:
            suffix = Path(f.filename or 'x.jpg').suffix.lower()
            if suffix not in IMAGE_EXT:
                raise HTTPException(422, f'«{f.filename}» không phải ảnh (png, jpg, webp)')
            with tempfile.TemporaryDirectory(prefix='kolimg_in_') as tmp:
                raw = Path(tmp) / f'in{suffix}'
                raw.write_bytes(await f.read())
                png = Path(tmp) / 'in.png'
                try:
                    await asyncio.to_thread(to_png, raw, png)
                except AI.DirectorError:
                    raise HTTPException(422, f'Không đọc được ảnh «{f.filename}»')
                added.append(lib.add(png, template='import', summary_vi=Path(f.filename or 'Ảnh nhập').stem))
        return added

    return router
