"""Tạo ảnh bằng công cụ `generate_image` của agy (#123): viết prompt theo skill, tạo song song, tự kiểm, kho ảnh.

- Skill / mẫu: `skills/image/` (đọc lại mỗi lần gọi, sửa file là có hiệu lực ngay).
- Dòng `Reference image N = …` do code viết từ khối `roles` của `_base.md`; AI chỉ viết phần cảnh + tóm tắt.
- Mỗi ảnh một lệnh agy trong workspace tạm có `ref-1.jpg`…; tối đa PARALLEL lệnh cùng lúc (không giữ `director._lock`).
- Sau mỗi ảnh, model xem ảnh kết quả + ảnh đầu vào, trả `checks`; trượt thì tạo lại đúng 1 lần với ghi chú sửa.
- Kho: `<data>/images/<id>.png` + `index.json`.
"""
import asyncio
import functools
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import traceback
import uuid
from pathlib import Path
from typing import Callable, Literal, Optional

from fastapi import APIRouter, File, Header, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import director as AI
from post_edit import Events

SKILLS = AI.SKILLS_DIR / 'image'
ROLES = ('char', 'outfit', 'prod', 'acc', 'bg')
ALIASES = {'character': 'char', 'product': 'prod', 'accessory': 'acc', 'background': 'bg', 'style': 'bg'}
MAX_DEFAULT = {'char': 1, 'outfit': 3, 'prod': 2, 'acc': 4, 'bg': 2}  # số ảnh tối đa khi front matter không ghi
ROLE_VI = {'char': 'Nhân vật', 'outfit': 'Trang phục', 'prod': 'Sản phẩm', 'acc': 'Phụ kiện', 'bg': 'Bối cảnh'}
DEFAULT_ITEM = {'char': 'as shown', 'outfit': 'garment', 'prod': 'product', 'acc': 'accessory', 'bg': 'reference scene'}
ASPECTS = ('16:9', '9:16', '1:1', '4:5', '3:4', '2:3', '3:2')
IMAGE_EXT = ('.png', '.jpg', '.jpeg', '.webp')
PARALLEL = int(os.environ.get('FLOWFIT_IMAGE_PARALLEL', '3'))
WRITER_MODEL = os.environ.get('FLOWFIT_IMAGE_WRITER_MODEL', AI.AGY_MODELS[-1])  # model nhẹ
IMAGE_MODEL = os.environ.get('FLOWFIT_IMAGE_MODEL', AI.AGY_MODELS[0])
# chạy thật 29/10: flash-medium kiểm 1 ảnh 64 s; flash-high 360–616 s và có lần không trả JSON
CHECK_MODEL = os.environ.get('FLOWFIT_IMAGE_CHECK_MODEL', AI.AGY_MODELS[-1])
CHECK_TIMEOUT = int(os.environ.get('FLOWFIT_IMAGE_CHECK_TIMEOUT', '240'))
GEN_TIMEOUT = int(os.environ.get('FLOWFIT_IMAGE_TIMEOUT', '480'))  # chạy thật 29/10: 1 ảnh 88–235 s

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


class JobIn(PromptIn):
    prompt: Optional[str] = Field(None, max_length=8000)


class ToKolIn(BaseModel):
    name: str = Field('', max_length=80)


def resolve_inputs(data: Path, inputs: list[ImageInput]) -> list[dict]:
    if not inputs:
        raise HTTPException(422, 'Chưa có ảnh đầu vào')
    out = []
    for n, inp in enumerate(inputs, 1):
        role = ALIASES.get(inp.role, inp.role)
        if role not in ROLES:
            raise HTTPException(422, f'Ảnh {n}: vai trò «{inp.role}» không hợp lệ')
        value = inp.path
        if not value.startswith('/files/') or '?' in value or '#' in value or '\\' in value:
            raise HTTPException(400, f'Ảnh {n}: phải là ảnh trong Studio (/files/…)')
        path = (data / value.removeprefix('/files/')).resolve()
        if not path.is_relative_to(data.resolve()) or not path.is_file() or path.suffix.lower() not in IMAGE_EXT:
            raise HTTPException(400, f'Ảnh {n}: không tìm thấy ảnh hợp lệ')
        mode = (inp.mode or 'product') if role == 'outfit' else None
        out.append({'n': n, 'role': role, 'mode': mode, 'path': path, 'url': value})
    return out


def ref_files(inputs: list[dict]) -> dict[str, Path]:
    return {f"ref-{i['n']}{'.jpg' if i['path'].suffix.lower() == '.jpeg' else i['path'].suffix.lower()}": i['path']
            for i in inputs}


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


WRITER_SPEC = """{"items": [{"n": 1, "en": "...", "vi": "..."}], "scene": "...", "summary_vi": "..."}"""
SENSITIVE_WRITER_SPEC = ('{"sensitive_group": "nhóm sản phẩm theo luật Chế độ nhạy cảm: ' + ' | '.join(AI.SENSITIVE_GROUPS)
                         + '", "items": [{"n": 1, "en": "...", "vi": "..."}], "scene": "...", "summary_vi": "..."}')


def writer_prompt(tpl: dict, inputs: list[dict], files: list[str], note: str, aspect: str, count: int,
                  sensitive: bool) -> str:
    listing = '\n'.join(
        f"- `{name}` = reference image {i['n']}: {ROLE_VI[i['role']]}"
        + (' (ảnh sản phẩm)' if i['mode'] == 'product' else ' (người khác đang mặc, chỉ lấy đồ)' if i['mode'] == 'worn' else '')
        for name, i in zip(files, inputs))
    sens = f"\n\n---\n\n{AI.sensitive_handbook()}" if sensitive else ''
    return f"""{base_text()}{sens}

# MẪU ĐÃ CHỌN: {tpl['name']} (`{tpl['id']}`)

{tpl['body']}

# NHIỆM VỤ

Mở và xem kỹ từng ảnh đầu vào:
{listing}

Mô tả thêm của người dùng: «{note.strip() or '(không có)'}»
Tỉ lệ khung: {aspect} · số ảnh sẽ tạo: {count} (cùng một prompt).

Viết `items` (đủ {len(inputs)} ảnh), `scene` theo prompt mẫu ở trên, `summary_vi`{', `sensitive_group`' if sensitive else ''}. Trả duy nhất một khối ```json:
{SENSITIVE_WRITER_SPEC if sensitive else WRITER_SPEC}"""


def validate_writer(d: dict, n: int, sensitive: bool) -> list[str]:
    problems = []
    items = d.get('items')
    if not isinstance(items, list) or sorted(x.get('n') for x in items if isinstance(x, dict)) != list(range(1, n + 1)):
        problems.append(f'items phải có đúng {n} phần tử, n từ 1 đến {n}')
    elif any(not isinstance(x.get('en'), str) or not x['en'].strip() for x in items):
        problems.append('mỗi item cần en (tiếng Anh, không rỗng)')
    scene = d.get('scene')
    if not isinstance(scene, str) or len(scene.split()) < 15:
        problems.append('scene phải là đoạn prompt tiếng Anh ít nhất 15 từ')
    elif re.search(r'^\s*reference image \d+\s*=', scene, re.I | re.M):
        problems.append('scene không được viết lại dòng "Reference image N = …" (code đã viết)')
    if not isinstance(d.get('summary_vi'), str) or not d['summary_vi'].strip():
        problems.append('summary_vi phải là một câu tiếng Việt')
    group = d.get('sensitive_group')
    if sensitive and group not in AI.SENSITIVE_GROUPS:
        problems.append(f"sensitive_group phải là một trong: {', '.join(AI.SENSITIVE_GROUPS)}")
    if sensitive and isinstance(scene, str) and (bad := AI.refusal_words(scene, group=group)):
        problems.append(f"scene có từ cấm: {', '.join(bad)} — {AI.refusal_hint(group)}")
    return problems


async def write_prompt(tpl: dict, inputs: list[dict], note: str, aspect: str, count: int, sensitive: bool) -> dict:
    refs = ref_files(inputs)
    prompt = writer_prompt(tpl, inputs, list(refs), note, aspect, count, sensitive)
    async with slots():
        d = await AI.ask_json(prompt, refs, lambda d: validate_writer(d, len(inputs), sensitive), attempts=2,
                              models=[WRITER_MODEL], runner=AI.exec_agy)
    items = {x['n']: x for x in d['items']}
    lines, roles = role_lines(inputs, items)
    return {'template': tpl['id'], 'summary_vi': d['summary_vi'].strip(), 'roles': roles,
            'prompt': compose(lines, d['scene'], aspect, sensitive), 'aspect': aspect,
            **({'sensitive_group': d['sensitive_group']} if sensitive else {})}


# ─── Tạo ảnh + tự kiểm ────────────────────────────────────────────────────────

GEN_PROMPT = """Use the generate_image tool exactly once to create the image described below.
Give the tool these reference images, in this order: {refs}.
Save the generated image as `result.png` in the current folder. Do not create or change any other file.
Reply only with the word done.

IMAGE PROMPT:
{prompt}"""


def find_output(work: Path, refs: dict[str, Path]) -> Path | None:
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


async def generate_one(prompt: str, refs: dict[str, Path], dest: Path) -> float:
    """Một lệnh agy generate_image; ảnh lấy ra khỏi workspace trước khi workspace bị xoá. Trả số giây."""
    started = time.time()
    with tempfile.TemporaryDirectory(prefix='kolimg_') as tmp:
        work = Path(tmp)
        text = GEN_PROMPT.format(refs=', '.join(refs), prompt=prompt)
        await AI.exec_agy(text, refs, IMAGE_MODEL, workspace=work, timeout=GEN_TIMEOUT)
        out = find_output(work, refs)
        if out is None:
            raise AI.DirectorError('agy chạy xong nhưng không có ảnh (công cụ generate_image không trả file)')
        to_png(out, dest)
    return round(time.time() - started, 1)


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
    return f"""{(SKILLS / '_check.md').read_text()}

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
                              runner=functools.partial(AI.exec_agy, timeout=CHECK_TIMEOUT))
    except AI.DirectorError as exc:
        return {'checks': [], 'pass': None, 'fix': '', 'error': f'Không tự kiểm được: {exc}'}
    roles = {i['n']: i['role'] for i in inputs}
    checks = sorted(({'n': c['n'], 'role': 'chung' if c['n'] == 0 else roles[c['n']], 'ok': c['ok'],
                      'note': str(c.get('note') or '')} for c in d['checks']), key=lambda c: c['n'])
    return {'checks': checks, 'pass': all(c['ok'] for c in checks), 'fix': str(d.get('fix') or '').strip()}


def fix_prompt(prompt: str, check: dict) -> str:
    notes = '; '.join(c['note'] for c in check['checks'] if not c['ok'] and c['note'])
    return f"{prompt}\n\nFix from the previous attempt: {check['fix'] or 'match every reference image exactly'}" + (
        f' (reviewer notes: {notes})' if notes else '')


# ─── Kho ảnh ──────────────────────────────────────────────────────────────────

class Library:
    def __init__(self, data: Path):
        self.dir = data / 'images'
        self.dir.mkdir(parents=True, exist_ok=True)
        self.index = self.dir / 'index.json'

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
            log.emit('step', {'job': jid, 'text': 'AI đang viết prompt theo mẫu và ảnh đầu vào'})
            written = await write_prompt(tpl, inputs, body.note, job['aspect'], job['count'], body.sensitive)
            job.update(prompt=written['prompt'], summary_vi=written['summary_vi'], roles=written['roles'])
            log.emit('step', {'job': jid, 'text': 'Đã viết prompt', 'prompt': job['prompt'],
                              'summary_vi': job['summary_vi'], 'roles': job['roles']})
    except Exception as exc:  # noqa: BLE001 — báo rõ cho UI
        job.update(status='failed', error=f'agy lỗi khi viết prompt: {exc}')
        log.emit('error', {'job': jid, 'error': job['error']})
        return
    refs = ref_files(inputs)
    record_inputs = [{k: i[k] for k in ('n', 'role', 'mode') if i[k] is not None} | {'path': i['url']} for i in inputs]

    async def one(k: int):
        async with slots():
            log.emit('step', {'job': jid, 'i': k, 'text': f"Đang tạo ảnh {k + 1}/{job['count']}"})
            with tempfile.TemporaryDirectory(prefix='kolimg_out_') as tmp:
                out = Path(tmp) / 'result.png'
                prompt = job['prompt']
                seconds = await generate_one(prompt, refs, out)
                log.emit('step', {'job': jid, 'i': k, 'text': f'Tự kiểm ảnh {k + 1}', 'seconds': seconds})
                checked = time.time()
                check = await self_check(out, refs, tpl, inputs, prompt)
                attempts = [{'seconds': seconds, 'check_seconds': round(time.time() - checked, 1), 'pass': check['pass'],
                             'checks': check['checks']}]
                if check['pass'] is False:
                    log.emit('step', {'job': jid, 'i': k, 'text': f'Ảnh {k + 1} chưa đạt, tạo lại một lần',
                                      'checks': check['checks']})
                    prompt = fix_prompt(prompt, check)
                    seconds = await generate_one(prompt, refs, out)
                    checked = time.time()
                    check = await self_check(out, refs, tpl, inputs, prompt)
                    attempts.append({'seconds': seconds, 'check_seconds': round(time.time() - checked, 1),
                                     'pass': check['pass'], 'checks': check['checks']})
                entry = lib.add(out, template=tpl['id'], prompt=prompt, summary_vi=job['summary_vi'],
                                inputs=record_inputs, checks=check['checks'], **{'pass': check['pass']},
                                aspect=job['aspect'], job=jid, model=IMAGE_MODEL,
                                seconds=round(sum(a['seconds'] for a in attempts), 1), attempts=len(attempts),
                                check_seconds=round(sum(a['check_seconds'] for a in attempts), 1),
                                **({'check_error': check['error']} if check.get('error') else {}))
        job['images'].append(entry['id'])
        log.emit('image', {'job': jid, 'i': k, 'image': entry, 'checks': check['checks'], 'pass': check['pass'],
                           'retried': len(attempts) > 1})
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
            log.emit('error', {'job': jid, 'i': k, 'error': f'Ảnh {k + 1}: {r}'})
    if len(errors) == len(results):
        job.update(status='failed', error=f'agy không tạo được ảnh nào: {errors[0]}')
        log.emit('error', {'job': jid, 'error': job['error']})
        return
    job.update(status='done', finished=time.time())
    log.emit('done', {'job': jid, 'images': job['images'], 'failed': len(errors)})


# ─── Router ───────────────────────────────────────────────────────────────────

def create_router(data: Path, add_kol: Callable[[Path, str], dict]) -> APIRouter:
    """`add_kol(ảnh, tên)` chép ảnh vào thư viện KOL hiện có của server, trả KOL mới."""
    router = APIRouter(prefix='/api/images')
    lib = Library(data)
    jobs_dir = lib.dir / 'jobs'
    jobs: dict[str, dict] = {}
    logs: dict[str, Events] = {}
    tasks: dict[str, asyncio.Task] = {}

    @router.get('/templates')
    async def templates():
        return [{k: t.get(k) for k in ('id', 'name', 'group', 'aspect', 'needs', 'optional', 'max', 'desc')} for t in load_templates()]

    @router.post('/prompt')
    async def prompt(body: PromptIn):
        tpl, inputs, aspect = plan(data, body)
        try:
            return await write_prompt(tpl, inputs, body.note, aspect, body.count, body.sensitive)
        except AI.DirectorError as exc:
            raise HTTPException(502, f'agy lỗi khi viết prompt: {exc}')

    @router.post('/jobs')
    async def create_job(body: JobIn):
        tpl, inputs, aspect = plan(data, body)
        jid = uuid.uuid4().hex[:10]
        job = {'id': jid, 'status': 'running', 'template': tpl['id'], 'count': body.count, 'aspect': aspect,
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
