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
import json
import shutil
import subprocess
import time
import traceback
import uuid
from pathlib import Path
from typing import Callable, Literal

from fastapi import APIRouter, HTTPException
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


class AudioIn(BaseModel):
    music: str = ''  # id bài trong assets/audio/cc0/catalog.json; '' = không nhạc
    volume_db: float = Field(0.0, ge=-20, le=20)
    duck: bool = True  # tự hạ nhạc khi có thoại
    whoosh: bool = False
    chime: bool = False
    voice_lock: bool = False
    voice: str = ''  # giọng mẫu trong ~/Voice_Clone/saved_voices; '' = giọng clip đầu


class RenderIn(BaseModel):
    clips: list[ClipIn] = Field(min_length=1)
    audio: AudioIn = AudioIn()


def cut_copy(src: Path, dst: Path, start: float, keep: float):
    """Bản cắt [start, start+keep) của src; clip không có tiếng được thêm track im lặng để ghép được."""
    silent = [] if has_audio(src) else ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{start:.3f}', '-i', str(src), *silent, '-t', f'{keep:.3f}',
                        '-map', '0:v:0', '-map', '1:a:0' if silent else '0:a:0', '-c:v', 'libx264', '-crf', '16',
                        '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
                        str(dst)], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f'ffmpeg cắt {src.name}: {r.stderr[-300:]}')


def timeline(durations: list[float], joins: list[str]) -> list[float]:
    """Thời điểm mỗi clip bắt đầu trên video ghép (theo cách server.assemble nối)."""
    starts, end = [], 0.0
    for i, (d, join) in enumerate(zip(durations, joins)):
        start = 0.0 if i == 0 else end - (XFADE if join == 'fade' else 0.0)
        if i > 0 and join == 'trim':
            d -= 1 / FPS
        starts.append(start)
        end = start + d
    return starts


def whisper_spans(paths: list[Path]) -> list[dict]:
    """Đoạn nói trong từng clip (Whisper local, tiến trình riêng)."""
    import whisper_asr
    return whisper_asr.run(paths)


def render(job: dict, req: RenderIn, sources: list[Path], folder: Path, assemble: Callable, probe: Callable,
           spans_fn: Callable = whisper_spans) -> Path:
    """Chạy đồng bộ (trong thread): cắt → khoá giọng → ghép → nhạc/SFX. Ghi tiến độ vào job."""
    def step(stage: str, progress: float):
        job.update(stage=stage, progress=round(progress, 2), updated=time.time())

    work = folder / 'work'
    work.mkdir(parents=True, exist_ok=True)
    final = folder / 'hau_ky.mp4'
    try:
        step('Cắt clip', 0.05)
        paths = []
        for i, (c, src) in enumerate(zip(req.clips, sources)):
            dst = work / f'clip_{i + 1}.mp4'
            cut_copy(src, dst, c.trim_start, probe(src) - c.trim_start - c.trim_end)
            paths.append(dst)
            step('Cắt clip', 0.05 + 0.25 * (i + 1) / len(sources))
        a = req.audio
        if a.voice_lock:
            step('Khoá giọng', 0.3)
            import voice_unify
            paths = [Path(p) for p in voice_unify.unify(paths, [], work / 'voice', voice=a.voice or None)]
        step('Ghép clip', 0.5)
        joins = [c.join for c in req.clips]
        assembled = work / 'ghep.mp4'
        assemble(list(zip(paths, joins)), assembled)
        if not (a.music or a.whoosh or a.chime):
            shutil.move(str(assembled), final)
            return final
        step('Nhạc nền + SFX', 0.75)
        import audio_bed
        starts = timeline([probe(p) for p in paths], joins)
        cuts = [round(s + (XFADE / 2 if j == 'fade' else 0.0), 3) for s, j in zip(starts[1:], joins[1:])]
        spans: list[tuple[float, float]] = []
        if (a.music and a.duck) or a.chime:
            try:
                spans = [(round(s + sp['start'], 3), round(s + sp['end'], 3))
                         for s, sp in zip(starts, spans_fn(paths)) if sp.get('start') is not None]
            except Exception as exc:  # không đọc được thoại: vẫn trộn nhạc, chỉ bỏ tự hạ / chime
                traceback.print_exc()
                job['notes'].append(f'Không đọc được đoạn thoại, bỏ tự hạ nhạc và chime: {str(exc)[-200:]}')
        job['audio'] = {**audio_bed.mix(assembled, final, cuts, spans, music=a.music or None, volume_db=a.volume_db,
                                        duck=a.duck, whoosh=a.whoosh, chime=a.chime), 'speech': spans}
        return final
    finally:
        shutil.rmtree(work, ignore_errors=True)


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


def has_overlay(edit: post_edit.Edit) -> bool:
    return bool(edit.captions or edit.texts or edit.fx)


def render_hf(job: dict, edit: post_edit.Edit, req: RenderIn, sources: list[Path], folder: Path, assemble: Callable,
              probe: Callable, rel: Callable, spans_fn: Callable = whisper_spans) -> Path:
    """Bản dựng có phụ đề / chữ / hiệu ứng (#80): ffmpeg dựng lớp nền + trộn âm, HyperFrames vẽ lớp trên, ffmpeg ghép
    tiếng lại. job['draft'] = bản nháp 540×960, ngược lại 1080×1920. Ghi tiến độ, cảnh báo (notes) và khung xem trước."""
    import audio_bed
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
        base = render(Part(job, 0.0, 0.3), req, sources, base_dir, assemble, probe, spans_fn)
        if job.get('audio') is None:  # không nhạc / SFX: vẫn master −14 LUFS, AAC
            step('Chuẩn âm lượng', 0.3)
            mastered = base_dir / 'master.mp4'
            job['audio'] = audio_bed.mix(base, mastered, [], [], music=None, whoosh=False, chime=False)
            base = mastered
        step('Dựng composition HyperFrames', 0.32)
        post_hf.build(edit, base, probe(base), project, scale=post_hf.DRAFT_SCALE if draft else 1.0, warn=warn)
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
        req = RenderIn(clips=[ClipIn(path=str(src), trim_start=c.in_, trim_end=max(c.dur - c.out, 0.0),
                                     join='cut' if i == 0 else post_edit.JOIN_TO_RENDER[edit.joins[i - 1].type])
                              for i, (c, src) in enumerate(zip(edit.clips, sources))],
                       audio=AudioIn(**edit.audio.model_dump()))
        if has_overlay(edit):
            return render_hf(job, edit, req, sources, folder, assemble, probe, rel)
        return render(job, req, sources, folder, assemble, probe)

    post_edit.register(router, data, lock, source, probe, rel, render_edit)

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
        """Thư viện kéo thả của tab Hậu kỳ (#108): skills/post/library.json nguyên văn."""
        return json.loads(LIBRARY.read_text())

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
