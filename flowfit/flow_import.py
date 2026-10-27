"""Nhập clip MP4 có sẵn trên máy (Downloads hoặc chọn file) vào FlowFit để ghép."""
import asyncio
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

DOWNLOADS = Path(os.environ.get('FLOWFIT_DOWNLOADS', str(Path.home() / 'Downloads'))).resolve()
DEFAULT_SETTINGS = {
    'auto_import': False,  # tự nhập gói mới trong Downloads: tắt mặc định
    'voice': 'Chị gái',  # giọng mẫu trong ~/Voice_Clone/saved_voices; '' = giữ giọng gốc
}
WATCH_EVERY = 10  # giây
SETTLE = 8  # file phải đứng yên chừng này giây mới coi là tải xong
DEFAULT_KOC_PACKAGE = (
    'GÓI KOC MẶC ĐỊNH (user không viết brief — bắt buộc đủ các lớp, không lớp nào bị bỏ): '
    '(1) HOOK chữ lớn 0–1,5 giây, tối đa 6 chữ, rút từ ý câu thoại đầu, không bịa giá/thông số; '
    '(2) PHỤ ĐỀ tiếng Việt từng cụm 2–4 chữ khớp đúng thời gian thoại, đặt vùng an toàn 9:16 (khoảng y 1180–1420 trên khung cao 1920, '
    'chừa mép phải 150 px cho nút TikTok), không che mặt và sản phẩm; '
    '(3) CTA chữ trong 3 giây cuối, theo ý câu thoại cuối (ví dụ "Xem giỏ hàng nha"); '
    '(4) chỉnh màu nhẹ cho các cảnh đồng nhất, không đổi màu sản phẩm; '
    '(5) không zoom in/out lặp, không hiệu ứng thừa, không bounce.')
AUDIO_LOCKED = ('ÂM THANH ĐÃ XONG: nhạc nền CC0 + SFX (whoosh ở điểm nối, chime ở CTA) đã được trộn sẵn và master −14 LUFS trong '
                'tiếng video nguồn. KHÔNG thêm nhạc, KHÔNG autoMatch/chỉnh mức, giữ nguyên track tiếng.')
CLIP_RE = re.compile(r'^(?P<slug>.+)_canh(?P<idx>\d{1,2})\.mp4$', re.I)


def revoice(paths: list[Path], dialogues: list[str], folder: Path, voice: str) -> tuple[list[Path], str]:
    """Đọc lại thoại mọi cảnh bằng một giọng mẫu. Lỗi → giữ tiếng gốc, trả kèm thông báo."""
    if not voice:
        return paths, ''
    try:
        import voice_unify
        return voice_unify.unify(paths, dialogues, folder / 'voice', voice=voice), f'Đã khoá giọng «{voice}» cho {len(paths)} cảnh'
    except Exception as exc:
        return paths, f'Khoá giọng lỗi, giữ giọng gốc: {str(exc)[-200:]}'


def build_brief(script: dict, user_brief: str, audio_locked: bool) -> str:
    """Brief hậu kỳ đầy đủ từ *_kichban.json; brief trống → gói KOC mặc định."""
    lines = [f"Video: {script.get('title') or 'KOC thời trang'}."]
    for label, key in (('Nhân vật', 'characterBible'), ('Sản phẩm', 'productBible'), ('Bối cảnh', 'setting')):
        if script.get(key):
            lines.append(f'{label}: {script[key]}')
    for i, scene in enumerate(script.get('scenes') or [], 1):
        lines.append(f"Cảnh {i} ({scene.get('purpose') or ''}): thoại «{scene.get('dialogue') or ''}»")
    lines.append(user_brief.strip() or DEFAULT_KOC_PACKAGE)
    if audio_locked:
        lines.append(AUDIO_LOCKED)
    return '\n'.join(lines)


def scene_timing(paths: list[Path]) -> tuple[list[float], list[tuple[float, float]]]:
    """Điểm nối cảnh và span thoại trên timeline ghép (Whisper CPU trên từng cảnh)."""
    import sys
    spans = json.loads(subprocess.run([sys.executable, str(Path(__file__).with_name('voice_unify.py')), 'spans', *map(str, paths)],
                                      capture_output=True, text=True, check=True).stdout)
    offset, cuts, timeline = 0.0, [], []
    for path, span in zip(paths, spans):
        if span['start'] is not None:
            timeline.append((round(offset + span['start'], 3), round(offset + span['end'], 3)))
        offset += float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)],
                                       capture_output=True, text=True, check=True).stdout)
        cuts.append(round(offset, 3))
    return cuts[:-1], timeline


def has_audio(path: Path) -> bool:
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index',
                          '-of', 'csv=p=0', str(path)], capture_output=True, text=True)
    return bool(out.stdout.strip())


def copy_clip(src: Path, dst: Path):
    """Copy a clip; clips without an audio track get a silent one so assembly can mix audio."""
    if has_audio(src):
        shutil.copyfile(src, dst)
        return
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(src), '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
                    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', str(dst)], check=True)


def scan_packages(folder: Path = DOWNLOADS) -> list[dict]:
    """Group `<slug>_canhN.mp4` clips (plus optional `<slug>_kichban.json`) found in Downloads."""
    groups: dict[str, dict] = {}
    for clip in folder.glob('*.mp4'):
        m = CLIP_RE.match(clip.name)
        if m:
            g = groups.setdefault(m['slug'], {'slug': m['slug'], 'clips': {}, 'script': None})
            g['clips'][int(m['idx'])] = clip
    for script in folder.glob('*_kichban*.json'):
        slug = re.sub(r'_kichban.*$', '', script.stem)
        g = groups.setdefault(slug, {'slug': slug, 'clips': {}, 'script': None})
        if not g['script'] or script.stat().st_mtime > g['script'].stat().st_mtime:
            g['script'] = script
    out = []
    for g in groups.values():
        data = {}
        if g['script']:
            try:
                data = json.loads(g['script'].read_text())
            except ValueError:
                data = {}
        scenes = data.get('scenes') or []
        total = max([len(scenes)] + list(g['clips']))
        newest = max([p.stat().st_mtime for p in g['clips'].values()] + ([g['script'].stat().st_mtime] if g['script'] else []))
        out.append({
            'slug': g['slug'], 'title': data.get('title') or g['slug'].replace('_', ' '),
            'script': g['script'].name if g['script'] else None,
            'scenes': [{'idx': i, 'file': g['clips'][i].name if i in g['clips'] else None,
                        'dialogue': (scenes[i - 1].get('dialogue') if i - 1 < len(scenes) else '') or ''}
                       for i in range(1, total + 1)],
            'ready': bool(g['clips']) and all(i in g['clips'] for i in range(1, total + 1)),
            'updated': newest,
        })
    return sorted(out, key=lambda p: -p['updated'])


class ImportSettings(BaseModel):
    auto_import: bool = False
    voice: str = Field(default='Chị gái', max_length=80)


class ImportIn(BaseModel):
    brief: str = Field(default='', max_length=4000)


def create_router(db, save_db, out_dir: Path, rel, new_id, now, log, assemble_video, absf=None):
    router = APIRouter(prefix='/api/flow-import')

    def settings() -> dict:
        return {**DEFAULT_SETTINGS, **db.get('clip_import', {})}

    def make_batch(title: str, brief: str, clips: list[Path], dialogues: list[str], source: str,
                   script: dict | None = None):
        script = script or {}
        bid = f"{new_id()[:4]}-flow"
        folder = out_dir / bid
        folder.mkdir(parents=True, exist_ok=True)
        copied = []
        for i, clip in enumerate(clips):
            dst = folder / f"scene{i + 1}{clip.suffix.lower() or '.mp4'}"
            copy_clip(clip, dst)
            copied.append(dst)
        copied, voice_note = revoice(copied, dialogues, folder, settings().get('voice', ''))
        scenes = []
        for i, dst in enumerate(copied):
            video = rel(dst)
            meta = (script.get('scenes') or [])[i] if i < len(script.get('scenes') or []) else {}
            scenes.append({'idx': i, 'status': 'done', 'video': video, 'image': None, 'transition': 'start' if i == 0 else 'continue',
                           'chain_src': scenes[-1]['video'] if scenes else None, 'dialogue': dialogues[i] if i < len(dialogues) else '',
                           'purpose': meta.get('purpose') or f'Cảnh {i + 1}', 'candidates': [], 'error': ''})
        batch = {
            'id': bid, 'name': title, 'auto_name': False, 'created': now(), 'paused': False, 'kol': None, 'shared': [],
            'skill_id': 'flow-import', 'prompt': build_brief(script, brief, absf is not None), 'user_brief': brief,
            'source': source, 'auto_assemble': True, 'scenes': len(scenes),
            'videos': [{'id': new_id(), 'status': 'producing', 'error': '', 'final': None,
                        'storyboard': {'kol_bible': script.get('characterBible', ''), 'product_bible': script.get('productBible', ''),
                                       'setting': script.get('setting', '')} if script else None,
                        'scenes': scenes, 'product': {'name': title, 'images': []}, 'log': []}],
        }
        log(batch['videos'][0], f'Đã nhập {len(scenes)} clip từ máy')
        if voice_note:
            log(batch['videos'][0], voice_note)
        db['batches'].insert(0, batch)
        save_db()
        return batch

    def audio_bed_step(batch):
        """Trộn sẵn nhạc + SFX + master vào video đã ghép. Lỗi → giữ bản ghép, ghi log."""
        video = batch['videos'][0]
        try:
            import audio_bed
            final = absf(video['final'].split('?')[0])
            cuts, spans = scene_timing([absf(s['video']) for s in video['scenes']])
            dst = final.with_name(final.stem + '_bed.mp4')
            decision = audio_bed.mix(final, dst, cuts, spans)
            video['final'] = rel(dst) + f'?v={int(now())}'
            batch['audio_bed'] = decision
            log(video, f"Đã trộn nhạc «{decision['music']}» + {len(decision['sfx'])} SFX, master {decision['master']['lufs']} LUFS")
        except Exception as exc:
            batch['prompt'] = batch['prompt'].replace(AUDIO_LOCKED, '')
            log(video, f'Trộn nhạc/SFX lỗi, giữ tiếng gốc: {str(exc)[-200:]}')
        save_db()

    async def finish(batch):
        await assemble_video(batch, batch['videos'][0])
        if absf is not None:
            await asyncio.to_thread(audio_bed_step, batch)
        return batch

    @router.get('/config')
    async def config():
        try:
            import voice_unify
            voices = voice_unify.saved_voices()
        except Exception:
            voices = []
        return {'settings': settings(), 'downloads': str(DOWNLOADS), 'voices': voices}

    @router.put('/config')
    async def set_config(body: ImportSettings):
        db['clip_import'] = {**db.get('clip_import', {}), 'auto_import': body.auto_import, 'voice': body.voice}
        save_db()
        return {k: settings()[k] for k in DEFAULT_SETTINGS}

    def source(pkg):
        return f"downloads:{pkg['slug']}:{int(pkg['updated'])}"

    def imported_sources():
        return {b.get('source') for b in db['batches'] if b.get('skill_id') == 'flow-import'}

    running = set()

    async def import_pkg(pkg, brief: str):
        if source(pkg) in running:
            raise HTTPException(409, 'Gói này đang được nhập')
        running.add(source(pkg))
        try:
            return await _import(pkg, brief)
        finally:
            running.discard(source(pkg))

    async def _import(pkg, brief: str):
        clips = [DOWNLOADS / s['file'] for s in pkg['scenes']]
        script = {}
        if pkg.get('script'):
            try:
                script = json.loads((DOWNLOADS / pkg['script']).read_text())
            except (OSError, ValueError):
                script = {}
        batch = await asyncio.to_thread(make_batch, pkg['title'], brief, clips, [s['dialogue'] for s in pkg['scenes']],
                                        source(pkg), script)
        return await finish(batch)

    @router.get('/packages')
    async def packages():
        done = imported_sources()
        return [{**p, 'imported': source(p) in done} for p in scan_packages()]

    @router.post('/packages/{slug}')
    async def import_package(slug: str, body: ImportIn):
        pkg = next((p for p in scan_packages() if p['slug'] == slug), None)
        if not pkg:
            raise HTTPException(404, 'Không thấy gói clip này trong Downloads')
        if not pkg['ready']:
            missing = [s['idx'] for s in pkg['scenes'] if not s['file']]
            raise HTTPException(409, f'Thiếu clip cảnh {", ".join(map(str, missing))}')
        return await import_pkg(pkg, body.brief)

    async def watch_once():
        """Tự nhập gói mới: đủ clip + có kịch bản (tool tải kịch bản sau cùng) + file đã đứng yên."""
        if not settings().get('auto_import'):
            return []
        if 'auto_since' not in db.setdefault('clip_import', {}):
            db['clip_import']['auto_since'] = now()
            save_db()
        since = db['clip_import']['auto_since']
        if any(DOWNLOADS.glob('*.crdownload')):
            return []
        done, out = imported_sources(), []
        for pkg in scan_packages():
            if pkg['ready'] and pkg['script'] and pkg['updated'] >= since and now() - pkg['updated'] >= SETTLE \
                    and source(pkg) not in done and source(pkg) not in running:
                out.append(await import_pkg(pkg, ''))
        return out

    async def watch():
        while True:
            try:
                await watch_once()
            except Exception as exc:  # một gói lỗi không được làm dừng vòng theo dõi
                print('flow-import watch:', exc, flush=True)
            await asyncio.sleep(WATCH_EVERY)

    router.watch = watch
    router.watch_once = watch_once

    @router.post('/upload')
    async def upload(clips: list[UploadFile] = File(...), title: str = Form(''), brief: str = Form('')):
        if not clips or len(clips) > 10:
            raise HTTPException(400, 'Chọn 1–10 clip MP4')
        tmp = out_dir / f'_upload_{new_id()}'
        tmp.mkdir(parents=True)
        try:
            paths = []
            for i, f in enumerate(sorted(clips, key=lambda c: c.filename or '')):
                if not (f.filename or '').lower().endswith(('.mp4', '.mov', '.webm')):
                    raise HTTPException(400, f'{f.filename}: chỉ nhận MP4/MOV/WebM')
                p = tmp / f'{i:02d}_{Path(f.filename).name}'
                p.write_bytes(await f.read())
                paths.append(p)
            batch = await asyncio.to_thread(make_batch, title.strip() or 'Clip từ máy', brief, paths, [], 'upload')
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        return await finish(batch)

    return router
