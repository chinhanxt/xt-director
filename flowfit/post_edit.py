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
import shutil
import time
import traceback
import uuid
from pathlib import Path
from types import SimpleNamespace
from typing import Annotated, Any, Callable, Literal, Optional, Union

from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import FileResponse, HTMLResponse, Response, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, field_validator, model_serializer, model_validator

import export_receipt

MIN_KEEP = 0.2  # giống post_render: clip sau khi cắt còn ít nhất chừng này giây
# Kiểu nối (#120). cut / lien: không chồng hình. Các kiểu còn lại chồng hai clip `dur` giây (mặc định ở JOIN_DUR);
# fade + XFADE_JOINS vẽ được bằng ffmpeg, kiểu khác vẽ ở HyperFrames trên lớp clip (post_hf.clip_layer), xem trước y như bản xuất.
# #141 thêm push, slide, wipe, mask, morph, glitch, spin (spin như zoom: tối đa 1 lần mỗi video).
# #229 thêm dissolve, fadeblack, slideleft, smoothleft, circleopen: ffmpeg xfade vẽ thẳng (ghép nhanh, không HyperFrames).
JoinType = Literal['cut', 'fade', 'lien', 'blur', 'fade-through', 'flash', 'light-leak', 'whip', 'iris', 'zoom',
                   'push', 'slide', 'wipe', 'mask', 'morph', 'glitch', 'spin',
                   'dissolve', 'fadeblack', 'slideleft', 'smoothleft', 'circleopen']
JOIN_DUR = {'fade': 0.25, 'blur': 0.35, 'fade-through': 0.5, 'flash': 0.4, 'light-leak': 0.6, 'whip': 0.3, 'iris': 0.5,
            'zoom': 0.5, 'push': 0.4, 'slide': 0.45, 'wipe': 0.4, 'mask': 0.5, 'morph': 0.5, 'glitch': 0.3,
            'spin': 0.5, 'dissolve': 0.4, 'fadeblack': 0.5, 'slideleft': 0.4, 'smoothleft': 0.4,
            'circleopen': 0.5}  # fade không ghi dur = 0,25 s như bản dựng cũ
ONCE = ('zoom', 'spin')  # kiểu nối tối đa 1 lần mỗi video (tránh chuyển động lặp)
# kiểu nối ffmpeg vẽ được: tên kiểu = transition của bộ lọc xfade (bản xuất không qua HyperFrames)
XFADE_JOINS = ('fade', 'dissolve', 'fadeblack', 'slideleft', 'smoothleft', 'circleopen')
HF_JOINS = frozenset(JOIN_DUR) - set(XFADE_JOINS)  # kiểu nối cần lớp clip HyperFrames
SMOOTH = 'fade'  # kiểu nối mặc định khi không ai chỉ định (người dùng 29/10: không cắt cứng)
SMOOTH_DUR = 0.3
SMOOTH_ALT = 'blur'  # thay khi mặc định sẽ lặp quá 2 lần liền (rồi tới fade-through)
AUDIO_XFADE = 0.2  # crossfade tiếng ở mọi chỗ nối (giây)
# edit.json → render(): mọi kiểu chồng hình là 'fade' (xfade) của render(), kiểu vẽ cụ thể ở ClipIn.transition
JOIN_TO_RENDER = {'cut': 'cut', 'lien': 'trim', **{t: 'fade' for t in JOIN_DUR}}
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


class Speed(Model):  # #92: một đoạn [t0, t1] (mốc file gốc) chạy rate lần tốc độ gốc; tiếng tắt hoặc giữ cao độ
    t0: float = Field(ge=0)
    t1: float = Field(gt=0)
    rate: float = Field(ge=0.6, le=1.5)  # < 1 chậm, > 1 nhanh (#221: Khoe đồ nhanh tăng tốc 1,15)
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
    tr: str = ''  # bản dịch người dùng đưa / duyệt (K12 song ngữ); trống = chỉ dòng tiếng Việt


def drop_none_box(out):
    if isinstance(out, dict):
        for k in ('box', 'lane', 'keys'):  # #175: lane chưa đặt cũng không ghi; #174: keys cũng vậy
            if out.get(k, 0) is None:
                out.pop(k)
    return out


LANE = Field(None, ge=0, le=20)  # #175: hàng con trong track (0 = trên cùng) đã kéo tới; None = tự xếp theo giờ


class Box(Model):
    """#154: khung đặt của hiệu ứng / chữ / lớp chồng theo tỉ lệ khung 0–1: x, y = tâm, w, h = cỡ, rot = độ xoay."""
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    w: float = Field(ge=0.02, le=1.5)
    h: float = Field(ge=0.02, le=1.5)
    rot: float = Field(0.0, ge=-180, le=180)


class Key(Model):
    """#174: chỗ của hiệu ứng ở mốc t (giây trên timeline). Giữa hai key cùng cảnh: nội suy; qua chỗ nối clip hoặc tới
    key `cut` (cắt cảnh trong một clip): nhảy."""
    t: float = Field(ge=0)
    box: Box
    cut: bool = False


def sorted_keys(keys):
    return None if keys is None else sorted(keys, key=lambda k: k.t)


class Text(Model):
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    text: str = Field(min_length=1)
    style: dict = {}
    pos: str = ''
    track: str = ''  # #143: id track chữ; '' = track chữ đầu tiên
    box: Optional[Box] = None  # #154: không có = chỗ theo pos như cũ
    lane: Optional[int] = LANE

    @model_serializer(mode='wrap')
    def _short(self, handler):  # chưa đặt khung: edit.json giữ dạng cũ
        return drop_none_box(handler(self))


class Fx(Model):
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    block: str = Field(min_length=1)
    params: dict = {}
    track: str = ''  # #154: id track hiệu ứng; '' = track hiệu ứng đầu tiên
    box: Optional[Box] = None  # #154: không có = chỗ vẽ sẵn trong khối
    lane: Optional[int] = LANE
    keys: Optional[list[Key]] = None  # #174: box theo thời gian (vòng khoanh bám vật); không có = box đứng yên

    @field_validator('keys')
    @classmethod
    def _sort(cls, v):
        return sorted_keys(v)

    @model_serializer(mode='wrap')
    def _short(self, handler):
        return drop_none_box(handler(self))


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


# --- Track (#143): timeline nhiều lớp kiểu CapCut ---
# Track video chính giữ như cũ (clips + joins); track chữ chứa texts, track overlay chứa ảnh / video chồng, track audio
# chứa mục tiếng (nhạc, SFX, lồng tiếng). Phụ đề và hiệu ứng vẫn một hàng riêng. Bản dựng cũ (chưa có tracks) tự chuyển
# khi mở: audio.music / whoosh / chime thành mục tiếng; edit.audio luôn phản chiếu mục tiếng (agent, thư viện đọc như cũ).
TrackKind = Literal['video', 'overlay', 'text', 'audio', 'fx']
TRACK_NAME = {'video': 'Video', 'overlay': 'Video chồng', 'text': 'Chữ', 'audio': 'Âm thanh', 'fx': 'Hiệu ứng'}
WHOOSH = 'whoosh-reverse-1s'  # như audio_bed.plan: whoosh kết thúc ở chỗ nối, chime sau câu thoại cuối
CTA_SOUND = 'cash-register-cha-ching'
# volume_db của whoosh / chime so với mức chuẩn SFX (audio_bed: SFX 8, whoosh 8, CTA 6 dB dưới giọng)
WHOOSH_DB, CTA_DB = 0.0, 2.0
MUSIC_FADE = (0.3, 1.2)  # audio_bed.music_bed: mờ vào / ra của nhạc nền
MUSIC_DUCK_DB = -6.0  # = −audio_bed.DUCK_DB (test giữ hai số khớp)


class Track(Model):
    id: str = Field(pattern=r'^[a-z]+(-\d+)?$')
    kind: TrackKind
    name: str = ''
    muted: bool = False  # audio: tắt tiếng · video chồng / chữ: ẩn
    locked: bool = False  # khoá: không kéo / sửa tay trên timeline
    volume_db: float = Field(0.0, ge=-30, le=12)  # audio: cộng vào mọi mục tiếng của track


class Sound(Model):
    """Mục tiếng trên track audio. Mức = mức chuẩn theo loại (nhạc 18 dB, SFX 12 dB dưới giọng, voice ngang giọng)
    + volume_db (+ volume_db của track). anchor: 'cuts' = đặt ở mọi chỗ nối (whoosh cũ), 'cta' = sau câu thoại cuối
    (chime cũ); t0 của mục có anchor tính lại lúc trộn, kéo tay thì bỏ anchor."""
    track: str = 'audio-1'
    src: str = Field(min_length=1)  # id trong assets/audio/cc0/catalog.json, hoặc file tiếng / video trên máy
    kind: Literal['music', 'sfx', 'voice'] = 'sfx'
    name: str = ''
    t0: float = Field(0.0, ge=0)
    in_: float = Field(0.0, alias='in', ge=0)
    out: Optional[float] = Field(None, gt=0)  # None = hết file
    dur: float = 0.0  # độ dài file gốc (server đo lúc thêm)
    loop: bool = False  # lặp tới hết video (nhạc nền)
    volume_db: float = Field(0.0, ge=-30, le=12)
    fade_in: float = Field(0.0, ge=0, le=10)
    fade_out: float = Field(0.0, ge=0, le=10)
    duck: bool = False  # tự hạ khi có thoại (nhạc)
    duck_db: float = Field(MUSIC_DUCK_DB, ge=-30, le=0)
    anchor: Literal['', 'cuts', 'cta'] = ''
    lane: Optional[int] = LANE

    @model_serializer(mode='wrap')
    def _short(self, handler):
        return drop_none_box(handler(self))


class Overlay(Model):
    """Ảnh / video chồng lên khung (B-roll, picture-in-picture). x, y = tâm, w = bề rộng, theo tỉ lệ khung 0..1."""
    track: str = 'overlay-1'
    src: str = Field(min_length=1)
    kind: Literal['image', 'video'] = 'image'
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    in_: float = Field(0.0, alias='in', ge=0)  # video: điểm vào trên file gốc
    x: float = Field(0.5, ge=0, le=1)
    y: float = Field(0.5, ge=0, le=1)
    w: float = Field(0.4, ge=0.05, le=1)
    opacity: float = Field(1.0, ge=0, le=1)
    fade_in: float = Field(0.0, ge=0, le=5)
    fade_out: float = Field(0.0, ge=0, le=5)
    rot: float = Field(0.0, ge=-180, le=180)  # #154: độ xoay
    lane: Optional[int] = LANE

    @model_serializer(mode='wrap')
    def _short(self, handler):
        return drop_none_box(handler(self))


def default_tracks() -> list[Track]:
    """#154: như CapCut, nhạc nền và hiệu ứng âm thanh mặc định nằm hai track riêng; hiệu ứng hình có track riêng."""
    return [Track(id='text-1', kind='text', name='Chữ'), Track(id='video', kind='video', name='Video'),
            Track(id='fx-1', kind='fx', name='Hiệu ứng'), Track(id='audio-1', kind='audio', name='Nhạc'),
            Track(id='audio-2', kind='audio', name='Hiệu ứng âm thanh')]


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
    tracks: list[Track] = []  # #143; rỗng = bản dựng cũ, tự chuyển khi mở
    sounds: list[Sound] = []
    overlays: list[Overlay] = []
    broll: list[Broll] = []  # #92

    @model_serializer(mode='wrap')
    def _short(self, handler):  # bản dựng không có B-roll giữ nguyên dạng edit.json cũ
        out = handler(self)
        if not out.get('broll'):
            out.pop('broll', None)
        return out

    @model_validator(mode='after')
    def _tracks(self):
        if not self.tracks:
            self.tracks = default_tracks()
            legacy_sounds(self)
        settle(self)
        return self


def first_track(e: 'Edit', kind: str) -> Optional[Track]:
    return next((t for t in e.tracks if t.kind == kind), None)


def sound_track(e: 'Edit', kind: str) -> Optional[Track]:
    """#154: track mặc định của mục tiếng: nhạc → track âm thanh đầu, SFX / lồng tiếng → track âm thanh thứ hai
    (track "Hiệu ứng âm thanh" của bản dựng mới); bản dựng chỉ có một track âm thanh thì dùng track đó."""
    audio = [t for t in e.tracks if t.kind == 'audio']
    if not audio:
        return None
    return audio[0] if kind == 'music' or len(audio) == 1 else audio[1]


def legacy_sounds(e: 'Edit'):
    """audio.music / whoosh / chime của bản dựng cũ → mục tiếng trên track audio đầu tiên, cùng mức như trước."""
    a = e.audio
    tr = sound_track(e, 'sfx').id
    if a.music:
        e.sounds.append(Sound(track=sound_track(e, 'music').id, src=a.music, kind='music', loop=True, volume_db=max(-30.0, min(12.0, a.volume_db)),
                              fade_in=MUSIC_FADE[0], fade_out=MUSIC_FADE[1], duck=a.duck))
    if a.whoosh:
        e.sounds.append(Sound(track=tr, src=WHOOSH, anchor='cuts', volume_db=WHOOSH_DB))
    if a.chime:
        e.sounds.append(Sound(track=tr, src=CTA_SOUND, anchor='cta', volume_db=CTA_DB))
    for c in a.sfx:  # SFX theo mốc của #141
        e.sounds.append(Sound(track=tr, src=c.id, t0=c.at, volume_db=c.gain_db))


def cue_sounds(e: 'Edit') -> list['Sound']:
    """Mục SFX đặt tay (không bám chỗ nối / CTA) theo thứ tự thời gian = edit.audio.sfx của #141 (sfx.remove index)."""
    return sorted((s for s in e.sounds if s.kind == 'sfx' and not s.anchor), key=lambda s: s.t0)


def settle(e: 'Edit'):
    """Giữ bất biến: chữ nằm trên track chữ có thật; edit.audio phản chiếu nhạc / whoosh / chime của mục tiếng."""
    text = first_track(e, 'text')
    ids = {t.id for t in e.tracks if t.kind == 'text'}
    for t in e.texts:
        if t.track not in ids and text is not None:
            t.track = text.id
    if first_track(e, 'fx') is None:  # #154: bản dựng #143 chưa có track hiệu ứng → thêm ngay sau track Video
        at = next((i + 1 for i, t in enumerate(e.tracks) if t.kind == 'video'), len(e.tracks))
        e.tracks.insert(at, Track(id='fx-1', kind='fx', name=TRACK_NAME['fx']))
    fx = {t.id for t in e.tracks if t.kind == 'fx'}
    for f in e.fx:
        if f.track not in fx:
            f.track = first_track(e, 'fx').id
    music = next((s for s in e.sounds if s.kind == 'music'), None)
    e.audio.music = music.src if music else ''
    if music:
        e.audio.volume_db, e.audio.duck = max(-20.0, min(20.0, music.volume_db)), music.duck
    e.audio.whoosh = any(s.anchor == 'cuts' for s in e.sounds)
    e.audio.chime = any(s.anchor == 'cta' for s in e.sounds)
    e.audio.sfx = [Cue(id=s.src, at=s.t0, gain_db=max(-12.0, min(6.0, s.volume_db))) for s in cue_sounds(e)]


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
    track: str = ''  # #143: '' = track chữ đầu tiên
    box: Optional[Box] = None


class TextUpdate(Op):
    op: Literal['text.update']
    index: int
    t0: Optional[float] = Field(None, ge=0)
    t1: Optional[float] = Field(None, ge=0)
    text: Optional[str] = Field(None, min_length=1)
    style: Optional[dict] = None
    pos: Optional[str] = None
    track: Optional[str] = None
    box: Optional[Box] = None
    lane: Optional[int] = LANE


class TextRemove(Op):
    op: Literal['text.remove']
    index: int


class FxAdd(Op):
    op: Literal['fx.add']
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    block: str = Field(min_length=1)
    params: dict = {}
    track: str = ''  # #154: '' = track hiệu ứng đầu tiên
    box: Optional[Box] = None
    keys: Optional[list[Key]] = None  # #174


class FxUpdate(Op):
    op: Literal['fx.update']
    index: int
    t0: Optional[float] = Field(None, ge=0)
    t1: Optional[float] = Field(None, ge=0)
    block: Optional[str] = Field(None, min_length=1)
    params: Optional[dict] = None
    track: Optional[str] = None
    box: Optional[Box] = None
    lane: Optional[int] = LANE
    keys: Optional[list[Key]] = None  # #174: [] = bỏ keys; chỉ gửi box (không keys) cũng bỏ keys: box đứng yên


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


class TrackAdd(Op):
    op: Literal['track.add']
    kind: Literal['overlay', 'text', 'audio', 'fx']
    name: str = ''
    id: str = ''  # server tự đặt <kind>-<n> khi bỏ trống


class TrackRemove(Op):
    op: Literal['track.remove']
    id: str


class TrackSet(Op):
    op: Literal['track.set']
    id: str
    name: Optional[str] = None
    muted: Optional[bool] = None
    locked: Optional[bool] = None
    volume_db: Optional[float] = Field(None, ge=-30, le=12)


class AudioAdd(Op):
    op: Literal['audio.add']
    track: str = ''  # '' = track âm thanh đầu tiên
    src: str = Field(min_length=1)
    kind: Optional[Literal['music', 'sfx', 'voice']] = None  # bỏ trống: nhạc trong catalog = music, còn lại sfx
    name: str = ''
    t0: float = Field(0.0, ge=0)
    in_: float = Field(0.0, alias='in', ge=0)
    out: Optional[float] = Field(None, gt=0)
    loop: Optional[bool] = None  # bỏ trống: nhạc lặp tới hết video
    volume_db: float = Field(0.0, ge=-30, le=12)
    fade_in: Optional[float] = Field(None, ge=0, le=10)
    fade_out: Optional[float] = Field(None, ge=0, le=10)
    duck: Optional[bool] = None  # bỏ trống: nhạc tự hạ khi có thoại
    duck_db: float = Field(MUSIC_DUCK_DB, ge=-30, le=0)
    dur: float = 0.0  # server tự điền


class AudioUpdate(Op):
    op: Literal['audio.update']
    index: int
    track: Optional[str] = None
    src: Optional[str] = Field(None, min_length=1)
    name: Optional[str] = None
    t0: Optional[float] = Field(None, ge=0)
    in_: Optional[float] = Field(None, alias='in', ge=0)
    out: Optional[float] = Field(None, gt=0)
    loop: Optional[bool] = None
    volume_db: Optional[float] = Field(None, ge=-30, le=12)
    fade_in: Optional[float] = Field(None, ge=0, le=10)
    fade_out: Optional[float] = Field(None, ge=0, le=10)
    duck: Optional[bool] = None
    duck_db: Optional[float] = Field(None, ge=-30, le=0)
    dur: Optional[float] = None  # server tự điền khi đổi src
    lane: Optional[int] = LANE


class AudioRemove(Op):
    op: Literal['audio.remove']
    index: int


class OverlayAdd(Op):
    op: Literal['overlay.add']
    track: str = ''  # '' = track video chồng đầu tiên (chưa có thì tự thêm)
    src: str = Field(min_length=1)
    t0: float = Field(ge=0)
    t1: float = Field(ge=0)
    in_: float = Field(0.0, alias='in', ge=0)
    x: float = Field(0.5, ge=0, le=1)
    y: float = Field(0.5, ge=0, le=1)
    w: float = Field(0.4, ge=0.05, le=1)
    opacity: float = Field(1.0, ge=0, le=1)
    fade_in: float = Field(0.0, ge=0, le=5)
    fade_out: float = Field(0.0, ge=0, le=5)
    rot: float = Field(0.0, ge=-180, le=180)
    kind: Optional[Literal['image', 'video']] = None  # server tự điền theo đuôi file


class OverlayUpdate(Op):
    op: Literal['overlay.update']
    index: int
    track: Optional[str] = None
    t0: Optional[float] = Field(None, ge=0)
    t1: Optional[float] = Field(None, ge=0)
    in_: Optional[float] = Field(None, alias='in', ge=0)
    x: Optional[float] = Field(None, ge=0, le=1)
    y: Optional[float] = Field(None, ge=0, le=1)
    w: Optional[float] = Field(None, ge=0.05, le=1)
    opacity: Optional[float] = Field(None, ge=0, le=1)
    fade_in: Optional[float] = Field(None, ge=0, le=5)
    fade_out: Optional[float] = Field(None, ge=0, le=5)
    rot: Optional[float] = Field(None, ge=-180, le=180)
    box: Optional[Box] = None  # #154: khung chung → x, y, w, rot (cao theo tỉ lệ ảnh)
    lane: Optional[int] = LANE


class OverlayRemove(Op):
    op: Literal['overlay.remove']
    index: int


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


# --- Thao tác #92: hình / thời gian trên clip, J/L-cut theo clip, B-roll, giá do người dùng nhập ---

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
    rate: float = Field(ge=0.6, le=1.5)  # < 1 chậm, > 1 nhanh (#221: Khoe đồ nhanh tăng tốc 1,15)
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


class MetaPrice(Op):  # giá nguyên văn người dùng đưa; thẻ giá (text.add block custom:price-card) chỉ nhận đúng giá này
    op: Literal['meta.price']
    price: str = ''
    price_old: str = ''  # giá gốc (giá gạch), chỉ khi người dùng đưa cả hai số


AnyOp = Annotated[Union[ClipAdd, ClipTrim, ClipMove, ClipSplit, ClipRemove, JoinSet, CaptionSet, CaptionStyle,
                        TextAdd, TextUpdate, TextRemove, FxAdd, FxUpdate, FxRemove, AudioSet, SfxAdd, SfxRemove,
                        CaptionFromWords, ClipCutRanges, TrackAdd, TrackRemove, TrackSet, AudioAdd, AudioUpdate,
                        AudioRemove, OverlayAdd, OverlayUpdate, OverlayRemove, Undo, ClipReframe, ClipCrop,
                        ClipGrade, ClipSpeed, ClipFreeze, ClipDeflicker, ClipAudioOffset, BrollAdd, BrollRemove,
                        MetaPrice],
                  Field(discriminator='op')]
OP = TypeAdapter(AnyOp)


class OpsIn(BaseModel):
    ops: list[AnyOp] = Field(min_length=1)
    by: str = 'agent'
    group: str = Field('', max_length=64)  # #175: các thao tác cùng group (có thể qua nhiều lần gửi) hoàn tác một lần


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
    1 lần mỗi video (tránh zoom ra vào lặp). cut / lien không tính. Trả câu lỗi hoặc ''."""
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
    e.sounds = [x if x.anchor else x.model_copy(update={'t0': shift(x.t0)}) for x in e.sounds]  # #143
    e.overlays = [x for x in (o.model_copy(update={'t0': shift(o.t0), 't1': shift(o.t1)}) for o in e.overlays)
                  if x.t1 > x.t0]
    e.broll = [x for x in (b.model_copy(update={'t0': shift(b.t0), 't1': shift(b.t1)}) for b in e.broll) if x.t1 > x.t0]


VIDEO_EXT = ('.mp4', '.mov', '.m4v', '.webm', '.mkv')


def sound_name(sid: str) -> str:
    """Tên hiện trên khối tiếng cho id catalog: music-lofi-chill-loop → lofi chill loop."""
    return sid.removeprefix('music-').replace('-', ' ')


KIND_VI = {'audio': 'âm thanh', 'text': 'chữ', 'overlay': 'video chồng', 'video': 'video', 'fx': 'hiệu ứng'}


def track_of(e: Edit, tid: str, kind: Optional[str], what: str) -> Track:
    """Track theo id (kind: phải đúng loại). tid rỗng = track đầu tiên của loại kind, chưa có thì thêm."""
    if not tid and kind:
        t = first_track(e, kind)
        if t is None:
            n = len([x for x in e.tracks if x.kind == kind]) + 1
            t = Track(id=f'{kind}-{n}', kind=kind, name=TRACK_NAME[kind])
            e.tracks.append(t)
        return t
    t = next((x for x in e.tracks if x.id == tid), None)
    if t is None:
        raise OpError(f'{what}: không có track {tid}')
    if kind and t.kind != kind:
        raise OpError(f'{what}: {tid} không phải track {KIND_VI[kind]}')
    return t


def check_sound(s: Sound, what: str):
    end = s.out if s.out is not None else s.dur
    if s.dur and (s.in_ >= s.dur or (s.out is not None and s.out > s.dur + 1e-3)):
        raise OpError(f'{what}: đoạn [{s.in_}, {s.out}] vượt độ dài tiếng {s.dur:.2f}s')
    if end and end - s.in_ < 0.01:
        raise OpError(f'{what}: out phải lớn hơn in')


def snd_track(e: Edit, tid: str, kind: str, what: str) -> str:
    """Track của mục tiếng: tid có thì đúng track đó; bỏ trống thì nhạc / SFX vào track mặc định của loại (#154)."""
    if tid:
        return track_of(e, tid, 'audio', what).id
    t = sound_track(e, kind)
    return t.id if t is not None else track_of(e, '', 'audio', what).id


def audio_set(e: Edit, op: 'AudioSet'):
    """audio.set (thao tác cũ, thư viện và agent còn dùng) → sửa mục tiếng: nhạc = mục music đầu tiên, whoosh / chime =
    mục bám chỗ nối / CTA. Mức và tự hạ nhớ trong edit.audio để bài thêm sau dùng."""
    a = op.model_dump(exclude={'op'}, exclude_none=True)
    tr = snd_track(e, '', 'music', 'audio.set')
    music = next((s for s in e.sounds if s.kind == 'music'), None)
    if 'volume_db' in a:
        e.audio.volume_db = a['volume_db']
    if 'duck' in a:
        e.audio.duck = a['duck']
    if 'music' in a:
        if not a['music']:
            e.sounds = [s for s in e.sounds if s.kind != 'music']
            music = None
        elif music is not None:  # đổi bài: giữ mức, tự hạ, vị trí của mục nhạc
            music.src, music.in_, music.out, music.dur, music.name = a['music'], 0.0, None, 0.0, ''
        else:
            music = Sound(track=tr, src=a['music'], kind='music', loop=True, fade_in=MUSIC_FADE[0],
                          fade_out=MUSIC_FADE[1], volume_db=max(-30.0, min(12.0, e.audio.volume_db)), duck=e.audio.duck)
            e.sounds.append(music)
    if music is not None:
        if 'volume_db' in a:
            music.volume_db = max(-30.0, min(12.0, a['volume_db']))
        if 'duck' in a:
            music.duck = a['duck']
    for key, anchor, src, vol in (('whoosh', 'cuts', WHOOSH, WHOOSH_DB), ('chime', 'cta', CTA_SOUND, CTA_DB)):
        if key not in a:
            continue
        if not a[key]:
            e.sounds = [s for s in e.sounds if s.anchor != anchor]
        elif not any(s.anchor == anchor for s in e.sounds):
            e.sounds.append(Sound(track=snd_track(e, '', 'sfx', 'audio.set'), src=src, anchor=anchor, volume_db=vol))
    for key in ('voice_lock', 'voice'):
        if key in a:
            setattr(e.audio, key, a[key])


def apply(edit: Edit, op: Op, rules: bool = True) -> Edit:
    """Áp một thao tác (không phải undo) lên bản sao của edit; sai thì ném OpError. rules=False: không kiểm luật chọn
    kiểu nối (thao tác cũ phát lại khi hoàn tác, lượt ghép của Khoe đồ nhanh)."""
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
        # #214: lượt ghép của Khoe đồ nhanh (apply_ops by='showcase') đặt mọi chỗ nối theo ý người dùng, miễn luật không lặp;
        # sửa tay / agent sau đó trên cùng bản dựng vẫn theo luật
        if rules and (err := join_rule_error(e.joins, op.index)):
            raise OpError(f'join.set: {err}')
    elif isinstance(op, CaptionSet):
        for cap in op.captions:
            check_span(cap.t0, cap.t1, 'caption.set')
        e.captions = op.captions
    elif isinstance(op, CaptionStyle):
        e.caption_style = op.style
    elif isinstance(op, TextAdd):
        check_span(op.t0, op.t1, 'text.add')
        tr = track_of(e, op.track, 'text', 'text.add').id
        e.texts.append(Text(**op.model_dump(exclude={'op', 'track'}), track=tr))
        if is_price(e.texts[-1]):
            check_price(e, e.texts[-1], 'text.add')
    elif isinstance(op, TextUpdate):
        t = pick(e.texts, op.index, 'text.update')
        if op.track is not None:
            track_of(e, op.track, 'text', 'text.update')
        e.texts[op.index] = t.model_copy(update=op.model_dump(exclude={'op', 'index'}, exclude_none=True))
        check_span(e.texts[op.index].t0, e.texts[op.index].t1, 'text.update')
        if is_price(e.texts[op.index]):
            check_price(e, e.texts[op.index], 'text.update')
    elif isinstance(op, TextRemove):
        pick(e.texts, op.index, 'text.remove')
        e.texts.pop(op.index)
    elif isinstance(op, FxAdd):
        check_span(op.t0, op.t1, 'fx.add')
        tr = track_of(e, op.track, 'fx', 'fx.add').id
        e.fx.append(Fx(**op.model_dump(exclude={'op', 'track'}), track=tr))
    elif isinstance(op, FxUpdate):
        f = pick(e.fx, op.index, 'fx.update')
        if op.track is not None:
            track_of(e, op.track, 'fx', 'fx.update')
        ch = op.model_dump(exclude={'op', 'index', 'keys'}, exclude_none=True)
        if op.keys is not None or op.box is not None:  # #174: box mới không kèm keys = đặt đứng yên
            ch['keys'] = sorted_keys(op.keys) or None
        e.fx[op.index] = Fx.model_validate({**f.model_dump(), **ch})
        check_span(e.fx[op.index].t0, e.fx[op.index].t1, 'fx.update')
    elif isinstance(op, FxRemove):
        pick(e.fx, op.index, 'fx.remove')
        e.fx.pop(op.index)
    elif isinstance(op, AudioSet):
        audio_set(e, op)
    elif isinstance(op, TrackAdd):
        n = 1 + max([int(t.id.rsplit('-', 1)[1]) for t in e.tracks if t.kind == op.kind and '-' in t.id] or [0])
        tid = op.id or f'{op.kind}-{n}'
        if any(t.id == tid for t in e.tracks):
            raise OpError(f'track.add: đã có track {tid}')
        e.tracks.append(Track(id=tid, kind=op.kind, name=op.name or TRACK_NAME[op.kind] + (f' {n}' if n > 1 else '')))
    elif isinstance(op, TrackRemove):
        t = track_of(e, op.id, None, 'track.remove')
        if t.kind == 'video':
            raise OpError('track.remove: không xoá được track Video chính')
        e.tracks = [x for x in e.tracks if x.id != t.id]
        e.texts = [x for x in e.texts if x.track != t.id]
        e.sounds = [x for x in e.sounds if x.track != t.id]
        e.overlays = [x for x in e.overlays if x.track != t.id]
        e.fx = [x for x in e.fx if x.track != t.id]
    elif isinstance(op, TrackSet):
        t = track_of(e, op.id, None, 'track.set')
        for k, v in op.model_dump(exclude={'op', 'id'}, exclude_none=True).items():
            setattr(t, k, v)
    elif isinstance(op, AudioAdd):
        kind = op.kind or 'sfx'
        tr = snd_track(e, op.track, kind, 'audio.add')
        music = kind == 'music'
        s = Sound(track=tr, src=op.src, kind=kind, name=op.name, t0=op.t0, in_=op.in_, out=op.out, dur=op.dur,
                  loop=music if op.loop is None else op.loop, volume_db=op.volume_db,
                  fade_in=(MUSIC_FADE[0] if music else 0.0) if op.fade_in is None else op.fade_in,
                  fade_out=(MUSIC_FADE[1] if music else 0.0) if op.fade_out is None else op.fade_out,
                  duck=music if op.duck is None else op.duck, duck_db=op.duck_db)
        check_sound(s, 'audio.add')
        e.sounds.append(s)
    elif isinstance(op, AudioUpdate):
        s = pick(e.sounds, op.index, 'audio.update')
        ch = op.model_dump(exclude={'op', 'index'}, exclude_none=True)
        if 'track' in ch:
            track_of(e, ch['track'], 'audio', 'audio.update')
        if 't0' in ch:
            ch['anchor'] = ''  # đặt tay: thôi bám chỗ nối / CTA
        if 'src' in ch:
            ch.setdefault('in_', 0.0), ch.setdefault('out', None)
        e.sounds[op.index] = s = s.model_copy(update=ch)
        check_sound(s, 'audio.update')
    elif isinstance(op, AudioRemove):
        pick(e.sounds, op.index, 'audio.remove')
        e.sounds.pop(op.index)
    elif isinstance(op, OverlayAdd):
        check_span(op.t0, op.t1, 'overlay.add')
        tr = track_of(e, op.track, 'overlay', 'overlay.add').id
        e.overlays.append(Overlay(**op.model_dump(exclude={'op', 'track', 'kind'}), track=tr, kind=op.kind or 'image'))
    elif isinstance(op, OverlayUpdate):
        o = pick(e.overlays, op.index, 'overlay.update')
        ch = op.model_dump(exclude={'op', 'index', 'box'}, exclude_none=True)
        if op.box is not None:
            ch.update(x=op.box.x, y=op.box.y, w=min(1.0, max(0.05, op.box.w)), rot=op.box.rot)
        if 'track' in ch:
            track_of(e, ch['track'], 'overlay', 'overlay.update')
        e.overlays[op.index] = o = o.model_copy(update=ch)
        check_span(o.t0, o.t1, 'overlay.update')
    elif isinstance(op, OverlayRemove):
        pick(e.overlays, op.index, 'overlay.remove')
        e.overlays.pop(op.index)
    elif isinstance(op, SfxAdd):  # #141 → mục tiếng SFX trên track âm thanh đầu (#143)
        import audio_bed
        song = audio_bed.catalog().get(op.id)
        if not song:
            raise OpError(f'sfx.add: không có âm thanh {op.id!r} trong catalog')
        e.sounds.append(Sound(track=snd_track(e, '', 'sfx', 'sfx.add'), src=op.id, t0=op.at, volume_db=op.gain_db,
                              dur=float(song.get('duration_s') or 0), name=sound_name(op.id)))
    elif isinstance(op, SfxRemove):
        cues = cue_sounds(e)
        pick(cues, op.index, 'sfx.remove')
        e.sounds.remove(cues[op.index])
    elif isinstance(op, CaptionFromWords):
        import post_analyze
        style = op.style or e.caption_style.get('style', '')
        e.captions = [Caption(**cap) for cap in post_analyze.captions([w.model_dump() for w in op.words], style)]
    elif isinstance(op, ClipCutRanges):
        cut_ranges(e, op)
    else:
        apply_fx(e, op)
    settle(e)
    return e


def is_price(t) -> bool:
    """Thẻ giá agent đặt (recipe R-text-price-card, #92). Nhãn giá kéo từ thư viện (role price, #141) không bị ràng buộc."""
    return t.style.get('block') in ('custom:price-card', 'price-card')


def check_price(e: Edit, t, what: str):
    """Thẻ giá chỉ dùng đúng giá người dùng đã nhập (meta.price), chép nguyên văn; giá gạch chỉ từ meta.price_old."""
    price = str(e.meta.get('price') or '').strip()
    if not price:
        raise OpError(f'{what}: chưa có giá do người dùng nhập (meta.price), không làm thẻ giá')
    if t.text.strip() != price:
        raise OpError(f'{what}: thẻ giá phải đúng nguyên văn giá người dùng nhập "{price}"')
    old = str(e.meta.get('price_old') or '').strip()
    if str(t.style.get('old') or '').strip() not in ('', old):
        raise OpError(f'{what}: giá gạch chỉ dùng giá gốc người dùng nhập (meta.price_old)')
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


MIX_VERSION = 2  # 2: trộn theo mục tiếng (#143). tăng khi đổi cách trộn tiếng: bản trộn xem trước cũ không còn trúng cache
KEEP_MIXES = 2  # mỗi bản dựng giữ chừng này bản trộn xem trước mới nhất (bản cũ dùng tạm khi đang trộn bản mới)


def audio_key(edit: Edit, sources: list[Path]) -> str:
    """Băm phần bản dựng làm đổi tiếng (#118): clip, kiểu nối, âm thanh, file nguồn, và có lớp chữ hay không (bản có
    lớp HyperFrames luôn master −14 LUFS). Sửa nội dung chữ / phụ đề không đổi băm nên không trộn lại."""
    n = len(edit.clips)
    part = {'v': MIX_VERSION, 'clips': [c.model_dump(by_alias=True) for c in edit.clips],
            'joins': [j.model_dump() for j in edit.joins[:max(n - 1, 0)]], 'audio': edit.audio.model_dump(),
            'sounds': [s.model_dump(by_alias=True, exclude={'name'}) for s in edit.sounds],  # #143
            'tracks': [t.model_dump(exclude={'name', 'locked'}) for t in edit.tracks if t.kind == 'audio'],
            'overlay': bool(edit.captions or edit.texts or edit.fx or edit.overlays or edit.broll),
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
        self.loop = None  # vòng lặp của client đang nghe: emit từ thread khác thì gõ chuông qua call_soon_threadsafe

    def emit(self, kind: str, data: dict):
        ev = {'id': len(self.items) + 1, 'event': kind, 'data': data}
        self.items.append(ev)
        with self.path.open('a') as f:
            f.write(json.dumps(ev, ensure_ascii=False) + '\n')
        self.ring()

    def ring(self):
        try:
            here = asyncio.get_running_loop()
        except RuntimeError:
            here = None
        if self.loop is not None and here is not self.loop and not self.loop.is_closed():
            self.loop.call_soon_threadsafe(self._ring)
        else:
            self._ring()

    def _ring(self):
        bell, self.bell = self.bell, asyncio.Event()
        bell.set()

    async def stream(self, after: int, ping: float = 15.0):
        self.loop = asyncio.get_running_loop()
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
        elif isinstance(op, (AudioAdd, AudioUpdate)) and op.src:
            what = op.op
            import audio_bed
            song = audio_bed.catalog().get(op.src)
            if song:
                dur, kind, name = float(song.get('duration_s') or 0), 'music' if song.get('category') == 'music' else 'sfx', \
                    sound_name(op.src)
            elif re.match(r'^(/|~)', op.src):
                try:
                    path = source(op.src)
                except HTTPException as exc:
                    raise OpError(f'{what}: {exc.detail}')
                dur, kind, name = round(probe(path), 3), 'voice', Path(op.src).stem
                upd_src = str(path)  # /files/... → đường dẫn tuyệt đối cho bộ trộn
            else:
                raise OpError(f'{what}: không có âm thanh {op.src!r} trong catalog')
            upd = {'dur': dur}
            if not song:
                upd['src'] = upd_src
            if isinstance(op, AudioAdd):
                upd.update(kind=op.kind or kind, name=op.name or name)
            elif op.name is None:
                upd['name'] = name
            op = op.model_copy(update=upd)
        elif isinstance(op, OverlayAdd):
            try:
                path = source(op.src)
            except HTTPException as exc:
                raise OpError(f'overlay.add: {exc.detail}')
            op = op.model_copy(update={'kind': 'video' if path.suffix.lower() in VIDEO_EXT else 'image'})
        return op

    def create_edit(clips: list[dict], meta: dict, analyze: bool = True) -> dict:
        """Tạo bản dựng (như POST /edits) cho code Python gọi thẳng (#214 Khoe đồ nhanh). clips: [{src, in?, out?}].
        analyze=False: không chạy Whisper ở nền (clip im lặng, khỏi chiếm khoá việc nặng). Lỗi clip: HTTPException 422."""
        edit = Edit(id=uuid.uuid4().hex[:10], meta=meta)
        try:
            for c in (ClipIn.model_validate(x) for x in clips):
                edit = apply(edit, measured(ClipAdd(op='clip.add', src=c.src, in_=c.in_, out=c.out), edit))
        except OpError as exc:
            raise HTTPException(422, str(exc))
        f = root / edit.id
        f.mkdir(parents=True)
        write_json(f / 'base.json', dump(edit))
        write_json(f / 'edit.json', dump(edit))
        (f / 'ops.jsonl').touch()
        if edit.clips and analyze:
            auto_analyze(edit.id)
        return dump(edit)

    def delete_edit(edit_id: str, job: str) -> bool:
        """Xoá bản dựng Khoe đồ (#229 Dọn clip): cả thư mục post/<id> (gồm bản render), chỉ khi meta.job = job.
        #231: trước khi xoá chép biên nhận bản Xuất vào sổ theo sha256, video cuối trong Thư viện vẫn "Đã qua Hậu kỳ".
        Không có / không khớp: False."""
        f = root / str(edit_id or '')
        if not ID.match(str(edit_id or '')) or not f.is_dir() or f.is_symlink():
            return False
        try:
            meta = json.loads((f / 'edit.json').read_text()).get('meta') or {}
        except (OSError, ValueError):
            return False
        if meta.get('job') != job:
            return False
        if (t := mixing.pop(edit_id, None)) is not None:
            t.cancel()
        events.pop(edit_id, None)
        export_receipt.ledger_backfill(root.parent, f)
        shutil.rmtree(f, ignore_errors=True)
        return True

    def apply_ops(edit_id: str, ops: list[dict], by: str = 'showcase', group: str = '') -> dict:
        """Áp thao tác (như POST /edits/{id}/ops) từ Python (#214). Thao tác sai: OpError, không áp nửa vời."""
        return commit(edit_id, plan(edit_id, [OP.validate_python(o) for o in ops], group, rules=by != 'showcase'), by,
                      group=group)

    @router.post('/edits')
    async def create(req: EditIn):
        return create_edit([c.model_dump(by_alias=True) for c in req.clips], req.meta)

    @router.get('/edits/{edit_id}')
    async def show(edit_id: str):
        return dump(load(edit_id))

    def words_of(edit_id: str) -> dict[str, list[dict]]:
        p = folder(edit_id) / 'analysis.json'
        if not p.is_file():
            return {}
        return {c.get('src', ''): c.get('words', []) for c in json.loads(p.read_text()).get('clips', [])}

    def pop_group(effective: list[tuple[Op, str]]):
        """#175: hoàn tác thao tác cuối, cùng mọi thao tác liền trước có cùng group (khác rỗng) với nó."""
        _, g = effective.pop()
        while g and effective and effective[-1][1] == g:
            effective.pop()

    def plan(edit_id: str, ops: list[Op], group: str = '', rules: bool = True) -> list[tuple[Op, dict]]:
        """Tính trước các thao tác trên bản dựng hiện tại, chưa ghi gì; thao tác sai thì ném OpError (không áp nửa vời).
        rules=False: thao tác mới miễn luật chọn kiểu nối (chỉ lượt ghép của Khoe đồ nhanh)."""
        f = folder(edit_id)
        edit = load(edit_id)
        base = Edit.model_validate_json((f / 'base.json').read_text())
        effective = []  # (thao tác, group) còn hiệu lực (sau khi trừ undo), để hoàn tác bằng cách phát lại
        for line in (f / 'ops.jsonl').read_text().splitlines():
            rec = json.loads(line)
            op = OP.validate_python(rec['op'])
            pop_group(effective) if isinstance(op, Undo) else effective.append((op, rec.get('group', '')))
        done = []
        for op in ops:
            if isinstance(op, Undo):
                if not effective:
                    raise OpError('undo: không còn thao tác nào để lùi')
                pop_group(effective)
                rev = edit.rev
                edit = base
                for old, _ in effective:
                    edit = apply(edit, old, rules=False)  # đã nhận lúc áp, phát lại không kiểm luật lần nữa
                edit = edit.model_copy(update={'rev': rev})
            else:
                op = measured(op, edit)
                if isinstance(op, ClipTrim):
                    speech_guard(op, pick(edit.clips, op.index, 'clip.trim'), words_of(edit_id))
                elif isinstance(op, ClipAdd) and (op.in_ or op.out is not None):  # #120: mép nối không giữa chữ
                    speech_guard(ClipTrim(op='clip.trim', index=0, in_=op.in_ or None, out=op.out),
                                 Clip(src=op.src, in_=op.in_, out=op.out or op.dur, dur=op.dur), words_of(edit_id))
                edit = apply(edit, op, rules)
                effective.append((op, group))
            edit.rev += 1
            done.append((op, dump(edit)))
        return done

    def commit(edit_id: str, done: list[tuple[Op, dict]], by: str, **extra) -> dict:
        """Ghi các thao tác đã tính bằng plan() vào ops.jsonl + edit.json, phát sự kiện op cho từng cái.
        extra (agent, #109): {item, use} của mục thư viện sinh ra thao tác, đi kèm sự kiện op."""
        f = folder(edit_id)
        at = time.strftime('%Y-%m-%dT%H:%M:%S%z')
        group = {'group': extra['group']} if extra.get('group') else {}  # #175: chỉ ghi khi có, ops.jsonl cũ y nguyên
        extra = {k: v for k, v in extra.items() if k != 'group'}
        with (f / 'ops.jsonl').open('a') as out:
            for op, state in done:
                rec = {'rev': state['rev'], 'op': op.model_dump(by_alias=True), 'at': at, 'by': by}
                out.write(json.dumps({**rec, **({} if isinstance(op, Undo) else group)}, ensure_ascii=False) + '\n')
        write_json(f / 'edit.json', done[-1][1])
        log = log_of(edit_id)
        for op, state in done:
            log.emit('op', {'rev': state['rev'], 'op': op.model_dump(by_alias=True), 'edit': state, 'by': by, **extra,
                            **({} if isinstance(op, Undo) else group)})
        if any(isinstance(op, ClipAdd) for op, _ in done):
            auto_analyze(edit_id)
        return done[-1][1]

    @router.post('/edits/{edit_id}/ops')
    async def ops(edit_id: str, req: OpsIn):
        try:
            done = plan(edit_id, req.ops, req.group)
        except OpError as exc:
            raise HTTPException(422, str(exc))
        return commit(edit_id, done, req.by, group=req.group)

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
                await asyncio.to_thread(export_receipt.record, job, final)  # #158: biên nhận bản Xuất → Đăng bài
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
        target = folder(edit_id) / 'analysis.json'
        try:  # #153: mọi clip đã chép (cache chung theo băm file) → xong ngay, không chờ khoá việc nặng (render / trộn)
            result = await asyncio.to_thread(post_analyze.reuse, sources, srcs, target)
        except Exception:  # noqa: BLE001 — cache hỏng: chép lại bên dưới
            result = None
        if result is not None:
            log.emit('done', {'analysis': True, 'clips': len(result['clips']), 'cached': True})
            return True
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

    @router.get('/edits/{edit_id}/analysis/state')
    async def analysis_state(edit_id: str):
        """#153: UI giữ video sau loading "Đang chép lời…" khi running và chưa done; chép xong thì bước "Đang dựng
        xem trước…" tới khi có bản trộn tiếng (preview) để bấm phát là chạy ngay. Chỉ trộn sau khi chép xong: không giành
        khoá việc nặng của Whisper."""
        task = analyzing.get(edit_id)
        done = analysed(edit_id)
        preview = True
        if done and mix_preview is not None:
            now = mix_now(edit_id)
            preview = now is None or now[1].is_file() or now[0] in mix_failed
            if not preview:
                kick_mix(edit_id)
        return {'done': done, 'running': bool(task and not task.done()), 'preview': preview}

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
            shared = root / '_mix' / f'{key}.m4a'  # #153: cùng clip + cùng âm thanh ở bản dựng khác: dùng lại, không trộn
            if shared.is_file():
                shutil.copyfile(shared, dst)
                log_of(edit_id).emit('audio', {'key': key, 'rev': edit.rev, 'ms': 0, 'shared': True})
                continue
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
            if dst.is_file():
                shared.parent.mkdir(exist_ok=True)
                shutil.copyfile(dst, shared)
                for old in sorted(shared.parent.glob('*.m4a'), key=lambda p: p.stat().st_mtime, reverse=True)[100:]:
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
        for i, o in enumerate(edit.overlays):  # #143: ảnh / video chồng
            if name == post_hf.overlay_name(i, o.src):
                return FileResponse(source(o.src))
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
                                                       start_analyze=start_analyze, analysed=analysed, data=data,
                                                       source=source))
    # #214: Khoe đồ nhanh dựng bản ghép bằng chính các hàm này (không qua HTTP)
    return SimpleNamespace(create_edit=create_edit, apply_ops=apply_ops, start_render=start_render, probe=probe,
                           delete_edit=delete_edit)
