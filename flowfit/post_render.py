"""Hậu kỳ (#16): ghép danh sách clip thành một MP4 có chuyển cảnh, nhạc nền, SFX và khoá giọng.

Phần xử lý tách khỏi UI: tab Hậu kỳ (và sau này timeline kiểu CapCut) chỉ gửi danh sách clip + tuỳ chọn âm thanh.
  POST /api/post/render       → {id}; job chạy tuần tự, một job một lúc
  GET  /api/post/render/{id}  → trạng thái, tiến độ 0..1, file MP4 (/files/...) khi xong
  /api/post/edits, /api/post/jobs → bản dựng gốc edit.json + job render nền (post_edit.py, #76)
  GET  /api/post/options      → nhạc CC0 + giọng mẫu cho tab Hậu kỳ; /music/{id}, /voice/{tên} để nghe thử
  GET  /api/post/library      → skills/post/library.json: ô kéo thả của tab Hậu kỳ (#108)
Clip gốc chỉ được đọc: mọi bước làm trên bản cắt trong thư mục tạm của job.
"""
import asyncio
import hashlib
import json
import shutil
import subprocess
import time
import traceback
import uuid
from pathlib import Path
from typing import Callable, Literal, Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

import post_edit
from flow_import import has_audio

FPS, XFADE = 24, 0.25  # khớp server.assemble: 24 fps, mối hòa 0,25 s
MIN_KEEP = 0.2  # mỗi clip sau khi cắt phải còn ít nhất chừng này giây
LIBRARY = Path(__file__).resolve().parent / 'skills' / 'post' / 'library.json'  # thư viện kéo thả (#108)


class ClipIn(BaseModel):
    path: str  # /files/... hoặc đường dẫn tuyệt đối trên máy
    trim_start: float = Field(0.0, ge=0)
    trim_end: float = Field(0.0, ge=0)
    join: Literal['trim', 'cut', 'fade'] = 'cut'  # nối với clip trước: liền / cắt / hòa (bỏ qua ở clip đầu)
    # #120 nối mượt (bản dựng luôn gửi audio_xfade; tab cũ không gửi thì ghép như trước):
    xfade: Optional[float] = Field(None, ge=0.05, le=1.0)  # join fade: chồng hình bao nhiêu giây (None = XFADE)
    transition: Literal[post_edit.XFADE_JOINS] = 'fade'  # #229 join fade: transition của xfade (post_edit.XFADE_JOINS)
    audio_xfade: float = Field(0.0, ge=0, le=0.5)  # crossfade tiếng ở chỗ nối với clip trước
    audio_lead: float = Field(0.0, ge=0, le=1.5)  # J-cut: tiếng clip này vào trước hình
    audio_lag: float = Field(0.0, ge=0, le=1.5)  # L-cut: tiếng clip trước kéo dài sang hình clip này
    gain_db: float = Field(0.0, ge=-30, le=20)  # #90 B10: mức tiếng gốc của clip


class AudioIn(BaseModel):
    music: str = ''  # id bài trong assets/audio/cc0/catalog.json; '' = không nhạc
    volume_db: float = Field(0.0, ge=-20, le=20)
    duck: bool = True  # tự hạ nhạc khi có thoại
    whoosh: bool = False
    chime: bool = False
    voice_lock: bool = False
    voice: str = ''  # giọng mẫu trong ~/Voice_Clone/saved_voices; '' = giọng clip đầu
    sfx: list[dict] = []  # #141: [{id, at, gain_db}] SFX đặt theo mốc timeline (post_edit.Cue)
    # #90 bộ trộn v2 — đều tùy chọn, mặc định cho kết quả như cũ:
    items: list[dict] = []  # mục tiếng đặt tay cho audio_bed.mix_items (SFX / nhạc / lồng tiếng, B1)
    whoosh_id: str = ''  # B2: tiếng whoosh / chime theo id catalog ('' = mặc định cũ)
    chime_id: str = ''
    whoosh_at: Optional[list[int]] = None  # B2: chỉ số chỗ nối có whoosh (None = mọi chỗ nối như cũ)
    voice_chain: bool = False  # B7: high-pass, khử ồn, nén, presence, de-ess cho giọng
    level_voices: bool = False  # B10: cân giọng các clip về cùng độ to


class RenderIn(BaseModel):
    clips: list[ClipIn] = Field(min_length=1)
    audio: AudioIn = AudioIn()
    # #143: mục tiếng theo track của bản dựng (post_tracks.for_render); None = đường cũ audio.music / whoosh / chime
    sounds: Optional[list[dict]] = None


def cut_copy(src: Path, dst: Path, start: float, keep: float, audio_only: bool = False):
    """Bản cắt [start, start+keep) của src; clip không có tiếng được thêm track im lặng để ghép được.
    audio_only (tiếng xem trước #118): chỉ track tiếng, cùng mã hoá với bản xuất."""
    silent = [] if has_audio(src) else ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
    video = [] if audio_only else ['-map', '0:v:0', '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast',
                                   '-pix_fmt', 'yuv420p']
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{start:.3f}', '-i', str(src), *silent, '-t', f'{keep:.3f}',
                        *video, '-map', '1:a:0' if silent else '0:a:0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
                        str(dst)], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f'ffmpeg cắt {src.name}: {r.stderr[-300:]}')


def timeline(durations: list[float], joins: list[str], overlaps: list[float] | None = None) -> list[float]:
    """Thời điểm mỗi clip bắt đầu trên video ghép (theo cách server.assemble nối). overlaps[i] = giây chồng hình
    của join fade trước clip i (#120); None = XFADE."""
    starts, end = [], 0.0
    for i, (d, join) in enumerate(zip(durations, joins)):
        lap = (overlaps[i] if overlaps else XFADE) if join == 'fade' else 0.0
        start = 0.0 if i == 0 else end - lap
        if i > 0 and join == 'trim':
            d -= 1 / FPS
        starts.append(start)
        end = start + d
    return starts


HANDLE = 1.2  # #120: giây cắt dư hai đầu mỗi clip để tiếng crossfade / J-cut / L-cut lấn sang
EDGE_FADE = 0.01  # đầu / cuối video: 10 ms cho khỏi click


def is_smooth(req: 'RenderIn') -> bool:
    return any(c.audio_xfade or c.xfade is not None or c.audio_lead or c.audio_lag for c in req.clips[1:])


def lap(c: ClipIn) -> float:
    return (XFADE if c.xfade is None else c.xfade) if c.join == 'fade' else 0.0


def audio_plan(clips: list[ClipIn], cuts: list[tuple[float, float, float]]) -> tuple[list[dict], float]:
    """Đặt tiếng từng clip lên timeline (#120). cuts[i] = (pre, keep, post): bản cắt có `pre` giây dư trước điểm vào,
    `keep` giây dùng, `post` giây dư sau điểm ra. Ở mỗi chỗ nối, tiếng hai clip chồng nhau `audio_xfade` giây quanh tâm
    C = giữa phần chồng hình − audio_lead + audio_lag (J-cut / L-cut), dời / thu lại cho vừa phần tiếng dư có thật.
    Trả [{src_t, t0, t1, fin, fout, curve}] (src_t: mốc trong bản cắt, t0..t1: trên timeline) và tổng độ dài."""
    fr = 1 / FPS
    durs = [k - (fr if i and c.join == 'trim' else 0.0) for i, (c, (_, k, _)) in enumerate(zip(clips, cuts))]
    starts = timeline([k for _, k, _ in cuts], [c.join for c in clips], [lap(c) for c in clips])
    total = starts[-1] + durs[-1]
    segs = [{'t0': s, 't1': s + d, 'fin': EDGE_FADE, 'fout': EDGE_FADE, 'curve': 'qsin',
             'src_t': cuts[i][0] + (fr if i and clips[i].join == 'trim' else 0.0)}
            for i, (s, d) in enumerate(zip(starts, durs))]
    for i in range(1, len(clips)):
        c, a, b = clips[i], segs[i - 1], segs[i]
        x = c.audio_xfade
        if not x:
            continue
        if c.join == 'trim':  # nối liền cùng nguồn: tiếng liền mạch, trộn tuyến tính để không phồng 3 dB
            b['src_t'] -= fr
            b['curve'] = 'tri'
        lo = starts[i] - cuts[i][0]  # tiếng clip sau có từ mốc này (phần dư trước)
        hi = a['t1'] + cuts[i - 1][2]  # tiếng clip trước có tới mốc này (phần dư sau)
        lo, hi = max(lo, a['t0'] + EDGE_FADE), min(hi, b['t1'] - EDGE_FADE)
        x = max(min(x, hi - lo), 0.02)
        center = starts[i] + lap(c) / 2 - c.audio_lead + c.audio_lag
        center = min(max(center, lo + x / 2), hi - x / 2)
        b['src_t'] += (center - x / 2) - b['t0']
        b['t0'], a['t1'], b['fin'], a['fout'] = center - x / 2, center + x / 2, x, x
    for sg in segs:
        sg['src_t'] = max(sg['src_t'], 0.0)
    return segs, total


def video_size(path: Path) -> str:
    return subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                           '-of', 'csv=p=0', str(path)], capture_output=True, text=True, check=True).stdout.strip()


def fit_filter(sizes: list[str]) -> str:
    """Clip khác cỡ (Muse trả lúc 2160×3840, lúc 672×1216): xfade / concat đòi cùng cỡ → bộ lọc đưa hết về cỡ clip đầu
    (phủ kín, cắt giữa), kết thúc bằng dấu phẩy để nối tiếp; cùng cỡ: ''. sizes = video_size() từng clip."""
    if len(set(sizes)) <= 1:
        return ''
    w, h = sizes[0].split(',')
    return f'scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h},setsar=1,'


def assemble_smooth(paths: list[Path], clips: list[ClipIn], cuts: list[tuple[float, float, float]], dst: Path,
                    audio_only: bool = False):
    """Ghép kiểu #120: hình như server.assemble (fade = xfade đúng `xfade` giây), tiếng đặt theo audio_plan rồi trộn
    (crossfade đẳng công suất, J-cut / L-cut). Bản cắt có phần dư hai đầu, hình chỉ lấy đoạn keep.
    audio_only (#118): chỉ phần tiếng, cùng bộ lọc với bản xuất."""
    fr = 1 / FPS
    segs, total = audio_plan(clips, cuts)
    fc, inputs = [], []
    vcur, end = '', 0.0
    for path in [] if audio_only else paths:  # tiếng đọc qua input riêng: chung input với hình thì amix bị cụt tiếng
        inputs += ['-i', str(path)]
    for path in paths:
        inputs += ['-i', str(path)]
    first_a = 0 if audio_only else len(paths)
    fit = '' if audio_only else fit_filter([video_size(p) for p in paths])
    for i, (path, c, (pre, keep, _)) in enumerate(zip(paths, clips, cuts)):
        skip = fr if i and c.join == 'trim' else 0.0
        d = keep - skip
        if not audio_only:
            fc.append(f'[{i}:v]trim=start={pre + skip:.5f}:duration={d:.5f},setpts=PTS-STARTPTS,{fit}fps={FPS},'
                      f'format=yuv420p,settb=1/{FPS}[v{i}]')
        if audio_only:
            pass
        elif i == 0:  # hình nối như server.assemble
            vcur, end = 'v0', d
        elif c.join == 'fade':
            fc.append(f'[{vcur}][v{i}]xfade=transition={c.transition}:duration={lap(c):.4f}:offset={end - lap(c):.4f}[vx{i}]')
            vcur, end = f'vx{i}', end - lap(c) + d
        else:
            fc.append(f'[{vcur}][v{i}]concat=n=2:v=1:a=0,settb=1/{FPS}[vx{i}]')
            vcur, end = f'vx{i}', end + d
        sg = segs[i]
        n = sg['t1'] - sg['t0']
        fc.append(f'[{first_a + i}:a]atrim=start={sg["src_t"]:.5f}:duration={n:.5f},asetpts=PTS-STARTPTS,aresample=48000,'
                  f'afade=t=in:d={sg["fin"]:.4f}:curve={sg["curve"]},'
                  f'afade=t=out:st={max(n - sg["fout"], 0):.4f}:d={sg["fout"]:.4f}:curve={sg["curve"]},'
                  f'adelay={round(sg["t0"] * 1000, 2)}:all=1[a{i}]')
    labels = ''.join(f'[a{i}]' for i in range(len(paths)))
    fc.append(f'{labels}amix=inputs={len(paths)}:normalize=0:dropout_transition=0,'
              f'apad=whole_dur={total:.4f},atrim=duration={total:.4f}[aout]')
    video = [] if audio_only else ['-map', f'[{vcur}]', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium',
                                   '-r', str(FPS)]
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', ';'.join(fc), *video,
                        '-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', str(dst)],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f'ffmpeg ghép nối mượt: {r.stderr[-400:]}')


def audio_bed_gains(paths: list[Path], clips: list[ClipIn], level: bool) -> list[float]:
    """B10: gain (dB) từng clip = gain_db tay + (level) bù về độ to trung vị của các clip có thoại."""
    gains = [c.gain_db for c in clips]
    if not level or len(paths) < 2:
        return gains
    import audio_bed
    lufs = [audio_bed.loudness(p)['lufs'] for p in paths]
    voiced = sorted(x for x in lufs if x is not None and x > -60)
    if not voiced:
        return gains
    mid = voiced[len(voiced) // 2]
    return [g + (mid - x if x is not None and x > -60 else 0.0) for g, x in zip(gains, lufs)]


def apply_gain(path: Path, gain_db: float, audio_only: bool) -> Path:
    """Bản cắt với tiếng nhân gain (hình chép nguyên)."""
    if not gain_db:
        return path
    dst = path.with_name(path.stem + '_gain' + path.suffix)
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(path), *([] if audio_only else ['-map', '0:v:0', '-c:v', 'copy']),
                        '-map', '0:a:0', '-af', f'volume={gain_db:.2f}dB', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
                        str(dst)], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f'ffmpeg chỉnh mức clip: {r.stderr[-300:]}')
    return dst


def whisper_spans(paths: list[Path]) -> list[dict]:
    """Đoạn nói trong từng clip (Whisper local, tiến trình riêng)."""
    import whisper_asr
    return whisper_asr.run(paths)


def render(job: dict, req: RenderIn, sources: list[Path], folder: Path, assemble: Callable, probe: Callable,
           spans_fn: Callable = whisper_spans, audio_only: bool = False) -> Path:
    """Chạy đồng bộ (trong thread): cắt → khoá giọng → ghép → nhạc/SFX. Ghi tiến độ vào job.
    audio_only (tiếng xem trước #118): cùng các bước nhưng chỉ tiếng, ra .m4a; ghép luôn bằng assemble_smooth
    (bản dựng nhiều clip luôn đi đường này, một clip thì chỉ khác mép fade 10 ms thay vì 30 ms)."""
    def step(stage: str, progress: float):
        job.update(stage=stage, progress=round(progress, 2), updated=time.time())

    work = folder / 'work'
    work.mkdir(parents=True, exist_ok=True)
    ext = '.m4a' if audio_only else '.mp4'
    final = folder / f'hau_ky{ext}'
    try:
        step('Cắt clip', 0.05)
        smooth = is_smooth(req)

        def cut(i: int, c: ClipIn, src: Path) -> tuple[Path, tuple[float, float, float]]:
            dst = work / f'clip_{i + 1}{ext}'
            total = probe(src)
            keep = total - c.trim_start - c.trim_end
            pre, post = (min(c.trim_start, HANDLE), min(c.trim_end, HANDLE)) if smooth else (0.0, 0.0)
            cut_copy(src, dst, c.trim_start - pre, keep + pre + post, audio_only)
            return dst, (pre, keep, post)

        if audio_only:  # chỉ tiếng: nhẹ, cắt song song cho nhanh (#118)
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(4) as pool:
                done = list(pool.map(cut, range(len(sources)), req.clips, sources))
        else:  # có hình: libx264 nặng, cắt lần lượt
            done = []
            for i, (c, src) in enumerate(zip(req.clips, sources)):
                done.append(cut(i, c, src))
                step('Cắt clip', 0.05 + 0.25 * (i + 1) / len(sources))
        paths, cuts_info = [d[0] for d in done], [d[1] for d in done]
        a = req.audio
        if a.voice_lock:
            step('Khoá giọng', 0.3)
            import voice_unify
            paths = [Path(p) for p in voice_unify.unify(paths, [], work / 'voice', voice=a.voice or None)]
        gains = audio_bed_gains(paths, req.clips, a.level_voices)
        if any(gains):
            step('Cân giọng các clip', 0.45)
            paths = [apply_gain(p, g, audio_only) for p, g in zip(paths, gains)]
        step('Ghép clip', 0.5)
        joins = [c.join for c in req.clips]
        assembled = work / f'ghep{ext}'
        if smooth or audio_only:
            assemble_smooth(paths, req.clips, cuts_info, assembled, audio_only)
        else:
            assemble(list(zip(paths, joins)), assembled)
        if not (req.sounds if req.sounds is not None else (a.music or a.whoosh or a.chime or a.items or a.voice_chain or a.sfx)):
            shutil.move(str(assembled), final)
            return final
        step('Nhạc nền + SFX', 0.75)
        import audio_bed
        laps = [lap(c) for c in req.clips]
        starts = (timeline([k for _, k, _ in cuts_info], joins, laps) if smooth
                  else timeline([probe(p) for p in paths], joins))
        cuts = [round(s + (lp / 2 if j == 'fade' else 0.0), 3) for s, j, lp in zip(starts[1:], joins[1:], laps[1:])]
        spans: list[tuple[float, float]] = []
        if req.sounds is not None:
            import post_tracks
            if post_tracks.needs_speech(req.sounds):
                spans = speech(job, paths, starts, spans_fn)
            duration = probe(assembled)
            items = post_tracks.place(req.sounds, cuts, spans, duration)
            job['audio'] = {**post_tracks.mix(assembled, items, duration, final, spans, voice_chain=a.voice_chain), 'cuts': cuts, 'speech': spans}
            return final
        if (a.music and a.duck) or a.chime or any(i.get('duck') for i in a.items):
            try:
                spans = [(round(s + sp['start'], 3), round(s + sp['end'], 3))
                         for s, sp in zip(starts, spans_fn(paths)) if sp.get('start') is not None]
            except Exception as exc:  # không đọc được thoại: vẫn trộn nhạc, chỉ bỏ tự hạ / chime
                traceback.print_exc()
                job['notes'].append(f'Không đọc được đoạn thoại, bỏ tự hạ nhạc và chime: {str(exc)[-200:]}')
        job['audio'] = {**audio_bed.mix(assembled, final, cuts, spans, music=a.music or None, volume_db=a.volume_db,
                                        duck=a.duck, whoosh=a.whoosh, chime=a.chime, items=a.items,
                                        voice_chain=a.voice_chain, whoosh_id=a.whoosh_id or None,
                                        chime_id=a.chime_id or None, whoosh_at=a.whoosh_at, cues=a.sfx), 'speech': spans}
        return final
    finally:
        shutil.rmtree(work, ignore_errors=True)


def speech(job: dict, paths: list[Path], starts: list[float], spans_fn: Callable) -> list[tuple[float, float]]:
    """Đoạn nói trên video ghép (#143: hạ nhạc, mục bám CTA); đọc thoại lỗi thì [] kèm ghi chú."""
    try:
        return [(round(s + sp['start'], 3), round(s + sp['end'], 3))
                for s, sp in zip(starts, spans_fn(paths)) if sp.get('start') is not None]
    except Exception as exc:
        traceback.print_exc()
        job['notes'].append(f'Không đọc được đoạn thoại, bỏ tự hạ nhạc và chime: {str(exc)[-200:]}')
        return []


class Part:
    """Job nhìn từ một bước con: tiến độ 0..1 của bước được đổi sang đoạn [lo, hi] của cả job."""

    def __init__(self, job: dict, lo: float, hi: float):
        self.job, self.lo, self.hi = job, lo, hi

    def update(self, progress: float | None = None, **kw):
        if progress is not None:
            kw['progress'] = round(self.lo + (self.hi - self.lo) * progress, 2)
        self.job.update(**kw)

    def __getitem__(self, key):
        return self.job[key]

    def __setitem__(self, key, value):
        self.job[key] = value


def fit_frame(path: Path, w: int, h: int):
    """Bản xuất không qua HyperFrames giữ cỡ clip gốc (vd 720×1280): đưa về đúng khung xem trước ghi (1080×1920 /
    nháp 540×960), phủ kín rồi cắt giữa như lớp nền HyperFrames; tiếng giữ nguyên."""
    if video_size(path) == f'{w},{h}':
        return
    tmp = path.with_name(path.stem + '.fit' + path.suffix)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(path),
                    '-vf', f'scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h},setsar=1',
                    '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-c:a', 'copy', '-movflags', '+faststart',
                    str(tmp)], check=True)
    tmp.replace(path)


def has_overlay(edit: post_edit.Edit) -> bool:
    """Cần HyperFrames: có phụ đề / chữ / hiệu ứng, hoặc kiểu nối chỉ HyperFrames vẽ được (#120)."""
    return bool(edit.captions or edit.texts or edit.fx or edit.broll or post_hf_overlays(edit)) or \
        any(j.type in post_edit.HF_JOINS for j in edit.joins)


def post_hf_overlays(edit) -> list:
    import post_hf
    return post_hf.visible_overlays(edit)


def base_track(job: dict, req: RenderIn, sources: list[Path], folder: Path, assemble: Callable, probe: Callable,
               spans_fn: Callable, overlay: bool, audio_only: bool = False) -> Path:
    """Tiếng của bản xuất: render() (cắt, khoá giọng, ghép, nhạc / SFX); bản có lớp HyperFrames thì không nhạc / SFX
    vẫn master −14 LUFS. Bản xuất và tiếng xem trước (#118) cùng đi qua đây."""
    import audio_bed
    base = render(Part(job, 0.0, 0.3), req, sources, folder, assemble, probe, spans_fn, audio_only)
    if overlay and job.get('audio') is None:
        job.update(stage='Chuẩn âm lượng', progress=0.3, updated=time.time())
        mastered = folder / f'master{base.suffix}'
        job['audio'] = audio_bed.mix(base, mastered, [], [], music=None, whoosh=False, chime=False)
        base = mastered
    return base


def edit_request(edit: post_edit.Edit, sources: list[Path]) -> RenderIn:
    """edit.json → RenderIn của render(): điểm cắt, kiểu nối, crossfade tiếng, J/L-cut, âm thanh."""
    def clip_in(i: int, c: post_edit.Clip, src: Path) -> ClipIn:
        base = dict(path=str(src), trim_start=c.in_, trim_end=max(c.dur - c.out, 0.0))
        if i == 0:
            return ClipIn(**base)
        j = edit.joins[i - 1]
        kind = post_edit.JOIN_TO_RENDER[j.type]
        return ClipIn(**base, join=kind, xfade=post_edit.overlap(j) if kind == 'fade' else None,
                      transition=j.type if j.type in post_edit.XFADE_JOINS else 'fade',
                      audio_xfade=post_edit.AUDIO_XFADE, audio_lead=j.audio_lead, audio_lag=j.audio_lag)

    import post_tracks
    return RenderIn(clips=[clip_in(i, c, src) for i, (c, src) in enumerate(zip(edit.clips, sources))],
                    audio=AudioIn(**edit.audio.model_dump()), sounds=post_tracks.for_render(edit))


SPANS: dict[str, dict] = {}  # đoạn nói theo băm bản cắt tiếng: đổi nhạc / âm lượng không chạy lại Whisper


def cached_spans(paths: list[Path]) -> list[dict]:
    """whisper_spans có nhớ: bản cắt giống hệt (cùng nguồn, cùng điểm cắt) thì dùng lại kết quả."""
    keys = [hashlib.sha1(Path(p).read_bytes()).hexdigest() for p in paths]
    todo = list(dict.fromkeys(k for k in keys if k not in SPANS))
    if todo:
        found = whisper_spans([paths[keys.index(k)] for k in todo])
        if len(SPANS) > 256:
            SPANS.clear()
        SPANS.update(zip(todo, found))
    return [SPANS[k] for k in keys]


def preview_audio(edit: post_edit.Edit, sources: list[Path], dst: Path, probe: Callable) -> dict:
    """Tiếng xem trước (#118): đúng base_track của bản xuất, chỉ phần tiếng, ghi dst (.m4a). Trả job (audio, notes)."""
    import clip_fx
    work = dst.parent / f'.{dst.stem}-work'
    job = {'notes': [], 'audio': None}
    edit, sources = clip_fx.prepare(edit, sources, dst.parent.parent / 'fx', probe)  # #92: tiếng đoạn chậm / dừng hình
    try:
        out = base_track(job, edit_request(edit, sources), sources, work, None, probe, cached_spans,
                         overlay=has_overlay(edit), audio_only=True)
        out.replace(dst)
        return job
    finally:
        shutil.rmtree(work, ignore_errors=True)


def render_hf(job: dict, edit: post_edit.Edit, req: RenderIn, sources: list[Path], folder: Path, assemble: Callable,
              probe: Callable, rel: Callable, spans_fn: Callable = whisper_spans, broll: list[Path] | None = None) -> Path:
    """Bản dựng có phụ đề / chữ / hiệu ứng (#80): ffmpeg dựng lớp nền + trộn âm, HyperFrames vẽ lớp trên, ffmpeg ghép
    tiếng lại. job['draft'] = bản nháp 540×960, ngược lại 1080×1920. Ghi tiến độ, cảnh báo (notes) và khung xem trước."""
    import post_hf

    def step(stage: str, progress: float, **kw):
        job.update(stage=stage, progress=round(progress, 2), updated=time.time(), **kw)

    def warn(text: str):
        job['notes'].append(text)
        job.update(notes=job['notes'], updated=time.time())

    draft = bool(job.get('draft'))
    base_dir, project, out = folder / 'nen', folder / 'hf', folder / 'hf-out'
    final = folder / 'hau_ky.mp4'
    try:
        base = base_track(job, req, sources, base_dir, assemble, probe, spans_fn, overlay=True)
        step('Dựng composition HyperFrames', 0.32)
        post_hf.build(edit, base, probe(base), project, scale=post_hf.DRAFT_SCALE if draft else 1.0, warn=warn,
                      clips=sources, broll=broll)
        report = post_hf.lint(project)
        if not report.get('ok'):
            raise RuntimeError('composition lỗi: ' + '; '.join(f.get('message', '') for f in report.get('findings', [])
                                                            if f.get('severity') == 'error')[:300])
        post_hf.wait_machine(lambda pids: step(f'Chờ render HyperFrames khác trên máy (PID {pids[0]})', 0.33))
        preview = folder / 'frame.jpg'

        def progress(p: float, stage: str, frame: Path | None):
            extra = {}
            if frame is not None:
                try:
                    shutil.copy(frame, preview)
                    extra['frame'] = rel(preview)
                except OSError:  # khung bị HyperFrames dọn giữa chừng: bỏ lượt này
                    pass
            step(stage, 0.35 + 0.6 * p, **extra)

        step('Render HyperFrames', 0.35)
        video = post_hf.render(project, out / 'video.mp4', draft, progress)
        step('Ghép tiếng', 0.96)
        post_hf.mux(video, base, final)
        return final
    finally:
        for d in (base_dir, project, out):
            shutil.rmtree(d, ignore_errors=True)


def make_poster(src: Path, dst: Path, t: float = 1.0, width: int = 270):
    """Một khung jpg rộng `width` ở giây t (clip ngắn hơn t thì lấy khung đầu); nice 10, ghi tạm rồi đổi tên."""
    import os
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(f'{dst.stem}.{uuid.uuid4().hex[:6]}.tmp.jpg')
    for at in dict.fromkeys([t, 0.0]):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{at:.2f}', '-i', str(src), '-frames:v', '1',
                        '-vf', f'scale={width}:-2', '-q:v', '5', str(tmp)], capture_output=True, timeout=60,
                       preexec_fn=(lambda: os.nice(10)) if os.name == 'posix' else None)
        if tmp.is_file() and tmp.stat().st_size:
            tmp.replace(dst)
            return
    tmp.unlink(missing_ok=True)
    raise HTTPException(422, f'Không lấy được khung hình: {src.name}')


def make_strip(src: Path, dst: Path, dur: float, fw: int = 54, fh: int = 96, most: int = 120):
    """jpg n khung fw×fh xếp ngang, khung i ở giây (i + 0,5)·dur/n; nice 10, ghi tạm rồi đổi tên."""
    import math
    import os
    n = max(1, min(most, math.ceil(max(dur, 0.1))))
    step = max(dur, 0.1) / n
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(f'{dst.stem}.{uuid.uuid4().hex[:6]}.tmp.jpg')
    vf = (f'fps=1/{step:.4f}:start_time=-{step / 2:.4f},scale={fw}:{fh}:force_original_aspect_ratio=increase,'
          f'crop={fw}:{fh},tile={n}x1')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(src), '-vf', vf, '-frames:v', '1', '-q:v', '5', str(tmp)],
                   capture_output=True, timeout=120, preexec_fn=(lambda: os.nice(10)) if os.name == 'posix' else None)
    if not (tmp.is_file() and tmp.stat().st_size):
        tmp.unlink(missing_ok=True)
        raise HTTPException(422, f'Không lấy được dải khung hình: {src.name}')
    tmp.replace(dst)


def create_router(data: Path, assemble: Callable, probe: Callable, rel: Callable, absf: Callable) -> APIRouter:
    router = APIRouter(prefix='/api/post')
    jobs: dict[str, dict] = {}
    lock = asyncio.Lock()  # video nặng: một job render một lúc
    tasks: set = set()

    def source(path: str) -> Path:
        p = absf(path) if path.startswith('/files/') else Path(path).expanduser()
        if not p.is_absolute() or not p.is_file():
            raise HTTPException(400, f'Không thấy clip: {path}')
        return p.resolve()

    async def run(job: dict, req: RenderIn, sources: list[Path]):
        async with lock:
            job.update(status='running', updated=time.time())
            try:
                final = await asyncio.to_thread(render, job, req, sources, data / 'post' / job['id'], assemble, probe)
                job.update(status='done', stage='Xong', progress=1.0, file=rel(final), updated=time.time())
            except Exception as exc:
                traceback.print_exc()
                job.update(status='failed', error=str(exc)[-400:], updated=time.time())

    def render_edit(job: dict, edit: post_edit.Edit, sources: list[Path], folder: Path) -> Path:
        import clip_fx
        if any(clip_fx.active(c) for c in edit.clips):  # #92: clip có hiệu ứng → file phái sinh, như xem trước
            job.update(stage='Dựng hiệu ứng clip', progress=0.01, updated=time.time())
            edit, sources = clip_fx.prepare(edit, sources, folder.parent / 'fx', probe)
        req = edit_request(edit, sources)
        if has_overlay(edit):
            return render_hf(job, edit, req, sources, folder, assemble, probe, rel,
                             broll=[source(b.src) for b in edit.broll])
        final = render(job, req, sources, folder, assemble, probe)
        import post_hf
        scale = post_hf.DRAFT_SCALE if job.get('draft') else 1.0
        fit_frame(final, round(post_hf.W * scale), round(post_hf.H * scale))
        return final

    router.edits = post_edit.register(router, data, lock, source, probe, rel, render_edit,  # #214: hàm bản dựng cho showcase
                                      lambda edit, sources, dst: preview_audio(edit, sources, dst, probe))

    @router.post('/render')
    async def start(req: RenderIn):
        sources = [source(c.path) for c in req.clips]
        for c, src in zip(req.clips, sources):
            if probe(src) - c.trim_start - c.trim_end < MIN_KEEP:
                raise HTTPException(400, f'Cắt quá tay: {src.name} còn dưới {MIN_KEEP}s')
        if req.audio.music:
            import audio_bed
            if req.audio.music not in audio_bed.catalog():
                raise HTTPException(400, f'Không có bài nhạc: {req.audio.music}')
        job = {'id': uuid.uuid4().hex[:10], 'status': 'queued', 'stage': 'Chờ', 'progress': 0.0, 'file': None,
               'error': '', 'notes': [], 'audio': None, 'created': time.time(), 'updated': time.time()}
        jobs[job['id']] = job
        task = asyncio.create_task(run(job, req, sources))
        tasks.add(task)
        task.add_done_callback(tasks.discard)
        return {'id': job['id'], 'status': job['status']}

    @router.get('/options')
    async def options():
        import audio_bed
        try:
            import voice_unify
            voices = voice_unify.saved_voices()
        except Exception:
            voices = []
        music = [{'id': s['id'], 'name': s['id'].removeprefix('music-').replace('-', ' ').title(),
                  'duration': s.get('duration_s', 0)} for s in audio_bed.catalog().values() if s['id'].startswith('music-')]
        return {'music': music, 'voices': voices}

    posters = data / 'posters'
    poster_gate = asyncio.Semaphore(2)  # ffmpeg cắt ảnh: 2 cái một lúc, không tranh CPU với Whisper / xem trước

    @router.get('/poster')
    async def poster(src: str, t: float = Query(1.0, ge=0, le=36000)):
        """Ảnh đại diện jpg của clip (#153) cho ô Nguồn, avatar bản dựng: tạo một lần bằng ffmpeg, cache theo băm
        đường dẫn + mtime + cỡ file; thay cho <video preload> ở mỗi ô (đo: 18 ô video ~17 s mới đủ hình)."""
        path = source(src)
        st = path.stat()
        key = hashlib.sha1(f'{path}|{st.st_mtime_ns}|{st.st_size}|{t:.2f}'.encode()).hexdigest()[:24]
        dst = posters / f'{key}.jpg'
        if not dst.is_file():
            async with poster_gate:
                if not dst.is_file():
                    await asyncio.to_thread(make_poster, path, dst, t)
        return FileResponse(dst, media_type='image/jpeg', headers={'Cache-Control': 'private, max-age=604800'})

    @router.get('/durations')
    async def durations(src: list[str] = Query(default=[], max_length=500)):
        """Thời lượng (giây) các clip cho nhãn ô Nguồn (#175): đo một lần bằng ffprobe, cache cạnh poster theo băm đường
        dẫn + mtime + cỡ file; không cần nạp <video>. Clip không có / đo lỗi → null."""
        out = {}
        for s in dict.fromkeys(src):
            try:
                path = source(s)
                st = path.stat()
                key = hashlib.sha1(f'dur|{path}|{st.st_mtime_ns}|{st.st_size}'.encode()).hexdigest()[:24]
                dst = posters / f'{key}.dur'
                if not dst.is_file():
                    async with poster_gate:
                        dur = await asyncio.to_thread(probe, path)
                    posters.mkdir(parents=True, exist_ok=True)
                    dst.write_text(f'{float(dur):.3f}')
                out[s] = round(float(dst.read_text()), 3)
            except Exception:
                out[s] = None
        return out

    @router.get('/strip')
    async def strip(src: str):
        """Dải khung hình timeline (#153): mọi khung 54×96 (9:16) xếp ngang, cách đều cả file (≤ 120 khung, ≥ 1 s một
        khung) trong một jpg; UI lấy số khung = naturalWidth / 54. Tạo một lần lúc chọn video, cache như poster."""
        path = source(src)
        st = path.stat()
        key = hashlib.sha1(f'strip|{path}|{st.st_mtime_ns}|{st.st_size}'.encode()).hexdigest()[:24]
        dst = posters / f'{key}.jpg'
        if not dst.is_file():
            async with poster_gate:
                if not dst.is_file():
                    await asyncio.to_thread(make_strip, path, dst, probe(path))
        return FileResponse(dst, media_type='image/jpeg', headers={'Cache-Control': 'private, max-age=604800'})

    peaks_cache: dict = {}

    @router.get('/peaks')
    async def peaks(src: str, n: int = Query(600, ge=50, le=4000)):
        """Sóng âm của một nguồn tiếng (#143): id catalog hoặc file trên máy → {dur, peaks: n đỉnh 0..1} cho khối tiếng."""
        import audio_bed
        import numpy as np
        song = audio_bed.catalog().get(src)
        path = audio_bed.LIBRARY / song['file'] if song else source(src)
        key = (str(path), path.stat().st_mtime_ns, n)
        if key not in peaks_cache:
            x = await asyncio.to_thread(audio_bed.read, path)
            k = max(1, x.size // n)
            env = np.abs(x[:k * (x.size // k)]).reshape(-1, k).max(axis=1) if x.size else np.zeros(1)
            top = float(env.max()) or 1.0
            if len(peaks_cache) > 128:
                peaks_cache.clear()
            peaks_cache[key] = {'dur': round(x.size / audio_bed.SR, 3), 'peaks': [round(float(v) / top, 3) for v in env]}
        return peaks_cache[key]

    @router.get('/music/{music_id}')
    async def music_file(music_id: str):
        """Nhạc hoặc SFX trong catalog (nghe thử ở tab Âm thanh, #108)."""
        import audio_bed
        song = audio_bed.catalog().get(music_id)
        if not song:
            raise HTTPException(404, 'Không có âm thanh này')
        return FileResponse(audio_bed.LIBRARY / song['file'])

    @router.get('/library')
    async def library():
        """Thư viện kéo thả của tab Hậu kỳ (#108): skills/post/library.json + phong cách học từ Video mẫu (#159)."""
        import post_library
        return post_library.library()

    @router.get('/voice/{name}')
    async def voice_file(name: str):
        import base64
        import voice_unify
        if name not in voice_unify.saved_voices():
            raise HTTPException(404, 'Không có giọng mẫu này')
        meta = json.loads((Path(voice_unify.VOICE_CLONE_DIR) / 'saved_voices' / f'{name}.json').read_text())
        return Response(base64.b64decode(meta['audio_b64']), media_type='audio/wav')

    @router.get('/render/{job_id}')
    async def status(job_id: str):
        if job_id not in jobs:
            raise HTTPException(404, 'Không có job này')
        return jobs[job_id]

    return router
