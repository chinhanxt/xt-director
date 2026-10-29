"""Ảnh mẫu cho thư viện Hậu kỳ (#134, #136) và tab Tạo ảnh (#138) → desktop/assets/thumbs/.

  flowfit/.venv/bin/python flowfit/tools/make_thumbs.py sources [--only id,id]  # ảnh nền tự dựng bằng agy → thumb-src/
  flowfit/.venv/bin/python flowfit/tools/make_thumbs.py render [--only id,id]   # khung HyperFrames thật trên ảnh nền
  flowfit/.venv/bin/python flowfit/tools/make_thumbs.py images [--only id,id]   # 13 ảnh mẫu Tạo ảnh bằng agy

- sources: 11 ảnh studio trung tính do agy tạo từ prompt viết sẵn (SOURCES): người mẫu hư cấu trưởng thành ăn mặc kín
  đáo, sản phẩm trung tính, nền pastel, một bối cảnh phố không người. Không dùng clip / ảnh nào trong data/. Tối đa 3 ảnh song song (proxy :18639,
  proxy tắt thì agy dùng tài khoản đăng nhập sẵn).
- render: mỗi mục một dự án HyperFrames nháp 540×960 (post_hf.composition + lớp clip như bản xem trước) trên clip tĩnh
  dựng từ ảnh nền, chụp bằng `hyperframes snapshot --at`; mẫu Hậu kỳ = hook trung tính + phụ đề + CTA theo ops trong
  library.json; chuyển cảnh = webp động quanh chỗ nối hai ảnh nền khác nhau + jpg khung giữa; hiệu ứng = khung giữa
  khối; hook H01–H08 = khung khi hook đã hiện đủ. Ghi sources.json: thumb → ảnh nền đã dùng.
  Mỗi lần một snapshot (máy chỉ chạy 1 trình duyệt headless): chờ khi có render / Chrome headless khác.
- images: mỗi mẫu Tạo ảnh (flowfit/skills/image/*.md) viết prompt bằng image_gen.write_prompt với đầu vào chỉ lấy từ
  thumb-src/ (IMAGES), tạo bằng image_gen.generate_one qua agy, tối đa 3 ảnh song song → img-<id>.webp; ghi sources.json.
- Mọi thumb ≤ 80 KB (webp / jpg); file tạm trong /tmp, xoá khi xong.
"""
import argparse
import asyncio
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

FLOWFIT = Path(__file__).resolve().parents[1]
REPO = FLOWFIT.parent
sys.path.insert(0, str(FLOWFIT))

import post_edit  # noqa: E402
import post_hf  # noqa: E402

OUT = REPO / 'desktop' / 'assets' / 'thumbs'
SRC = Path(__file__).resolve().parent / 'thumb-src'  # ảnh nền tự dựng bằng agy (lệnh sources)
LIBRARY = FLOWFIT / 'skills' / 'post' / 'library.json'
SOURCES_JSON = OUT / 'sources.json'  # thumb → ảnh nền đã dùng (test: không có đường dẫn data/)
MAX_BYTES = 80_000
CARD = (270, 480)  # mẫu Hậu kỳ: thẻ dọc 9:16
TILE = (270, 338)  # hook / hiệu ứng / chuyển cảnh: ô 4:5 cắt quanh dải hook
ANIM = (216, 270)  # webp động khi rê chuột (nhỏ hơn để ≤ 80 KB)

# Mỗi mẫu Hậu kỳ: (ảnh nền, giây vào, giây ra, hook trung tính theo ngành, chữ nhấn, câu phụ đề); ảnh nền ở thumb-src/.
MAU = {
    'mau-thu-do': ('nguoi-somi', 0.2, 3.2, 'Sơ mi lụa đi làm', 'đi làm', 'mặc lên gọn gàng lịch sự'),
    'mau-doi-do-chop-mat': ('nguoi-len', 0.2, 3.2, 'Đổi đồ trong một nốt nhạc', 'một nốt nhạc', 'khác liền'),
    'mau-lookbook': ('nguoi-midi', 0.2, 3.2, 'Váy midi đi làm siêu xinh', 'đi làm', 'nhẹ nhàng mà vẫn nổi bật'),
    'mau-truoc-sau': ('sp-ao-moc', 0.2, 3.2, 'Trước và sau khi ủi', 'sau', 'phẳng phiu hẳn'),
    'mau-sale-chot-don': ('sp-giay', 0.2, 2.2, 'Sale 50% hôm nay', '50%', 'chỉ hôm nay'),
    'mau-nhieu-san-pham': ('nguoi-blazer', 0.2, 3.2, 'Mấy món nên có', 'nên có', 'áo khoác đồng hồ đủ bộ'),
    'mau-chi-tiet-phu-kien': ('sp-dong-ho', 0.2, 3.2, 'Nhìn gần nè', 'Nhìn gần', 'mặt kính mỏng dây da mềm'),
    'mau-my-pham': ('sp-son', 0.2, 3.2, 'Son lì mịn môi', 'Son lì', 'màu hồng đất dễ dùng'),
    'mau-koc-noi': ('nguoi-len', 0.2, 3.2, 'Thật lòng nha', 'Thật lòng', 'mình dùng thử rồi mới nói'),
    'mau-unbox': ('sp-tui', 0.2, 3.2, 'Túi da mini', 'Túi da', 'mở ra coi có gì nè'),
    'mau-gia-dung-demo': ('sp-noi-chien', 0.2, 3.2, 'Bếp chật thì coi nè', 'Bếp chật', 'nhỏ gọn dễ cất'),
    'mau-giau-mat': ('nguoi-somi', 0.2, 3.2, 'Outfit hôm nay', 'Outfit', 'phối vầy đi làm là hợp'),
    'mau-giai-thich': ('sp-noi-chien', 0.2, 2.2, 'Bạn có biết vì sao', 'vì sao', 'chiên không dầu vẫn giòn'),
}
# (zoom, vị trí dọc): giấu mặt = phần dưới ảnh nền (không thấy mặt); người nửa thân = đẩy mặt lên trên dải hook
MAU_ZOOM = {'mau-giau-mat': (1.7, 0.95), 'mau-doi-do-chop-mat': (1.25, 0.55), 'mau-koc-noi': (1.25, 0.55),
            'mau-nhieu-san-pham': (1.2, 0.45)}
HOOK_SRC = {'H01': 'nguoi-midi', 'H02': 'nguoi-somi', 'H03': 'sp-ao-moc', 'H04': 'sp-noi-chien', 'H05': 'sp-tui',
            'H06': 'sp-son', 'H07': 'sp-dong-ho', 'H08': 'sp-giay'}
JOIN_A, JOIN_B = 'nguoi-midi', 'sp-tui'  # chuyển cảnh nối hai ảnh nền khác nhau
LIEN_A, LIEN_B = 'nguoi-blazer', 'sp-dong-ho'
STILL = {'fade-through': 2, 'flash': 2}  # khung tĩnh trước lúc phủ kín (khung giữa của hai kiểu này trắng trơn)
FX_SRC = 'nguoi-somi'
CLIP_LEN = 6.0
SHADE = {'H06', 'H08'}  # hook chữ vàng kim / chữ có chân: tối nửa trên ảnh nền pastel cho dễ đọc
THUMB_CAPTION_SCALE = 1.6  # phụ đề nhỏ phóng to nhất cho phép (post_hf: 0,8–1,6) để đọc được ở cỡ thumb
BIG_CAPTION = {'K05'}  # kiểu chữ to sẵn: giữ cỡ gốc
# #141: chữ chèn (không phải hook) theo nhóm, phụ đề, phong cách, âm thanh — ảnh nền đều ở thumb-src/
TEXT_SRC = {'Nhãn': 'sp-son', 'Nhãn giá': 'sp-giay', 'Chú thích': 'sp-ao-moc', 'Gạch đầu dòng': 'sp-noi-chien',
            'Tiêu đề chương': 'nguoi-len', 'CTA cuối': 'sp-tui'}
CAP_SRC = ('nguoi-midi', 'nguoi-somi', 'nguoi-len', 'nguoi-blazer', 'sp-tui', 'sp-dong-ho')
CAP_LINE = 'vải rủ mát lắm luôn'
KIEU_SRC = {'kieu-tiktok-nhanh': 'nguoi-len', 'kieu-lookbook': 'nguoi-midi', 'kieu-review': 'nguoi-somi',
            'kieu-unbox': 'sp-tui', 'kieu-sale-gap': 'sp-giay', 'kieu-vlog': 'nguoi-len', 'kieu-truoc-sau': 'sp-ao-moc',
            'kieu-tutorial': 'sp-noi-chien', 'kieu-sang-trong': 'sp-dong-ho', 'kieu-vui-tuoi': 'nguoi-blazer',
            'kieu-ke-chuyen': 'nguoi-midi'}
KIEU_LINE = {'kieu-tutorial': 'bước một bật máy', 'kieu-sale-gap': 'chỉ hôm nay thôi'}
AU_SRC = {'Nhạc vui · sale': 'sp-giay', 'Nhạc chill · review': 'nguoi-len', 'Nhạc sang': 'sp-dong-ho',
          'Nhạc điện ảnh': 'nguoi-midi', 'SFX nối · lộ': 'bg-pho', 'SFX sale': 'sp-tui', 'SFX nhãn · review': 'sp-son',
          'SFX vui': 'sp-ao-moc', 'SFX điện ảnh': 'nguoi-blazer', 'Kho SFX · lướt, chuyển': 'bg-pho',
          'Kho SFX · hiện, pop': 'sp-son', 'Kho SFX · click': 'sp-dong-ho', 'Kho SFX · thông báo, ting': 'sp-tui',
          'Kho SFX · thành công': 'sp-giay', 'Kho SFX · lỗi': 'sp-ao-moc', 'Kho SFX · gõ phím': 'sp-noi-chien',
          'Kho SFX · va chạm': 'nguoi-blazer', 'Kho SFX · nhạc ngắn': 'nguoi-midi',
          'Kho SFX · giấy, xu, văn phòng': 'nguoi-somi', 'Kho SFX · không khí': 'nguoi-len'}
FX_CROP = {'fx-progress': 0.0, 'fx-confetti': 0.1}  # khối ở mép trên: ô mẫu cắt từ trên
AU = (120, 120)  # ô vuông nhỏ cạnh tên nhạc / SFX

# ─── chung ────────────────────────────────────────────────────────────────────

def machine_busy() -> bool:
    """Có render HyperFrames hoặc Chrome headless khác đang chạy (theo tên chương trình, không theo cả dòng lệnh)."""
    if post_hf.other_hf_renders():
        return True
    for proc in Path('/proc').iterdir():
        if not proc.name.isdigit():
            continue
        try:
            argv0 = (proc / 'cmdline').read_bytes().split(b'\0')[0].decode(errors='replace')
        except OSError:
            continue
        if 'chrome-headless' in Path(argv0).name or ('chrome' in Path(argv0).name and b'--headless' in (proc / 'cmdline').read_bytes()):
            return True
    return False


def wait_machine():
    while machine_busy():
        print('  chờ render / trình duyệt headless khác…', flush=True)
        time.sleep(5)


def ffmpeg(*args: str):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *args], check=True)


def cover(size: tuple[int, int], crop_top: float) -> str:
    """Bộ lọc ffmpeg: phóng phủ kín size rồi cắt; crop_top 0 = giữ phần trên cùng, 1 = dưới cùng."""
    w, h = size
    return (f'scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,'
            f'crop={w}:{h}:(iw-{w})/2:(ih-{h})*{crop_top}')


def save_small(src: Path, dst: Path, size: tuple[int, int], crop_top: float = 0.5):
    """Cắt cover theo size, nén (jpg / webp) tới khi ≤ MAX_BYTES."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    for q in (82, 74, 66, 58, 50, 42):
        codec = ['-c:v', 'libwebp', '-quality', str(q)] if dst.suffix == '.webp' else ['-q:v', str(round(2 + (90 - q) / 6))]
        ffmpeg('-i', str(src), '-frames:v', '1', '-vf', cover(size, crop_top), *codec, str(dst))
        if dst.stat().st_size <= MAX_BYTES:
            return
    raise RuntimeError(f'{dst.name} vẫn lớn hơn {MAX_BYTES} byte')


def save_anim(frames: list[Path], dst: Path, size: tuple[int, int], crop_top: float, ms: list[int]):
    """WebP động lặp mãi từ các khung PNG, mỗi khung giữ ms[i] mili giây."""
    lst = dst.with_suffix('.txt')
    lst.write_text(''.join(f"file '{f}'\nduration {d / 1000:.3f}\n" for f, d in zip(frames, ms)) + f"file '{frames[-1]}'\n")
    try:
        for q in (55, 45, 36, 28):
            ffmpeg('-f', 'concat', '-safe', '0', '-i', str(lst), '-vf', cover(size, crop_top), '-fps_mode', 'vfr',
                   '-c:v', 'libwebp_anim', '-loop', '0', '-quality', str(q), '-compression_level', '6', str(dst))
            if dst.stat().st_size <= MAX_BYTES:
                return
    finally:
        lst.unlink(missing_ok=True)
    raise RuntimeError(f'{dst.name} vẫn lớn hơn {MAX_BYTES} byte')


# ─── render HyperFrames ───────────────────────────────────────────────────────

def src_clip(sid: str, work: Path, zoom: float = 1.0, at: float = 0.5, shade: bool = False) -> post_edit.Clip:
    """Ảnh nền thumb-src/<sid>.jpg → clip tĩnh 1080×1920 dài CLIP_LEN (file tạm trong work); zoom > 1 = cận,
    at = vị trí dọc khi cận (0 trên, 1 dưới); shade = tối cả ảnh (nửa trên tối nhất) để chữ vàng kim, chữ có chân và phụ đề mảnh đọc rõ trên nền pastel."""
    dst = work / f'{sid}-{zoom:g}-{at:g}-{int(shade)}.mp4'
    if not dst.is_file():
        w, h = round(1080 * zoom), round(1920 * zoom)
        dark = (",geq=lum='lum(X,Y)*(0.36+0.26*min(1,Y/(H*0.5)))':cb='cb(X,Y)':cr='cr(X,Y)'" if shade else '')
        ffmpeg('-loop', '1', '-i', str(SRC / f'{sid}.jpg'), '-frames:v', '1', '-vf',
               f'{cover((w, h), 0.5)},crop=1080:1920:(iw-1080)/2:(ih-1920)*{at},format=yuv420p{dark}',
               str(work / 'still.png'))
        ffmpeg('-loop', '1', '-i', str(work / 'still.png'), '-t', f'{CLIP_LEN}', '-r', '30', '-vf', 'format=yuv420p',
               '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', str(dst))
    return post_edit.Clip(src=str(dst), **{'in': 0.0}, out=CLIP_LEN, dur=CLIP_LEN)


def caption(text: str, t0: float, t1: float) -> post_edit.Caption:
    """Phụ đề hiện từng chữ trong 0,9 s đầu (khung chụp 1,3 s thấy đủ câu), giữ tới t1."""
    words = text.split()
    step = 0.9 / len(words)
    return post_edit.Caption(t0=t0, t1=t1, text=text, words=[
        post_edit.Word(w=w, t0=round(t0 + i * step, 3), t1=round(t0 + (i + 1) * step, 3)) for i, w in enumerate(words)])


def project(edit: post_edit.Edit, out: Path) -> Path:
    """Dự án HyperFrames nháp của bản dựng: như bản xem trước (lớp clip, 540×960), không cần ffmpeg ghép nền."""
    markup, js, end = post_hf.clip_layer(edit, post_hf.DRAFT_SCALE, audio=False)
    doc, used = post_hf.composition(edit, end, post_hf.DRAFT_SCALE, lambda m: print('  cảnh báo:', m), (markup, js))
    doc = doc.replace('\n<script src="assets/hyperframe.runtime.js"></script>', '')
    (out / 'assets' / 'fonts').mkdir(parents=True, exist_ok=True)
    (out / 'compositions').mkdir(exist_ok=True)
    (out / 'clips').mkdir(exist_ok=True)
    (out / 'index.html').write_text(doc)
    shutil.copy(post_hf.HF / 'hyperframes.json', out / 'hyperframes.json')
    shutil.copy(post_hf.GSAP, out / 'assets' / 'gsap.min.js')
    for _, _, name in post_hf.fonts(edit):
        shutil.copy(post_hf.FONTS / f'{name}.ttf', out / 'assets' / 'fonts')
    for i, c in enumerate(edit.clips):
        post_hf.link(Path(c.src), out / post_hf.clip_name(i, c.src))
    for name in used | post_hf.join_blocks(edit):
        src = (post_hf.HF / 'compositions' / f'{name}.html').read_text()
        (out / 'compositions' / f'{name}.html').write_text(
            post_hf.CDN_GSAP.sub('<script src="assets/gsap.min.js"></script>', src))
    return end


def snapshot(edit: post_edit.Edit, times: list[float]) -> tuple[list[Path], Path]:
    """Chụp các mốc giây của bản dựng; trả (ảnh PNG theo thứ tự times, thư mục tạm cần xoá)."""
    tmp = Path(tempfile.mkdtemp(prefix='thumb_'))
    project(edit, tmp)
    shots = tmp / 'shots'
    wait_machine()
    r = subprocess.run(post_hf.cli('snapshot', str(tmp), '--at', ','.join(f'{t:.3f}' for t in times), '--no-end',
                                   '--keep', '-o', str(shots), '--json'),
                       capture_output=True, text=True, env=post_hf.env(), cwd=tmp, timeout=600)
    if r.returncode != 0:
        raise RuntimeError(f'snapshot lỗi: {(r.stdout + r.stderr)[-600:]}')
    pngs = sorted(shots.glob('*.png'), key=lambda p: float(p.stem.removeprefix('at-').removesuffix('s')))
    if len(pngs) != len(times):
        raise RuntimeError(f'snapshot ra {len(pngs)} ảnh, cần {len(times)}: {r.stdout[-400:]}')
    return pngs, tmp


def library() -> list[dict]:
    return json.loads(LIBRARY.read_text())['items']


def resolve(ops: list[dict], end: float) -> list[dict]:
    """Điền $end / $end-3 như PostLibrary.resolve (mẫu chỉ dùng mốc cuối)."""
    def val(v):
        if isinstance(v, str) and v.startswith('$end'):
            return round(max(0.0, end + float(v[4:] or 0)), 3)
        if isinstance(v, dict):
            return {k: val(x) for k, x in v.items() if k != '$merge'}
        return v
    return [val(o) for o in ops]


def mau_edit(it: dict, work: Path) -> post_edit.Edit:
    sid, t0, t1, hook, emph, line = MAU[it['id']]
    c = src_clip(sid, work, *MAU_ZOOM.get(it['id'], (1.0, 0.5)), shade=hook_preset_of(it) in SHADE)
    c.out = t1 - t0
    e = post_edit.Edit(id=it['id'], clips=[c])
    end = t1 - t0
    # CTA ($end-3) chỉ hiện ở 3 giây cuối của video thật: tính mốc cuối ít nhất 5 s để khung chụp (1,3 s) giống đầu video
    for op in resolve(it['ops'], max(end, 5.0)):
        if op['op'] == 'caption.style':
            e.caption_style = {**e.caption_style, **op['style']}
        elif op['op'] == 'caption.from_words':
            e.caption_style = {**e.caption_style, 'style': op['style'],
                               'scale': 1.0 if op['style'] in BIG_CAPTION else THUMB_CAPTION_SCALE}
            e.captions = [caption(line, 0.2, end)]
        elif op['op'] == 'text.add':
            style = op['style']
            text = op['text']
            if style.get('role') == 'hook':  # chữ mẫu trung tính theo ngành
                text, style = hook, {**style, 'emph': emph}
            e.texts.append(post_edit.Text(t0=op['t0'], t1=op['t1'], text=text, pos=op['pos'], style=style))
    return e


def kieu_edit(it: dict, work: Path) -> post_edit.Edit:
    """Phong cách (#141): như mẫu Hậu kỳ trên một ảnh nền, phụ đề + hook theo ops của mục (fx toàn video cũng vẽ)."""
    c = src_clip(KIEU_SRC[it['id']], work, shade=hook_preset_of(it) in SHADE)
    c.out = 3.0
    e = post_edit.Edit(id=it['id'], clips=[c])
    for op in resolve([o for o in it['ops'] if o['op'] != 'join.set'], 5.0):
        if op['op'] == 'caption.from_words':
            e.caption_style = {**e.caption_style, 'style': op['style'],
                               'scale': 1.0 if op['style'] in BIG_CAPTION else THUMB_CAPTION_SCALE}
            e.captions = [caption(KIEU_LINE.get(it['id'], CAP_LINE), 0.2, 3.0)]
        elif op['op'] == 'text.add' and op['style'].get('role') == 'hook':
            e.texts.append(post_edit.Text(t0=op['t0'], t1=op['t1'], text=op['text'], pos=op['pos'], style=op['style']))
        elif op['op'] == 'fx.add' and op['t0'] < 1.3 < op['t1'] + 3:
            e.fx.append(post_edit.Fx(t0=min(op['t0'], 1.0), t1=3.0, block=op['block']))
    return e


def audio_thumb(it: dict, out: Path):
    """Ô âm thanh (#141, không cần trình duyệt): ảnh nền thumb-src tối đi + dạng sóng thật của file CC0."""
    import audio_bed
    sid = AU_SRC[it['group']]
    snd = audio_bed.LIBRARY / audio_bed.catalog()[it['preview']]['file']
    w, h = AU
    ffmpeg('-i', str(SRC / f'{sid}.jpg'), '-t', '20', '-i', str(snd), '-filter_complex',
           f'[0]{cover((w, h), 0.4)},eq=brightness=-0.18:saturation=0.8[bg];'
           f'[1]aformat=channel_layouts=mono,showwavespic=s={w - 16}x{h // 2}:colors=white[wv];'
           f'[bg][wv]overlay=8:{h // 4}', '-frames:v', '1', '-q:v', '5', str(out))
    return sid


def hook_preset(it: dict) -> str:
    return it['ops'][0]['style']['preset']


def hook_preset_of(it: dict) -> str:
    """Preset hook trong ops của một mẫu Hậu kỳ."""
    return next((o['style'].get('preset', '') for o in it['ops'] if o['op'] == 'text.add' and o['style'].get('role') == 'hook'), '')


def render_all(only: set[str]):
    items = library()
    jobs = []
    for it in items:
        if only and it['id'] not in only:
            continue
        if it.get('off') or it['tab'] == 'nhanh':
            continue
        if it['tab'] == 'mau':
            jobs.append((it, 'mau'))
        elif it['tab'] == 'kieu':
            jobs.append((it, 'kieu'))
        elif it['tab'] == 'chu' and it.get('group') == 'Hook':
            jobs.append((it, 'hook'))
        elif it['tab'] == 'chu':
            jobs.append((it, 'text'))
        elif it['tab'] == 'phu-de':
            jobs.append((it, 'caption'))
        elif it['tab'] == 'am-thanh':
            jobs.append((it, 'audio'))
        elif it['tab'] == 'chuyen':
            jobs.append((it, 'join'))
        elif it['tab'] == 'hieu-ung':
            jobs.append((it, 'fx'))
    work = Path(tempfile.mkdtemp(prefix='thumbclip_'))
    srcs = json.loads(SOURCES_JSON.read_text()) if SOURCES_JSON.is_file() else {}
    try:
        for it, kind in jobs:
            print(f'[{kind}] {it["id"]}', flush=True)
            used, files = render_one(it, kind, work)
            for f in files:
                srcs[f] = [f'flowfit/tools/thumb-src/{u}.jpg' for u in used]
            SOURCES_JSON.write_text(json.dumps(dict(sorted(srcs.items())), ensure_ascii=False, indent=1) + '\n')
    finally:
        shutil.rmtree(work, ignore_errors=True)


def render_one(it: dict, kind: str, work: Path) -> tuple[list[str], list[str]]:
    """Một thumb; trả (ảnh nền đã dùng, tên file đã ghi)."""
    tmp = None
    name = it['id']
    try:
        if kind == 'mau':
            e = mau_edit(it, work)
            pngs, tmp = snapshot(e, [1.3])
            save_small(pngs[0], OUT / f'{name}.jpg', CARD)
            return [MAU[name][0]], [f'{name}.jpg']
        if kind == 'kieu':
            e = kieu_edit(it, work)
            pngs, tmp = snapshot(e, [1.3])
            save_small(pngs[0], OUT / f'{name}.jpg', CARD)
            return [KIEU_SRC[name]], [f'{name}.jpg']
        if kind == 'audio':
            sid = audio_thumb(it, OUT / f'{name}.jpg')
            return [sid], [f'{name}.jpg']
        if kind == 'text':
            sid = TEXT_SRC[it['group']]
            op = it['ops'][0]
            e = post_edit.Edit(id=name, clips=[src_clip(sid, work, shade=True)],
                               texts=[post_edit.Text(t0=0.2, t1=3.0, text=op['text'], pos=op['pos'], style=op['style'])])
            pngs, tmp = snapshot(e, [1.4])
            save_small(pngs[0], OUT / f'{name}.jpg', TILE, crop_top=0.72 if op['pos'] == 'bottom' else 0.5)
            return [sid], [f'{name}.jpg']
        if kind == 'caption':
            style = it.get('style') or 'K01'
            sid = CAP_SRC[int(style[1:]) % len(CAP_SRC)]
            cs = {'style': style, 'scale': 1.0 if style in BIG_CAPTION else THUMB_CAPTION_SCALE}
            if style == 'K03':
                cs['keywords'] = ['mát lắm']
            cap = caption(CAP_LINE, 0.2, 3.0)
            if style == 'K12':
                cap.tr = 'so soft and cool'
            e = post_edit.Edit(id=name, clips=[src_clip(sid, work, shade=True)], captions=[cap], caption_style=cs)
            pngs, tmp = snapshot(e, [1.4])
            save_small(pngs[0], OUT / f'{name}.jpg', TILE, crop_top=0.5 if style == 'K05' else 0.8)
            return [sid], [f'{name}.jpg']
        if kind == 'hook':
            sid = HOOK_SRC[hook_preset(it)]
            op = it['ops'][0]
            e = post_edit.Edit(id=name, clips=[src_clip(sid, work, shade=hook_preset(it) in SHADE)],
                               texts=[post_edit.Text(t0=0, t1=2.4, text=op['text'], pos=op['pos'], style=op['style'])])
            pngs, tmp = snapshot(e, [1.6])
            save_small(pngs[0], OUT / f'{name}.jpg', TILE, crop_top=0.12)
            return [sid], [f'{name}.jpg']
        if kind == 'fx':
            src = src_clip(FX_SRC, work)
            src.out = max(CLIP_LEN, 0.5 + it['dur'] + 0.2)
            src.dur = src.out
            e = post_edit.Edit(id=name, clips=[src], fx=[post_edit.Fx(t0=0.5, t1=0.5 + it['dur'], block=it['block'])])
            # 9 khung qua khối (đỉnh hiệu ứng ở giữa): ảnh tĩnh = khung giữa, rê chuột = webp động
            times = [0.5 + it['dur'] * k / 8 for k in range(9)]
            pngs, tmp = snapshot(e, times)
            top = FX_CROP.get(name, 0.3)
            save_small(pngs[4], OUT / f'{name}.jpg', TILE, crop_top=top)
            save_anim(pngs, OUT / f'{name}.webp', ANIM, top, [90] * 9)
            return [FX_SRC], [f'{name}.jpg', f'{name}.webp']
        jt = it['ops'][0]['type']
        sa, sb = (LIEN_A, LIEN_B) if jt == 'lien' else (JOIN_A, JOIN_B)
        a, b = src_clip(sa, work), src_clip(sb, work)
        a.out = b.out = 2.0
        e = post_edit.Edit(id=name, clips=[a, b], joins=[post_edit.Join(type=jt)])
        at = post_edit.starts(e)[1]
        d = post_edit.overlap(e.joins[0]) or 0.25
        # giữ 2 khung clip trước, 8 khung qua chỗ nối, giữ clip sau
        times = [at - 0.6, at - 0.3] + [at + d * k / 7 for k in range(8)] + [at + d + 0.4]
        pngs, tmp = snapshot(e, times)
        if jt in ('cut', 'lien'):  # không chồng hình: ảnh tĩnh = nửa khung trước | nửa khung sau
            w, h = TILE
            ffmpeg('-i', str(pngs[1]), '-i', str(pngs[-1]), '-filter_complex',
                   f'[0]{cover((w // 2, h), 0.3)}[a];[1]{cover((w - w // 2, h), 0.3)}[b];[a][b]hstack,drawbox=x={w // 2 - 1}:y=0:w=2:h={h}:color=white@0.9:t=fill',
                   '-q:v', '4', str(OUT / f'{name}.jpg'))
        else:  # ba dải: cảnh trước | giữa chuyển cảnh | cảnh sau (khung giữa đứng riêng nhìn như ảnh hỏng)
            w, h = TILE
            third = w // 3
            ffmpeg('-i', str(pngs[1]), '-i', str(pngs[2 + STILL.get(jt, 3)]), '-i', str(pngs[-1]), '-filter_complex',
                   f'[0]{cover((third, h), 0.3)}[a];[1]{cover((third, h), 0.3)}[m];[2]{cover((w - 2 * third, h), 0.3)}[b];'
                   f'[a][m][b]hstack=3,drawbox=x={third - 1}:y=0:w=2:h={h}:color=white@0.9:t=fill,'
                   f'drawbox=x={2 * third - 1}:y=0:w=2:h={h}:color=white@0.9:t=fill',
                   '-q:v', '4', str(OUT / f'{name}.jpg'))
        save_anim(pngs, OUT / f'{name}.webp', ANIM, 0.3, [380, 160] + [70] * 8 + [700])
        return [sa, sb], [f'{name}.jpg', f'{name}.webp']
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)


# ─── ảnh nền tự dựng (agy) ────────────────────────────────────────────────────

SRC_LONG = 960  # cạnh dài ảnh nền lưu trong repo
PERSON = ('A fictional adult Vietnamese {who}. Modest, fully covered outfit with a high neckline: {wear}. {pose} '
          'Seamless {bg} studio backdrop, soft diffused studio light, gentle floor shadow. ')
PRODUCT = '{what} Seamless {bg} studio backdrop, soft diffused softbox light, gentle shadow. No people, no hands. '
COMMON = ('Photorealistic commercial e-commerce photo, cohesive soft pastel colour palette like a template gallery. '
          'No text, no logo, no watermark. Aspect ratio 9:16, vertical.')
# id → prompt viết sẵn (tạo lại được bằng lệnh `sources`)
SOURCES = {
    'nguoi-somi': PERSON.format(who='woman in her late twenties with shoulder-length dark hair',
                                wear='a cream long-sleeve silk blouse buttoned up to the collar, tucked into high-waisted '
                                     'beige wide-leg trousers, white loafers',
                                pose='Full body, standing relaxed with one hand in a pocket, friendly natural smile.',
                                bg='pastel peach'),
    'nguoi-midi': PERSON.format(who='woman around thirty with a low bun',
                                wear='a sage green long-sleeve midi dress with a round crew neckline, hem below the '
                                     'knee, beige ankle boots, carrying a small tan leather handbag',
                                pose='Full body, mid-step walking calmly toward the camera, gentle smile.',
                                bg='pastel mint'),
    'nguoi-len': PERSON.format(who='woman in her twenties with long straight dark hair',
                               wear='an oversized lavender crew-neck knit sweater and light blue straight jeans',
                               pose='Three-quarter body, holding a white ceramic coffee cup with both hands, warm smile.',
                               bg='pastel lilac'),
    'nguoi-blazer': PERSON.format(who='man in his thirties with short neat hair',
                                  wear='a navy blazer over a white crew-neck t-shirt, light grey tailored trousers, '
                                       'a silver wristwatch',
                                  pose='Three-quarter body, adjusting his left cuff so the watch shows, confident smile.',
                                  bg='pastel powder-blue'),
    'sp-tui': PRODUCT.format(what='A tan leather mini top-handle handbag with gold clasp on a round blush-pink pedestal.',
                             bg='pastel pink'),
    'sp-giay': PRODUCT.format(what='A pair of clean white leather sneakers with pale blue heel tabs on a light blue plinth.',
                              bg='pastel sky-blue'),
    'sp-son': PRODUCT.format(what='A rose-pink lipstick in a gold case with the cap off beside it, a small round mirror '
                                  'and a few pink petals, on a butter-yellow stone slab.', bg='pastel butter-yellow'),
    'sp-noi-chien': PRODUCT.format(what='A matte white air fryer on a light wooden kitchen counter, a small bowl of golden '
                                        'fries beside it, sage green tiled wall.', bg='soft sage'),
    'sp-ao-moc': PRODUCT.format(what='A light blue oxford shirt on a wooden hanger hanging from a minimal brass rail.',
                                bg='warm cream'),
    'sp-dong-ho': PRODUCT.format(what='A minimalist round wristwatch with a cream dial and tan leather strap resting on a '
                                      'beige travertine block.', bg='pastel beige'),
    'bg-pho': ('A quiet sunny street corner in front of a small cafe: cream plaster facade, large glass windows, a wooden '
               'bench and potted olive trees on a clean sidewalk, soft morning daylight. No people. No signage. '),
}
SOURCES = {k: v + COMMON for k, v in SOURCES.items()}


def save_source(src: Path, dst: Path):
    """Ảnh agy → jpg cạnh dài SRC_LONG, ≤ 160 KB."""
    for q in (3, 4, 5, 6, 8):
        ffmpeg('-i', str(src), '-frames:v', '1', '-vf',
               f'scale={SRC_LONG}:{SRC_LONG}:force_original_aspect_ratio=decrease:flags=lanczos', '-q:v', str(q), str(dst))
        if dst.stat().st_size <= 160_000:
            return
    raise RuntimeError(f'{dst.name} vẫn lớn hơn 160 KB')


async def sources_all(only: set[str]):
    import image_gen as G
    SRC.mkdir(exist_ok=True)
    sem = asyncio.Semaphore(3)

    async def one(sid: str):
        async with sem:
            with tempfile.TemporaryDirectory(prefix='thumbsrc_') as tmp:
                dest = Path(tmp) / 'out.png'
                s = await G.generate_one(SOURCES[sid], {}, dest)
                save_source(dest, SRC / f'{sid}.jpg')
                print(f'[src] {sid}: {s:.0f} s', flush=True)

    todo = [s for s in SOURCES if not only or s in only]
    for sid, r in zip(todo, await asyncio.gather(*(one(s) for s in todo), return_exceptions=True)):
        if isinstance(r, BaseException):
            print(f'[src] {sid}: LỖI {r}', flush=True)


# ─── ảnh mẫu tab Tạo ảnh (agy) ────────────────────────────────────────────────

# id mẫu → (đầu vào [(vai trò, ảnh nền thumb-src, mode trang phục)], mô tả thêm như người dùng gõ)
IMAGES = {
    'combo': ([('char', 'nguoi-blazer', None), ('prod', 'sp-tui', None), ('acc', 'sp-dong-ho', None)],
              'Anh cầm túi da ở tay phải ngang hông, đeo đồng hồ ở cổ tay trái, nền studio xanh nhạt.'),
    'sheet': ([('char', 'nguoi-midi', None)], ''),
    'look': ([('char', 'nguoi-somi', None), ('outfit', 'nguoi-somi', 'worn')],
             'Lookbook studio nền đào nhạt, bộ sơ mi lụa kem và quần âu be.'),
    'thumb': ([('char', 'nguoi-somi', None), ('prod', 'sp-tui', None)],
              'Cô ấy cầm túi da ngang ngực, cười tươi; người ở nửa dưới khung, chừa nửa trên trống để thêm chữ ở Hậu kỳ. '
              'Không có chữ.'),
    'frame': ([('char', 'nguoi-len', None)],
              'Đứng trong studio sáng có ghế gỗ và cây xanh, hai tay cầm cốc gốm ngang ngực, sắp bước tới.'),
    'bg': ([('char', 'nguoi-midi', None), ('bg', 'bg-pho', None)], 'Đứng trước quán cà phê trên phố, nắng sáng.'),
    'psheet': ([('prod', 'sp-giay', None)], ''),
    'studio': ([('prod', 'sp-son', None)], 'Nền kem ấm, bóng mềm.'),
    'flat': ([('outfit', 'sp-ao-moc', 'product'), ('acc', 'sp-tui', None), ('acc', 'sp-dong-ho', None)],
             'Trên vải lanh màu kem.'),
    'detail': ([('prod', 'nguoi-len', None)], 'Cận sợi len đan của áo len tím nhạt, chỉ thấy vải, không thấy người.'),
    'poster': ([('prod', 'sp-noi-chien', None)], 'Tiêu đề "NỒI CHIÊN KHÔNG DẦU", khối giá "-30%".'),
    'banner': ([('prod', 'sp-tui', None)], 'Tiêu đề "Sale cuối tuần", nhãn "-50%".'),
    'info': ([('prod', 'sp-dong-ho', None)], 'Các điểm nổi bật: "Mặt kính mỏng", "Dây da mềm", "Chống nước".'),
    # #156: hai ảnh này là kết quả chạy thật AIDancing (docs/super-board/runs/issue-156-build/), không tạo lại bằng agy
    'edit': ([('char', 'nguoi-somi', None)], 'Đổi màu áo sơ mi thành màu xanh navy, giữ nguyên mặt, tóc, dáng và nền.'),
    'swap': ([('char', 'nguoi-somi', None), ('outfit', 'sp-ao-moc', 'product')], ''),
}
IMG_LONG = 480  # cạnh dài ảnh mẫu Tạo ảnh


def small_image(src: Path, dst: Path):
    """Ảnh kết quả agy → webp cạnh dài IMG_LONG, giữ tỉ lệ, ≤ MAX_BYTES."""
    for q in (80, 70, 60, 50, 40):
        ffmpeg('-i', str(src), '-frames:v', '1', '-vf',
               f'scale={IMG_LONG}:{IMG_LONG}:force_original_aspect_ratio=decrease:flags=lanczos',
               '-c:v', 'libwebp', '-quality', str(q), str(dst))
        if dst.stat().st_size <= MAX_BYTES:
            return
    raise RuntimeError(f'{dst.name} vẫn lớn hơn {MAX_BYTES} byte')


async def images_all(only: set[str]):
    import image_gen as G
    sem = asyncio.Semaphore(3)

    async def one(tid: str):
        spec, note = IMAGES[tid]
        tpl = G.get_template(tid)
        inputs = [{'n': n, 'role': role, 'mode': (mode or 'product') if role == 'outfit' else None,
                   'path': SRC / f'{sid}.jpg', 'url': f'/files/{sid}.jpg'} for n, (role, sid, mode) in enumerate(spec, 1)]
        async with sem:
            t = time.time()
            w = await G.write_prompt(tpl, inputs, note, tpl.get('aspect') or '1:1', 1, False,
                                     Path(tempfile.gettempdir()) / 'flowfit-thumb-describe')
            with tempfile.TemporaryDirectory(prefix='thumbimg_') as tmp:
                dest = Path(tmp) / 'out.png'
                await G.generate_one(w['prompt'], G.ref_files(inputs), dest)
                small_image(dest, OUT / f'img-{tid}.webp')
            print(f'[img] {tid}: {time.time() - t:.0f} s · {w["summary_vi"]}', flush=True)
        return sorted({f'flowfit/tools/thumb-src/{sid}.jpg' for _, sid, _ in spec})

    todo = [t for t in IMAGES if not only or t in only]
    srcs = json.loads(SOURCES_JSON.read_text()) if SOURCES_JSON.is_file() else {}
    for tid, r in zip(todo, await asyncio.gather(*(one(t) for t in todo), return_exceptions=True)):
        if isinstance(r, BaseException):
            print(f'[img] {tid}: LỖI {r}', flush=True)
        else:
            srcs[f'img-{tid}.webp'] = r
    SOURCES_JSON.write_text(json.dumps(dict(sorted(srcs.items())), ensure_ascii=False, indent=1) + '\n')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('what', choices=['sources', 'render', 'images'])
    ap.add_argument('--only', default='', help='id cách nhau bằng dấu phẩy (ảnh nền / mục library.json / mẫu ảnh)')
    a = ap.parse_args()
    only = {x.strip() for x in a.only.split(',') if x.strip()}
    if a.what == 'sources':
        asyncio.run(sources_all(only))
        return
    missing = [s for s in SOURCES if not (SRC / f'{s}.jpg').is_file()]
    if missing:
        sys.exit(f'Thiếu ảnh nền {missing}: chạy `make_thumbs.py sources` trước')
    if a.what == 'images':
        asyncio.run(images_all(only))
        return
    render_all(only)


if __name__ == '__main__':
    main()
