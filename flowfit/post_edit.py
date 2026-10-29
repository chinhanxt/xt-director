"""Lõi bản dựng Hậu kỳ (#76): bản dựng gốc edit.json + bộ thao tác + hoàn tác + luồng sự kiện + job render nền.

Mỗi bản dựng một thư mục data/post/<id>/:
  base.json     trạng thái lúc tạo (rev 0)
  edit.json     trạng thái hiện tại
  ops.jsonl     mỗi dòng {rev, op, at, by}; hoàn tác = phát lại base.json với các thao tác còn hiệu lực
  events.jsonl  sự kiện SSE đã phát (id tăng dần) để client nối lại bằng Last-Event-ID
  render-<job>/ job.json + hau_ky.mp4 của từng lần render
API (gắn vào router /api/post của post_render):
  POST /edits · GET /edits/{id} · POST /edits/{id}/ops · POST /edits/{id}/events (say | step của agent)
  GET  /edits/{id}/stream (SSE: op, say, step, render, done, error) · POST /edits/{id}/render · GET /jobs
  POST /edits/{id}/analyze (job nền: Whisper + auto-editor, #79) · GET /edits/{id}/analysis (analysis.json)
    #140: tạo bản dựng có clip / clip.add tự chạy job này ở nền (POST_AUTO_ANALYZE=0 để tắt), chỉ cho clip mới
  GET  /edits/{id}/preview/ (#107): index.html bản dựng hiện tại cho <hyperframes-player> + clip, nhạc, font, khối
  GET  /edits/{id}/preview/audio.m4a (#118): tiếng xem trước = bản trộn của bản xuất (chờ trộn xong nếu chưa có)
  POST/GET /edits/{id}/chat · POST /edits/{id}/cancel (agent dựng qua chat, #81: post_agent.py)
Render: bản dựng có phụ đề / chữ / hiệu ứng đi qua HyperFrames (post_render.render_hf, #80); body {"draft": true}
  cho bản nháp 540×960. Sự kiện render có progress, stage và frame (khung vừa render, /files/...).
"""
import asyncio
import hashlib
import itertools
import json
import os
import re
import time
import traceback
import uuid
from pathlib import Path
from typing import Annotated, Any, Callable, Literal, Optional, Union

from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import FileResponse, HTMLResponse, Response, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_serializer

MIN_KEEP = 0.2  # giống post_render: clip sau khi cắt còn ít nhất chừng này giây
# Kiểu nối (#120). cut / lien: không chồng hình. Các kiểu còn lại chồng hai clip `dur` giây (mặc định ở JOIN_DUR);
# fade vẽ được bằng ffmpeg, kiểu khác vẽ ở HyperFrames trên lớp clip (post_hf.clip_layer), xem trước y như bản xuất.
# #141 thêm push, slide, wipe, mask, morph, glitch, spin (spin như zoom: tối đa 1 lần mỗi video).
JoinType = Literal['cut', 'fade', 'lien', 'blur', 'fade-through', 'flash', 'light-leak', 'whip', 'iris', 'zoom',
                   'push', 'slide', 'wipe', 'mask', 'morph', 'glitch', 'spin']
JOIN_DUR = {'fade': 0.25, 'blur': 0.35, 'fade-through': 0.5, 'flash': 0.4, 'light-leak': 0.6, 'whip': 0.3, 'iris': 0.5,
            'zoom': 0.5, 'push': 0.4, 'slide': 0.45, 'wipe': 0.4, 'mask': 0.5, 'morph': 0.5, 'glitch': 0.3,
            'spin': 0.5}  # fade không ghi dur = 0,25 s như bản dựng cũ
ONCE = ('zoom', 'spin')  # kiểu nối tối đa 1 lần mỗi video (chinhan ghét chuyển động lặp)
HF_JOINS = frozenset(JOIN_DUR) - {'fade'}  # kiểu nối cần lớp clip HyperFrames
SMOOTH = 'fade'  # kiểu nối mặc định khi không ai chỉ định (chinhan 29/10: không cắt cứng)
SMOOTH_DUR = 0.3
SMOOTH_ALT = 'blur'  # thay khi mặc định sẽ lặp quá 2 lần liền (rồi tới fade-through)
AUDIO_XFADE = 0.2  # crossfade tiếng ở mọi chỗ nối (giây)
JOIN_TO_RENDER = {'cut': 'cut', 'fade': 'fade', 'lien': 'trim', **{t: 'fade' for t in HF_JOINS}}  # edit.json → render()
ID = re.compile(r'^[0-9a-f]{10}$')


# --- Schema edit.json ---

class Model(BaseModel):
    model_config = ConfigDict(populate_by_name=True)


class Reframe(Model):  # #92: đổi cỡ khung tĩnh (không chạy hiệu ứng); x, y = tâm khung mới, tỉ lệ 0–1 của khung gốc
    scale: float = Field(1.1, ge=1.0, le=1.15)
    x: float = Field(0.5, ge=0, le=1)
    y: float = Field(0.5, ge=0, le=1)


class Crop(Model):  # #92: cắt mép (tỉ lệ khung gốc mỗi cạnh) rồi phủ lại đủ khung
    left: float = Field(0.0, ge=0, le=0.25)
    right: float = Field(0.0, ge=0, le=0.25)
    top: float = Field(0.0, ge=0, le=0.25)
    bottom: float = Field(0.0, ge=0, le=0.25)


class Grade(Model):  # #92: chỉnh màu (độ lệch quanh 0); preset cộng trước (clip_fx.PRESETS)
    exposure: float = Field(0.0, ge=-1, le=1)  # stop: 2^exposure lần độ sáng
    wb: float = Field(0.0, ge=-1, le=1)  # > 0 ấm hơn, < 0 lạnh hơn
    tint: float = Field(0.0, ge=-1, le=1)  # > 0 hồng hơn, < 0 lục hơn
    contrast: float = Field(0.0, ge=-0.5, le=0.5)
    saturation: float = Field(0.0, ge=-1, le=1)
    preset: Literal['', 'natural-portrait', 'product-polish'] = ''


class Speed(Model):  # #92: một đoạn [t0, t1] (mốc file gốc) chạy chậm rate lần; tiếng tắt hoặc giữ cao độ
    t0: float = Field(ge=0)
    t1: float = Field(gt=0)
    rate: float = Field(ge=0.6, le=1.0)
    audio: Literal['mute', 'keep'] = 'mute'


class Freeze(Model):  # #92: dừng hình tại t (mốc file gốc) dur giây, tiếng im trong lúc dừng
    t: float = Field(ge=0)
    dur: float = Field(ge=0.2, le=3.0)


class Deflicker(Model):  # #92: ffmpeg deflicker
    size: int = Field(5, ge=2, le=129)
    mode: Literal['am', 'gm', 'hm', 'qm', 'cm', 'pm', 'median'] = 'am'


CLIP_FX = ('reframe', 'crop', 'grade', 'speed', 'freeze', 'deflicker')  # trường tùy chọn #92, None = không dùng


class Clip(Model):
    src: str
    in_: float = Field(0.0, alias='in', ge=0)
    out: float = Field(gt=0)
    dur: float = 0.0  # độ dài file gốc (đo lúc thêm), để kiểm thao tác cắt
    reframe: Optional[Reframe] = None
    crop: Optional[Crop] = None
    grade: Optional[Grade] = None
    speed: Optional[Speed] = None
    freeze: Optional[Freeze] = None
    deflicker: Optional[Deflicker] = None

    @model_serializer(mode='wrap')
    def _short(self, handler):  # trường #92 chỉ ghi khi dùng: clip cũ vẫn đúng 4 trường như trước
        out = handler(self)
        return {k: v for k, v in out.items() if k not in CLIP_FX or v is not None}


class Join(Model):
    type: JoinType = 'cut'
    dur: Optional[float] = Field(None, ge=0.2, le=0.8)  # chồng hình (giây); None = JOIN_DUR của kiểu
    audio_lead: float = Field(0.0, ge=0, le=1.5)  # J-cut: tiếng clip sau vào trước hình chừng này giây
    audio_lag: float = Field(0.0, ge=0, le=1.5)  # L-cut: tiếng clip trước kéo dài sang clip sau

    @model_serializer(mode='wrap')
    def _short(self, handler):  # chỉ ghi trường khác mặc định: bản dựng cũ vẫn là {"type": "cut"}
        out = handler(self)
        return {k: v for k, v in out.items() if k == 'type' or v not in (None, 0, 0.0)}


def overlap(j: Join) -> float:
    """Thời gian hai clip chồng hình ở chỗ nối j (0 với cut / lien)."""
    return 0.0 if j.type in ('cut', 'lien') else float(j.dur if j.dur is not None else JOIN_DUR[j.type])


class Word(Model):
    w: str
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)


class Caption(Model):
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    text: str
    words: list[Word] = []
    tr: str = ''  # bản dịch chinhan đưa / duyệt (K12 song ngữ); trống = chỉ dòng tiếng Việt


class Text(Model):
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    text: str = Field(min_length=1)
    style: dict = {}
    pos: str = ''


class Fx(Model):
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    block: str = Field(min_length=1)
    params: dict = {}


class Broll(Model):  # #92: lớp B-roll phủ toàn khung trên track chính [t0, t1] (timeline), câm, giữ tiếng clip chính
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    src: str
    in_: float = Field(0.0, alias='in', ge=0)  # điểm vào trên file B-roll
    dur: float = 0.0  # độ dài file B-roll (đo lúc thêm)


class Cue(Model):
    """SFX đặt ở một mốc trên timeline (#141): id trong assets/audio/cc0/catalog.json."""
    id: str = Field(min_length=1)
    at: float = Field(ge=0)
    gain_db: float = Field(0.0, ge=-12, le=6)  # cộng vào mức SFX mặc định (dưới giọng 12 dB)


class Audio(Model):
    music: str = ''
    volume_db: float = Field(0.0, ge=-20, le=20)
    duck: bool = True
    whoosh: bool = False
    chime: bool = False
    voice_lock: bool = False
    voice: str = ''
    sfx: list[Cue] = []


class Edit(Model):
    id: str
    rev: int = 0
    clips: list[Clip] = []
    joins: list[Join] = []  # joins[i] nối clip i với clip i+1
    captions: list[Caption] = []
    caption_style: dict = {}
    texts: list[Text] = []
    fx: list[Fx] = []
    audio: Audio = Audio()
    meta: dict = {}
    broll: list[Broll] = []  # #92

    @model_serializer(mode='wrap')
    def _short(self, handler):  # bản dựng không có B-roll giữ nguyên dạng edit.json cũ
        out = handler(self)
        if not out.get('broll'):
            out.pop('broll', None)
        return out


# --- Thao tác ---

class Op(Model):
    model_config = ConfigDict(populate_by_name=True, extra='forbid')


class ClipAdd(Op):
    op: Literal['clip.add']
    src: str
    in_: float = Field(0.0, alias='in', ge=0)
    out: Optional[float] = None  # bỏ trống = hết clip
    at: Optional[int] = None  # bỏ trống = cuối danh sách
    dur: float = 0.0  # server tự điền khi nhận thao tác


class ClipTrim(Op):
    op: Literal['clip.trim']
    index: int
    in_: Optional[float] = Field(None, alias='in')
    out: Optional[float] = None


class ClipMove(Op):
    op: Literal['clip.move']
    index: int
    to: int


class ClipSplit(Op):
    op: Literal['clip.split']
    index: int
    t: float  # mốc trên file gốc, nằm giữa in và out


class ClipRemove(Op):
    op: Literal['clip.remove']
    index: int


class JoinSet(Op):
    op: Literal['join.set']
    index: int
    type: JoinType
    dur: Optional[float] = Field(None, ge=0.2, le=0.8)
    audio_lead: float = Field(0.0, ge=0, le=1.5)
    audio_lag: float = Field(0.0, ge=0, le=1.5)


class CaptionSet(Op):
    op: Literal['caption.set']
    captions: list[Caption]


class CaptionStyle(Op):
    op: Literal['caption.style']
    style: dict


class TextAdd(Op):
    op: Literal['text.add']
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    text: str = Field(min_length=1)
    style: dict = {}
    pos: str = ''


class TextUpdate(Op):
    op: Literal['text.update']
    index: int
    t0: Optional[float] = Field(None, ge=0)
    t1: Optional[float] = Field(None, ge=0)
    text: Optional[str] = Field(None, min_length=1)
    style: Optional[dict] = None
    pos: Optional[str] = None


class TextRemove(Op):
    op: Literal['text.remove']
    index: int


class FxAdd(Op):
    op: Literal['fx.add']
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    block: str = Field(min_length=1)
    params: dict = {}


class FxUpdate(Op):
    op: Literal['fx.update']
    index: int
    t0: Optional[float] = Field(None, ge=0)
    t1: Optional[float] = Field(None, ge=0)
    block: Optional[str] = Field(None, min_length=1)
    params: Optional[dict] = None


class FxRemove(Op):
    op: Literal['fx.remove']
    index: int


class AudioSet(Op):
    op: Literal['audio.set']
    music: Optional[str] = None
    volume_db: Optional[float] = Field(None, ge=-20, le=20)
    duck: Optional[bool] = None
    whoosh: Optional[bool] = None
    chime: Optional[bool] = None
    voice_lock: Optional[bool] = None
    voice: Optional[str] = None


class SfxAdd(Op):
    op: Literal['sfx.add']
    id: str = Field(min_length=1)
    at: float = Field(ge=0)
    gain_db: float = Field(0.0, ge=-12, le=6)


class SfxRemove(Op):
    op: Literal['sfx.remove']
    index: int


class CaptionFromWords(Op):
    op: Literal['caption.from_words']
    style: str = ''  # bỏ trống = theo caption_style của bản dựng
    words: list[Word] = []  # mốc trên timeline; server tự điền từ analysis.json khi nhận thao tác


class ClipCutRanges(Op):
    op: Literal['clip.cut_ranges']
    index: int
    ranges: list[tuple[float, float]] = Field(min_length=1)  # [t0, t1] trên file gốc của clip


class Undo(Op):
    op: Literal['undo']


# --- Thao tác #92: hình / thời gian trên clip, J/L-cut theo clip, B-roll, giá do chinhan nhập ---

class ClipReframe(Op):  # scale 1.0 và tâm giữa = bỏ reframe
    op: Literal['clip.reframe']
    index: int
    scale: float = Field(ge=1.0, le=1.15)
    x: float = Field(0.5, ge=0, le=1)
    y: float = Field(0.5, ge=0, le=1)


class ClipCrop(Op):  # mọi cạnh 0 = bỏ crop
    op: Literal['clip.crop']
    index: int
    left: float = Field(0.0, ge=0, le=0.25)
    right: float = Field(0.0, ge=0, le=0.25)
    top: float = Field(0.0, ge=0, le=0.25)
    bottom: float = Field(0.0, ge=0, le=0.25)


class ClipGrade(Op):  # mọi trường 0 và không preset = bỏ grade
    op: Literal['clip.grade']
    index: int
    exposure: float = Field(0.0, ge=-1, le=1)
    wb: float = Field(0.0, ge=-1, le=1)
    tint: float = Field(0.0, ge=-1, le=1)
    contrast: float = Field(0.0, ge=-0.5, le=0.5)
    saturation: float = Field(0.0, ge=-1, le=1)
    preset: Literal['', 'natural-portrait', 'product-polish'] = ''


class ClipSpeed(Op):  # rate 1.0 = bỏ đổi tốc độ
    op: Literal['clip.speed']
    index: int
    t0: float = Field(ge=0)
    t1: float = Field(gt=0)
    rate: float = Field(ge=0.6, le=1.0)
    audio: Literal['mute', 'keep'] = 'mute'


class ClipFreeze(Op):  # dur 0 = bỏ dừng hình
    op: Literal['clip.freeze']
    index: int
    t: float = Field(0.0, ge=0)
    dur: float = Field(ge=0, le=3.0)


class ClipDeflicker(Op):
    op: Literal['clip.deflicker']
    index: int
    on: bool = True
    size: int = Field(5, ge=2, le=129)
    mode: Literal['am', 'gm', 'hm', 'qm', 'cm', 'pm', 'median'] = 'am'


class ClipAudioOffset(Op):  # J/L-cut theo clip: ghi vào joins (audio_lead / audio_lag, #120)
    op: Literal['clip.audio_offset']
    index: int
    lead: Optional[float] = Field(None, ge=0, le=1.5)  # J-cut: tiếng clip index vào trước hình (chỗ nối index−1)
    lag: Optional[float] = Field(None, ge=0, le=1.5)  # L-cut: tiếng clip index kéo sang clip index+1 (chỗ nối index)


class BrollAdd(Op):
    op: Literal['broll.add']
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    src: str
    in_: float = Field(0.0, alias='in', ge=0)
    dur: float = 0.0  # server tự điền khi nhận thao tác


class BrollRemove(Op):
    op: Literal['broll.remove']
    index: int


class MetaPrice(Op):  # giá nguyên văn chinhan đưa; thẻ giá (text.add block custom:price-card) chỉ nhận đúng giá này
    op: Literal['meta.price']
    price: str = ''
    price_old: str = ''  # giá gốc (giá gạch), chỉ khi chinhan đưa cả hai số


AnyOp = Annotated[Union[ClipAdd, ClipTrim, ClipMove, ClipSplit, ClipRemove, JoinSet, CaptionSet, CaptionStyle,
                        TextAdd, TextUpdate, TextRemove, FxAdd, FxUpdate, FxRemove, AudioSet, SfxAdd, SfxRemove,
                        CaptionFromWords, ClipCutRanges, Undo, ClipReframe, ClipCrop, ClipGrade, ClipSpeed, ClipFreeze,
                        ClipDeflicker, ClipAudioOffset, BrollAdd, BrollRemove, MetaPrice],
                  Field(discriminator='op')]
OP = TypeAdapter(AnyOp)


class OpsIn(BaseModel):
    ops: list[AnyOp] = Field(min_length=1)
    by: str = 'agent'


class ClipIn(BaseModel):
    src: str
    in_: float = Field(0.0, alias='in', ge=0)
    out: Optional[float] = None


class EditIn(BaseModel):
    clips: list[ClipIn] = []
    meta: dict = {}


class RenderOpts(BaseModel):
    draft: bool = False  # bản nháp 540×960 (nhanh) thay cho bản cuối 1080×1920


class EventIn(BaseModel):
    type: Literal['say', 'step']
    text: str


class OpError(ValueError):
    pass


def check_span(t0: float, t1: float, what: str):
    if t1 <= t0:
        raise OpError(f'{what}: t1 phải lớn hơn t0')


def check_clip(c: Clip, where: str):
    if c.in_ < 0 or c.out > c.dur + 1e-3 or c.out - c.in_ < MIN_KEEP:
        raise OpError(f'{where}: đoạn [{c.in_}, {c.out}] không hợp lệ cho clip dài {c.dur:.2f}s '
                      f'(cần 0 ≤ in, out ≤ độ dài, còn ít nhất {MIN_KEEP}s)')


def pick(items: list, index: int, what: str):
    if not 0 <= index < len(items):
        raise OpError(f'{what}: không có vị trí {index}')
    return items[index]


def starts(edit: Edit) -> list[float]:
    """Thời điểm mỗi clip bắt đầu trên video ghép."""
    from post_render import timeline
    import clip_fx
    joins = ['cut'] + [JOIN_TO_RENDER[j.type] for j in edit.joins]
    return timeline([clip_fx.span(c) for c in edit.clips], joins, [0.0] + [overlap(j) for j in edit.joins])


def smooth_join(joins: list[Join], at: int) -> Join:
    """Kiểu nối mặc định cho chỗ nối mới ở vị trí at: mờ chéo 0,3 s; đổi sang mờ nhoè nếu sẽ lặp quá 2 lần liền."""
    def run(t: str) -> int:
        same = lambda j: j.type == t  # noqa: E731
        return len(list(itertools.takewhile(same, reversed(joins[:at])))) + len(list(itertools.takewhile(same, joins[at:])))
    t = next(t for t in (SMOOTH, SMOOTH_ALT, 'fade-through') if run(t) < 2)
    return Join(type=t, dur=SMOOTH_DUR if t == SMOOTH else None)


def join_rule_error(joins: list[Join], at: int) -> str:
    """Luật chọn kiểu nối (R-trans-chon-kieu) cho chỗ nối at: một kiểu chuyển cảnh không quá 2 lần liền, zoom tối đa
    1 lần mỗi video (chinhan ghét zoom ra vào lặp). cut / lien không tính. Trả câu lỗi hoặc ''."""
    types = [j.type for j in joins]
    t = types[at]
    if t in ONCE and types.count(t) > 1:
        return f'{t} tối đa 1 lần mỗi video, chọn kiểu khác (fade, blur, light-leak…)'
    for i in range(max(at - 2, 0), min(at, len(types) - 3) + 1):
        if t not in ('cut', 'lien') and types[i] == types[i + 1] == types[i + 2] == t:
            return f'kiểu {t} lặp quá 2 lần liền (chỗ nối {i}–{i + 2}), đổi một chỗ sang kiểu khác'
    return ''


def words_on_timeline(edit: Edit, analysis: dict) -> list[Word]:
    """Chữ Whisper (mốc trên file gốc) của các đoạn in–out đang dùng, đổi sang mốc trên timeline."""
    import clip_fx
    by_src = {c['src']: c for c in analysis.get('clips', [])}
    out = []
    for c, start in zip(edit.clips, starts(edit)):
        if c.src not in by_src:
            raise OpError(f'caption.from_words: clip {c.src} chưa phân tích, gọi POST /analyze trước')
        for w in by_src[c.src]['words']:
            if c.in_ <= (w['t0'] + w['t1']) / 2 <= c.out:
                t0, t1 = max(w['t0'], c.in_), min(w['t1'], c.out)
                base = clip_fx.tmap(c, c.in_)  # #92: đoạn chậm / dừng hình dời mốc chữ phía sau
                out.append(Word(w=w['w'], t0=round(start + clip_fx.tmap(c, t0) - base, 3),
                                t1=round(start + clip_fx.tmap(c, t1) - base, 3)))
    return out


SENTENCE_END = ('.', '?', '!', '…')


def speech_guard(op: 'ClipTrim', clip: 'Clip', words_by_src: dict[str, list[dict]]):
    """Không cắt giữa lời nói (#100, chạy thật 28/10 cắt "…môi trường làm | việc chuyên nghiệp"): mép cắt rơi vào giữa
    một chữ Whisper hoặc giữa câu đang nói → OpError kèm mốc gợi ý ngay sau chữ cuối của câu (+0,15 s)."""
    words = words_by_src.get(clip.src) or []
    for edge, label in ((op.out, 'out'), (op.in_, 'in')):
        if edge is None or not words:
            continue
        for i, w in enumerate(words):
            inside = w['t0'] < edge < w['t1']
            between = (i + 1 < len(words) and w['t1'] <= edge <= words[i + 1]['t0']
                       and words[i + 1]['t0'] - w['t1'] < 0.4 and not w['w'].rstrip().endswith(SENTENCE_END))
            if inside or between:
                j = i
                while j + 1 < len(words) and not words[j]['w'].rstrip().endswith(SENTENCE_END) \
                        and words[j + 1]['t0'] - words[j]['t1'] < 0.4:
                    j += 1
                hint = round(words[j]['t1'] + 0.15, 2)
                raise OpError(f'clip.trim: {label}={edge} cắt giữa lời nói ("{w["w"]}"); '
                              f'đặt {label} ≥ {hint} (sau "{words[j]["w"]}") hoặc trong khoảng lặng')


def cut_ranges(e: Edit, op: ClipCutRanges):
    """Bỏ các khoảng của clip index: tách thành các đoạn còn lại (nối cut), dời phụ đề/chữ/hiệu ứng phía sau."""
    import clip_fx
    c = pick(e.clips, op.index, 'clip.cut_ranges')
    start = starts(e)[op.index]
    keep, at = [], c.in_
    for t0, t1 in sorted(op.ranges):
        check_span(t0, t1, 'clip.cut_ranges')
        t0, t1 = max(t0, c.in_), min(t1, c.out)
        if t1 <= t0:  # khoảng (mốc file gốc) nằm ngoài in–out của clip: bỏ qua
            continue
        if t0 > at:
            keep.append((at, t0))
        at = max(at, t1)
    if c.out > at:
        keep.append((at, c.out))
    keep = [(a, b) for a, b in keep if b - a >= MIN_KEEP]
    if not keep:
        raise OpError('clip.cut_ranges: cắt hết clip, dùng clip.remove')
    gone, at = [], c.in_  # khoảng bị bỏ thật (gồm mẩu còn lại quá ngắn), trên timeline
    for a, b in keep + [(c.out, c.out)]:
        if a > at:
            m = lambda x: start + clip_fx.tmap(c, x) - clip_fx.tmap(c, c.in_)  # noqa: E731  (#92: đoạn chậm / dừng hình)
            gone.append((m(at), m(a)))
        at = b
    e.clips[op.index:op.index + 1] = [c.model_copy(update={'in_': a, 'out': b}) for a, b in keep]
    e.joins[op.index:op.index] = [Join(type='cut') for _ in keep[1:]]

    def shift(t: float) -> float:
        for a, b in reversed(gone):
            t = t - (b - a) if t >= b else (a if t > a else t)
        return round(t, 3)

    caps = []
    for cap in e.captions:
        words = [w.model_copy(update={'t0': shift(w.t0), 't1': shift(w.t1)}) for w in cap.words]
        cap = cap.model_copy(update={'t0': shift(cap.t0), 't1': shift(cap.t1), 'words': [w for w in words
                                                                                         if w.t1 > w.t0]})
        if cap.t1 > cap.t0:
            caps.append(cap)
    e.captions = caps
    e.texts = [x for x in (t.model_copy(update={'t0': shift(t.t0), 't1': shift(t.t1)}) for t in e.texts) if x.t1 > x.t0]
    e.fx = [x for x in (f.model_copy(update={'t0': shift(f.t0), 't1': shift(f.t1)}) for f in e.fx) if x.t1 > x.t0]
    e.audio.sfx = [c.model_copy(update={'at': shift(c.at)}) for c in e.audio.sfx]
    e.broll = [x for x in (b.model_copy(update={'t0': shift(b.t0), 't1': shift(b.t1)}) for b in e.broll) if x.t1 > x.t0]


def apply(edit: Edit, op: Op) -> Edit:
    """Áp một thao tác (không phải undo) lên bản sao của edit; sai thì ném OpError."""
    e = edit.model_copy(deep=True)
    if isinstance(op, ClipAdd):
        c = Clip(src=op.src, in_=op.in_, out=op.dur if op.out is None else op.out, dur=op.dur)
        check_clip(c, 'clip.add')
        at = len(e.clips) if op.at is None else op.at
        if not 0 <= at <= len(e.clips):
            raise OpError(f'clip.add: không có vị trí {at}')
        if e.clips:
            pos = min(at, len(e.joins))
            e.joins.insert(pos, smooth_join(e.joins, pos))
        e.clips.insert(at, c)
    elif isinstance(op, ClipTrim):
        c = pick(e.clips, op.index, 'clip.trim')
        c.in_ = c.in_ if op.in_ is None else op.in_
        c.out = c.out if op.out is None else op.out
        check_clip(c, 'clip.trim')
    elif isinstance(op, ClipMove):
        pick(e.clips, op.index, 'clip.move')
        if not 0 <= op.to < len(e.clips):
            raise OpError(f'clip.move: không có vị trí {op.to}')
        e.clips.insert(op.to, e.clips.pop(op.index))  # kiểu nối gắn với ranh giới, không đi theo clip
    elif isinstance(op, ClipSplit):
        c = pick(e.clips, op.index, 'clip.split')
        right = c.model_copy(update={'in_': op.t})
        c.out = op.t
        check_clip(c, 'clip.split')
        check_clip(right, 'clip.split')
        e.clips.insert(op.index + 1, right)
        e.joins.insert(op.index, Join(type='lien'))
    elif isinstance(op, ClipRemove):
        pick(e.clips, op.index, 'clip.remove')
        e.clips.pop(op.index)
        if e.joins:
            e.joins.pop(max(op.index - 1, 0))
    elif isinstance(op, JoinSet):
        pick(e.joins, op.index, 'join.set')
        e.joins[op.index] = Join(**op.model_dump(exclude={'op', 'index'}))
        if err := join_rule_error(e.joins, op.index):
            raise OpError(f'join.set: {err}')
    elif isinstance(op, CaptionSet):
        for cap in op.captions:
            check_span(cap.t0, cap.t1, 'caption.set')
        e.captions = op.captions
    elif isinstance(op, CaptionStyle):
        e.caption_style = op.style
    elif isinstance(op, TextAdd):
        check_span(op.t0, op.t1, 'text.add')
        e.texts.append(Text(**op.model_dump(exclude={'op'})))
        if is_price(e.texts[-1]):
            check_price(e, e.texts[-1], 'text.add')
    elif isinstance(op, TextUpdate):
        t = pick(e.texts, op.index, 'text.update')
        e.texts[op.index] = t.model_copy(update=op.model_dump(exclude={'op', 'index'}, exclude_none=True))
        check_span(e.texts[op.index].t0, e.texts[op.index].t1, 'text.update')
        if is_price(e.texts[op.index]):
            check_price(e, e.texts[op.index], 'text.update')
    elif isinstance(op, TextRemove):
        pick(e.texts, op.index, 'text.remove')
        e.texts.pop(op.index)
    elif isinstance(op, FxAdd):
        check_span(op.t0, op.t1, 'fx.add')
        e.fx.append(Fx(**op.model_dump(exclude={'op'})))
    elif isinstance(op, FxUpdate):
        f = pick(e.fx, op.index, 'fx.update')
        e.fx[op.index] = f.model_copy(update=op.model_dump(exclude={'op', 'index'}, exclude_none=True))
        check_span(e.fx[op.index].t0, e.fx[op.index].t1, 'fx.update')
    elif isinstance(op, FxRemove):
        pick(e.fx, op.index, 'fx.remove')
        e.fx.pop(op.index)
    elif isinstance(op, AudioSet):
        e.audio = e.audio.model_copy(update=op.model_dump(exclude={'op'}, exclude_none=True))
    elif isinstance(op, SfxAdd):
        import audio_bed
        if op.id not in audio_bed.catalog():
            raise OpError(f'sfx.add: không có âm thanh {op.id!r} trong catalog')
        e.audio.sfx = sorted([*e.audio.sfx, Cue(id=op.id, at=op.at, gain_db=op.gain_db)], key=lambda c: c.at)
    elif isinstance(op, SfxRemove):
        pick(e.audio.sfx, op.index, 'sfx.remove')
        e.audio.sfx.pop(op.index)
    elif isinstance(op, CaptionFromWords):
        import post_analyze
        style = op.style or e.caption_style.get('style', '')
        e.captions = [Caption(**cap) for cap in post_analyze.captions([w.model_dump() for w in op.words], style)]
    elif isinstance(op, ClipCutRanges):
        cut_ranges(e, op)
    else:
        apply_fx(e, op)
    return e


def is_price(t) -> bool:
    """Thẻ giá agent đặt (recipe R-text-price-card, #92). Nhãn giá kéo từ thư viện (role price, #141) không bị ràng buộc."""
    return t.style.get('block') in ('custom:price-card', 'price-card')


def check_price(e: Edit, t, what: str):
    """Thẻ giá chỉ dùng đúng giá chinhan đã nhập (meta.price), chép nguyên văn; giá gạch chỉ từ meta.price_old."""
    price = str(e.meta.get('price') or '').strip()
    if not price:
        raise OpError(f'{what}: chưa có giá do chinhan nhập (meta.price), không làm thẻ giá')
    if t.text.strip() != price:
        raise OpError(f'{what}: thẻ giá phải đúng nguyên văn giá chinhan nhập "{price}"')
    old = str(e.meta.get('price_old') or '').strip()
    if str(t.style.get('old') or '').strip() not in ('', old):
        raise OpError(f'{what}: giá gạch chỉ dùng giá gốc chinhan nhập (meta.price_old)')
    t.style = {**t.style, 'role': 'price', 'old': old} if old else {**t.style, 'role': 'price'}


def apply_fx(e: Edit, op: Op):
    """Thao tác #92 (hình / thời gian trên clip, J/L-cut theo clip, B-roll, giá) lên bản sao e."""
    if isinstance(op, ClipReframe):
        c = pick(e.clips, op.index, 'clip.reframe')
        same = op.scale == 1.0 and op.x == 0.5 and op.y == 0.5
        c.reframe = None if same else Reframe(scale=op.scale, x=op.x, y=op.y)
    elif isinstance(op, ClipCrop):
        c = pick(e.clips, op.index, 'clip.crop')
        k = Crop(**op.model_dump(exclude={'op', 'index'}))
        if k.left + k.right > 0.4 or k.top + k.bottom > 0.4:
            raise OpError('clip.crop: cắt mép tổng hai cạnh đối nhau tối đa 0.4')
        c.crop = k if any((k.left, k.right, k.top, k.bottom)) else None
    elif isinstance(op, ClipGrade):
        c = pick(e.clips, op.index, 'clip.grade')
        g = Grade(**op.model_dump(exclude={'op', 'index'}))
        c.grade = g if g.preset or any((g.exposure, g.wb, g.tint, g.contrast, g.saturation)) else None
    elif isinstance(op, ClipSpeed):
        c = pick(e.clips, op.index, 'clip.speed')
        if op.rate == 1.0:
            c.speed = None
        else:
            check_span(op.t0, op.t1, 'clip.speed')
            if op.t1 - op.t0 < 0.2 or op.t1 > c.dur + 1e-3:
                raise OpError(f'clip.speed: đoạn [{op.t0}, {op.t1}] phải dài ít nhất 0.2s và nằm trong clip '
                              f'dài {c.dur:.2f}s (mốc file gốc)')
            c.speed = Speed(**op.model_dump(exclude={'op', 'index'}))
    elif isinstance(op, ClipFreeze):
        c = pick(e.clips, op.index, 'clip.freeze')
        if op.dur == 0:
            c.freeze = None
        elif op.dur < 0.2:
            raise OpError('clip.freeze: dừng hình ít nhất 0.2s (dur 0 = bỏ)')
        elif not c.in_ <= op.t < c.out:
            raise OpError(f'clip.freeze: t={op.t} phải nằm trong đoạn đang dùng [{c.in_}, {c.out}) (mốc file gốc)')
        else:
            c.freeze = Freeze(t=op.t, dur=op.dur)
    elif isinstance(op, ClipDeflicker):
        c = pick(e.clips, op.index, 'clip.deflicker')
        c.deflicker = Deflicker(size=op.size, mode=op.mode) if op.on else None
    elif isinstance(op, ClipAudioOffset):
        pick(e.clips, op.index, 'clip.audio_offset')
        if op.lead is None and op.lag is None:
            raise OpError('clip.audio_offset: cần lead hoặc lag')
        if op.lead is not None:
            if op.index == 0:
                raise OpError('clip.audio_offset: clip đầu không có clip trước để tiếng vào sớm (lead)')
            e.joins[op.index - 1].audio_lead = op.lead
        if op.lag is not None:
            if op.index >= len(e.clips) - 1:
                raise OpError('clip.audio_offset: clip cuối không có clip sau để tiếng kéo sang (lag)')
            e.joins[op.index].audio_lag = op.lag
    elif isinstance(op, BrollAdd):
        check_span(op.t0, op.t1, 'broll.add')
        if op.in_ + (op.t1 - op.t0) > op.dur + 1e-3:
            raise OpError(f'broll.add: đoạn từ in={op.in_} dài {op.t1 - op.t0:.2f}s vượt file B-roll dài {op.dur:.2f}s')
        e.broll.append(Broll(**op.model_dump(exclude={'op'})))
    elif isinstance(op, BrollRemove):
        pick(e.broll, op.index, 'broll.remove')
        e.broll.pop(op.index)
    elif isinstance(op, MetaPrice):
        e.meta = {**e.meta, 'price': op.price.strip(), 'price_old': op.price_old.strip()}


def dump(edit: Edit) -> dict:
    return edit.model_dump(by_alias=True)


MIX_VERSION = 1  # tăng khi đổi cách trộn tiếng: bản trộn xem trước cũ không còn trúng cache
KEEP_MIXES = 2  # mỗi bản dựng giữ chừng này bản trộn xem trước mới nhất (bản cũ dùng tạm khi đang trộn bản mới)


def audio_key(edit: Edit, sources: list[Path]) -> str:
    """Băm phần bản dựng làm đổi tiếng (#118): clip, kiểu nối, âm thanh, file nguồn, và có lớp chữ hay không (bản có
    lớp HyperFrames luôn master −14 LUFS). Sửa nội dung chữ / phụ đề không đổi băm nên không trộn lại."""
    n = len(edit.clips)
    part = {'v': MIX_VERSION, 'clips': [c.model_dump(by_alias=True) for c in edit.clips],
            'joins': [j.model_dump() for j in edit.joins[:max(n - 1, 0)]], 'audio': edit.audio.model_dump(),
            'overlay': bool(edit.captions or edit.texts or edit.fx or edit.broll),
            'files': [[str(p), p.stat().st_size, p.stat().st_mtime_ns] for p in sources]}
    return hashlib.sha1(json.dumps(part, sort_keys=True).encode()).hexdigest()[:12]


def write_json(path: Path, data: Any):
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    tmp.replace(path)


# --- Luồng sự kiện ---

class Events:
    """Sự kiện của một bản dựng: ghi events.jsonl (id = số thứ tự từ 1), báo cho mọi client đang nghe."""

    def __init__(self, path: Path):
        self.path = path
        self.items = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
        self.bell = asyncio.Event()

    def emit(self, kind: str, data: dict):
        ev = {'id': len(self.items) + 1, 'event': kind, 'data': data}
        self.items.append(ev)
        with self.path.open('a') as f:
            f.write(json.dumps(ev, ensure_ascii=False) + '\n')
        bell, self.bell = self.bell, asyncio.Event()
        bell.set()

    async def stream(self, after: int, ping: float = 15.0):
        while True:
            while after < len(self.items):
                ev = self.items[after]
                after = ev['id']
                yield f"id: {ev['id']}\nevent: {ev['event']}\ndata: {json.dumps(ev['data'], ensure_ascii=False)}\n\n"
            bell = self.bell
            try:
                await asyncio.wait_for(bell.wait(), ping)
            except TimeoutError:
                yield ': ping\n\n'


class DiskJob(dict):
    """Job render: mỗi lần update ghi job.json và phát sự kiện render (gọi được từ thread render)."""

    def __init__(self, path: Path, notify: Callable, **kw):
        super().__init__(**kw)
        self.path, self.notify = path, notify
        self.save()

    def save(self):
        write_json(self.path, dict(self))

    def update(self, *args, **kw):
        super().update(*args, **kw)
        self.save()
        self.notify(self)


def register(router: APIRouter, data: Path, lock: asyncio.Lock, source: Callable, probe: Callable, rel: Callable,
             render_edit: Callable, mix_preview: Callable | None = None):
    """Gắn API bản dựng vào router /api/post. render_edit(job, clips_json, audio_json, sources, folder) chạy đồng bộ.
    mix_preview(edit, sources, dst) (#118) ghi tiếng xem trước = bản trộn của bản xuất; None = xem trước dùng tiếng clip."""
    root = data / 'post'
    root.mkdir(parents=True, exist_ok=True)
    events: dict[str, Events] = {}
    tasks: set = set()
    mixing: dict[str, asyncio.Task] = {}  # bản dựng → việc trộn tiếng xem trước đang chạy
    mix_failed: dict[str, str] = {}  # băm → lỗi: xem trước quay về tiếng clip
    analyzing: dict[str, asyncio.Task] = {}  # bản dựng → job phân tích đang chạy (#140: tin chat chờ đúng job này)

    for path in root.glob('*/render-*/job.json'):  # dịch vụ vừa khởi động: job đang dở không còn ai chạy
        job = json.loads(path.read_text())
        if job.get('status') in ('queued', 'running'):
            job.update(status='interrupted', updated=time.time())
            write_json(path, job)

    def folder(edit_id: str) -> Path:
        f = root / edit_id
        if not ID.match(edit_id) or not (f / 'edit.json').is_file():
            raise HTTPException(404, 'Không có bản dựng này')
        return f

    def load(edit_id: str) -> Edit:
        return Edit.model_validate_json((folder(edit_id) / 'edit.json').read_text())

    def log_of(edit_id: str) -> Events:
        if edit_id not in events:
            events[edit_id] = Events(folder(edit_id) / 'events.jsonl')
        return events[edit_id]

    def measured(op: Op, edit: Edit) -> Op:
        if isinstance(op, CaptionFromWords) and not op.words:
            path = root / edit.id / 'analysis.json'
            if not path.is_file():
                raise OpError('caption.from_words: chưa phân tích bản dựng, gọi POST /analyze trước')
            op = op.model_copy(update={'words': words_on_timeline(edit, json.loads(path.read_text()))})
        elif isinstance(op, ClipAdd):
            try:
                path = source(op.src)
            except HTTPException as exc:
                raise OpError(f'clip.add: {exc.detail}')
            op = op.model_copy(update={'dur': round(probe(path), 3)})
        elif isinstance(op, BrollAdd):
            try:
                path = source(op.src)
            except HTTPException as exc:
                raise OpError(f'broll.add: {exc.detail}')
            op = op.model_copy(update={'dur': round(probe(path), 3)})
        elif isinstance(op, AudioSet) and op.music:
            import audio_bed
            if op.music not in audio_bed.catalog():  # như /api/post/render: từ chối ngay, không để render hỏng muộn
                raise OpError(f'audio.set: không có bài nhạc {op.music}')
        return op

    @router.post('/edits')
    async def create(req: EditIn):
        edit = Edit(id=uuid.uuid4().hex[:10], meta=req.meta)
        try:
            for c in req.clips:
                edit = apply(edit, measured(ClipAdd(op='clip.add', src=c.src, in_=c.in_, out=c.out), edit))
        except OpError as exc:
            raise HTTPException(422, str(exc))
        f = root / edit.id
        f.mkdir(parents=True)
        write_json(f / 'base.json', dump(edit))
        write_json(f / 'edit.json', dump(edit))
        (f / 'ops.jsonl').touch()
        if edit.clips:
            auto_analyze(edit.id)
        return dump(edit)

    @router.get('/edits/{edit_id}')
    async def show(edit_id: str):
        return dump(load(edit_id))

    def words_of(edit_id: str) -> dict[str, list[dict]]:
        p = folder(edit_id) / 'analysis.json'
        if not p.is_file():
            return {}
        return {c.get('src', ''): c.get('words', []) for c in json.loads(p.read_text()).get('clips', [])}

    def plan(edit_id: str, ops: list[Op]) -> list[tuple[Op, dict]]:
        """Tính trước các thao tác trên bản dựng hiện tại, chưa ghi gì; thao tác sai thì ném OpError (không áp nửa vời)."""
        f = folder(edit_id)
        edit = load(edit_id)
        base = Edit.model_validate_json((f / 'base.json').read_text())
        effective = []  # các thao tác còn hiệu lực (sau khi trừ undo), để hoàn tác bằng cách phát lại
        for line in (f / 'ops.jsonl').read_text().splitlines():
            op = OP.validate_python(json.loads(line)['op'])
            effective.pop() if isinstance(op, Undo) else effective.append(op)
        done = []
        for op in ops:
            if isinstance(op, Undo):
                if not effective:
                    raise OpError('undo: không còn thao tác nào để lùi')
                effective.pop()
                rev = edit.rev
                edit = base
                for old in effective:
                    edit = apply(edit, old)
                edit = edit.model_copy(update={'rev': rev})
            else:
                op = measured(op, edit)
                if isinstance(op, ClipTrim):
                    speech_guard(op, pick(edit.clips, op.index, 'clip.trim'), words_of(edit_id))
                elif isinstance(op, ClipAdd) and (op.in_ or op.out is not None):  # #120: mép nối không giữa chữ
                    speech_guard(ClipTrim(op='clip.trim', index=0, in_=op.in_ or None, out=op.out),
                                 Clip(src=op.src, in_=op.in_, out=op.out or op.dur, dur=op.dur), words_of(edit_id))
                edit = apply(edit, op)
                effective.append(op)
            edit.rev += 1
            done.append((op, dump(edit)))
        return done

    def commit(edit_id: str, done: list[tuple[Op, dict]], by: str, **extra) -> dict:
        """Ghi các thao tác đã tính bằng plan() vào ops.jsonl + edit.json, phát sự kiện op cho từng cái.
        extra (agent, #109): {item, use} của mục thư viện sinh ra thao tác, đi kèm sự kiện op."""
        f = folder(edit_id)
        at = time.strftime('%Y-%m-%dT%H:%M:%S%z')
        with (f / 'ops.jsonl').open('a') as out:
            for op, state in done:
                out.write(json.dumps({'rev': state['rev'], 'op': op.model_dump(by_alias=True), 'at': at, 'by': by},
                                     ensure_ascii=False) + '\n')
        write_json(f / 'edit.json', done[-1][1])
        log = log_of(edit_id)
        for op, state in done:
            log.emit('op', {'rev': state['rev'], 'op': op.model_dump(by_alias=True), 'edit': state, 'by': by, **extra})
        if any(isinstance(op, ClipAdd) for op, _ in done):
            auto_analyze(edit_id)
        return done[-1][1]

    @router.post('/edits/{edit_id}/ops')
    async def ops(edit_id: str, req: OpsIn):
        try:
            done = plan(edit_id, req.ops)
        except OpError as exc:
            raise HTTPException(422, str(exc))
        return commit(edit_id, done, req.by)

    @router.post('/edits/{edit_id}/events')
    async def say(edit_id: str, req: EventIn):
        log_of(edit_id).emit(req.type, {'text': req.text})
        return {'ok': True}

    @router.get('/edits/{edit_id}/stream')
    async def stream(edit_id: str, last_event_id: Optional[str] = Header(None)):
        log = log_of(edit_id)
        after = int(last_event_id) if last_event_id and last_event_id.isdigit() else 0
        return StreamingResponse(log.stream(after), media_type='text/event-stream',
                                 headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

    async def run(job: DiskJob, edit: Edit, sources: list[Path], log: Events):
        async with lock:  # khoá render chung với /api/post/render: một job nặng một lúc
            job.update(status='running', started=time.time(), updated=time.time())
            try:
                final = await asyncio.to_thread(render_edit, job, edit, sources, job.path.parent)
                job.update(status='done', stage='Xong', progress=1.0, file=rel(final), finished=time.time(),
                           updated=time.time())
                log.emit('done', {'job': job['id'], 'file': job['file']})
            except Exception as exc:
                traceback.print_exc()
                job.update(status='failed', error=str(exc)[-400:], finished=time.time(), updated=time.time())
                log.emit('error', {'job': job['id'], 'error': job['error']})

    def start_render(edit_id: str, quality: str = 'draft') -> tuple[DiskJob, asyncio.Task]:
        draft = quality == 'draft'
        edit = load(edit_id)
        if not edit.clips:
            raise HTTPException(422, 'Bản dựng chưa có clip nào')
        sources = [source(c.src) for c in edit.clips]
        log = log_of(edit_id)
        loop = asyncio.get_running_loop()

        said = [0]  # số cảnh báo (notes) đã phát thành sự kiện step

        def notify(j: dict):
            for text in j.get('notes', [])[said[0]:]:
                loop.call_soon_threadsafe(log.emit, 'step', {'job': j['id'], 'text': text})
            said[0] = len(j.get('notes', []))
            if j.get('status') == 'running':
                loop.call_soon_threadsafe(log.emit, 'render', {'job': j['id'], 'progress': j.get('progress', 0.0),
                                                               'stage': j.get('stage', ''), 'frame': j.get('frame')})

        job_id = uuid.uuid4().hex[:10]
        out = root / edit_id / f'render-{job_id}'
        out.mkdir()
        job = DiskJob(out / 'job.json', notify, id=job_id, edit=edit_id, rev=edit.rev, quality=quality,
                      status='queued', stage='Chờ', progress=0.0, file=None, frame=None, draft=draft, error='',
                      notes=[], audio=None, created=time.time(), updated=time.time(), started=None, finished=None)
        task = asyncio.create_task(run(job, edit, sources, log))
        tasks.add(task)
        task.add_done_callback(tasks.discard)
        return job, task

    @router.post('/edits/{edit_id}/render')
    async def render(edit_id: str, opts: Optional[RenderOpts] = None):
        job, _ = start_render(edit_id, 'draft' if opts and opts.draft else 'final')
        return {'id': job['id'], 'status': job['status']}

    async def analyze_job(edit_id: str, sources: list[Path], srcs: list[str], log: Events) -> bool:
        import post_analyze
        # chạy lặng (#140): bước "Đang chép lời…" không vào khung chat; lượt chat cần lời thoại tự báo khi phải chờ
        async with lock:  # chung khoá với render: một job nặng một lúc
            try:
                result = await asyncio.to_thread(post_analyze.analyze_edit, sources, srcs,
                                                 folder(edit_id) / 'analysis.json', lambda text: None)
                log.emit('done', {'analysis': True, 'clips': len(result['clips'])})
                return True
            except Exception as exc:
                traceback.print_exc()
                log.emit('error', {'analysis': True, 'error': str(exc)[-400:]})
                return False

    def analysed(edit_id: str) -> bool:
        """analysis.json có đủ mọi clip (theo nguồn) của bản dựng hiện tại."""
        path = folder(edit_id) / 'analysis.json'
        have = {c.get('src') for c in json.loads(path.read_text()).get('clips', [])} if path.is_file() else set()
        return {c.src for c in load(edit_id).clips} <= have

    async def analyze_loop(edit_id: str, force: bool):
        """Phân tích tới khi analysis.json đủ mọi clip hiện tại (clip thêm trong lúc chạy thì chạy tiếp cho nó);
        post_analyze.analyze_edit dùng lại kết quả của file đã phân tích nên chỉ clip mới qua Whisper."""
        while force or not analysed(edit_id):
            force = False
            srcs = [c.src for c in load(edit_id).clips]
            try:
                sources = [source(s) for s in srcs]
            except HTTPException as exc:
                log_of(edit_id).emit('error', {'analysis': True, 'error': str(exc.detail)})
                return
            if not srcs or not await analyze_job(edit_id, sources, srcs, log_of(edit_id)):
                return

    def start_analyze(edit_id: str, force: bool = True) -> asyncio.Task:
        """Job phân tích của bản dựng: đang chạy thì trả đúng job đó (không chạy lại). force=False: đã đủ thì xong ngay."""
        edit = load(edit_id)
        if not edit.clips:
            raise HTTPException(422, 'Bản dựng chưa có clip nào')
        for c in edit.clips:
            source(c.src)  # thiếu file nguồn: báo ngay cho POST /analyze như trước
        task = analyzing.get(edit_id)
        if task is None or task.done():
            task = analyzing[edit_id] = asyncio.create_task(analyze_loop(edit_id, force))
            tasks.add(task)
            task.add_done_callback(tasks.discard)
        return task

    def auto_analyze(edit_id: str):
        if os.environ.get('POST_AUTO_ANALYZE', '1') != '0':
            start_analyze(edit_id, force=False)

    @router.post('/edits/{edit_id}/analyze')
    async def analyze(edit_id: str):
        start_analyze(edit_id)
        return {'status': 'queued', 'clips': len(load(edit_id).clips)}

    @router.get('/edits/{edit_id}/analysis')
    async def analysis(edit_id: str):
        path = folder(edit_id) / 'analysis.json'
        if not path.is_file():
            raise HTTPException(404, 'Bản dựng chưa phân tích')
        return json.loads(path.read_text())

    def mix_now(edit_id: str) -> tuple[str, Path, Edit, list[Path]] | None:
        """(băm, file, bản dựng, nguồn) bản trộn của bản dựng hiện tại; None khi chưa có clip hoặc thiếu file nguồn."""
        edit = load(edit_id)
        try:
            sources = [source(c.src) for c in edit.clips]
            key = audio_key(edit, sources) if edit.clips else ''
        except (HTTPException, OSError):
            return None
        return (key, folder(edit_id) / 'preview-audio' / f'{key}.m4a', edit, sources) if key else None

    async def mix_loop(edit_id: str):
        """Trộn tiếng xem trước tới khi khớp bản dựng hiện tại (op mới trong lúc trộn thì trộn tiếp bản mới nhất)."""
        while True:
            now = mix_now(edit_id)
            if now is None or now[1].is_file() or now[0] in mix_failed:
                return
            key, dst, edit, sources = now
            dst.parent.mkdir(exist_ok=True)
            async with lock:  # chung khoá với render: một việc nặng một lúc (Whisper khi hạ nhạc / chime)
                t0 = time.time()
                try:
                    job = await asyncio.to_thread(mix_preview, edit, sources, dst)
                except Exception as exc:
                    traceback.print_exc()
                    mix_failed[key] = str(exc)[-300:]
                    log_of(edit_id).emit('audio', {'key': key, 'rev': edit.rev, 'error': mix_failed[key]})
                    continue
            for old in sorted(dst.parent.glob('*.m4a'), key=lambda p: p.stat().st_mtime, reverse=True)[KEEP_MIXES:]:
                old.unlink(missing_ok=True)
            log_of(edit_id).emit('audio', {'key': key, 'rev': edit.rev, 'ms': round((time.time() - t0) * 1000),
                                           'master': (job.get('audio') or {}).get('master'), 'notes': job.get('notes', [])})

    def kick_mix(edit_id: str) -> asyncio.Task | None:
        if mix_preview is None:
            return None
        task = mixing.get(edit_id)
        if task is None or task.done():
            task = mixing[edit_id] = asyncio.create_task(mix_loop(edit_id))
            tasks.add(task)
            task.add_done_callback(tasks.discard)
        return task

    def preview_mix(edit_id: str) -> str:
        """Tiếng cho index.html: bản trộn khớp bản dựng; đang trộn thì giữ bản trộn cũ; chưa có hoặc lỗi thì ''."""
        now = mix_now(edit_id) if mix_preview else None
        if now is None:
            return ''
        key, dst = now[:2]
        if dst.is_file():
            return f'audio/{dst.name}'
        kick_mix(edit_id)
        if key in mix_failed:
            return ''
        old = sorted(dst.parent.glob('*.m4a'), key=lambda p: p.stat().st_mtime, reverse=True)
        return f'audio/{old[0].name}' if old else ''

    def fx_view(edit_id: str, edit: Edit) -> tuple[Edit, list]:
        """#92: bản dựng như bản xuất thấy (clip có hiệu ứng → file phái sinh, chưa dựng) + việc cần dựng."""
        import clip_fx
        if not any(clip_fx.active(c) for c in edit.clips):
            return edit, []
        shown, _, todo = clip_fx.plan(edit, [source(c.src) for c in edit.clips], folder(edit_id) / 'fx')
        return shown, todo

    @router.get('/edits/{edit_id}/preview/{name:path}')
    async def preview(edit_id: str, name: str):
        """Bản xem trước (#107): cùng composition với bản xuất, dựng lại mỗi lần gọi nên luôn theo rev hiện tại."""
        import audio_bed
        import clip_fx
        import post_hf
        edit = load(edit_id)
        if name in ('', 'index.html'):
            if not edit.clips:
                raise HTTPException(404, 'Bản dựng chưa có clip')
            shown = fx_view(edit_id, edit)[0]
            return HTMLResponse(post_hf.preview_html(shown, preview_mix(edit_id)), headers={'Cache-Control': 'no-store'})
        if name == 'audio.m4a':  # #118: chờ trộn xong rồi trả bản trộn của bản dựng hiện tại
            task = kick_mix(edit_id)
            if task is not None:
                await asyncio.shield(task)
            now = mix_now(edit_id)
            if now is None or not now[1].is_file():
                raise HTTPException(503, 'Chưa trộn được tiếng xem trước: ' + (mix_failed.get(now[0], '') if now else ''))
            return FileResponse(now[1], media_type='audio/mp4', headers={'X-Mix-Key': now[0]})
        m = re.fullmatch(r'audio/([0-9a-f]{12})\.m4a', name)
        if m:
            path = folder(edit_id) / 'preview-audio' / f'{m[1]}.m4a'
            if not path.is_file():
                raise HTTPException(404, 'Bản trộn này đã bị dọn')
            return FileResponse(path, media_type='audio/mp4')
        shown, todo = fx_view(edit_id, edit) if name.startswith('clips/') else (edit, [])
        for i, c in enumerate(shown.clips):
            if name == post_hf.clip_name(i, c.src):
                job = next((t for t in todo if str(t[2]) == c.src), None)
                if job is not None:  # #92: clip có hiệu ứng, dựng file phái sinh lần đầu (ffmpeg, vài giây)
                    return FileResponse(await asyncio.to_thread(clip_fx.ensure, *job), media_type='video/mp4')
                return FileResponse(source(c.src), media_type='video/mp4')
        for i, b in enumerate(edit.broll):
            if name == post_hf.broll_name(i, b.src):
                return FileResponse(source(b.src), media_type='video/mp4')
        song = audio_bed.catalog().get(name.removeprefix('music/')) if name.startswith('music/') else None
        if song:
            return FileResponse(audio_bed.LIBRARY / song['file'])
        found = post_hf.preview_asset(name)
        if isinstance(found, str):
            return Response(found, media_type='text/html')
        if found is None:
            raise HTTPException(404, 'Không có tài nguyên này')
        return FileResponse(found)

    @router.get('/jobs')
    async def jobs():
        found = [json.loads(p.read_text()) for p in root.glob('*/render-*/job.json')]
        return {'jobs': sorted(found, key=lambda j: j.get('created', 0), reverse=True)}

    import post_agent
    post_agent.register(router, root, post_agent.Hooks(folder=folder, load=load, log_of=log_of, plan=plan,
                                                       commit=commit, start_render=start_render,
                                                       start_analyze=start_analyze, analysed=analysed, data=data))
