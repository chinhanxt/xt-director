"""Đo video mẫu bằng số (#159), không cần AI: nhịp cắt, hook 3 s, chữ trên hình, flash, màu / tông, nhạc (BPM,
cắt theo phách), ảnh bìa và ảnh timeline cho AI đọc.

- Dò cảnh / độ dài shot: OpenMontage `tools/analysis/video_analyzer.py` + `scene_detect.py` (AGPLv3), chạy như công cụ
  riêng qua `vendor/OpenMontage/run.py` (subprocess, đọc JSON). Cắt có rơi đúng phách: `lib/verify_scene_pacing.py`.
- Ảnh `timeline.png`: ý tưởng `timeline_view` của browser-use/video-use (MIT) — dải khung hình + sóng âm + vạch cắt /
  phách, để AI ĐỌC video bằng ảnh thay vì xem cả video. Tự viết lại bằng ffmpeg (venv không có Pillow).
- Flash, màu, chữ, BPM: numpy trên khung / âm thanh thu nhỏ do ffmpeg giải mã.
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
OPENMONTAGE = ROOT / 'vendor' / 'OpenMontage' / 'run.py'
SW, SH = 36, 64          # khung thu nhỏ cho màu / flash
TW, TH = 90, 160         # khung xám cho dò chữ
SR, HOP = 11025, 256     # âm thanh cho BPM


def run(args, timeout=120, binary=False):
    out = subprocess.run([str(a) for a in args], capture_output=True, timeout=timeout, check=False)
    if out.returncode:
        raise ValueError((out.stderr.decode(errors='replace') or 'ffmpeg lỗi')[-800:])
    return out.stdout if binary else out.stdout.decode(errors='replace')


def openmontage(cmd, *args, timeout=180):
    return json.loads(run([sys.executable, '-I', OPENMONTAGE, cmd, *args], timeout=timeout))


def raw_frames(source, w, h, fmt, fps, start, end):
    data = run(['ffmpeg', '-nostdin', '-v', 'error', '-ss', start, '-t', end - start, '-i', source, '-an',
                '-vf', f'fps={fps},scale={w}:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', fmt, '-'],
               timeout=180, binary=True)
    ch = 3 if fmt == 'rgb24' else 1
    n = len(data) // (w * h * ch)
    return np.frombuffer(data[:n * w * h * ch], np.uint8).reshape(n, h, w, ch).astype(np.float32)


# ---------- hình ----------

def flashes(luma, fps):
    """Chớp sáng: khung sáng vọt (≥ +60 so với trước) rồi tắt trong ≤ 0,3 s."""
    out, i, n = [], 1, len(luma)
    limit = max(1, int(round(0.3 * fps)))
    while i < n:
        base = luma[max(0, i - 3):i].mean()
        if luma[i] > 170 and luma[i] - base >= 60:
            j = i
            while j + 1 < n and luma[j + 1] - base >= 40:
                j += 1
            if j - i + 1 <= limit:
                out.append({'t0': round(i / fps, 3), 't1': round((j + 1) / fps, 3), 'peak': round(float(luma[i:j + 1].max()), 1)})
                i = j + 1
                continue
        i += 1
    return out


def tone(rgb):
    """Màu trung bình, sáng, bão hoà, ấm / lạnh, tương phản trên cả video."""
    px = rgb.reshape(-1, 3)
    mean = px.mean(0)
    mx, mn = px.max(1), px.min(1)
    sat = float(np.where(mx > 0, (mx - mn) / np.maximum(mx, 1), 0).mean())
    luma = px @ np.array([.299, .587, .114])
    warm = float((mean[0] - mean[2]) / 255)
    bright = float(luma.mean() / 255)
    label = ('tối' if bright < .35 else 'sáng' if bright > .65 else 'vừa') + ' · ' + (
        'rực' if sat > .45 else 'nhạt' if sat < .2 else 'tươi vừa') + ' · ' + ('ấm' if warm > .06 else 'lạnh' if warm < -.06 else 'trung tính')
    return {'mean': '#%02X%02X%02X' % tuple(int(x) for x in mean), 'brightness': round(bright, 3),
            'saturation': round(sat, 3), 'warmth': round(warm, 3), 'contrast': round(float(luma.std() / 255), 3),
            'label': label}


def palette(rgb, k=5):
    """Bảng màu chủ đạo (#173): k cụm màu trên các khung thu nhỏ, nhiều điểm nhất trước; accent = màu rực nhất đủ sáng."""
    px = rgb.reshape(-1, 3)[::7].astype(np.float32)
    luma = px @ np.array([.299, .587, .114])
    centers = px[np.argsort(luma)[np.linspace(0, len(px) - 1, k).astype(int)]].copy()
    for _ in range(10):
        lab = np.linalg.norm(px[:, None] - centers[None], axis=2).argmin(1)
        for j in range(k):
            if (lab == j).any():
                centers[j] = px[lab == j].mean(0)
    share = np.bincount(lab, minlength=k) / len(lab)
    order = np.argsort(-share)
    hexes = ['#%02X%02X%02X' % tuple(int(v) for v in centers[j]) for j in order]
    sat = lambda c: (c.max() - c.min()) / max(c.max(), 1)  # noqa: E731
    lively = [j for j in order if centers[j].max() > 110 and share[j] > .03]
    accent = max(lively or list(order), key=lambda j: sat(centers[j]))
    return {'palette': hexes, 'shares': [round(float(share[j]), 3) for j in order],
            'accent': '#%02X%02X%02X' % tuple(int(v) for v in centers[accent])}


def text_marks(gray, fps, cuts, start):
    """Chữ / logo dán trên hình: điểm có cạnh rõ đứng yên qua chỗ cắt khi nền đổi hẳn (khung trước / sau cắt).
    Trả từng dải trên · giữa · dưới có chữ, cỡ (tỉ lệ cao khung) và độ sáng chữ."""
    marks = []
    n = len(gray)
    for cut in cuts:
        i = int(round((cut - start) * fps))
        pairs = [(i - d, i + e) for d in (2, 3, 4) for e in (1, 2, 3) if i - d >= 0 and i + e < n]
        if not pairs:
            continue
        mask, f0 = None, gray[pairs[0][0], :, :, 0]
        for a, b in pairs:  # nhiều cặp khung trước / sau cắt: chữ đứng yên ở mọi cặp, nền đổi
            p0, p1 = gray[a, :, :, 0], gray[b, :, :, 0]
            if float((np.abs(p0 - p1) > 25).mean()) < .4:
                continue
            edge = np.abs(np.diff(p0, axis=1, prepend=p0[:, :1])) > 40
            got = edge & (np.abs(p0 - p1) < 14)
            mask = got if mask is None else mask | got
        if mask is None:
            continue
        rows = mask.sum(1)
        for band, (lo, hi) in {'top': (0, .35), 'center': (.35, .65), 'bottom': (.65, 1)}.items():
            r0, r1 = int(lo * TH), int(hi * TH)
            hits = np.nonzero(rows[r0:r1] >= 3)[0]
            if len(hits) < 2:
                continue
            ys = hits + r0
            if (ys.max() - ys.min() + 1) / TH > .15:  # khối cao quá: hoa văn nền đứng yên, không phải dòng chữ
                continue
            pix = f0[r0:r1][mask[r0:r1]]
            marks.append({'t': round(cut, 3), 'pos': band, 'size': round(float((ys.max() - ys.min() + 1) / TH), 3),
                          'ink': round(float(np.percentile(pix, 90)) / 255, 3) if len(pix) else 0})
    return marks


# ---------- tiếng ----------

def onset_env(source, start, end):
    try:
        raw = run(['ffmpeg', '-nostdin', '-v', 'error', '-ss', start, '-t', end - start, '-i', source, '-vn',
                   '-ac', '1', '-ar', SR, '-f', 'f32le', '-'], timeout=120, binary=True)
    except ValueError:
        return None
    x = np.frombuffer(raw, np.float32)
    if len(x) < SR:
        return None
    frames = np.lib.stride_tricks.sliding_window_view(x, 1024)[::HOP] * np.hanning(1024)
    spec = np.log1p(np.abs(np.fft.rfft(frames, axis=1)))
    flux = np.maximum(np.diff(spec, axis=0), 0).sum(1)
    flux = np.concatenate([[0], flux])
    if flux.max() <= 1e-6:
        return None
    return flux / flux.max()


def bpm_of(env):
    """Nhịp (BPM) từ tự tương quan của đường onset; ưu tiên quanh 120 để khỏi nhầm gấp đôi / nửa."""
    if env is None or len(env) < 64:
        return None, []
    e = env - env.mean()
    ac = np.correlate(e, e, 'full')[len(e) - 1:]
    rate = SR / HOP
    best, score = None, -1
    for bpm in np.arange(60, 181, 0.5):
        lag = rate * 60 / bpm
        lo, hi = int(math.floor(lag)), int(math.ceil(lag))
        if hi >= len(ac):
            continue
        v = ac[lo] + (ac[hi] - ac[lo]) * (lag - lo)
        v2 = ac[min(len(ac) - 1, int(round(lag * 2)))] * .5
        s = (v + v2) * math.exp(-.5 * (math.log2(bpm / 120) / 1.0) ** 2)
        if s > score:
            best, score = float(bpm), s
    if not best or score <= 0:
        return None, []
    period = rate * 60 / best
    phases = [(sum(env[int(round(p + k * period))] for k in range(int((len(env) - p) / period))), p)
              for p in np.arange(0, period, 1)]
    phase = max(phases)[1]
    beats = [round(float((phase + k * period) / rate + 512 / SR), 3) for k in range(int((len(env) - phase) / period) + 1)]
    return round(best, 1), beats


# ---------- ảnh ----------

def poster(source, target, at=0.8):
    """Ảnh bìa nhỏ (360 px) lấy ngay lúc nhập — chưa cần đọc xong video."""
    for t in (at, 0):
        try:
            run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-ss', t, '-i', source, '-frames:v', '1',
                 '-vf', 'scale=360:-2', '-q:v', '4', target], timeout=20)
            if Path(target).is_file():
                return True
        except (ValueError, subprocess.TimeoutExpired):
            continue
    return False


def timeline(source, target, start, end, cuts, beats, has_audio, n=12):
    """timeline.png (ý tưởng video-use): n khung đều nhau + sóng âm, vạch đỏ = chỗ cắt, vạch vàng = phách."""
    dur = end - start
    cw, width = 120, 120 * n
    marks = ''.join(f",drawbox=x={int((c - start) / dur * width)}:y=0:w=3:h=ih:color=red@0.9:t=fill" for c in cuts)
    ticks = ''.join(f",drawbox=x={int((b - start) / dur * width)}:y=ih-14:w=2:h=14:color=yellow@0.9:t=fill"
                    for b in beats[:400])
    video = f'[0:v]fps={n}/{dur:.4f},scale={cw}:-2,tile={n}x1[strip]'
    if has_audio:
        graph = (f'{video};[0:a]aformat=channel_layouts=mono,showwavespic=s={width}x110:colors=white[w0];'
                 f'color=c=0x202020:s={width}x110[bg];[bg][w0]overlay[w];[w]null{marks}{ticks}[wave];'
                 f'[strip]scale={width}:-2[s];[s][wave]vstack[out]')
    else:
        graph = f'{video};[strip]scale={width}:-2{marks}[out]'
    run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-ss', start, '-t', dur, '-i', source,
         '-filter_complex', graph, '-map', '[out]', '-frames:v', '1', target], timeout=120)
    return Path(target).is_file()


# ---------- gộp ----------

def measure(source, folder, start, end, has_audio):
    """Mọi số đo của video mẫu → dict lưu `measure.json`. `folder` là thư mục job (ghi om/ và timeline.png)."""
    source, folder = Path(source), Path(folder)
    brief = openmontage('analyze', source, folder / 'om')
    fps = 25
    rgb = raw_frames(source, SW, SH, 'rgb24', fps, start, end)
    luma = rgb[..., 0].mean((1, 2)) * .299 + rgb[..., 1].mean((1, 2)) * .587 + rgb[..., 2].mean((1, 2)) * .114
    flash = [{**f, 't0': round(f['t0'] + start, 3), 't1': round(f['t1'] + start, 3)} for f in flashes(luma, fps)]
    scenes = brief.get('structure_analysis', {}).get('scenes') or []
    raw_cuts = [s['start_time'] for s in scenes[1:]]
    in_flash = lambda t: any(f['t0'] - .12 <= t <= f['t1'] + .12 for f in flash)  # noqa: E731
    cuts = sorted(t for t in raw_cuts if start < t < end and not in_flash(t))
    edges = [start, *cuts, end]
    shots = [round(b - a, 3) for a, b in zip(edges, edges[1:])]
    gray = raw_frames(source, TW, TH, 'gray', fps, start, end)
    marks = text_marks(gray, fps, cuts, start)
    env = onset_env(source, start, end) if has_audio else None
    bpm, beats = bpm_of(env)
    beats = [round(b + start, 3) for b in beats]
    on_beat = None
    if bpm and cuts:
        (folder / 'cuts.json').write_text(json.dumps([round(c - start, 3) for c in cuts]))
        on_beat = openmontage('beats', folder / 'cuts.json', bpm, end - start)
        near = sum(min(abs(c - b) for b in beats) <= .08 for c in cuts) if beats else 0
        on_beat['ratio'] = round(near / len(cuts), 2)
    hook_end = min(end, start + 3)
    out = {
        'version': 1,
        'window': {'start': start, 'end': end},
        'cuts': [round(c, 3) for c in cuts],
        'shots': shots,
        'shot_count': len(shots),
        'avg_shot': round(sum(shots) / len(shots), 3),
        'pacing': (brief.get('structure_analysis', {}).get('pacing_profile') or {}).get('pacing_style', ''),
        'flashes': flash,
        'text': marks,
        'color': {**tone(rgb), **palette(rgb)},
        'music': {'bpm': bpm, 'beats': beats[:400], 'cuts_on_beat': on_beat},
        'hook': {'end': round(hook_end, 3), 'cuts': sum(c < hook_end for c in cuts),
                 'text': [m for m in marks if m['t'] < hook_end],
                 'flash': any(f['t0'] < hook_end for f in flash)},
        'openmontage': {'pacing_profile': brief.get('structure_analysis', {}).get('pacing_profile'),
                        'steps_completed': brief.get('_analysis_meta', {}).get('steps_completed'),
                        'audio_energy': (brief.get('style_profile') or {}).get('audio_energy_profile')},
    }
    timeline(source, folder / 'timeline.png', start, end, cuts, beats, has_audio)
    out['moments'] = moments(out)
    return out


# ---------- khung bằng chứng đúng mốc + ảnh lưới cho AI (#173) ----------

def moments(m: dict) -> dict:
    """Mốc (giây) của từng mục trang kết quả: khung bằng chứng cắt đúng mốc này, không lấy khung gần nhất."""
    start, end = m['window']['start'], m['window']['end']
    cut = m['cuts'][0] if m['cuts'] else min(end - .05, start + 1)
    flash = m['flashes'][0] if m['flashes'] else None
    clamp = lambda t: round(min(end - .04, max(start, t)), 3)  # noqa: E731
    return {'hook': clamp(start + .3), 'nhip': clamp(cut + .04), 'chu': clamp(start + .3), 'chuyen': clamp(cut + .12),
            'fx': clamp((flash['t0'] + flash['t1']) / 2) if flash else clamp(cut + .04),
            'mau': clamp((start + end) / 2), 'nhac': clamp(start + 1)}


def shot_times(m: dict) -> list[float]:
    """Giữa mỗi shot (khung đại diện cho AI và OCR) + mốc hook."""
    edges = [m['window']['start'], *m['cuts'], m['window']['end']]
    mids = [round((a + b) / 2, 3) for a, b in zip(edges, edges[1:])]
    return sorted({m['moments']['hook'], *mids})


def grab(source, t, width=720):
    """Một khung RGB (uint8) tại giây t, rộng `width` (giữ tỉ lệ)."""
    probe = json.loads(run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                            '-of', 'json', source], timeout=30))['streams'][0]
    h = max(2, round(probe['height'] * width / probe['width'] / 2) * 2)
    data = run(['ffmpeg', '-nostdin', '-v', 'error', '-ss', t, '-i', source, '-an', '-frames:v', '1',
                '-vf', f'scale={width}:{h}:flags=bicubic', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], timeout=30, binary=True)
    return np.frombuffer(data[:width * h * 3], np.uint8).reshape(h, width, 3)


def evidence_frames(source, folder, m: dict) -> list[dict]:
    """frames/NNN.jpg đúng các mốc: mục trang kết quả + giữa mỗi shot; rồi grid.jpg (lưới các khung có số + giây) cho AI
    đọc một ảnh thay cho nhiều khung lẻ. Trả danh sách {time, file, reason} theo thứ tự thời gian."""
    folder = Path(folder)
    (folder / 'frames').mkdir(exist_ok=True)
    want = {}
    for reason, t in m['moments'].items():
        want.setdefault(round(t, 3), reason)
    for t in shot_times(m):
        if all(abs(t - x) > .04 for x in want):
            want[t] = 'shot'
    out = []
    for i, t in enumerate(sorted(want)):
        name = f'frames/{i:03}.jpg'
        run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-ss', t, '-i', source, '-an', '-frames:v', '1',
             '-vf', 'scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2', '-q:v', '3',
             folder / name], timeout=30)
        if not (folder / name).is_file():
            raise ValueError('Không lấy được khung bằng chứng đúng mốc')
        out.append({'time': t, 'file': name, 'reason': want[t]})
    grid(folder, out, folder / 'grid.jpg')
    return out


FONT = ROOT.parent / 'desktop' / 'assets' / 'BeVietnamPro-Bold.ttf'


def grid(folder, frames: list[dict], target, cell=240):
    """Ảnh lưới: mỗi ô một khung bằng chứng, góc trên ghi "số · giây" (AI dẫn khung bằng số này)."""
    n = len(frames)
    cols = min(4, n)
    rows = math.ceil(n / cols)
    args, parts = ['ffmpeg', '-nostdin', '-v', 'error', '-y'], []
    font = str(FONT).replace(':', r'\:')
    for i, f in enumerate(frames):
        args += ['-i', Path(folder) / f['file']]
        label = f"{f['file'][7:10]} · {f['time']:.2f}s".replace(':', r'\:')
        parts.append(f"[{i}:v]scale={cell}:{cell * 16 // 9}:force_original_aspect_ratio=decrease,"
                     f"pad={cell}:{cell * 16 // 9}:(ow-iw)/2:(oh-ih)/2,format=rgb24,"
                     f"drawtext=fontfile='{font}':text='{label}':fontsize=18:fontcolor=white:box=1:boxcolor=black@0.7:"
                     f"boxborderw=5:x=6:y=6[c{i}]")
    pad = cols * rows - n
    for j in range(pad):
        parts.append(f'color=c=black:s={cell}x{cell * 16 // 9}:d=1,format=rgb24[e{j}]')
    cells = ''.join(f'[c{i}]' for i in range(n)) + ''.join(f'[e{j}]' for j in range(pad))
    parts.append(f'{cells}concat=n={n + pad}:v=1:a=0,tile={cols}x{rows}:padding=4:color=white[out]')
    run([*args, '-filter_complex', ';'.join(parts), '-map', '[out]', '-frames:v', '1', '-q:v', '3', target], timeout=60)
    return Path(target).is_file()
