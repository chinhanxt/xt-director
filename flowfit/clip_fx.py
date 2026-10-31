"""Hiệu ứng hình / thời gian trên một clip (#92): reframe, crop, grade, speed, freeze, deflicker.

Clip có hiệu ứng được dựng lại một lần bằng ffmpeg thành file phái sinh (cả file gốc, không ghi đè gốc) trong
data/post/<id>/fx/. Xem trước (lớp clip HyperFrames) và bản xuất (base_track ffmpeg) đều đọc đúng file này, nên hình
trong xem trước giống bản xuất. Mốc in / out của clip vẫn tính trên file gốc; tmap đổi sang mốc trên file phái sinh.
Bản dựng không dùng trường mới đi qua y như trước (plan trả nguyên clip, nguyên nguồn).
"""
import hashlib
import json
import subprocess
import threading
from pathlib import Path

FIELDS = ('reframe', 'crop', 'grade', 'speed', 'freeze', 'deflicker')
KEEP = 16  # số file phái sinh giữ lại mỗi bản dựng (file cũ nhất bị dọn)
# Preset màu (dải số của recipe R-color-*: Natural Portrait cho da, Product Polish cho sản phẩm); trường chỉnh tay cộng thêm
PRESETS = {'natural-portrait': {'exposure': 0.02, 'wb': 0.02, 'contrast': -0.03, 'saturation': -0.04},
           'product-polish': {'exposure': 0.01, 'contrast': 0.06, 'saturation': 0.02}}
_locks: dict[str, threading.Lock] = {}
_guard = threading.Lock()


def active(c) -> bool:
    return any(getattr(c, f, None) for f in FIELDS)


def tmap(c, x: float) -> float:
    """Mốc x trên file gốc → mốc trên file phái sinh (đoạn đổi tốc độ dài 1/rate lần, dừng hình chèn dur giây tại t)."""
    y = x
    s = getattr(c, 'speed', None)
    if s:
        y += (min(max(x, s.t0), s.t1) - s.t0) * (1 / s.rate - 1)
    f = getattr(c, 'freeze', None)
    if f and x > f.t:
        y += f.dur
    return y


def span(c) -> float:
    """Độ dài clip trên timeline (out − in trên file gốc khi không đổi tốc độ / dừng hình)."""
    if not (getattr(c, 'speed', None) or getattr(c, 'freeze', None)):
        return c.out - c.in_
    return tmap(c, c.out) - tmap(c, c.in_)


def fx_dict(c) -> dict:
    return {f: getattr(c, f).model_dump() if hasattr(getattr(c, f), 'model_dump') else getattr(c, f)
            for f in FIELDS if getattr(c, f, None)}


def derived_name(c, src: Path) -> str:
    st = src.stat()
    key = json.dumps([str(src), st.st_size, st.st_mtime_ns, fx_dict(c)], sort_keys=True)
    return hashlib.sha1(key.encode()).hexdigest()[:12] + '.mp4'


def plan(edit, sources: list[Path], cache: Path):
    """(bản dựng, nguồn, việc cần dựng) cho render / xem trước: clip có hiệu ứng thay bằng file phái sinh (đường dẫn
    trong cache, có thể chưa dựng), in / out / dur đổi sang mốc phái sinh, bỏ các trường hiệu ứng. Không chạy ffmpeg."""
    if not any(active(c) for c in edit.clips):
        return edit, list(sources), []
    clips, srcs, todo = [], [], []
    for c, src in zip(edit.clips, sources):
        if not active(c):
            clips.append(c)
            srcs.append(src)
            continue
        dst = cache / derived_name(c, Path(src))
        clips.append(c.model_copy(update={'src': str(dst), 'in_': round(tmap(c, c.in_), 4),
                                          'out': round(tmap(c, c.out), 4), 'dur': round(tmap(c, c.dur), 4),
                                          **{f: None for f in FIELDS}}))
        srcs.append(dst)
        todo.append((c, Path(src), dst))
    return edit.model_copy(update={'clips': clips}), srcs, todo


def prepare(edit, sources: list[Path], cache: Path, probe=None):
    """plan + dựng mọi file phái sinh còn thiếu; dur của clip = độ dài đo thật của file phái sinh (probe)."""
    out, srcs, todo = plan(edit, sources, cache)
    if not todo:
        return out, srcs
    made = {dst: ensure(c, src, dst) for c, src, dst in todo}
    if probe is not None:
        clips = [c.model_copy(update={'dur': round(probe(Path(c.src)), 4)}) if Path(c.src) in made else c
                 for c in out.clips]
        out = out.model_copy(update={'clips': clips})
    return out, srcs


def ensure(c, src: Path, dst: Path) -> Path:
    """Dựng file phái sinh dst của clip c từ src nếu chưa có (an toàn khi gọi song song cùng dst)."""
    with _guard:
        lock = _locks.setdefault(str(dst), threading.Lock())
    with lock:
        if dst.is_file():
            return dst
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_name(f'.{dst.stem}.tmp.mp4')
        r = subprocess.run(command(c, src, tmp), capture_output=True, text=True)
        if r.returncode != 0:
            tmp.unlink(missing_ok=True)
            raise RuntimeError(f'ffmpeg hiệu ứng clip {src.name}: {r.stderr[-400:]}')
        tmp.replace(dst)
        for old in sorted(dst.parent.glob('*.mp4'), key=lambda p: p.stat().st_mtime, reverse=True)[KEEP:]:
            old.unlink(missing_ok=True)
        return dst


def probe_video(src: Path) -> tuple[int, int, str, float, bool]:
    """(rộng, cao, fps dạng phân số, độ dài, có tiếng)."""
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,width,height,r_frame_rate',
                          '-show_entries', 'format=duration', '-of', 'json', str(src)],
                         capture_output=True, text=True, check=True).stdout
    info = json.loads(out)
    v = next(s for s in info['streams'] if s.get('codec_type') == 'video')
    has_a = any(s.get('codec_type') == 'audio' for s in info['streams'])
    return int(v['width']), int(v['height']), v.get('r_frame_rate') or '24/1', float(info['format']['duration']), has_a


def look_filters(c, w: int, h: int) -> list[str]:
    """Bộ lọc hình tĩnh theo thứ tự: khử nháy → crop mép → reframe → màu."""
    fs = []
    if c.deflicker:
        fs.append(f'deflicker=size={c.deflicker.size}:mode={c.deflicker.mode}')
    if c.crop:
        k = c.crop
        fs.append(f'crop=w=iw*{1 - k.left - k.right:.4f}:h=ih*{1 - k.top - k.bottom:.4f}:x=iw*{k.left:.4f}:y=ih*{k.top:.4f}')
        fs.append(f'scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h}')
    if c.reframe:
        r = c.reframe
        fs.append(f'crop=w=iw/{r.scale:.4f}:h=ih/{r.scale:.4f}:x=clip(iw*{r.x:.4f}-ow/2\\,0\\,iw-ow)'
                  f':y=clip(ih*{r.y:.4f}-oh/2\\,0\\,ih-oh)')
        fs.append(f'scale={w}:{h}:flags=lanczos')
    if c.grade:
        g = grade_values(c.grade)
        if g['exposure']:
            gain = 2 ** g['exposure']
            fs.append(f'colorchannelmixer=rr={gain:.4f}:gg={gain:.4f}:bb={gain:.4f}')
        if g['wb'] or g['tint']:
            fs.append(f'colorbalance=rm={g["wb"] * 0.3:.4f}:bm={-g["wb"] * 0.3:.4f}:gm={-g["tint"] * 0.3:.4f}')
        if g['contrast'] or g['saturation']:
            fs.append(f'eq=contrast={1 + g["contrast"]:.4f}:saturation={1 + g["saturation"]:.4f}')
    fs.append('setsar=1')
    return fs


def grade_values(g) -> dict:
    base = PRESETS.get(g.preset or '', {})
    return {k: base.get(k, 0.0) + getattr(g, k) for k in ('exposure', 'wb', 'tint', 'contrast', 'saturation')}


def command(c, src: Path, dst: Path) -> list[str]:
    """Lệnh ffmpeg dựng cả file gốc thành file phái sinh: lọc hình, rồi chia đoạn theo tốc độ / dừng hình và nối lại.
    Đoạn chậm: hình setpts/rate; tiếng atempo (giữ cao độ) hoặc tắt. Dừng hình: nhân khung tại t thêm dur giây, tiếng im."""
    w, h, fps, total, has_a = probe_video(src)
    s, f = c.speed, c.freeze
    cuts = sorted({x for x in ([s.t0, s.t1] if s else []) + ([f.t] if f else []) if 0 < x < total})
    bounds = [0.0, *cuts, total]
    fc = [f'[0:v]{",".join(look_filters(c, w, h))}[vl]']
    n = len(bounds) - 1
    if n == 1 and not f and not (s and s.rate != 1):  # #221: đổi tốc độ cả file (t0 = 0, t1 = hết) cũng đi nhánh dưới
        fc.append(f'[vl]fps={fps},format=yuv420p[vout]')
        if has_a:
            fc.append('[0:a]aresample=48000[aout]')
    else:
        fc.append(f'[vl]split={n}' + ''.join(f'[vs{i}]' for i in range(n)))
        if has_a:
            fc.append(f'[0:a]aresample=48000,asplit={n}' + ''.join(f'[as{i}]' for i in range(n)))
        for i, (a, b) in enumerate(zip(bounds, bounds[1:])):
            slow = s is not None and s.t0 <= a and b <= s.t1 and s.rate != 1
            hold = f is not None and abs(a - f.t) < 1e-6
            pts = f'(PTS-STARTPTS)/{s.rate:.5f}' if slow else 'PTS-STARTPTS'
            v = f'[vs{i}]trim=start={a:.5f}:end={b:.5f},setpts={pts}'
            if hold:
                v += f',tpad=start_mode=clone:start_duration={f.dur:.4f}'
            fc.append(v + f'[v{i}]')
            if has_a:
                x = f'[as{i}]atrim=start={a:.5f}:end={b:.5f},asetpts=PTS-STARTPTS'
                if slow:
                    x += f',atempo={s.rate:.5f}' + (',volume=0' if s.audio == 'mute' else '')
                if hold:
                    x += f',adelay={round(f.dur * 1000)}:all=1'
                fc.append(x + f'[a{i}]')
        fc.append(''.join(f'[v{i}]' for i in range(n)) + f'concat=n={n}:v=1:a=0,fps={fps},format=yuv420p[vout]')
        if has_a:
            fc.append(''.join(f'[a{i}]' for i in range(n)) + f'concat=n={n}:v=0:a=1[aout]')
    audio = ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] if has_a else []
    return ['ffmpeg', '-v', 'error', '-y', '-i', str(src), '-filter_complex', ';'.join(fc), '-map', '[vout]',
            '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', *audio, '-movflags', '+faststart', str(dst)]
