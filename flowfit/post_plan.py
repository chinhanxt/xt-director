"""Validated edit decisions shared by the AGY tools and the web job runner."""
import hashlib
import json
import math
import re
import subprocess
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)


class Cut(Strict):
    asset: str
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    speed: float = Field(default=1, ge=.5, le=2)
    join: Literal['cut', 'fade'] = 'cut'


class Text(Strict):
    kind: Literal['caption', 'title'] = 'caption'
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    text: str = Field(min_length=1, max_length=160)
    font_size: int = Field(default=36, ge=18, le=100)
    color: str = Field(default='#ffffff', pattern=r'^#[0-9a-fA-F]{6}$')


class Plan(Strict):
    title: str = Field(min_length=1, max_length=80)
    rationale: str = Field(min_length=1, max_length=1500)
    cuts: list[Cut] = Field(min_length=1, max_length=24)
    texts: list[Text] = Field(default_factory=list, max_length=150)
    music: str | None = None
    music_volume: float = Field(default=.1, ge=0, le=.35)
    target_seconds: float | None = Field(default=None, ge=1, le=180)

    @model_validator(mode='after')
    def spans(self):
        if any(x.end <= x.start for x in [*self.cuts, *self.texts]):
            raise ValueError('end phải lớn hơn start')
        return self


def read_json(path: Path):
    if path.is_symlink() or path.stat().st_size > 2_000_000:
        raise ValueError('JSON không hợp lệ hoặc quá lớn')
    return json.loads(path.read_text())


def write_json(path: Path, value):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False))
    tmp.replace(path)


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def probe(path: Path) -> dict:
    p = subprocess.run(['ffprobe', '-v', 'error', '-show_format', '-show_streams', '-of', 'json', str(path)],
                       capture_output=True, text=True, timeout=30)
    if p.returncode:
        raise ValueError('Không đọc được media: ' + p.stderr[-200:])
    d = json.loads(p.stdout)
    video = next((s for s in d['streams'] if s['codec_type'] == 'video'), {})
    duration = float(d.get('format', {}).get('duration', 0))
    if not math.isfinite(duration):
        raise ValueError('Thời lượng không hợp lệ')
    return {'duration': duration, 'width': video.get('width', 0), 'height': video.get('height', 0),
            'audio': any(s['codec_type'] == 'audio' for s in d['streams'])}


def asset_path(root: Path, item: dict) -> Path:
    name = item['file']
    if not re.fullmatch(r'[a-zA-Z0-9_-]+\.(mp4|mp3|wav|jpg|png)', name):
        raise ValueError('Tên media không hợp lệ')
    path = root / name
    if path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(root.resolve()):
        raise ValueError('Media phải nằm trong job')
    if digest(path) != item['sha256']:
        raise ValueError('Media đã thay đổi; chưa render')
    return path


def load_plan(root: Path) -> tuple[Plan, dict, dict]:
    plan = Plan.model_validate(read_json(root / 'edit.json'))
    manifest = read_json(root / 'assets.json')
    assets = {a['id']: a for a in manifest['assets']}
    total = 0
    for i, cut in enumerate(plan.cuts):
        asset = assets.get(cut.asset)
        if not asset or asset['kind'] != 'video':
            raise ValueError('Cut phải chọn video có thật trong assets.json')
        if cut.end > asset['duration'] + .025:
            raise ValueError('Cut vượt thời lượng nguồn')
        if (cut.end - cut.start) / cut.speed < .25:
            raise ValueError('Mỗi cut phải dài ít nhất 0.25 giây')
        asset_path(root, asset)
        total += (cut.end - cut.start) / cut.speed - (.12 if i and cut.join == 'fade' else 0)
    if total > 180:
        raise ValueError('Hậu kỳ tối đa 180 giây')
    target = plan.target_seconds or total
    if not .95 <= target / total <= 1.05:
        raise ValueError('target_seconds chỉ được chỉnh tổng nhịp trong 5%; sửa cuts để khớp yêu cầu')
    if any(t.end > target + .025 for t in plan.texts):
        raise ValueError('Chữ vượt thời lượng bản xuất')
    if plan.music:
        music = assets.get(plan.music)
        if not music or music['kind'] != 'audio':
            raise ValueError('Nhạc phải có thật trong assets.json')
        asset_path(root, music)
    return plan, manifest, assets


def project(plan: Plan, manifest: dict, frames: int) -> dict:
    fps, width, height = 24, manifest['width'], manifest['height']
    def clip(id_, card, start, duration, props, **extra):
        return {'id': id_, 'cardId': card, 'start': start, 'duration': duration, 'inOffset': 0,
                'speed': 1, 'opacity': 1, 'scale': 1, 'x': 0, 'y': 0, 'props': props, **extra}
    texts = []
    for i, text in enumerate(plan.texts):
        start, end = round(text.start * fps), min(frames, round(text.end * fps))
        texts.append(clip(f'text{i}', 'text-basic', start, max(1, end - start),
                          {'content': text.text, 'fontSize': text.font_size, 'color': text.color,
                           'fontWeight': '600', 'transparentBg': True, 'anim': 'fade', 'delay': 0, 'animDur': .15},
                          speed=30 / fps, y=round(height * (.35 if text.kind == 'caption' else -.44))))
    tracks = [{'id': 'texts', 'name': 'Chữ', 'clips': texts},
              {'id': 'video', 'name': 'Video', 'clips': [clip('video', 'video-clip', 0, frames,
                                                           {'file': 'cut.mp4', 'volume': 1})]}]
    if plan.music:
        tracks.append({'id': 'music', 'name': 'Nhạc', 'clips': [clip('music', 'audio-clip', 0, frames,
                                                                 {'file': 'music.wav', 'volume': plan.music_volume})]})
    return {'name': plan.title, 'fps': fps, 'width': width, 'height': height, 'background': '#000000', 'tracks': tracks}
