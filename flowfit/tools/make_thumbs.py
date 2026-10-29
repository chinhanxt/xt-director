"""Tạo lại ảnh mẫu cho thư viện Hậu kỳ và tab Tạo ảnh (#134) → desktop/assets/thumbs/.

  flowfit/.venv/bin/python flowfit/tools/make_thumbs.py render [--only id,id]   # khung HyperFrames thật trên 2 clip mẫu
  flowfit/.venv/bin/python flowfit/tools/make_thumbs.py images [--only id,id]   # ảnh agy thật cho 13 mẫu Tạo ảnh
  --media <thư mục có 2 clip> (mặc định <repo>/data/media; clip chỉ đọc)

- render: mỗi mục một dự án HyperFrames nháp 540×960 (post_hf.composition + lớp clip như bản xem trước), chụp bằng
  `hyperframes snapshot --at`; mẫu Hậu kỳ = hook + phụ đề + CTA đúng ops trong library.json; chuyển cảnh = webp động
  quanh chỗ nối + jpg khung giữa; hiệu ứng = khung giữa khối; hook H01–H08 = khung khi hook đã hiện đủ.
  Mỗi lần một snapshot (máy chỉ chạy 1 trình duyệt headless): chờ khi có render / Chrome headless khác.
- images: viết prompt bằng image_gen.write_prompt theo đúng mẫu rồi image_gen.generate_one qua agy (proxy :18639),
  tối đa 3 ảnh song song; đầu vào là người mẫu trong clip của chinhan (docs/super-board/runs/ref-sheet-1029/model.jpg),
  cắt từ clip, và ảnh agy đã tạo trong docs/super-board/runs/image-gen-123/. Không ghi gì vào data/.
- Mọi ảnh ≤ 80 KB (webp / jpg); file tạm trong /tmp, xoá khi xong.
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
LIBRARY = FLOWFIT / 'skills' / 'post' / 'library.json'
RUNS = REPO / 'docs' / 'super-board' / 'runs'
CLIP = 'Screenshot from 2026-10-29 00-16-30 - clip {}.mp4'
MAX_BYTES = 80_000
CARD = (270, 480)  # mẫu Hậu kỳ: thẻ dọc 9:16
TILE = (270, 338)  # hook / hiệu ứng / chuyển cảnh: ô 4:5 cắt quanh dải hook
ANIM = (216, 270)  # webp động khi rê chuột (nhỏ hơn để ≤ 80 KB)

# Mỗi mẫu Hậu kỳ một đoạn clip khác nhau (clip, giây vào, giây ra) và câu phụ đề hợp mẫu.
MAU = {
    'mau-thu-do': (1, 0.2, 3.2, 'mặc lên tôn dáng lắm luôn'),
    'mau-doi-do-chop-mat': (2, 7.0, 10.0, 'khác liền'),
    'mau-lookbook': (2, 5.0, 8.0, 'nhẹ nhàng mà vẫn nổi bật'),
    'mau-truoc-sau': (1, 6.0, 9.0, 'khác hẳn'),
    'mau-sale-chot-don': (1, 8.0, 10.0, 'chỉ hôm nay'),
    'mau-nhieu-san-pham': (1, 4.0, 7.0, 'xinh hết'),
    'mau-chi-tiet-phu-kien': (1, 2.6, 5.6, 'nơ nhỏ xinh đường may kỹ'),
    'mau-my-pham': (2, 3.0, 6.0, 'chất vải mịn ánh kim nhẹ'),
    'mau-koc-noi': (2, 6.0, 9.0, 'mình mặc thử rồi mới nói'),
    'mau-unbox': (2, 0.2, 3.2, 'mở ra coi có gì nè'),
    'mau-gia-dung-demo': (1, 2.0, 5.0, 'dễ cất lắm'),
    'mau-giau-mat': (2, 0.5, 3.5, 'phối vầy đi chơi là hợp'),
    'mau-giai-thich': (2, 8.0, 10.0, 'vì sao đồ bơi phải lót'),
}
HOOK_CLIP = {'H01': (1, 0.2), 'H02': (1, 1.2), 'H03': (2, 7.0), 'H04': (1, 5.0), 'H05': (2, 3.0), 'H06': (2, 7.4),
             'H07': (2, 6.0), 'H08': (2, 4.0)}
JOIN_A, JOIN_B = (1, 0.3, 1.8), (2, 0.4, 2.4)  # clip trước: người mẫu · clip sau: bảng bikini
LIEN_A, LIEN_B = (1, 0.3, 1.6), (1, 1.6, 3.6)  # nối liền: cùng một động tác chia hai clip
STILL = {'fade-through': 2, 'flash': 2}  # khung tĩnh trước lúc phủ kín (khung giữa của hai kiểu này trắng trơn)
FX_CLIP = (2, 5.0, 8.0)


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

def clip(media: Path, n: int, t0: float, t1: float) -> post_edit.Clip:
    return post_edit.Clip(src=str(media / CLIP.format(n)), **{'in': t0}, out=t1, dur=10.0)


def caption(text: str, t0: float, t1: float) -> post_edit.Caption:
    words = text.split()
    step = (t1 - t0) / len(words)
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


def mau_edit(it: dict, media: Path) -> post_edit.Edit:
    n, t0, t1, line = MAU[it['id']]
    e = post_edit.Edit(id=it['id'], clips=[clip(media, n, t0, t1)])
    end = t1 - t0
    # CTA ($end-3) chỉ hiện ở 3 giây cuối của video thật: tính mốc cuối ít nhất 5 s để khung chụp (1,3 s) giống đầu video
    for op in resolve(it['ops'], max(end, 5.0)):
        if op['op'] == 'caption.style':
            e.caption_style = {**e.caption_style, **op['style']}
        elif op['op'] == 'caption.from_words':
            e.caption_style = {**e.caption_style, 'style': op['style']}
            e.captions = [caption(line, 0.2, end)]
        elif op['op'] == 'text.add':
            e.texts.append(post_edit.Text(t0=op['t0'], t1=op['t1'], text=op['text'], pos=op['pos'], style=op['style']))
    return e


def hook_preset(it: dict) -> str:
    return it['ops'][0]['style']['preset']


def render_all(media: Path, only: set[str]):
    items = library()
    jobs = []
    for it in items:
        if only and it['id'] not in only:
            continue
        if it['tab'] == 'mau':
            jobs.append((it, 'mau'))
        elif it['tab'] == 'chu' and it.get('group') == 'Hook':
            jobs.append((it, 'hook'))
        elif it['tab'] == 'chuyen':
            jobs.append((it, 'join'))
        elif it['tab'] == 'hieu-ung':
            jobs.append((it, 'fx'))
    for it, kind in jobs:
        print(f'[{kind}] {it["id"]}', flush=True)
        tmp = None
        try:
            if kind == 'mau':
                e = mau_edit(it, media)
                pngs, tmp = snapshot(e, [1.3])
                save_small(pngs[0], OUT / f'{it["id"]}.jpg', CARD)
            elif kind == 'hook':
                n, t0 = HOOK_CLIP[hook_preset(it)]
                op = it['ops'][0]
                e = post_edit.Edit(id=it['id'], clips=[clip(media, n, t0, t0 + 2.5)],
                                   texts=[post_edit.Text(t0=0, t1=2.4, text=op['text'], pos=op['pos'], style=op['style'])])
                pngs, tmp = snapshot(e, [1.6])
                save_small(pngs[0], OUT / f'{it["id"]}.jpg', TILE, crop_top=0.12)
            elif kind == 'fx':
                c = clip(media, *FX_CLIP)
                e = post_edit.Edit(id=it['id'], clips=[c], fx=[post_edit.Fx(t0=0.5, t1=0.5 + it['dur'], block=it['block'])])
                # 3 khung qua khối (đỉnh hiệu ứng ở giữa): ảnh tĩnh = khung giữa, rê chuột = webp động
                times = [0.5 + it['dur'] * k / 8 for k in range(9)]
                pngs, tmp = snapshot(e, times)
                save_small(pngs[4], OUT / f'{it["id"]}.jpg', TILE, crop_top=0.3)
                save_anim(pngs, OUT / f'{it["id"]}.webp', ANIM, 0.3, [90] * 9)
            else:
                jt = it['ops'][0]['type']
                a, b = (clip(media, *LIEN_A), clip(media, *LIEN_B)) if jt == 'lien' else (clip(media, *JOIN_A), clip(media, *JOIN_B))
                e = post_edit.Edit(id=it['id'], clips=[a, b], joins=[post_edit.Join(type=jt)])
                at = post_edit.starts(e)[1]
                d = post_edit.overlap(e.joins[0]) or 0.25
                # giữ 2 khung clip trước, 8 khung qua chỗ nối, giữ clip sau
                times = [at - 0.6, at - 0.3] + [at + d * k / 7 for k in range(8)] + [at + d + 0.4]
                pngs, tmp = snapshot(e, times)
                if jt in ('cut', 'lien'):  # không chồng hình: ảnh tĩnh = nửa khung trước | nửa khung sau
                    w, h = TILE
                    ffmpeg('-i', str(pngs[1]), '-i', str(pngs[-1]), '-filter_complex',
                           f'[0]{cover((w // 2, h), 0.3)}[a];[1]{cover((w - w // 2, h), 0.3)}[b];[a][b]hstack,drawbox=x={w // 2 - 1}:y=0:w=2:h={h}:color=white@0.9:t=fill',
                           '-q:v', '4', str(OUT / f'{it["id"]}.jpg'))
                else:  # khung giữa chỗ nối
                    save_small(pngs[2 + STILL.get(jt, 3)], OUT / f'{it["id"]}.jpg', TILE, crop_top=0.3)
                save_anim(pngs, OUT / f'{it["id"]}.webp', ANIM, 0.3, [380, 160] + [70] * 8 + [700])
        finally:
            if tmp:
                shutil.rmtree(tmp, ignore_errors=True)


# ─── ảnh agy cho mẫu Tạo ảnh ──────────────────────────────────────────────────

BG_PROMPT = ('A bright minimal beach-side terrace at golden hour: white plaster wall, pale wooden deck, a rattan chair, '
             'soft palm leaf shadows, calm sea in the distance. No people, no text. Photorealistic, natural light. '
             'Aspect ratio 9:16.')
# id mẫu → (đầu vào [(vai trò, tên file đầu vào, mode)], mô tả thêm)
IMAGES = {
    'look': ([('char', 'model.jpg', None), ('outfit', 'corset.jpg', 'worn')], 'Lookbook ngoài trời sáng sủa.'),
    'thumb': ([('char', 'model.jpg', None), ('prod', 'bikini.jpg', None)], 'Chữ trên ảnh: "BIKINI ÁNH KIM". Cô gái cầm bảng bikini, cười tươi.'),
    'frame': ([('char', 'model.jpg', None)], 'Cô gái đứng trong xưởng may, tay chỉ vào sản phẩm trên bàn, khung đầu clip giới thiệu.'),
    'bg': ([('char', 'model.jpg', None), ('bg', 'terrace.jpg', None)], 'Đứng tựa lan can, ánh nắng chiều.'),
    'psheet': ([('prod', 'bikini.jpg', None)], ''),
    'studio': ([('prod', 'bikini.jpg', None)], 'Nền kem ấm, bóng mềm.'),
    'flat': ([('outfit', 'bikini.jpg', 'product'), ('acc', 'necklace.jpg', None)], 'Trên vải lanh màu kem, thêm kính râm và nón cói.'),
    'detail': ([('prod', 'bikini.jpg', None)], 'Cận nơ và dây buộc, thấy rõ sợi ánh kim.'),
    'poster': ([('prod', 'bikini.jpg', None)], 'Tiêu đề "BIKINI ÁNH KIM", khối giá "-30%".'),
    'banner': ([('prod', 'bikini.jpg', None)], 'Tiêu đề "Sale hè", nhãn "-50%".'),
    'info': ([('prod', 'bikini.jpg', None)], 'Các điểm nổi bật: "Vải ánh kim", "Nơ đính tay", "Dây buộc chỉnh size".'),
}
REUSE = {'sheet': RUNS / 'image-gen-123' / 'sheet.jpg', 'combo': RUNS / 'image-gen-123' / 'ket-hop.jpg'}
IMG_LONG = 480  # cạnh dài ảnh mẫu Tạo ảnh


def image_inputs(media: Path, work: Path) -> dict[str, Path]:
    """Ảnh đầu vào: người mẫu của chinhan, cắt từ clip, ảnh agy đã có."""
    work.mkdir(parents=True, exist_ok=True)
    c1, c2 = str(media / CLIP.format(1)), str(media / CLIP.format(2))
    ffmpeg('-ss', '0.3', '-i', c2, '-frames:v', '1', '-vf', 'crop=620:1040:100:220', str(work / 'bikini.jpg'))
    ffmpeg('-ss', '0.5', '-i', c1, '-frames:v', '1', '-vf', 'crop=150:150:190:770,scale=512:512:flags=lanczos', str(work / 'necklace.jpg'))
    shutil.copy(RUNS / 'ref-sheet-1029' / 'model.jpg', work / 'model.jpg')
    shutil.copy(RUNS / 'image-gen-123' / 'ket-hop.jpg', work / 'corset.jpg')
    return {p.name: p for p in work.glob('*.jpg')}


def small_image(src: Path, dst: Path):
    """Ảnh kết quả agy → webp cạnh dài IMG_LONG, giữ tỉ lệ."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    for q in (80, 70, 60, 50, 40):
        ffmpeg('-i', str(src), '-frames:v', '1', '-vf', f'scale={IMG_LONG}:{IMG_LONG}:force_original_aspect_ratio=decrease:flags=lanczos',
               '-c:v', 'libwebp', '-quality', str(q), str(dst))
        if dst.stat().st_size <= MAX_BYTES:
            return
    raise RuntimeError(f'{dst.name} vẫn lớn hơn {MAX_BYTES} byte')


async def images_all(media: Path, only: set[str]):
    import image_gen as G
    work = Path(tempfile.mkdtemp(prefix='thumbimg_'))
    try:
        files = image_inputs(media, work / 'in')
        for tid, src in REUSE.items():
            if not only or tid in only:
                small_image(src, OUT / f'img-{tid}.webp')
                print(f'[img] {tid}: dùng lại {src.relative_to(REPO)}', flush=True)
        todo = [t for t in IMAGES if not only or t in only]
        if 'bg' in todo or 'terrace.jpg' not in files:
            dest = work / 'in' / 'terrace.png'
            print('[img] bối cảnh đầu vào (agy)…', flush=True)
            await G.generate_one(BG_PROMPT, {}, dest)
            ffmpeg('-i', str(dest), '-q:v', '3', str(work / 'in' / 'terrace.jpg'))
            files['terrace.jpg'] = work / 'in' / 'terrace.jpg'

        async def one(tid: str):
            spec, note = IMAGES[tid]
            tpl = G.get_template(tid)
            inputs = [{'n': n, 'role': role, 'mode': (mode or 'product') if role == 'outfit' else None,
                       'path': files[name], 'url': f'/files/{name}'} for n, (role, name, mode) in enumerate(spec, 1)]
            async with sem:
                t = time.time()
                w = await G.write_prompt(tpl, inputs, note, tpl.get('aspect') or '1:1', 1, False)
                dest = work / f'{tid}.png'
                await G.generate_one(w['prompt'], G.ref_files(inputs), dest)
                small_image(dest, OUT / f'img-{tid}.webp')
                print(f'[img] {tid}: {time.time() - t:.0f} s · {w["summary_vi"]}', flush=True)

        sem = asyncio.Semaphore(3)
        results = await asyncio.gather(*(one(t) for t in todo), return_exceptions=True)
        for tid, r in zip(todo, results):
            if isinstance(r, BaseException):
                print(f'[img] {tid}: LỖI {r}', flush=True)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('what', choices=['render', 'images', 'all'])
    ap.add_argument('--only', default='', help='id cách nhau bằng dấu phẩy (mục library.json / id mẫu ảnh)')
    ap.add_argument('--media', default=str(REPO / 'data' / 'media'))
    a = ap.parse_args()
    media = Path(a.media).resolve()
    only = {x.strip() for x in a.only.split(',') if x.strip()}
    for n in (1, 2):
        if not (media / CLIP.format(n)).is_file():
            sys.exit(f'Không thấy clip mẫu: {media / CLIP.format(n)}')
    if a.what in ('render', 'all'):
        render_all(media, only)
    if a.what in ('images', 'all'):
        asyncio.run(images_all(media, only))


if __name__ == '__main__':
    main()
