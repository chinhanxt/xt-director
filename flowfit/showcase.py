"""Khoe đồ nhanh (#214, docs/PLAN-khoe-do-nhanh.md): 1 bộ đồ → ảnh gốc → N prompt chuyển động → N clip Muse → tự ghép.

- Job: `<data>/showcase/<id>/job.json` (ghi atomic) + `events.jsonl` (SSE, như bản dựng Hậu kỳ). Router /api/showcase.
- Ảnh gốc: bảng quyết định (mục 2 bước 3) + kiểm "khớp mẫu" bằng agy (DESCRIBE_MODEL, 30 s, lỗi = không khớp);
  prompt do agy viết từ `skills/showcase/master.md` (sửa được); vẽ bằng `image_gen.draw_one` (agy / muse / aidancing /
  codex), 9:16, ảnh vào Kho ảnh.
- Chuyển động: một lượt agy trả {"clips": [{k, title, prompt}]} theo `_motion.md` + `motion-<mẫu>.md`; sai thì viết
  lại 1 lần, vẫn sai thì viết từng clip song song; "Viết lại" một clip k.
- Clip: mỗi clip một lệnh Node POST /admin/generate (async) rồi hỏi GET /admin/generate/job/<id>; mỗi tài khoản Muse live
  (/admin/accounts) chạy tối đa PER_ACCOUNT clip, accountId xoay vòng (ít việc nhất), chung cho mọi job. Không tự thử lại.
  Muse từ chối / giới hạn lượt: lỗi riêng (error_kind refused / limit) kèm cách xử lý.
- Ghép: đủ clip thì tạo bản dựng Hậu kỳ (post_edit.create_edit / apply_ops), clip.speed SPEED mọi clip (#221: nhịp
  TikTok), join.set mọi chỗ nối (Ngẫu nhiên: mỗi chỗ một kiểu, không trùng chỗ liền trước), không nhạc / SFX,
  clip không tiếng, render bản cuối (biên nhận Xuất tự ghi), chép MP4 vào Thư viện qua POST /admin/media/upload.
  Thử lại clip sau khi đã ghép: bản dựng mới + file mới, bản cũ giữ trong `assemble.history`.
- Khởi động lại: `resume()` (lifespan) theo dõi lại clip đang chạy; mất job ở Node thì tìm theo rowId trong /admin/tasks.
"""
import asyncio
import base64
import collections
import functools
import hashlib
import json
import math
import random
import re
import shutil
import subprocess
import tempfile
import time
import traceback
import uuid
from pathlib import Path
from typing import Literal, Optional
from urllib.parse import quote

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

import agy_session as S
import director as AI
import image_gen as IG
from flow_import import has_audio
from post_edit import write_json

SKILLS = AI.SKILLS_DIR / 'showcase'
TEMPLATES = {'cam-may': 'Cầm máy che mặt', 'tao-dang': 'Tạo dáng từng góc'}
PROPS = {'phone': 'Điện thoại', 'camera': 'Máy ảnh'}
PROP_EN = {'phone': 'smartphone', 'camera': 'camera'}
# đúng JoinType của Hậu kỳ, 0,3 s. #229: mặc định "Ngẫu nhiên (nhanh)" = mỗi chỗ nối một kiểu ffmpeg trong RANDOM_POOL
# (ghép ~1 phút); "Ngẫu nhiên (nâng cao)" = RANDOM_HF_POOL, có kiểu HyperFrames (đẹp hơn, ghép ~10 phút)
JOINS = [{'id': 'random', 'name': 'Ngẫu nhiên (nhanh)', 'dur': 0.3},
         {'id': 'random-hf', 'name': 'Ngẫu nhiên (nâng cao)', 'dur': 0.3,
          'hint': 'Đẹp hơn nhưng ghép lâu hơn, ~10 phút (cần HyperFrames)'},
         {'id': 'fade', 'name': 'Hòa tan', 'dur': 0.3}, {'id': 'dissolve', 'name': 'Tan điểm', 'dur': 0.3},
         {'id': 'fadeblack', 'name': 'Mờ qua đen', 'dur': 0.3}, {'id': 'slideleft', 'name': 'Trượt ngang', 'dur': 0.3},
         {'id': 'smoothleft', 'name': 'Lướt mượt', 'dur': 0.3}, {'id': 'circleopen', 'name': 'Mở vòng', 'dur': 0.3},
         {'id': 'fade-through', 'name': 'Tối dần', 'dur': 0.3}, {'id': 'blur', 'name': 'Nhòe', 'dur': 0.3},
         {'id': 'flash', 'name': 'Lóe sáng', 'dur': 0.3}, {'id': 'light-leak', 'name': 'Vệt sáng', 'dur': 0.3},
         {'id': 'cut', 'name': 'Cắt thẳng', 'dur': None}]
JOIN_DUR = 0.3
# kiểu cho Ngẫu nhiên; mỗi kiểu đã render bản cuối thật qua test ghép thật (nhanh: chỉ ffmpeg xfade)
RANDOM_POOL = ('fade', 'dissolve', 'fadeblack', 'slideleft', 'smoothleft', 'circleopen')
RANDOM_HF_POOL = ('fade', 'blur', 'fade-through', 'flash', 'light-leak')
POOLS = {'random': RANDOM_POOL, 'random-hf': RANDOM_HF_POOL}
# #227: Muse mở mọi clip bằng ~1 s đứng yên đúng tư thế ảnh gốc → bỏ đầu mỗi clip bằng clip.trim của Hậu kỳ (không
# mã hoá lại), chỗ nối hòa tan che vết cắt. Clip 1 chỉ bỏ 0,8 s để còn thấy bước / động tác đầu; clip nào cũng giữ lại
# ít nhất TRIM_KEEP giây (clip quá ngắn thì bỏ ít hơn hoặc không bỏ).
TRIM_HEAD = 1.0
TRIM_HEAD_FIRST = 0.8
TRIM_KEEP = 2.5
SPEED = 1.15  # #221: tăng tốc nhẹ mọi clip khi ghép (clip.speed của Hậu kỳ), nhịp giống TikTok
ENGINES = IG.ENGINE_NAMES
# #221: video review 15–20 s, mỗi clip 5–6 s (Muse tối thiểu 5 s)
LIMITS = {'total': {'min': 10, 'max': 40, 'default': 18}, 'clip_sec': {'min': 5, 'max': 10, 'default': 6},
          'clips': {'min': 2, 'max': 8}}
ASPECT = '9:16'
CHECK_TIMEOUT = 30  # kiểm khớp mẫu: quá giờ = không khớp, tạo ảnh (an toàn hơn bỏ qua)
WRITE_TIMEOUT = 90
MOTION_MIN, MOTION_MAX = 300, 1500
NOTE_MAX = 500
# #227: nhịp nào cũng phải có chuyển động; câu "đứng yên" trong một nhịp dài quá STILL_MAX giây thì viết lại
STILL = re.compile(r'\b(?:stand|stands|standing|hold|holds|holding|stay|stays|staying|remain|remains|remaining)\s+'
                   r'(?:completely\s+|perfectly\s+|totally\s+)?still\b|\bmotionless\b|\bfreez(?:e|es|ing)\b|'
                   r'\bhold(?:s|ing)?\s+(?:the|this|that|her)\s+pose\b|\bfor a beat\b', re.I)
STILL_MAX = 1
POLL = 3.0  # giây giữa hai lần hỏi Node
TICK_WRITE = 3.0  # tiến độ: job.json ghi tối đa mỗi chừng này giây / job (đổi trạng thái ghi ngay)
DELETE_PARALLEL = 4  # Dọn clip: số lệnh xoá Thư viện gửi Node cùng lúc
NODE_FAILS = 20  # Node không trả lời chừng này lần liền thì báo lỗi clip
CLIP_TIMEOUT = 45 * 60
FIRST_FRAME = ('Use the attached image as the exact first frame: same person, same outfit, same background, '
               'same framing. Static camera.')
CAMERA = 'Camera Behavior: static, locked-off, eye-level, no zoom, no pan.'
SILENT = 'Audio: silent video, no music, no dialogue, no voice.'
FACE_RULE = '{Prop} stays locked in front of the face, face 100% hidden at all times.'
LOST = 'Mất theo dõi clip này ở Muse, bấm Thử lại'
FETCH_FAILED = 'Muse tạo xong nhưng tải về lỗi, bấm Thử lại'
BAD_FILE = 'File video Muse tải về bị lỗi, bấm Thử lại'
# chạy thật 31/10: gửi dồn nhiều clip một lúc thì Muse trả file hỏng / trùng nhau → mỗi lần gửi cách nhau chừng này giây;
# #221: 60 s quá chậm, nay 20 s + mỗi tài khoản PER_ACCOUNT clip cùng lúc (file vẫn kiểm ffprobe / giải mã / md5)
SUBMIT_GAP = 20.0
PER_ACCOUNT = 2
REFUSED_HINT = 'Chỉnh ảnh gốc (vd đổi trang phục kín hơn) rồi bấm Thử lại'
LIMIT_HINT = 'Muse đang giới hạn lượt, thử lại sau ít phút'
ID = re.compile(r'^[0-9a-f]{10}$')
CLEANED = 'Đã dọn clip của job này (chỉ giữ video), tạo job mới để làm lại'


def clip_count(total: int, clip_sec: int) -> int:
    return max(LIMITS['clips']['min'], min(LIMITS['clips']['max'], math.ceil(total / clip_sec)))


def backgrounds() -> list[dict]:
    return json.loads((SKILLS / 'backgrounds.json').read_text())


def skill_body(name: str) -> str:
    text = (SKILLS / name).read_text()
    m = re.match(r'^---\n.*?\n---\n(.*)$', text, re.S)
    return (m.group(1) if m else text).strip()


def block(name: str) -> str:
    m = re.search(rf'```{re.escape(name)}\n(.*?)\n```', (SKILLS / 'master.md').read_text(), re.S)
    if not m:
        raise AI.DirectorError(f'master.md thiếu khối {name}')
    return m.group(1).strip()


# ─── Đầu vào ──────────────────────────────────────────────────────────────────

class InputsIn(BaseModel):
    dressed: Optional[str] = None  # 1 ảnh đã mặc đồ
    person: Optional[str] = None  # hoặc Ghép trang phục: nhân vật + 1–3 ảnh trang phục
    outfits: list[str] = Field(default_factory=list, max_length=3)

    @field_validator('outfits')
    @classmethod
    def _drop_empty(cls, v):
        return [x for x in v if x]


class BackgroundIn(BaseModel):
    id: str = 'keep'
    ref: Optional[str] = None


TemplateId = Literal['cam-may', 'tao-dang']
PropId = Literal['phone', 'camera']
JoinId = Literal[tuple(j['id'] for j in JOINS)]
EngineId = Literal[IG.ENGINES]
Total = Field(None, ge=LIMITS['total']['min'], le=LIMITS['total']['max'])
ClipSec = Field(None, ge=LIMITS['clip_sec']['min'], le=LIMITS['clip_sec']['max'])


class JobIn(BaseModel):
    template: TemplateId = 'cam-may'
    prop: Optional[PropId] = None  # mẫu tạo dáng: UI gửi null
    inputs: InputsIn
    background: BackgroundIn = BackgroundIn()
    total: int = Field(LIMITS['total']['default'], ge=LIMITS['total']['min'], le=LIMITS['total']['max'])
    clip_sec: int = Field(LIMITS['clip_sec']['default'], ge=LIMITS['clip_sec']['min'], le=LIMITS['clip_sec']['max'])
    join: JoinId = 'random'
    engine: EngineId = 'agy'
    note: str = Field('', max_length=NOTE_MAX)  # #227: Ghi chú ghép, AI viết prompt ảnh gốc làm theo


class OptionsIn(BaseModel):
    """Giao diện gửi kèm tùy chọn hiện tại khi bấm Kiểm / AI viết prompt / Phân tích (§5.1 không có route sửa tùy
    chọn): trường nào có thì cập nhật job trước khi chạy."""
    inputs: Optional[InputsIn] = None
    template: Optional[TemplateId] = None
    prop: Optional[PropId] = None
    background: Optional[BackgroundIn] = None
    total: Optional[int] = Total
    clip_sec: Optional[int] = ClipSec
    join: Optional[JoinId] = None
    engine: Optional[EngineId] = None
    note: Optional[str] = Field(None, max_length=NOTE_MAX)


class MasterIn(BaseModel):
    engine: Optional[EngineId] = None
    prompt: Optional[str] = Field(None, max_length=8000)


class MasterPathIn(BaseModel):
    path: str


class PromptIn(BaseModel):
    prompt: Optional[str] = Field(None, max_length=8000)


class MotionIn(OptionsIn):
    k: Optional[int] = None


class ClipEditIn(BaseModel):
    prompt: str = Field(max_length=4000)


class ClipsIn(BaseModel):
    k: Optional[int] = None


def check_inputs(data: Path, ins: 'InputsIn', bg: 'BackgroundIn'):
    if ins.dressed:
        if ins.person or ins.outfits:
            raise HTTPException(422, 'Chọn một ảnh đã mặc đồ, hoặc bật Ghép trang phục (nhân vật + trang phục)')
        local_image(data, ins.dressed, 'Ảnh đã mặc đồ')
    else:
        if not ins.person or not ins.outfits:
            raise HTTPException(422, 'Chưa có ảnh: thêm ảnh đã mặc đồ, hoặc ảnh nhân vật + ảnh trang phục')
        local_image(data, ins.person, 'Ảnh nhân vật')
        for n, u in enumerate(ins.outfits, 1):
            local_image(data, u, f'Ảnh trang phục {n}')
    if bg.id not in {b['id'] for b in backgrounds()}:
        raise HTTPException(422, f'Không có bối cảnh «{bg.id}»')
    if bg.id == 'ref':
        if not bg.ref:
            raise HTTPException(422, 'Chưa chọn ảnh nền tham chiếu')
        local_image(data, bg.ref, 'Ảnh nền tham chiếu')


def new_clip(jid: str, k: int) -> dict:
    return {'k': k, 'title': '', 'prompt': '', 'status': 'idle', 'muse_job': None, 'row': f'showcase-{jid}-{k}',
            'file': None, 'url': None, 'error': None, 'tries': 0, 'account': None, 'progress': 0, 'progress_text': '',
            'started': None, 'finished': None, 'dur': None, 'width': None, 'height': None, 'md5': None,
            'has_audio': None, 'error_kind': None, 'error_detail': None}


def job_status(job: dict) -> str:
    """Trạng thái gộp cho lịch sử: done | error | running | draft."""
    a, clips = job['assemble']['status'], job['clips']
    if a in ('editing', 'waiting', 'rendering') or any(c['status'] in ('queued', 'running') for c in clips):
        return 'running'
    if a == 'done':
        return 'done'
    if a == 'error' or any(c['status'] == 'error' for c in clips):
        return 'error'
    return 'draft'


local_image = IG.local_file  # ảnh trong Studio (/files/…) → đường dẫn; sai thì 400 tiếng Việt


def two_images(job: dict) -> bool:
    return not job['inputs'].get('dressed')


def decide(job: dict) -> dict:
    """Bảng quyết định ảnh gốc (plan mục 2 bước 3). Trả {need: True/False/None (chưa kiểm), variant, reason}."""
    keep = job['background']['id'] == 'keep'
    if two_images(job):
        return {'need': True, 'variant': 'swap' if keep else 'swap-scene',
                'reason': 'Có ảnh nhân vật + trang phục, cần tạo ảnh gốc (ghép đồ' + ('' if keep else ' + đổi bối cảnh') + ')'}
    if not keep:
        return {'need': True, 'variant': 'scene', 'reason': 'Đã chọn bối cảnh khác, cần tạo ảnh gốc (đổi bối cảnh)'}
    check = job.get('check') or {}
    if check.get('ok') is True:
        return {'need': False, 'variant': None, 'reason': 'Ảnh đã khớp mẫu, dùng luôn làm ảnh gốc'}
    if check.get('ok') is False:
        return {'need': True, 'variant': 'fix', 'reason': check.get('reason') or 'Ảnh chưa khớp mẫu, cần tạo ảnh gốc'}
    return {'need': None, 'variant': 'fix', 'reason': 'Chưa kiểm ảnh có khớp mẫu không'}


# ─── Kiểm khớp mẫu ────────────────────────────────────────────────────────────

CHECK_SPEC = ('{"prop": "phone|camera|none", "face_covered": true, "full_body": true, "standing": true, '
              '"facing": "front|side|back", "background": "mô tả ngắn"}')


def check_prompt() -> str:
    return f"""# KIỂM ẢNH KHOE ĐỒ

Xem ảnh `input` (ảnh người mẫu mặc đồ). Trả lời đúng những gì nhìn thấy, không đoán:
- prop: người mẫu đang cầm gì trước mặt: "phone" (điện thoại), "camera" (máy ảnh), "none" (không cầm / cầm thứ khác).
- face_covered: true nếu đạo cụ che kín mặt (không thấy mắt, mũi, miệng).
- full_body: true nếu thấy toàn thân hoặc ít nhất từ đầu gối trở lên.
- standing: true nếu đang đứng thẳng (không ngồi, không nằm, không đang bước dài).
- facing: thân người hướng về máy: "front" (chính diện), "side" (nghiêng), "back" (sau lưng).
- background: mô tả ngắn bối cảnh (tiếng Việt).

Trả duy nhất một khối ```json:
{CHECK_SPEC}"""


def validate_check(d: dict) -> list[str]:
    problems = []
    if d.get('prop') not in ('phone', 'camera', 'none'):
        problems.append('prop phải là phone, camera hoặc none')
    for k in ('face_covered', 'full_body', 'standing'):
        if not isinstance(d.get(k), bool):
            problems.append(f'{k} phải là true/false')
    if d.get('facing') not in ('front', 'side', 'back'):
        problems.append('facing phải là front, side hoặc back')
    return problems


def match(template: str, prop: str, raw: dict) -> tuple[bool, str]:
    """Ảnh có khớp mẫu không, kèm lý do tiếng Việt khi không khớp."""
    why = []
    if template == 'cam-may':
        if raw['prop'] != prop or not raw['face_covered']:
            why.append(f'Ảnh chưa cầm {PROPS[prop].lower()} che mặt')
    elif raw['facing'] != 'front':
        why.append('Ảnh chưa đứng chính diện')
    if not raw['full_body']:
        why.append('ảnh chưa thấy toàn thân')
    if not raw['standing']:
        why.append('người mẫu chưa đứng thẳng')
    if not why:
        return True, 'Ảnh đã khớp mẫu, dùng luôn làm ảnh gốc'
    text = ', '.join(why)
    return False, f'{text[0].upper()}{text[1:]}, cần tạo ảnh gốc'


async def check_image(template: str, prop: str, image: Path) -> dict:
    """agy xem ảnh (DESCRIBE_MODEL). Lỗi / quá CHECK_TIMEOUT giây ⇒ không khớp (sẽ tạo ảnh)."""
    name = IG.ref_name('input', image)
    try:
        raw = await asyncio.wait_for(AI.ask_json(
            check_prompt().replace('`input`', f'`{name}`'), {name: image}, validate_check, attempts=1,
            models=[IG.DESCRIBE_MODEL], runner=functools.partial(S.ask_files, agent='describe', timeout=CHECK_TIMEOUT)),
            CHECK_TIMEOUT)
    except (AI.DirectorError, asyncio.TimeoutError, TimeoutError) as exc:
        return {'ok': False, 'raw': None, 'error': str(exc) or 'quá giờ',
                'reason': f'Không kiểm được ảnh (agy lỗi hoặc quá {CHECK_TIMEOUT} giây), cần tạo ảnh gốc'}
    ok, reason = match(template, prop, raw)
    return {'ok': ok, 'reason': reason, 'raw': raw}


# ─── Prompt ảnh gốc ───────────────────────────────────────────────────────────

def ref_urls(job: dict) -> list[str]:
    """Ảnh tham chiếu theo thứ tự ref-1 (người / ảnh đã mặc đồ), ref-2.. (trang phục), cuối: ảnh nền tham chiếu."""
    ins = job['inputs']
    urls = [ins['dressed']] if ins.get('dressed') else [ins['person'], *ins.get('outfits', [])]
    return urls + ([job['background']['ref']] if job['background']['id'] == 'ref' else [])


def master_refs(data: Path, job: dict) -> dict[str, Path]:
    return IG.ref_files([{'n': n, 'path': local_image(data, url, f'Ảnh {n}')} for n, url in enumerate(ref_urls(job), 1)])


def pose_key(job: dict) -> str:
    return f"pose-{job['prop']}" if job['template'] == 'cam-may' else 'pose-b'


def master_draft(job: dict, refs: dict[str, Path]) -> str:
    """Khung prompt của kiểu ảnh (master.md) đã điền tư thế / bối cảnh / ảnh trang phục."""
    variant = decide(job)['variant'] or 'fix'
    names = [n.split('.')[0] for n in refs]
    outfits = names[1:len(names) - (job['background']['id'] == 'ref')] if two_images(job) else []
    bg = next((b for b in backgrounds() if b['id'] == job['background']['id']), {'prompt': ''})
    background = bg['prompt'] if job['background']['id'] != 'ref' else f'the exact background from {names[-1]}'
    return block(f'variant-{variant}').format(
        pose=block(pose_key(job)), negative=block('negative'), background=background,
        outfit=(' and '.join(outfits) + (' are' if len(outfits) > 1 else ' is')) if outfits else 'ref-2 is')


def note_text(job: dict) -> str:
    """#227: Ghi chú ghép của người dùng (vd "giữ túi xách, đổi giày thành sneaker trắng") thành một yêu cầu bắt buộc."""
    note = ' '.join(str(job.get('master_note') or '').split())
    if not note:
        return ''
    return (f'\nGhi chú của người dùng (bắt buộc làm đúng, viết thành câu lệnh tiếng Anh rõ ràng trong prompt, '
            f'ưu tiên hơn khung khi khác nhau): «{note}»\n')


MASTER_SPEC = '{"prompt": "English image prompt, 80-220 words", "summary_vi": "một câu tiếng Việt"}'


def master_writer_prompt(job: dict, refs: dict[str, Path]) -> str:
    roles = []
    for n, name in enumerate(refs, 1):
        if n == 1:
            roles.append(f'- `{name}`: ' + ('ảnh người mẫu đã mặc bộ đồ' if not two_images(job) else 'ảnh nhân vật'))
        elif job['background']['id'] == 'ref' and n == len(refs):
            roles.append(f'- `{name}`: ảnh nền tham chiếu (chỉ lấy bối cảnh)')
        else:
            roles.append(f'- `{name}`: ảnh trang phục (chỉ lấy đồ)')
    return f"""{skill_body('master.md')}

# NHIỆM VỤ

Mẫu video: {TEMPLATES[job['template']]}{' · đạo cụ ' + PROPS[job['prop']] if job['template'] == 'cam-may' else ''}.
Ảnh đính kèm:
{chr(10).join(roles)}
{note_text(job)}
Khung prompt đã chọn (giữ cấu trúc, câu lệnh và tư thế; thay chữ chung chung bằng chi tiết thật thấy trong ảnh: màu, chất
liệu, kiểu đồ, phụ kiện, bối cảnh; không thêm chữ, biển hiệu, tên cửa hàng):

{master_draft(job, refs)}

Trả duy nhất một khối ```json:
{MASTER_SPEC}"""


def validate_master(d: dict, job: dict) -> list[str]:
    p = d.get('prompt')
    if not isinstance(p, str) or not 50 <= len(p.split()) <= 320:
        return ['prompt phải là đoạn tiếng Anh 80–220 từ']
    problems = []
    if '{' in p or '}' in p:
        problems.append('prompt còn chỗ trống {…} chưa điền')
    if job['template'] == 'cam-may' and PROP_EN[job['prop']] not in p.lower() and job['prop'] not in p.lower():
        problems.append(f"prompt phải giữ tư thế cầm {PROP_EN[job['prop']]} che mặt")
    if '9:16' not in p:
        problems.append('prompt phải ghi khung dọc 9:16')
    return problems


async def write_master(job: dict, refs: dict[str, Path]) -> str:
    d = await AI.ask_json(master_writer_prompt(job, refs), refs, lambda d: validate_master(d, job), attempts=2,
                          models=[IG.WRITER_MODEL], runner=functools.partial(S.ask_files, timeout=WRITE_TIMEOUT))
    return d['prompt'].strip()


# ─── Prompt chuyển động ───────────────────────────────────────────────────────

def motion_rules(job: dict) -> str:
    """Luật chung + luật mẫu; `<clipSec>` trong skill thay bằng đúng số giây mỗi clip của job."""
    name = 'motion-' + job['template'] + '.md'
    sec = str(job.get('clip_sec') or LIMITS['clip_sec']['default'])
    return f"{skill_body('_motion.md')}\n\n---\n\n{skill_body(name)}".replace('<clipSec>', sec)


def mmss(t: int) -> str:
    return f'0:{t:02d}'


def beats(clip_sec: int) -> list[tuple[str, int, int]]:
    """Nhịp giây cho một clip (#221): clip 5–6 s chỉ 3 nhịp (vào dáng 1 s, động tác, Ending Pose 2 s) cho nhanh gọn
    kiểu TikTok; clip dài hơn thêm một nhịp động tác."""
    end = clip_sec - 2
    if clip_sec <= 6:
        return [('Starting Pose', 0, 1), ('Action', 1, end), ('Ending Pose', end, clip_sec)]
    mid = 1 + (end - 1) // 2
    return [('Starting Pose', 0, 1), ('Hand Actions', 1, mid), ('Body Movement', mid, end), ('Ending Pose', end, clip_sec)]


def beats_text(clip_sec: int) -> str:
    return ', '.join(f'{name} ({mmss(a)}-{mmss(b)})' for name, a, b in beats(clip_sec))


def motion_task(job: dict, ks: list[int]) -> str:
    n = len(job['clips'])
    prop = f" Đạo cụ: {PROP_EN[job['prop']]}." if job['template'] == 'cam-may' else ''
    others = '\n'.join(f"- Clip {c['k']}: {c['prompt'][:300]}" for c in job['clips'] if c['k'] not in ks and c['prompt'])
    which = f'cả {n} clip (k = 1..{n})' if len(ks) == n else 'chỉ clip ' + ', '.join(map(str, ks))
    return f"""{motion_rules(job)}

# NHIỆM VỤ

Ảnh `master` là ảnh gốc (khung đầu của mọi clip). Video gồm {n} clip, mỗi clip {job['clip_sec']} giây, mẫu
«{TEMPLATES[job['template']]}».{prop} Xem ảnh, gọi đúng tên chi tiết đồ thấy được, rồi viết prompt cho {which}.
{('Các clip khác đã có (không lặp động tác):' + chr(10) + others) if others else ''}

Mỗi prompt {MOTION_MIN}–{MOTION_MAX} ký tự, mở bằng "{job['clip_sec']}-second vertical ...", có đủ mục Starting Pose,
Hand Actions, Body Movement, Dress Interaction, Ending Pose. Clip chỉ {job['clip_sec']} giây: nhịp đúng như sau, động tác
dứt khoát, nhanh gọn kiểu TikTok, không có mốc nào quá 0:{job['clip_sec']:02d}:
{beats_text(job['clip_sec'])}
(gộp được Hand Actions, Body Movement, Dress Interaction vào nhịp động tác giữa). `title` là tên ngắn tiếng Việt.
{MOVE_RULES}
Trả duy nhất một khối ```json:
{{"clips": [{{"k": {ks[0]}, "title": "...", "prompt": "..."}}]}}"""


MOVE_RULES = """Nhiều chuyển động (bắt buộc):
- Nhịp nào cũng có chuyển động thấy rõ, không nhịp nào cô ấy chỉ đứng yên (không viết "stands still", "holds still",
  "motionless", "holds the pose", "for a beat").
- Starting Pose tối đa 1 giây, đúng khung đầu và đã bắt đầu chuyển sang động tác.
- Mỗi clip kết hợp ít nhất hai trong ba nhóm: tay chạm / vuốt / véo / kéo từng phần đồ (gọi đúng tên chi tiết thấy trong
  ảnh); xoay người (3/4, nghiêng, quay lưng, xoay trọn vòng); đổi dáng (chống hông, dồn trọng tâm, vuốt tóc, chữ V,
  bước nhẹ).
- Chuyển động liền mạch suốt clip, động tác nối thẳng động tác, nhịp nhanh kiểu TikTok.
- Ending Pose về gần giữa khung bằng chuyển động (xoay về, buông tay, dồn trọng tâm), không đứng giữ lâu."""


def still_beats(p: str) -> list[str]:
    """Các nhịp "(0:aa-0:bb)" dài quá STILL_MAX giây mà có câu đứng yên (#227)."""
    marks = list(re.finditer(r'[(\[]0:(\d{2})\s*[-–]\s*0:(\d{2})[)\]]', p))
    out = []
    for i, m in enumerate(marks):
        text = p[m.end():marks[i + 1].start() if i + 1 < len(marks) else len(p)]
        if int(m.group(2)) - int(m.group(1)) > STILL_MAX and (w := STILL.search(text)):
            out.append(f'0:{m.group(1)}-0:{m.group(2)} «{w.group(0)}»')
    return out


SECONDS = re.compile(r'\b(\d+)-second(?= vertical)', re.I)  # câu mở "<N>-second vertical ... clip"
STAMP = re.compile(r'\b0:(\d{2})\b')


def clip_problems(c, k: int, clip_sec: int | None = None) -> list[str]:
    if not isinstance(c, dict) or not isinstance(c.get('prompt'), str):
        return [f'clip {k}: thiếu prompt']
    p = c['prompt'].strip()
    out = []
    if not MOTION_MIN <= len(p) <= MOTION_MAX:
        out.append(f'clip {k}: prompt dài {len(p)} ký tự (cần {MOTION_MIN}–{MOTION_MAX})')
    if 'ending pose' not in p.lower():
        out.append(f'clip {k}: thiếu mục Ending Pose')
    for b in still_beats(p):
        out.append(f'clip {k}: nhịp {b} đứng yên quá {STILL_MAX} giây, nhịp nào cũng phải có chuyển động')
    if clip_sec:
        if any(int(x) != clip_sec for x in SECONDS.findall(p)):
            out.append(f'clip {k}: phải ghi "{clip_sec}-second" (mỗi clip {clip_sec} giây)')
        if any(int(x) > clip_sec for x in STAMP.findall(p)):
            out.append(f'clip {k}: có mốc giây quá 0:{clip_sec:02d}')
    return out


def validate_motion(d: dict, ks: list[int], clip_sec: int | None = None) -> list[str]:
    clips = d.get('clips')
    if not isinstance(clips, list):
        return ['clips phải là danh sách']
    got = {c.get('k'): c for c in clips if isinstance(c, dict)}
    if sorted(k for k in got if isinstance(k, int)) != sorted(ks) or len(clips) != len(ks):
        return [f"clips phải có đúng {len(ks)} phần tử, k = {', '.join(map(str, ks))}"]
    return [p for k in ks for p in clip_problems(got[k], k, clip_sec)]


async def ask_motion(job: dict, master: Path, ks: list[int]) -> dict[int, dict]:
    name = IG.ref_name('master', master)
    d = await AI.ask_json(motion_task(job, ks).replace('`master`', f'`{name}`'), {name: master},
                          lambda d: validate_motion(d, ks, job['clip_sec']), attempts=2, models=[IG.WRITER_MODEL],
                          runner=functools.partial(S.ask_files, timeout=WRITE_TIMEOUT))
    return {c['k']: {'title': str(c.get('title') or '').strip(), 'prompt': c['prompt'].strip()} for c in d['clips']}


def muse_prompt(job: dict, clip: dict) -> str:
    """Prompt gửi Muse = prompt chuyển động (+ luật che mặt mẫu A) + đuôi cố định đã chạy thật 31/10: camera tĩnh,
    im lặng, câu khung đầu."""
    p = SECONDS.sub(f"{job['clip_sec']}-second", clip['prompt'].strip())  # độ dài ghi trong prompt = clip_sec
    parts = [p]
    if job['template'] == 'cam-may' and 'face 100% hidden' not in p.lower():
        parts.append(FACE_RULE.format(Prop=PROP_EN[job['prop']].capitalize()))
    return '\n'.join([*parts, CAMERA, SILENT, FIRST_FRAME])


def head_trim(index: int, dur: float) -> float:
    """Số giây bỏ ở đầu clip thứ `index` (0 = clip 1) dài `dur` giây: TRIM_HEAD(_FIRST), giữ lại ≥ TRIM_KEEP giây."""
    want = TRIM_HEAD_FIRST if index == 0 else TRIM_HEAD
    return round(max(0.0, min(want, float(dur) - TRIM_KEEP)), 3)


def join_types(join: str, n: int, rnd: random.Random | None = None) -> list[str]:
    """Kiểu từng chỗ nối. "random" / "random-hf": mỗi chỗ một kiểu trong POOLS[join], khác chỗ liền trước (#221)."""
    if join not in POOLS:
        return [join] * n
    rnd = rnd or random
    out: list[str] = []
    for _ in range(n):
        out.append(rnd.choice([t for t in POOLS[join] if not out or t != out[-1]]))
    return out


# ─── Node (Muse, Thư viện) ────────────────────────────────────────────────────

def node() -> httpx.AsyncClient:
    """Cổng Node của app (như engine Muse của image_gen); test thay IG.MUSE_TRANSPORT bằng Node giả."""
    return httpx.AsyncClient(base_url=IG.MUSE_URL, transport=IG.MUSE_TRANSPORT, timeout=120)


async def live_accounts() -> list[str] | None:
    """Id các tài khoản Muse "live" (GET /admin/accounts). Node không trả lời: None."""
    try:
        async with node() as c:
            r = await c.get('/admin/accounts')
            accounts = r.json().get('accounts') if r.status_code == 200 else None
    except (httpx.HTTPError, ValueError):
        accounts = None
    if not isinstance(accounts, list):
        return None
    return [str(a['id']) for a in accounts if a.get('status') == 'live' and a.get('id')]


class Slots:
    """Chỗ chạy clip Muse chung cho mọi job: mỗi tài khoản live chạy tối đa PER_ACCOUNT clip Khoe đồ một lúc (chạy thật
    31/10: 5 clip dồn vào một tài khoản thì lỗi lúc tải về; #221: 1 clip / tài khoản quá chậm, nay 2). Clip sau lấy tài
    khoản ít việc nhất, bằng nhau thì rảnh lâu nhất (xoay vòng). Không có tài khoản live / Node không trả lời: một chỗ,
    không chỉ định tài khoản."""

    ANY = ''

    def __init__(self):
        self.loop, self.cond, self.busy, self.last = None, None, {}, {}
        self.turn, self.submitted = None, 0.0

    def _cond(self) -> asyncio.Condition:
        loop = asyncio.get_running_loop()
        if self.loop is not loop:
            self.loop, self.cond, self.busy, self.last = loop, asyncio.Condition(), {}, {}
            self.turn, self.submitted = asyncio.Lock(), 0.0
        return self.cond

    @classmethod
    def cap(cls, acc: str) -> int:
        return 1 if acc == cls.ANY else PER_ACCOUNT

    async def wait_turn(self):
        """Lần gửi Muse kế tiếp cách lần trước ít nhất SUBMIT_GAP giây (chung mọi job)."""
        self._cond()
        async with self.turn:
            wait = self.submitted + SUBMIT_GAP - time.monotonic()
            if self.submitted and wait > 0:
                await asyncio.sleep(wait)
            self.submitted = time.monotonic()

    async def acquire(self, prefer: str | None = None) -> str:
        """Chờ một tài khoản rảnh, trả id ('' = không chỉ định). `prefer`: clip đang chạy dở giữ đúng tài khoản cũ."""
        cond = self._cond()
        while True:
            live = await live_accounts()
            pool = live or [self.ANY]
            async with cond:
                if prefer is not None:  # clip đã gửi Muse (khởi động lại): luôn giữ tài khoản cũ, không chờ
                    self.busy[prefer] = self.busy.get(prefer, 0) + 1
                    return prefer
                free = [a for a in pool if self.busy.get(a, 0) < self.cap(a)]
                if free:
                    acc = min(free, key=lambda a: (self.busy.get(a, 0), self.last.get(a, 0)))
                    self.busy[acc] = self.busy.get(acc, 0) + 1
                    self.last[acc] = time.monotonic()
                    return acc
                try:  # chờ clip khác trả chỗ; hỏi lại danh sách tài khoản mỗi 30 s (tài khoản mới live)
                    await asyncio.wait_for(cond.wait(), 30)
                except (asyncio.TimeoutError, TimeoutError):
                    pass

    async def release(self, acc: str):
        cond = self._cond()
        async with cond:
            left = self.busy.get(acc, 0) - 1
            if left > 0:
                self.busy[acc] = left
            else:
                self.busy.pop(acc, None)
            cond.notify_all()


SLOTS = Slots()


def inspect_clip(path: Path, clip_sec: int) -> dict:
    """Kiểm file clip Muse (chạy thật 31/10: có file "done" mà hỏng / trùng / nhỏ): có hình, đủ dài
    (≥ clip_sec − 1,5 s), giải mã 2 giây đầu không lỗi. Một lượt ffprobe (hình, độ dài, có tiếng). Trả {ok, width,
    height, dur, has_audio, md5, why}."""
    out = {'ok': False, 'width': None, 'height': None, 'dur': None, 'has_audio': None, 'md5': None, 'why': ''}
    if not path.is_file():
        return {**out, 'why': 'không thấy file'}
    md5 = hashlib.md5()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            md5.update(chunk)
    out['md5'] = md5.hexdigest()
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,width,height',
                        '-show_entries', 'format=duration', '-of', 'json', str(path)], capture_output=True, text=True)
    try:
        info = json.loads(r.stdout or '{}')
    except ValueError:
        info = {}
    streams = info.get('streams') or []
    video = [x for x in streams if x.get('codec_type') == 'video']
    if not video:
        return {**out, 'why': 'không có hình'}
    out.update(width=video[0].get('width'), height=video[0].get('height'),
               has_audio=any(x.get('codec_type') == 'audio' for x in streams))
    try:
        out['dur'] = round(float((info.get('format') or {}).get('duration')), 3)
    except (TypeError, ValueError):
        return {**out, 'why': 'không đọc được độ dài'}
    if out['dur'] < clip_sec - 1.5:
        return {**out, 'why': f"chỉ dài {out['dur']:g} giây"}
    dec = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-t', '2', '-f', 'null', '-'],
                         capture_output=True, text=True)
    if dec.returncode != 0 or dec.stderr.strip():
        return {**out, 'why': 'giải mã lỗi: ' + ' '.join(dec.stderr.split())[:160]}
    return {**out, 'ok': True}


def muse_error(err) -> tuple[str, str | None]:
    """Lỗi Muse của engine (#222) → (lời báo trên thẻ clip, error_kind). Muse từ chối nội dung: nguyên văn câu Muse +
    cách sửa ("refused"); Muse giới hạn lượt: nguyên văn + chờ ("limit"); còn lại "Muse lỗi: …"."""
    err = str(err or '').strip() or 'không rõ'
    for mark, hint, kind in (('Muse từ chối', REFUSED_HINT, 'refused'), ('Muse báo giới hạn lượt', LIMIT_HINT, 'limit')):
        if mark in err:
            text = err[err.index(mark):].rstrip(' .')
            return f'{text}. {hint}', kind
    return f'Muse lỗi: {err}', None


def clip_file(result: dict | None) -> str:
    result = result or {}
    return str((result.get('video') or {}).get('filename') or result.get('filename') or '')


async def media_dir() -> Path:
    async with node() as c:
        r = await c.get('/admin/status')
        r.raise_for_status()
        d = r.json().get('media_dir')
    if not d:
        raise RuntimeError('Node không cho biết thư mục Thư viện (media_dir)')
    return Path(d)


def stamp() -> str:
    return time.strftime('%Y%m%d-%H%M%S')


async def file_chunks(path: Path, size: int = 1024 * 1024):
    """Đọc file từng khối ở thread (gửi lên Node không nạp cả file vào RAM, không chặn vòng lặp)."""
    with path.open('rb') as f:
        while chunk := await asyncio.to_thread(f.read, size):
            yield chunk


def summary(job: dict) -> dict:
    """Một dòng Lịch sử (GET /jobs): đủ cho nhãn trạng thái + ảnh nhỏ, không kèm nhật ký / clip."""
    m, a, ins = job['master'], job['assemble'], job['inputs']
    return {'id': job['id'], 'created': job.get('created'), 'updated': job.get('updated'), 'template': job['template'],
            'status': job.get('status') or job_status(job), 'cleaned': bool(job.get('cleaned')),
            'master': {'path': m.get('path'), 'status': m.get('status')},
            'inputs': {'dressed': ins.get('dressed'), 'person': ins.get('person')},
            'assemble': {'status': a.get('status'), 'file': a.get('file')},
            'prompted': any(c.get('prompt') for c in job['clips'])}


def sse(eid: int, kind: str, data: dict) -> str:
    return f"id: {eid}\nevent: {kind}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


class Live:
    """Luồng SSE của một job (#233): ghi events.jsonl như Events của Hậu kỳ nhưng chỉ giữ KEEP sự kiện gần nhất trong
    RAM. Client mới / nối lại (Last-Event-ID) nhận ngay ảnh chụp job đầy đủ rồi mới tới sự kiện mới, không phát lại cả
    lịch sử tiến độ; client tụt quá KEEP sự kiện cũng nhận lại ảnh chụp."""

    KEEP = 100

    def __init__(self, path: Path):
        self.path = path
        with path.open('a+') as f:
            f.seek(0)
            self.last = sum(1 for _ in f)
        self.recent: collections.deque = collections.deque(maxlen=self.KEEP)
        self.bell = asyncio.Event()

    def emit(self, kind: str, data: dict):
        self.last += 1
        ev = {'id': self.last, 'event': kind, 'data': data}
        self.recent.append(ev)
        with self.path.open('a') as f:
            f.write(json.dumps(ev, ensure_ascii=False) + '\n')
        bell, self.bell = self.bell, asyncio.Event()
        bell.set()

    async def stream(self, snapshot, ping: float = 15.0):
        after = None
        while True:
            if after is None or (self.recent and self.recent[0]['id'] > after + 1):
                after = self.last
                yield sse(after, 'job', snapshot())
            for ev in [e for e in self.recent if e['id'] > after]:
                after = ev['id']
                yield sse(ev['id'], ev['event'], ev['data'])
            bell = self.bell
            try:
                await asyncio.wait_for(bell.wait(), ping)
            except TimeoutError:
                yield ': ping\n\n'


# ─── Router ───────────────────────────────────────────────────────────────────

def create_router(data: Path, edits) -> APIRouter:
    """`edits` = hàm bản dựng của Hậu kỳ (post_edit.register: create_edit, apply_ops, start_render, probe,
    delete_edit)."""
    router = APIRouter(prefix='/api/showcase')
    root = data / 'showcase'
    root.mkdir(parents=True, exist_ok=True)
    jobs: dict[str, dict] = {}
    loaded = []  # đã đọc mọi job.json trên đĩa (khởi động / lần GET /jobs đầu)
    logs: dict[str, Live] = {}
    written: dict[str, float] = {}  # job → lúc ghi job.json gần nhất (tiến độ ghi thưa, TICK_WRITE giây)
    masters: dict[str, tuple] = {}  # job → ((đường dẫn, mtime_ns), b64) ảnh gốc gửi Muse
    node_tasks: dict[str, tuple] = {}  # job → (lúc hỏi, task GET /admin/tasks) dùng chung các clip trong một nhịp
    pumps: dict[str, asyncio.Task] = {}  # job → bộ chạy clip + ghép
    pokes: dict[str, asyncio.Event] = {}
    work: dict[str, set] = {}  # job → các task nền khác (kiểm, viết, vẽ)
    lib = IG.Library(data)

    def folder(jid: str) -> Path:
        return root / jid

    def load_all():
        loaded.append(True)
        for path in root.glob('*/job.json'):
            if path.parent.name not in jobs and ID.match(path.parent.name):
                try:
                    jobs[path.parent.name] = json.loads(path.read_text())
                except ValueError:
                    traceback.print_exc()

    def get(jid: str) -> dict:
        if jid not in jobs:
            path = folder(jid) / 'job.json'
            if not ID.match(jid) or not path.is_file():
                raise HTTPException(404, 'Không có job Khoe đồ này')
            jobs[jid] = json.loads(path.read_text())
        return jobs[jid]

    def log_of(jid: str) -> Live:
        if jid not in logs:
            logs[jid] = Live(folder(jid) / 'events.jsonl')
        return logs[jid]

    def save(job: dict, text: str = ''):
        """Ghi job.json (atomic) + phát sự kiện `job` {type, job: cả job, text?}; `text` thì thêm dòng nhật ký."""
        job['updated'] = time.time()
        job['status'] = job_status(job)
        if text:
            job['log'] = [*job.get('log', []), {'at': time.time(), 'text': text}][-80:]
        if not folder(job['id']).is_dir():  # job đã xoá: không ghi lại
            return
        write_json(folder(job['id']) / 'job.json', job)
        written[job['id']] = time.monotonic()
        log_of(job['id']).emit('job', {'type': 'job', 'job': job, **({'text': text} if text else {})})

    def tick(job: dict, kind: str, patch: dict, **extra):
        """Tiến độ (clip: mỗi lần hỏi Node; assemble: mỗi nhịp render): sự kiện nhẹ `kind` chỉ kèm phần đổi
        {type, patch, …extra}; job.json ghi thưa (TICK_WRITE giây / job), đổi trạng thái thì save() ghi ngay."""
        job['updated'] = time.time()
        if not folder(job['id']).is_dir():
            return
        if time.monotonic() - written.get(job['id'], 0.0) >= TICK_WRITE:
            write_json(folder(job['id']) / 'job.json', job)
            written[job['id']] = time.monotonic()
        log_of(job['id']).emit(kind, {'type': kind, **extra, 'patch': patch})

    def background(jid: str, coro):
        task = asyncio.get_running_loop().create_task(coro)
        work.setdefault(jid, set()).add(task)
        task.add_done_callback(lambda t: work.get(jid, set()).discard(t))
        return task

    def busy(job: dict, part: str):
        if job[part]['status'] in ('writing', 'drawing', 'running'):
            raise HTTPException(409, 'Đang chạy, chờ xong rồi bấm lại')

    # ── ảnh gốc ──

    def apply_decision(job: dict):
        d = decide(job)
        job['decision'] = d
        if d['need'] is False and job['master']['status'] in ('idle', 'skipped'):
            job['master'].update(status='skipped', path=job['inputs']['dressed'], error=None, source='input')
        elif d['need'] and job['master']['status'] == 'skipped':
            job['master'].update(status='idle', path=None, source=None)

    async def run_check(job: dict):
        try:
            image = local_image(data, job['inputs']['dressed'], 'Ảnh đã mặc đồ')
            res = await check_image(job['template'], job['prop'], image)
        except Exception as exc:  # noqa: BLE001 — không khớp, tạo ảnh
            traceback.print_exc()
            res = {'ok': False, 'raw': None, 'error': str(exc), 'reason': 'Không kiểm được ảnh, cần tạo ảnh gốc'}
        job['check'] = {'status': 'done', **res}
        apply_decision(job)
        save(job, res['reason'])

    async def run_master_prompt(job: dict):
        try:
            refs = master_refs(data, job)
            prompt = await write_master(job, refs)
            job['master'].update(status='idle', prompt=prompt, error=None)
            save(job, 'AI đã viết prompt ảnh gốc')
        except Exception as exc:  # noqa: BLE001 — báo rõ cho UI, người dùng sửa / viết lại
            traceback.print_exc()
            job['master'].update(status='error', error=f'agy lỗi khi viết prompt ảnh gốc: {exc}')
            save(job, job['master']['error'])

    async def run_draw(job: dict, engine: str, prompt: str):
        try:
            refs = master_refs(data, job)
            people = list(refs.values())
            variant = decide(job)['variant'] or 'fix'
            kind = 'OUTFIT_SWAP' if variant.startswith('swap') else 'EDIT_IMAGE'
            people = people[:2] if kind == 'OUTFIT_SWAP' else people[:1]
            with tempfile.TemporaryDirectory(prefix='showcase_img_') as tmp:
                out = Path(tmp) / 'result.png'
                done = await IG.draw_one(engine, prompt, refs, ASPECT, out, data=data, aidancing=kind, people=people)
                entry = lib.add(out, template='showcase', prompt=prompt, summary_vi='Ảnh gốc Khoe đồ nhanh',
                                inputs=[{'n': n, 'path': u} for n, u in enumerate(ref_urls(job), 1)], checks=[],
                                **{'pass': None}, aspect=ASPECT, job=job['id'], engine=engine,
                                **({'account': done['profile']} if done.get('profile') else {}),
                                seconds=done['seconds'], attempts=1)
            job['master'].update(status='done', path=entry['file'], image=entry['id'], error=None, source='generated',
                                 seconds=done['seconds'])
            save(job, f"Đã tạo ảnh gốc bằng {ENGINES[engine]} ({done['seconds']:g} giây)")
        except Exception as exc:  # noqa: BLE001 — lỗi công cụ ảnh hiện nguyên văn (từ chối / hết lượt / lỗi)
            traceback.print_exc()
            job['master'].update(status='error', error=f'{ENGINES[engine]}: {exc}')
            save(job, f"Không tạo được ảnh gốc ({ENGINES[engine]}): {exc}")

    # ── chuyển động ──

    async def run_motion(job: dict, k: int | None):
        master = local_image(data, job['master']['path'], 'Ảnh gốc')
        ks = [k] if k else [c['k'] for c in job['clips']]
        got: dict[int, dict] = {}
        try:
            got = await ask_motion(job, master, ks)
        except AI.DirectorError as exc:
            if len(ks) == 1:
                job['motion'].update(status='error', k=k, error=f'agy lỗi khi viết prompt clip {k}: {exc}')
                save(job, job['motion']['error'])
                return
            save(job, f'Lượt viết gộp lỗi ({exc}), viết từng clip')
            parts = await asyncio.gather(*(ask_motion(job, master, [x]) for x in ks), return_exceptions=True)
            for part in parts:
                if isinstance(part, dict):
                    got.update(part)
        for c in job['clips']:
            if c['k'] in got:
                c.update(got[c['k']])
        missing = [x for x in ks if x not in got]
        job['motion'].update(status='error' if missing else 'done', k=k,
                             error=f"Chưa viết được clip {', '.join(map(str, missing))}, bấm Viết lại" if missing else None)
        save(job, job['motion']['error'] or (f'Đã viết lại prompt clip {k}' if k else f'Đã viết {len(ks)} prompt chuyển động'))

    # ── clip Muse ──

    async def fetch_tasks(c: httpx.AsyncClient) -> list[dict]:
        r = await c.get('/admin/tasks', params={'limit': 200})
        return r.json().get('tasks') or [] if r.status_code == 200 else []

    async def find_task(c: httpx.AsyncClient, jid: str, row: str, since: float) -> dict | None:
        """Task Node theo rowId (Node mất job). Các clip của một job dùng chung một lần hỏi /admin/tasks mỗi nhịp POLL."""
        at, task = node_tasks.get(jid, (0.0, None))
        if task is None or time.monotonic() - at >= POLL:
            task = asyncio.ensure_future(fetch_tasks(c))
            node_tasks[jid] = (time.monotonic(), task)
        tasks = await asyncio.shield(task)
        return next((t for t in tasks if t.get('row_id') == row and float(t.get('created_at') or 0) >= since - 5), None)

    def finish(clip: dict, name: str):
        if not name:
            return clip.update(status='error', error='Muse xong nhưng không trả tên file')
        clip.update(status='done', file=name, url=f'/v1/media/{name}', error=None, finished=time.time(), progress=100)

    def fail(clip: dict, err):
        text, kind = muse_error(err)
        clip.update(status='error', error=text, error_kind=kind)

    async def follow(job: dict, clip: dict):
        """Hỏi Node tới khi clip xong / lỗi. Node mất job (khởi động lại): tìm task theo rowId."""
        fails, row = 0, clip['row']
        async with node() as c:
            while True:
                if time.time() - (clip.get('started') or time.time()) > CLIP_TIMEOUT:
                    return clip.update(status='error', error=f'Muse quá {CLIP_TIMEOUT // 60} phút chưa xong, bấm Thử lại')
                try:
                    if clip.get('muse_job'):
                        r = await c.get(f"/admin/generate/job/{clip['muse_job']}")
                        if r.status_code == 404:
                            clip['muse_job'] = None  # Node đã quên job: theo task
                            continue
                        d = r.json()
                        if d.get('status') == 'done':
                            return finish(clip, clip_file(d.get('result')))
                        if d.get('status') == 'error':
                            return fail(clip, d.get('error'))
                        progress = (d.get('progress'), d.get('progress_text'))
                    else:
                        t = await find_task(c, job['id'], row, clip.get('started') or 0)
                        if t is None:
                            return clip.update(status='error', error=LOST)
                        if t.get('status') == 'succeeded':
                            return finish(clip, clip_file(t.get('result')))
                        if t.get('status') == 'failed':
                            return fail(clip, t.get('error'))
                        progress = (t.get('progress'), t.get('progress_text'))
                    fails = 0
                    if progress != (clip.get('progress'), clip.get('progress_text')):
                        clip['progress'], clip['progress_text'] = progress
                        tick(job, 'clip', {'progress': progress[0], 'progress_text': progress[1],
                                           'status': clip['status']}, k=clip['k'])
                except (httpx.HTTPError, ValueError) as exc:
                    fails += 1
                    if fails >= NODE_FAILS:
                        return clip.update(status='error', error=f'Không gọi được Node ở {IG.MUSE_URL}: {exc}')
                await asyncio.sleep(POLL)

    async def validate(job: dict, clip: dict):
        """Clip "done": file phải xem được, đủ dài, không trùng md5 clip khác của job; hỏng thì lỗi (không tự thử)."""
        got = await asyncio.to_thread(inspect_clip, await media_dir() / clip['file'], job['clip_sec'])
        clip.update(width=got['width'], height=got['height'], md5=got['md5'], dur=got['dur'], has_audio=got['has_audio'])
        same = [c['k'] for c in job['clips'] if c is not clip and c.get('md5') and c['md5'] == got['md5']]
        why = got['why'] or (f"trùng hệt clip {', '.join(map(str, same))}" if same else '')
        if why:
            clip.update(status='error', error=BAD_FILE, error_detail=why, error_kind='bad_file')

    def master_b64(jid: str, path: Path) -> str:
        """Ảnh gốc base64 gửi Muse, đọc một lần mỗi job (theo đường dẫn + mtime), các clip dùng lại."""
        key = (str(path), path.stat().st_mtime_ns)
        got = masters.get(jid)
        if not got or got[0] != key:
            masters[jid] = got = (key, base64.b64encode(path.read_bytes()).decode())
        return got[1]

    async def run_clip(job: dict, clip: dict):
        resumed = clip['status'] == 'running'  # khởi động lại: clip đã gửi Muse, chỉ theo dõi tiếp (không gửi lại)
        acc = await SLOTS.acquire(clip.get('account') if resumed else None)
        try:
            if clip['status'] not in ('queued', 'running'):  # bị đổi trong lúc chờ (xoá job, …)
                return
            if not resumed:
                await SLOTS.wait_turn()
                if clip['status'] != 'queued':
                    return
                master = local_image(data, job['master']['path'], 'Ảnh gốc')
                # Muse đặt tên video theo tên ảnh nhân vật: mỗi clip một tên riêng, kẻo clip chạy song song ghi đè nhau
                body = {'mode': 'video', 'prompt': muse_prompt(job, clip), 'duration': f"{job['clip_sec']}s",
                        'aspectRatio': ASPECT, 'audioMode': 'off', 'museStitch': False, 'async': True,
                        'rowId': clip['row'], **({'accountId': acc} if acc else {}),
                        'characterImage': {'b64': master_b64(job['id'], master), 'mime': IG.mime_of(master),
                                           'name': f"khoe-do-{job['id']}-c{clip['k']}-t{clip['tries']}{master.suffix.lower()}"}}
                clip.update(status='running', started=time.time(), progress=0, progress_text='Đang gửi Muse',
                            account=acc or None)
                save(job, f"Clip {clip['k']}: gửi Muse" + (f' (tài khoản {acc})' if acc else ''))
                async with node() as c:
                    r = await c.post('/admin/generate', json=body)
                    d = IG.json_of(r)
                if r.status_code != 200 or not d.get('jobId'):
                    clip.update(status='error', error=f"Muse không nhận lệnh: {IG.error_text(d) or f'HTTP {r.status_code}'}")
                    return
                clip['muse_job'] = d['jobId']
                save(job)
            await follow(job, clip)
            if clip['status'] == 'done':
                await validate(job, clip)
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            clip.update(status='error', error=f'Lỗi tạo clip: {exc}')
        finally:
            await SLOTS.release(acc)
            if clip['status'] == 'error' and 'failed to fetch' in str(clip.get('error')).lower():
                clip['error'] = FETCH_FAILED  # chạy thật 31/10: tab cùng tài khoản tải lại giữa lúc tải video
            if clip['status'] == 'done':
                save(job, f"Clip {clip['k']} xong: {clip['file']}")
            elif clip['status'] == 'error':
                save(job, f"Clip {clip['k']} lỗi: {clip['error']}"
                     + (f" ({clip['error_detail']})" if clip.get('error_detail') else ''))

    # ── ghép ──

    def clip_files(job: dict) -> list[str]:
        return [c.get('file') or '' for c in job['clips']]

    def wants_assemble(job: dict) -> bool:
        return all(c['status'] == 'done' and c.get('file') for c in job['clips']) and \
            job['assemble'].get('clips') != clip_files(job)

    async def assemble(job: dict):
        a = job['assemble']
        if a.get('edit_id') or a.get('file'):  # lần ghép trước giữ lại (Dọn clip đọc), bản dựng + file cũ không xoá
            a.setdefault('history', []).append({k: a.get(k) for k in ('edit_id', 'file', 'clips', 'finished')})
        a.update(status='editing', clips=clip_files(job), edit_id=None, render_job=None, file=None, url=None,
                 export=None, error=None, progress=0)
        save(job, 'Đủ clip, đang ghép trong Hậu kỳ')
        try:
            media = await media_dir()
            srcs = []
            for c in job['clips']:
                path = media / c['file']
                if not path.is_file():
                    raise RuntimeError(f"không thấy clip {c['k']} trong Thư viện: {c['file']}")
                sound = c.get('has_audio')  # đo lúc kiểm clip; clip cũ chưa có thì đo
                if sound is None:
                    sound = await asyncio.to_thread(has_audio, path)
                if sound:  # Q10: tắt tiếng gốc (bản cắt câm, file gốc giữ nguyên)
                    silent = folder(job['id']) / 'silent' / f"c{c['k']}-{path.name}"
                    silent.parent.mkdir(exist_ok=True)
                    if not silent.is_file():
                        await asyncio.to_thread(subprocess.run, ['ffmpeg', '-v', 'error', '-y', '-i', str(path),
                                                                 '-map', '0:v:0', '-c:v', 'copy', '-an', str(silent)],
                                                check=True, capture_output=True)
                    path = silent
                srcs.append(str(path))
            edit = await asyncio.to_thread(edits.create_edit, [{'src': s} for s in srcs], {
                'name': f"Khoe đồ · {time.strftime('%H:%M')}", 'title': f"Khoe đồ · {time.strftime('%H:%M %d/%m')}",
                'source': 'showcase', 'job': job['id']}, analyze=False)  # clip im lặng: khỏi chạy Whisper
            for c, ec in zip(job['clips'], edit['clips']):
                c['dur'] = ec['dur']  # độ dài thật đo bằng ffprobe
            # #221: tăng tốc nhẹ cả clip (mốc file gốc, độ dài đo thật), rồi nối: kiểu đã chọn hoặc Ngẫu nhiên, 0,3 s
            # (cắt thẳng: không chồng); lượt thao tác by='showcase' miễn luật không lặp
            ops = [{'op': 'clip.speed', 'index': i, 't0': float(ec.get('in') or 0.0),
                    't1': float(ec.get('out') or ec['dur']), 'rate': SPEED, 'audio': 'mute'}
                   for i, ec in enumerate(edit['clips'])]
            # #227: bỏ ~1 s đứng yên ở đầu mọi clip (mốc file gốc), giữ lại ≥ TRIM_KEEP giây
            trims = [head_trim(i, ec['dur']) for i, ec in enumerate(edit['clips'])]
            ops += [{'op': 'clip.trim', 'index': i, 'in': float(ec.get('in') or 0.0) + tr}
                    for i, (ec, tr) in enumerate(zip(edit['clips'], trims)) if tr > 0]
            types = join_types(job['join'], len(srcs) - 1)
            ops += [{'op': 'join.set', 'index': i, 'type': t, **({} if t == 'cut' else {'dur': JOIN_DUR})}
                    for i, t in enumerate(types)]
            a.update(joins=types, speed=SPEED, trims=trims)
            edit = await asyncio.to_thread(edits.apply_ops, edit['id'], ops, by='showcase')
            if edit['audio'].get('music') or edit.get('sounds'):
                raise RuntimeError('bản dựng có nhạc / âm thanh ngoài ý muốn')
            a.update(edit_id=edit['id'], status='waiting')
            save(job, 'Đang chờ lượt ghép')
            rj, task = edits.start_render(edit['id'], 'final')
            a['render_job'] = rj['id']
            while not task.done():
                st = 'rendering' if rj.get('status') == 'running' else 'waiting'
                prog = rj.get('progress', 0)
                if st != a['status']:
                    a.update(status=st, progress=prog, stage=rj.get('stage'))
                    save(job, 'Đang ghép (render bản cuối 1080×1920)' if st == 'rendering' else '')
                elif prog != a.get('progress'):
                    a.update(progress=prog, stage=rj.get('stage'))
                    tick(job, 'assemble', {'status': a['status'], 'progress': prog, 'stage': a['stage']})
                await asyncio.wait({task}, timeout=1)
            if rj.get('status') != 'done':
                raise RuntimeError(f"render lỗi: {rj.get('error') or rj.get('status')}")
            final = data / rj['file'].removeprefix('/files/')
            name = f'khoe-do-{stamp()}.mp4'
            async with node() as c:
                r = await c.post('/admin/media/upload', params={'name': name}, content=file_chunks(final),
                                 headers={'content-type': 'video/mp4', 'content-length': str(final.stat().st_size)},
                                 timeout=600)
                saved = IG.json_of(r)
            if r.status_code != 200 or not saved.get('name'):
                raise RuntimeError(f"không chép được vào Thư viện: {IG.error_text(saved) or f'HTTP {r.status_code}'}")
            a.update(status='done', export=rj['file'], file=saved['name'],
                     url=saved.get('url') or f"/v1/media/{saved['name']}", progress=1.0, finished=time.time(),
                     duration=round(await asyncio.to_thread(edits.probe, final), 3))
            save(job, f"Đã ghép xong, lưu vào Thư viện: {saved['name']}")
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            a.update(status='error', error=f'Ghép lỗi: {exc}')
            save(job, a['error'])

    async def pump(jid: str, force: bool = False):
        """Bộ chạy của job: chạy các clip đang chờ / đang chạy (song song theo SLOTS), đủ clip thì ghép."""
        job = jobs[jid]
        running: dict[int, asyncio.Task] = {}
        while True:
            for c in job['clips']:
                if c['status'] in ('queued', 'running') and c['k'] not in running:
                    running[c['k']] = asyncio.get_running_loop().create_task(run_clip(job, c))
            if not running:
                break
            poke = pokes[jid] = asyncio.Event()  # kick(): clip mới xếp hàng trong lúc đang chạy
            waiter = asyncio.get_running_loop().create_task(poke.wait())
            done, _ = await asyncio.wait([*running.values(), waiter], return_when=asyncio.FIRST_COMPLETED)
            waiter.cancel()
            running = {k: t for k, t in running.items() if t not in done}
        if force or wants_assemble(job):
            if all(c['status'] == 'done' and c.get('file') for c in job['clips']):
                await assemble(job)

    def kick(jid: str, force: bool = False):
        task = pumps.get(jid)
        if task is not None and not task.done():
            if force:
                raise HTTPException(409, 'Job đang chạy, chờ xong rồi ghép lại')
            if jid in pokes:
                pokes[jid].set()  # bộ chạy đang chạy: nhặt clip mới xếp hàng ngay
            return
        task = pumps[jid] = asyncio.get_running_loop().create_task(pump(jid, force))
        task.add_done_callback(lambda t: (pumps.pop(jid, None) if pumps.get(jid) is t else None,
                                          (not t.cancelled() and t.exception()
                                           and traceback.print_exception(t.exception()))))

    async def resume():
        """Khởi động FlowFit: job dở dang. Clip đang chạy theo dõi lại (mất job Node: tìm theo rowId); việc agy / vẽ
        trong tiến trình cũ không còn: báo lỗi để bấm lại; ghép đang dở: ghép lại."""
        load_all()
        for jid, job in jobs.items():
            changed = False
            for part, label in (('check', 'kiểm ảnh'), ('master', 'tạo ảnh gốc'), ('motion', 'viết prompt')):
                if (job.get(part) or {}).get('status') in ('running', 'writing', 'drawing'):
                    job[part].update(status='error', error=f'FlowFit khởi động lại giữa lúc {label}, bấm lại')
                    changed = True
            if job['assemble'].get('status') in ('editing', 'waiting', 'rendering'):
                job['assemble'].update(status='idle', clips=None)
                changed = True
            if changed:
                save(job, 'FlowFit khởi động lại, nhận lại job')
            if any(c['status'] in ('queued', 'running') for c in job['clips']) or wants_assemble(job):
                kick(jid)

    router.resume = resume

    # ── routes ──

    @router.get('/options')
    async def options():
        bgs = [{'id': b['id'], 'name': b['name']} for b in backgrounds()]
        return {'templates': [{'id': k, 'name': v, **({'props': [{'id': p, 'name': n} for p, n in PROPS.items()]}
                                                       if k == 'cam-may' else {})} for k, v in TEMPLATES.items()],
                'default_template': 'cam-may', 'default_prop': 'phone',
                'backgrounds': bgs, 'default_background': 'keep', 'pick_background': 'phong-ngu',
                'joins': JOINS, 'default_join': 'random',
                'engines': [{'id': k, 'name': v} for k, v in ENGINES.items()], 'default_engine': 'agy',
                'props': [{'id': p, 'name': n} for p, n in PROPS.items()],
                'limits': {'clip_min': LIMITS['clip_sec']['min'], 'clip_max': LIMITS['clip_sec']['max'],
                           'clip_default': LIMITS['clip_sec']['default'], 'clips_min': LIMITS['clips']['min'],
                           'clips_max': LIMITS['clips']['max'], 'total_min': LIMITS['total']['min'],
                           'total_max': LIMITS['total']['max'], 'total_default': LIMITS['total']['default'],
                           'per_account': PER_ACCOUNT, 'submit_gap': SUBMIT_GAP}}

    @router.post('/jobs')
    async def create(body: JobIn):
        ins = body.inputs
        check_inputs(data, ins, body.background)
        jid = uuid.uuid4().hex[:10]
        n = clip_count(body.total, body.clip_sec)
        job = {'id': jid, 'created': time.time(), 'updated': time.time(), 'status': 'draft',
               'template': body.template, 'prop': body.prop or 'phone',
               'inputs': {'dressed': ins.dressed, 'person': ins.person, 'outfits': list(ins.outfits)},
               'background': {'id': body.background.id, 'ref': body.background.ref if body.background.id == 'ref' else None},
               'total': body.total, 'clip_sec': body.clip_sec, 'join': body.join, 'engine': body.engine,
               'master_note': body.note.strip(),
               'check': {'status': 'idle', 'ok': None, 'reason': '', 'raw': None},
               'decision': None,
               'master': {'status': 'idle', 'engine': body.engine, 'prompt': '', 'path': None, 'error': None},
               'motion': {'status': 'idle', 'k': None, 'error': None},
               'clips': [new_clip(jid, k) for k in range(1, n + 1)],
               'assemble': {'status': 'idle', 'edit_id': None, 'render_job': None, 'file': None, 'url': None,
                            'export': None, 'error': None, 'clips': None, 'history': []},
               'log': []}
        apply_decision(job)
        folder(jid).mkdir(parents=True)
        jobs[jid] = job
        save(job, f"Tạo job: {TEMPLATES[body.template]}, {n} clip × {body.clip_sec} giây")
        return {'job': job}

    def apply_options(job: dict, body: Optional[OptionsIn]):
        """Cập nhật job theo tùy chọn UI gửi kèm. Đổi ảnh / mẫu / bối cảnh: kiểm khớp mẫu lại từ đầu.
        Đổi tổng / mỗi clip: số clip đổi theo (giữ clip cũ trong số mới), không được khi clip đang chạy."""
        if body is None:
            return
        f = body.model_dump(exclude_unset=True, exclude_none=True)
        if not f:
            return
        ins = InputsIn(**f['inputs']) if 'inputs' in f else InputsIn(**job['inputs'])
        bg = BackgroundIn(**f['background']) if 'background' in f else BackgroundIn(**job['background'])
        if 'inputs' in f or 'background' in f:
            check_inputs(data, ins, bg)
        before = (job['inputs'], job['template'], job['prop'], job['background'])
        job['inputs'] = {'dressed': ins.dressed, 'person': ins.person, 'outfits': list(ins.outfits)}
        job['background'] = {'id': bg.id, 'ref': bg.ref if bg.id == 'ref' else None}
        for k in ('template', 'prop', 'join', 'engine'):
            if k in f:
                job[k] = f[k]
        if 'note' in f:
            job['master_note'] = f['note'].strip()
        if 'engine' in f and job['master']['status'] in ('idle', 'error'):
            job['master']['engine'] = f['engine']
        if before != (job['inputs'], job['template'], job['prop'], job['background']):
            job['check'] = {'status': 'idle', 'ok': None, 'reason': '', 'raw': None}
            if job['master']['status'] == 'skipped':
                job['master'].update(status='idle', path=None, source=None)
        total, sec = f.get('total', job['total']), f.get('clip_sec', job['clip_sec'])
        n = clip_count(total, sec)
        if n != len(job['clips']) or sec != job['clip_sec']:
            if any(c['status'] in ('queued', 'running') for c in job['clips']):
                raise HTTPException(409, 'Clip đang chạy, chưa đổi được thời lượng')
            job['clips'] = job['clips'][:n] + [new_clip(job['id'], k) for k in range(len(job['clips']) + 1, n + 1)]
        job['total'], job['clip_sec'] = total, sec
        apply_decision(job)

    @router.get('/jobs')
    async def list_jobs():
        """50 job mới nhất, mỗi job một dòng tóm tắt (summary); đĩa chỉ đọc lúc khởi động / lần gọi đầu."""
        if not loaded:
            load_all()
        return {'jobs': [summary(j) for j in sorted(jobs.values(), key=lambda j: j.get('created', 0), reverse=True)[:50]]}

    @router.get('/jobs/{jid}')
    async def show(jid: str):
        return {'job': get(jid)}

    @router.get('/jobs/{jid}/stream')
    async def stream(jid: str):
        """SSE: ngay khi nối (cả nối lại kèm Last-Event-ID) gửi `job` = cả job, sau đó job / clip / assemble mới."""
        get(jid)
        return StreamingResponse(log_of(jid).stream(lambda: {'type': 'job', 'job': get(jid)}),
                                 media_type='text/event-stream',
                                 headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

    @router.post('/jobs/{jid}/check')
    async def check(jid: str, body: Optional[OptionsIn] = None):
        job = get(jid)
        busy(job, 'check')
        apply_options(job, body)
        if two_images(job) or job['background']['id'] != 'keep':  # bảng quyết định: không cần xem ảnh
            apply_decision(job)
            save(job, job['decision']['reason'])
            return {'job': job}
        job['check'] = {'status': 'running', 'ok': None, 'reason': 'AI đang xem ảnh', 'raw': None}
        save(job, 'AI đang kiểm ảnh có khớp mẫu không')
        background(jid, run_check(job))
        return {'job': job}

    @router.post('/jobs/{jid}/master/prompt')
    async def master_prompt(jid: str, body: Optional[OptionsIn] = None):
        job = get(jid)
        busy(job, 'master')
        apply_options(job, body)
        job['master'].update(status='writing', error=None)
        save(job, 'AI đang viết prompt ảnh gốc')
        background(jid, run_master_prompt(job))
        return {'job': job}

    @router.post('/jobs/{jid}/master')
    async def master_draw(jid: str, body: MasterIn):
        job = get(jid)
        busy(job, 'master')
        prompt = (body.prompt if body.prompt is not None else job['master'].get('prompt') or '').strip()
        if not prompt:
            raise HTTPException(422, 'Chưa có prompt ảnh gốc: bấm AI viết prompt hoặc tự gõ')
        engine = body.engine or job['master'].get('engine') or 'agy'
        job['master'].update(status='drawing', engine=engine, prompt=prompt, error=None)
        save(job, f'Đang tạo ảnh gốc bằng {ENGINES[engine]}')
        background(jid, run_draw(job, engine, prompt))
        return {'job': job}

    @router.put('/jobs/{jid}/master')
    async def master_use(jid: str, body: MasterPathIn):
        job = get(jid)
        busy(job, 'master')
        local_image(data, body.path, 'Ảnh gốc')
        job['master'].update(status='done', path=body.path, error=None, source='manual')
        save(job, 'Đã đổi ảnh gốc')
        return {'job': job}

    @router.put('/jobs/{jid}/master/prompt')
    async def master_prompt_edit(jid: str, body: PromptIn):
        job = get(jid)
        job['master']['prompt'] = (body.prompt or '').strip()
        save(job)
        return {'job': job}

    @router.post('/jobs/{jid}/motion')
    async def motion(jid: str, body: Optional[MotionIn] = None):
        job = get(jid)
        k = body.k if body else None
        if k is not None and not 1 <= k <= len(job['clips']):
            raise HTTPException(422, f'Không có clip {k}')
        if not job['master'].get('path') or job['master']['status'] not in ('done', 'skipped'):
            raise HTTPException(422, 'Chưa có ảnh gốc: tạo hoặc chọn ảnh gốc trước')
        if job['motion']['status'] == 'writing':
            raise HTTPException(409, 'Đang viết prompt, chờ xong rồi bấm lại')
        apply_options(job, body)
        job['motion'].update(status='writing', k=k, error=None)
        save(job, f'AI đang viết lại prompt clip {k}' if k else 'AI đang phân tích chuyển động')
        background(jid, run_motion(job, k))
        return {'job': job}

    @router.put('/jobs/{jid}/clips/{k}')
    async def clip_edit(jid: str, k: int, body: ClipEditIn):
        job = get(jid)
        if not 1 <= k <= len(job['clips']):
            raise HTTPException(404, f'Không có clip {k}')
        job['clips'][k - 1]['prompt'] = body.prompt.strip()
        save(job)
        return {'job': job}

    @router.post('/jobs/{jid}/clips')
    async def clips(jid: str, body: Optional[ClipsIn] = None):
        """Tạo clip: không có k = mọi clip chưa xong (Tạo tất cả, cũng là bước duyệt Q5); có k = Tạo / Thử lại clip k."""
        job = get(jid)
        k = body.k if body else None
        if job.get('cleaned'):
            raise HTTPException(409, CLEANED)
        if not job['master'].get('path') or job['master']['status'] not in ('done', 'skipped'):
            raise HTTPException(422, 'Chưa có ảnh gốc')
        if k is not None:
            if not 1 <= k <= len(job['clips']):
                raise HTTPException(404, f'Không có clip {k}')
            todo = [job['clips'][k - 1]]
            if todo[0]['status'] in ('queued', 'running'):
                raise HTTPException(409, f'Clip {k} đang chạy')
        else:
            todo = [c for c in job['clips'] if c['status'] in ('idle', 'error')]
        if missing := [c['k'] for c in todo if not c['prompt'].strip()]:
            raise HTTPException(422, f"Clip {', '.join(map(str, missing))} chưa có prompt")
        for c in todo:
            if c.get('file'):  # #229: file lần thử trước vẫn trong Thư viện, Dọn clip xoá cả
                c['old_files'] = [*c.get('old_files', []), c['file']]
            fresh = {x: v for x, v in new_clip(jid, c['k']).items() if x not in ('title', 'prompt')}
            c.update(fresh, status='queued', tries=c['tries'] + 1)
        if todo:
            save(job, f"Xếp hàng {len(todo)} clip cho Muse")
            kick(jid)
        return {'job': job}

    @router.post('/jobs/{jid}/assemble')
    async def assemble_again(jid: str):
        job = get(jid)
        if job.get('cleaned'):
            raise HTTPException(409, CLEANED)
        if not all(c['status'] == 'done' and c.get('file') for c in job['clips']):
            raise HTTPException(422, 'Chưa đủ clip để ghép')
        if job['assemble']['status'] in ('editing', 'waiting', 'rendering'):
            raise HTTPException(409, 'Đang ghép')
        kick(jid, force=True)
        return {'job': job}

    def clip_names(job: dict, media: Path) -> set[str]:
        """Mọi file clip của job trong Thư viện (mọi lần thử): clip hiện tại, old_files, các lần ghép, file
        khoe-do-<id>-c* (Muse đặt tên theo ảnh gửi đi)."""
        a = job['assemble']
        names = {c.get('file') for c in job['clips']} | {f for c in job['clips'] for f in c.get('old_files') or []}
        names |= set(a.get('clips') or []) | {f for h in a.get('history') or [] for f in h.get('clips') or []}
        if media.is_dir():
            names |= {p.name for p in media.glob(f"khoe-do-{job['id']}-c*") if p.is_file()}
        return {n for n in names if n and isinstance(n, str) and n == Path(n).name and n != a.get('file')}

    @router.post('/jobs/{jid}/cleanup')
    async def cleanup(jid: str):
        """#229 Dọn clip, chỉ giữ video: xoá mọi file clip (mọi lần thử) và video ghép cũ khỏi Thư viện qua Node
        DELETE /admin/media/<tên> (Node bỏ luôn biên nhận Xuất cùng sha256), xoá hết các bản dựng Hậu kỳ của job (cả bản
        render của bản hiện tại: sổ biên nhận theo sha256 #231 giữ video cuối trong Thư viện là "Đã qua Hậu kỳ"), xoá bản
        câm silent/; giữ video hoàn chỉnh + ảnh gốc + prompt. File đã mất: bỏ qua. Gọi lại được (idempotent)."""
        job = get(jid)
        a = job['assemble']
        if a.get('status') != 'done' or not a.get('file'):
            raise HTTPException(422, 'Chưa có video hoàn chỉnh, chưa dọn được')
        task = pumps.get(jid)
        if (task is not None and not task.done()) or any(c['status'] in ('queued', 'running') for c in job['clips']):
            raise HTTPException(409, 'Job đang chạy, chờ xong rồi dọn')
        try:
            media = await media_dir()
        except (httpx.HTTPError, ValueError, RuntimeError) as exc:
            raise HTTPException(502, f'Không gọi được Node ở {IG.MUSE_URL}: {exc}')
        clips_ = clip_names(job, media)
        finals = {h.get('file') for h in a.get('history') or []} - {None, '', a['file']}
        deleted, missing, failed = [], [], []
        gate = asyncio.Semaphore(DELETE_PARALLEL)
        async with node() as c:
            async def remove(name: str):
                async with gate:
                    try:
                        return name, await c.delete(f'/admin/media/{quote(name)}')
                    except httpx.HTTPError as exc:
                        return name, exc
            names = sorted(clips_) + sorted(f for f in finals if f == Path(f).name)
            for name, r in await asyncio.gather(*(remove(x) for x in names)):
                if isinstance(r, Exception):
                    failed.append(f'{name} ({r})')
                    continue
                (deleted if r.status_code == 200 else missing if r.status_code == 404 else failed).append(
                    name if r.status_code in (200, 404) else f'{name} (HTTP {r.status_code})')
        if failed:
            raise HTTPException(502, 'Chưa xoá được: ' + ', '.join(failed[:5]))
        for h in a.get('history') or []:
            if h.get('edit_id'):
                await asyncio.to_thread(edits.delete_edit, h['edit_id'], jid)
        if a.get('edit_id'):
            await asyncio.to_thread(edits.delete_edit, a['edit_id'], jid)
        shutil.rmtree(folder(jid) / 'silent', ignore_errors=True)
        for cl in job['clips']:
            cl.pop('old_files', None)
            cl.update(file=None, url=None, cleaned=True)
        a.update(edit_id=None, render_job=None, clips=None, history=[])
        job.update(cleaned=True, cleaned_at=time.time())
        save(job, f"Đã dọn {len(deleted)} file clip / video cũ, chỉ giữ video {a['file']}"
             + (f" ({len(missing)} file đã không còn)" if missing else ''))
        return {'job': job, 'deleted': deleted, 'missing': missing}

    @router.delete('/jobs/{jid}')
    async def delete(jid: str):
        """Xoá job (thư mục showcase/<id>); video trong Thư viện, ảnh trong Kho, bản dựng Hậu kỳ giữ nguyên."""
        get(jid)
        for t in [pumps.pop(jid, None), *work.pop(jid, set())]:
            if t is not None and not t.done():
                t.cancel()
        shutil.rmtree(folder(jid), ignore_errors=True)
        for d in (jobs, logs, written, masters, node_tasks):
            d.pop(jid, None)
        return {'ok': True}

    return router

