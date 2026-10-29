"""Hook chuyên nghiệp (#119): 8 kiểu `style.preset`, từ nhấn `style.emph`, dải 20–34 % chiều cao, font đủ dấu."""
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import post_edit  # noqa: E402
import post_hf  # noqa: E402

needs_cli = pytest.mark.skipif(not post_hf.BIN.exists(), reason='chưa cài HyperFrames ghim riêng (cd flowfit/hf && npm ci)')
SENTENCE = 'Bikini đen ánh kim siêu tôn dáng'

PRESET_MARKS = {  # dấu riêng của từng kiểu trong HTML / GSAP
    'H01': 'class="txt-in hook h01"', 'H02': 'backgroundSize: "100% 72%"', 'H03': 'class="ln sm"',
    'H04': 'class="ln bx"', 'H05': 'class="c"', 'H06': 'backgroundPosition: "0% 50%"',
    'H07': 'ease: "back.out(1.7)"', 'H08': '.sm", {opacity: 0, y: 16',
}


def hook_edit(preset: str | None = None, emph=None, text: str = SENTENCE, t0: float = 0.0, **extra) -> post_edit.Edit:
    style = {'role': 'hook', **({'preset': preset} if preset else {}), **({'emph': emph} if emph else {}), **extra}
    return post_edit.Edit(id='abcdef0123', texts=[post_edit.Text(t0=t0, t1=t0 + 2, text=text, pos='top', style=style)])


def script_and_css(doc: str) -> tuple[str, str]:
    return doc[doc.index('<script>\nwindow.__timelines'):], doc[doc.index('<style>'):doc.index('</style>')]


def test_eight_presets_registered_with_vietnamese_fonts_and_licenses():
    assert sorted(post_hf.HOOK_PRESETS) == [f'H{i:02d}' for i in range(1, 9)]
    assert post_hf.HOOK_DEFAULT in post_hf.HOOK_PRESETS
    for family, _, file in {f for p in post_hf.HOOK_PRESETS for f in post_hf.hook_fonts(p)}:
        path = post_hf.FONTS / f'{file}.ttf'
        assert path.is_file() and not path.is_symlink() and path.stat().st_size > 50_000, file
        assert post_hf.preview_asset(f'assets/fonts/{file}.ttf') == path
    for lic in ('OFL-Anton.txt', 'OFL-PaytoneOne.txt', 'OFL-PlayfairDisplay.txt'):
        p = post_hf.FONTS / lic
        assert p.is_file() and not p.is_symlink() and 'SIL OPEN FONT LICENSE' in p.read_text().upper(), lic


@pytest.mark.parametrize('preset', sorted(PRESET_MARKS))
def test_every_preset_draws_its_own_look_one_entrance_no_loop(preset):
    doc, _ = post_hf.composition(hook_edit(preset, 'ánh kim', t0=0.4), 3.0, warn=pytest.fail)
    assert f'class="txt-in hook {preset.lower()}"' in doc and PRESET_MARKS[preset] in doc
    script, css = script_and_css(doc)
    assert f'.{preset.lower()} ' in css
    assert 'repeat' not in script and 'yoyo' not in script and 'infinite' not in css and '@keyframes' not in css
    assert not re.search('[\U0001F300-\U0001FAFF]', doc)


def test_emph_wraps_exact_words_in_accent_and_hook_sits_in_band():
    doc, _ = post_hf.composition(hook_edit('H01', 'ánh kim'), 3.0)
    em = re.findall(r'<span class="em">(.*?)</span></span>', doc)
    assert len(em) == 1 and re.sub('<[^>]+>', '', em[0]) == 'ánh kim'
    _, css = script_and_css(doc)
    assert '--acc: #FFD400' in css and re.search(r'\.h01 \.em \{[^}]*color: var\(--acc\)', css)
    assert 'class="clip txt hookband pos-top"' in doc
    band = re.search(r'\.txt\.hookband \{([^}]*)\}', css)[1]
    top = float(re.search(r'top: (\d+)px', band)[1])
    assert 0.20 * 1920 < top < 0.34 * 1920 and 'translateY(-50%)' in band and 'width: 930px' in band


def test_default_hook_is_a_styled_preset_with_auto_emphasis_not_plain_white():
    doc, _ = post_hf.composition(hook_edit(), 3.0)
    assert f'class="txt-in hook {post_hf.HOOK_DEFAULT.lower()}"' in doc and '<span class="em">' in doc
    assert post_hf.auto_emph('Ai dáng nhỏ coi nè') == 'dáng nhỏ'
    assert post_hf.auto_emph(SENTENCE) == 'tôn dáng'
    assert post_hf.auto_emph('XINH QUÁ') == 'XINH'
    # từ nhấn không có trong câu: tự chọn lại, không bỏ nhấn
    doc, _ = post_hf.composition(hook_edit('H02', 'không có'), 3.0)
    assert re.sub('<[^>]+>', '', re.findall(r'<span class="em">(.*?)</span></span>', doc)[0]) == 'tôn dáng'
    # unknown preset rơi về mặc định, có cảnh báo
    notes = []
    doc, _ = post_hf.composition(hook_edit('H99'), 3.0, warn=notes.append)
    assert f'hook {post_hf.HOOK_DEFAULT.lower()}"' in doc and any('H99' in n for n in notes)


def test_hook_lines_balanced_never_split_emph_and_fit_width():
    lines, size = post_hf.hook_layout('H01', SENTENCE.split(), {2, 3}, None)
    words = [[SENTENCE.split()[j] for j in ln] for ln in lines]
    assert len(lines) == 2 and any(['ánh', 'kim'] == w[i:i + 2] for w in words for i in range(len(w)))
    assert 64 <= size <= 112
    lines, _ = post_hf.hook_layout('H03', SENTENCE.split(), {2, 3}, None)
    assert [[SENTENCE.split()[j] for j in ln] for ln in lines] == [['Bikini', 'đen'], ['ánh', 'kim'], ['siêu', 'tôn', 'dáng']]
    assert post_hf.hook_layout('H01', ['XINH', 'QUÁ'], {0}, 130)[1] == 130  # style.size thắng


def test_hook_at_frame_zero_is_readable_cover_and_late_hook_enters():
    doc, _ = post_hf.composition(hook_edit('H05', 'ánh kim', t0=0), 3.0)
    script, _ = script_and_css(doc)
    assert 'tl.set("#txt-0-in", {opacity: 1}, 0);' in script  # khung 0 = ảnh bìa có chữ
    for preset in post_hf.HOOK_PRESETS:  # không kiểu nào ẩn chữ ở khung 0
        script, _ = script_and_css(post_hf.composition(hook_edit(preset, 'ánh kim', t0=0), 3.0)[0])
        assert '{opacity: 0' not in script.split('tl.to("#txt-0-in", {opacity: 0')[0], preset
    doc, _ = post_hf.composition(hook_edit('H05', 'ánh kim', t0=0.5), 3.0)
    script, _ = script_and_css(doc)
    assert 'tl.set("#txt-0-in", {opacity: 1}, 0.5);' in script and '#txt-0-in .ln > .w .c", {opacity: 0' in script


def test_fonts_only_for_presets_used():
    doc, _ = post_hf.composition(hook_edit('H03', 'ánh kim'), 3.0)
    assert 'Anton' in doc and 'Playfair' not in doc
    doc, _ = post_hf.composition(hook_edit('H01', 'ánh kim'), 3.0)
    assert 'Anton' not in doc and 'Paytone' not in doc and 'Playfair' not in doc


def test_library_has_a_hook_tile_per_preset():
    import json
    lib = json.loads((ROOT / 'skills' / 'post' / 'library.json').read_text())
    tiles = [it for it in lib['items'] if it['tab'] == 'chu' and it.get('group') == 'Hook']
    presets = {op['style'].get('preset') for it in tiles for op in it['ops'] if op['op'] == 'text.add'}
    assert set(post_hf.HOOK_PRESETS) <= presets
    for it in lib['items']:  # mọi hook trong mẫu dựng đều có kiểu + từ nhấn
        for op in it['ops']:
            if op['op'] == 'text.add' and op.get('style', {}).get('role') == 'hook':
                assert op['style'].get('preset') in post_hf.HOOK_PRESETS, it['id']
                if it['tab'] == 'mau':
                    assert op['style'].get('emph') and op['style']['emph'] in op['text'], it['id']


@needs_cli
def test_every_preset_passes_hyperframes_lint(tmp_path):
    base = tmp_path / 'base.mp4'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=360x640:r=24:d=3',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(base)], check=True)
    for preset in sorted(PRESET_MARKS):  # lần lượt
        project = post_hf.build(hook_edit(preset, 'ánh kim', t0=0.3), base, 3.0, tmp_path / preset, warn=pytest.fail)
        report = post_hf.lint(project)
        assert report['ok'] and report['errorCount'] == 0, (preset, report)
        for src in re.findall(r'url\("(assets/fonts/[^"]+)"\)', (project / 'index.html').read_text()):
            assert (project / src).is_file(), (preset, src)


@pytest.mark.slow
@needs_cli
def test_draft_render_default_hook_text_block_inside_20_34_percent_band(tmp_path):
    base = tmp_path / 'base.mp4'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x808080:s=540x960:r=24:d=2',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(base)], check=True)
    edit = hook_edit(emph='ánh kim')
    project = post_hf.build(edit, base, 2.0, tmp_path / 'hf', scale=post_hf.DRAFT_SCALE, warn=pytest.fail)
    out = post_hf.render(project, tmp_path / 'out' / 'hook.mp4', True, lambda *a: None)
    png = tmp_path / 'f.png'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', '1.0', '-i', str(out), '-frames:v', '1', str(png)], check=True)
    w, h = 540, 960
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(png), '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
                         capture_output=True, check=True).stdout
    rows = [y for y in range(h) if sum(abs(raw[y * w + x] - 128) > 60 for x in range(w)) > 3]
    assert rows, 'không thấy chữ hook'
    assert rows[0] >= 0.20 * h and rows[-1] <= 0.34 * h, (rows[0] / h, rows[-1] / h)
    keep = __import__('os').environ.get('HF_FRAME_DIR')
    if keep:
        Path(keep).mkdir(parents=True, exist_ok=True)
        subprocess.run(['cp', str(png), str(Path(keep) / 'hook-default-1s.png')], check=True)
