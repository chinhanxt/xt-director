"""Render bản dựng bằng HyperFrames (#80): edit.json → composition 1080×1920 có phụ đề, chữ, hiệu ứng → MP4.

Lớp nền là video đã cắt / nối / trộn âm bằng đường ffmpeg cũ (post_render.render); HyperFrames chỉ vẽ phụ đề,
chữ chèn và khối hiệu ứng lên trên rồi ffmpeg ghép lại tiếng (H.264 + AAC, −14 LUFS từ audio_bed).
HyperFrames ghim riêng trong flowfit/hf (package.json), khối đã cài nằm ở flowfit/hf/compositions, font tiếng Việt
ở flowfit/assets/fonts; render không cần mạng.
"""
import functools
import hashlib
import itertools
import html
import json
import os
import re
import shutil
import struct
import subprocess
import time
import unicodedata
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parent
HF = ROOT / 'hf'
BIN = HF / 'node_modules' / '.bin' / 'hyperframes'
GSAP = HF / 'node_modules' / 'hyperframes' / 'dist' / 'vendor' / 'npm' / 'gsap@3.15.0' / 'dist' / 'gsap.min.js'
FONTS = ROOT / 'assets' / 'fonts'
RUNTIME = ROOT / 'vendor' / 'hyperframes' / 'hyperframe.runtime.min.js'  # @hyperframes/core 0.8.212, cho xem trước (#107)
W, H, FPS = 1080, 1920, 24
DRAFT_SCALE = 0.5  # bản nháp 540×960
OLD_STYLES = ('K01', 'K02', 'K03', 'K05')  # 4 kiểu đầu (#80): HTML giữ nguyên từng byte
NEW_STYLES = ('K04', 'K06', 'K07', 'K08', 'K09', 'K10', 'K11', 'K12', 'K13', 'K14', 'K15')  # #117
STYLES = OLD_STYLES + NEW_STYLES  # kiểu phụ đề đã vẽ được (captions.md); K16 (chờ mặt nạ) rơi về K01
ACCENT = '#FFD400'
WEIGHTS = {900: 'Black', 800: 'ExtraBold', 700: 'Bold', 600: 'SemiBold'}
EXTRA_FONTS = {'K07': [('Be Vietnam Pro', 500, 'BeVietnamPro-Medium')],  # font riêng, chỉ chép khi kiểu đó dùng
               'K10': [('Be Vietnam Pro', 400, 'BeVietnamPro-Regular')],
               'K13': [('Pangolin', 400, 'Pangolin-Regular')]}
K11_TILT = (-3, 2, -2, 3)  # góc nhãn sticker theo thứ tự nhóm (không ngẫu nhiên: render nào cũng như nhau)
K14_BAR = '#FF2D55'
CDN_GSAP = re.compile(r'<script src="https://cdn\.jsdelivr\.net/npm/gsap@[^"]*/gsap\.min\.js"></script>')
ENV = {'HYPERFRAMES_TELEMETRY': '0', 'DO_NOT_TRACK': '1', 'HYPERFRAMES_SKIP_SKILLS': '1',
       'HYPERFRAMES_NO_UPDATE_CHECK': '1'}


def installed_blocks() -> set[str]:
    return {p.stem for p in (HF / 'compositions').glob('*.html')}


def esc(text: str) -> str:
    return html.escape(text, quote=True)


def num(x: float) -> str:
    return f'{x:.3f}'.rstrip('0').rstrip('.') or '0'


def keyword_marks(words: list, keywords: list[str]) -> set[int]:
    """Vị trí các âm tiết thuộc từ khoá (K03): so theo chuỗi âm tiết liền nhau, không phân biệt hoa thường."""
    clean = [re.sub(r'[^\w]', '', w.w.lower()) for w in words]
    marks = set()
    for kw in keywords:
        parts = [re.sub(r'[^\w]', '', p) for p in kw.lower().split()]
        n = len(parts)
        for i in range(len(clean) - n + 1):
            if n and clean[i:i + n] == parts:
                marks.update(range(i, i + n))
    return marks


def caption_lines(cap) -> list[list[int]]:
    """Chỉ số chữ theo dòng: theo dấu xuống dòng trong text nếu khớp số chữ, không thì một dòng."""
    if not cap.words:
        return []
    rows = [line.split() for line in cap.text.split('\n')]
    if sum(len(r) for r in rows) != len(cap.words):
        return [list(range(len(cap.words)))]
    out, at = [], 0
    for r in rows:
        out.append(list(range(at, at + len(r))))
        at += len(r)
    return out


def caption_parts(edit, warn: Callable[[str], None]) -> tuple[list[str], list[str], str]:
    """(markup, lệnh GSAP, kiểu đã dùng) cho mọi nhóm phụ đề."""
    style = str(edit.caption_style.get('style') or 'K01').upper()
    if style not in STYLES:
        warn(f'Kiểu phụ đề {style} chưa vẽ được, dùng K01')
        style = 'K01'
    accent = edit.caption_style.get('accent') or ACCENT
    keywords = list(edit.caption_style.get('keywords') or [])
    if style in NEW_STYLES:
        return (*new_caption_parts(edit, style, accent, keywords), style)
    base = 'K01' if style == 'K03' else style
    markup, js = [], []
    for i, cap in enumerate(edit.captions):
        cid = f'cap-{i}'
        marks = keyword_marks(cap.words, keywords) if keywords else set()
        if cap.words:
            rows = []
            for line in caption_lines(cap):
                rows.append(' '.join(f'<span id="{cid}-w{j}" class="w{" kw" if j in marks else ""}">'
                                     f'{esc(cap.words[j].w.upper() if base == "K05" else cap.words[j].w)}</span>'
                                     for j in line))
            body = '<br>'.join(rows)
        else:
            body = esc(cap.text).replace('\n', '<br>')
        dur = max(cap.t1 - cap.t0, 0.05)
        markup.append(f'<div id="{cid}" class="clip cap {base.lower()}" data-start="{num(cap.t0)}" '
                      f'data-duration="{num(dur)}" data-track-index="2"><div id="{cid}-in" class="cap-in">'
                      f'{body}</div></div>')
        sel = f'#{cid}-in'
        if base == 'K05':
            dx = -40 if i % 2 == 0 else 40
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, x: {dx}, y: 30}}, {{opacity: 1, x: 0, y: 0, duration: 0.12, '
                      f'ease: "power3.out"}}, {num(cap.t0)});')
        elif base == 'K02':
            js.append(f'tl.set("{sel}", {{opacity: 1}}, {num(cap.t0)});')
            for j, w in enumerate(cap.words):
                js.append(f'tl.fromTo("#{cid}-w{j}", {{opacity: 0}}, {{opacity: 1, duration: 0.06}}, '
                          f'{num(max(w.t0, cap.t0))});')
        else:  # K01: viên thuốc vào opacity + y, chữ đang nói đổi màu nhấn tại start, chữ đã nói về trắng
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, y: 12}}, {{opacity: 1, y: 0, duration: 0.15, '
                      f'ease: "power3.out"}}, {num(cap.t0)});')
            for j, w in enumerate(cap.words):
                if j in marks:
                    continue
                js.append(f'tl.set("#{cid}-w{j}", {{color: "{accent}"}}, {num(max(w.t0, cap.t0))});')
                js.append(f'tl.set("#{cid}-w{j}", {{color: "#FFFFFF"}}, {num(max(w.t1, w.t0 + 0.04))});')
        for j in sorted(marks):  # K03: từ khoá phóng 0.9→1 đúng start, đứng yên tới hết nhóm
            js.append(f'tl.fromTo("#{cid}-w{j}", {{scale: 0.9}}, {{scale: 1, duration: 0.18, ease: "back.out(1.4)"}}, '
                      f'{num(max(cap.words[j].t0, cap.t0))});')
        js.append(f'tl.to("{sel}", {{opacity: 0, duration: 0.1, ease: "power2.in"}}, {num(max(cap.t0, cap.t1 - 0.1))});')
    return markup, js, style


def graphemes(word: str) -> list[str]:
    """Ký tự hiện được của một chữ (K07): chuẩn hoá NFC, dấu tổ hợp còn sót đi cùng ký tự gốc."""
    out = []
    for ch in unicodedata.normalize('NFC', word):
        if out and unicodedata.combining(ch):
            out[-1] += ch
        else:
            out.append(ch)
    return out


UNDERLINE = ('<svg class="ul" viewBox="0 0 100 10" preserveAspectRatio="none">'
             '<path pathLength="100" d="M2 6 C 20 2, 40 9, 60 5 S 90 3, 98 6" /></svg>')


def new_caption_parts(edit, style: str, accent: str, keywords: list[str]) -> tuple[list[str], list[str]]:
    """Markup + GSAP cho K04, K06–K15 (#117). Mọi chuyển động trên tl; không lặp vô hạn, không phóng to lặp."""
    markup, js = [], []
    for i, cap in enumerate(edit.captions):
        cid, sel, t0 = f'cap-{i}', f'#cap-{i}-in', cap.t0
        marks = keyword_marks(cap.words, keywords) if keywords else set()
        starts = [max(w.t0, t0) for w in cap.words]
        if cap.words:
            def word(j: int) -> str:
                w = cap.words[j].w
                inner = (''.join(f'<span class="c">{esc(g)}</span>' for g in graphemes(w)) if style == 'K07'
                         else esc(w)) + (UNDERLINE if style == 'K13' and j in marks else '')
                data = f' data-t="{esc(w)}"' if style == 'K10' else ''
                return f'<span id="{cid}-w{j}" class="w{" kw" if j in marks else ""}"{data}>{inner}</span>'
            body = '<br>'.join(' '.join(word(j) for j in line) for line in caption_lines(cap))
        else:
            body = esc(cap.text).replace('\n', '<br>')
        if style == 'K08':
            body = f'<span class="ln">{body}</span>'
        if style == 'K12' and cap.tr.strip():
            body += f'<span class="tr">{esc(cap.tr.strip())}</span>'
        markup.append(f'<div id="{cid}" class="clip cap {style.lower()}" data-start="{num(t0)}" '
                      f'data-duration="{num(max(cap.t1 - t0, 0.05))}" data-track-index="2"><div id="{cid}-in" '
                      f'class="cap-in">{body}</div></div>')
        at = num(t0)
        if style in ('K04', 'K12', 'K10'):  # cả nhóm hiện mờ → nét
            blur, dur = ('8px', 0.2) if style == 'K10' else ('6px', 0.15)
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, filter: "blur({blur})"}}, {{opacity: 1, filter: "blur(0px)", '
                      f'duration: {num(dur)}, ease: "power2.out"}}, {at});')
        elif style == 'K11':  # nhãn bật vào một lần, dừng ở góc nghiêng
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, scale: 0.85, rotation: 0}}, {{opacity: 1, scale: 1, '
                      f'rotation: {K11_TILT[i % len(K11_TILT)]}, duration: 0.25, ease: "back.out(1.4)"}}, {at});')
        elif style == 'K08':  # hộp quét trái → phải, chữ theo sau 0,05 s
            js.append(f'tl.set("{sel}", {{opacity: 1}}, {at});')
            js.append(f'tl.fromTo("{sel}", {{clipPath: "inset(-20% 100% -20% -4%)"}}, {{clipPath: "inset(-20% -4% -20% -4%)", '
                      f'duration: 0.18, ease: "power2.out"}}, {at});')
            js.append(f'tl.fromTo("{sel} .w", {{opacity: 0}}, {{opacity: 1, duration: 0.1}}, {num(t0 + 0.05)});')
        elif style in ('K14', 'K15') or not cap.words:
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, y: 12}}, {{opacity: 1, y: 0, duration: 0.15, '
                      f'ease: "power3.out"}}, {at});')
        else:  # K06, K07, K09, K13: nhóm có sẵn, từng chữ hiện theo start
            js.append(f'tl.set("{sel}", {{opacity: 1}}, {at});')
        for j, w in enumerate(cap.words):
            wsel, ws, we = f'#{cid}-w{j}', starts[j], max(w.t1, starts[j] + 0.04)
            if style == 'K06':
                js.append(f'tl.fromTo("{wsel}", {{opacity: 0, scale: 0.6}}, {{opacity: 1, scale: 1, duration: 0.2, '
                          f'ease: "back.out(1.6)"}}, {num(ws)});')
                if j not in marks:
                    js.append(f'tl.set("{wsel}", {{color: "{accent}"}}, {num(ws)});')
                    js.append(f'tl.set("{wsel}", {{color: "#FFFFFF"}}, {num(we)});')
            elif style == 'K07':  # gõ đều trong khoảng nói của chữ; con trỏ ở ký tự vừa gõ
                gs = graphemes(w.w)
                step = (we - ws) / len(gs)
                for k in range(len(gs)):
                    c = f'{wsel} .c:nth-child({k + 1})'
                    js.append(f'tl.set("{c}", {{opacity: 1, "--cur": 1}}, {num(ws + k * step)});')
                    if k + 1 < len(gs) or j + 1 < len(cap.words):
                        js.append(f'tl.set("{c}", {{"--cur": 0}}, {num(ws + (k + 1) * step)});')
                    else:  # gõ xong: con trỏ nháy nhịp 0,5 s tới khi nhóm tắt (số lần hữu hạn)
                        n = int((cap.t1 - 0.1 - ws - (k + 1) * step) / 0.25)
                        for b in range(1, n + 1):
                            js.append(f'tl.set("{c}", {{"--cur": {b % 2 == 0:d}}}, {num(ws + (k + 1) * step + b * 0.25)});')
            elif style == 'K09':
                js.append(f'tl.fromTo("{wsel}", {{clipPath: "inset(-30% 100% -30% -10%)"}}, '
                          f'{{clipPath: "inset(-30% -10% -30% -10%)", duration: 0.14, ease: "power2.out"}}, {num(ws)});')
            elif style == 'K10' and j not in marks:  # đậm khi nói (bậc font có file, không nội suy), nhạt lại sau
                # nhạt bằng màu chữ, không bằng opacity: viền tối giữ đậm nên chữ nhạt vẫn đọc được trên nền sáng
                js.append(f'tl.set("{wsel}", {{fontWeight: 700}}, {num(ws)});')
                js.append(f'tl.fromTo("{wsel}", {{color: "rgba(255,255,255,0.8)"}}, {{color: "rgba(255,255,255,1)", '
                          f'duration: 0.2}}, {num(ws)});')
                js.append(f'tl.set("{wsel}", {{fontWeight: 400}}, {num(we)});')
                js.append(f'tl.to("{wsel}", {{color: "rgba(255,255,255,0.8)", duration: 0.2}}, {num(we)});')
            elif style == 'K13':
                js.append(f'tl.fromTo("{wsel}", {{opacity: 0}}, {{opacity: 1, duration: 0.08}}, {num(ws)});')
                if j in marks:  # gạch chân nguệch ngoạc vẽ 0,3 s khi từ khoá được nói
                    js.append(f'tl.fromTo("{wsel} .ul path", {{strokeDashoffset: 100}}, {{strokeDashoffset: 0, '
                              f'duration: 0.3, ease: "power1.inOut"}}, {num(ws)});')
            elif style == 'K14':  # vệt trượt: chữ trước thu về phải, chữ đang nói mở từ trái, 0,08 s
                if j:
                    js.append(f'tl.set("#{cid}-w{j - 1}", {{backgroundPosition: "100% 50%"}}, {num(ws)});')
                    js.append(f'tl.to("#{cid}-w{j - 1}", {{backgroundSize: "0% 100%", duration: 0.08}}, {num(ws)});')
                js.append(f'tl.fromTo("{wsel}", {{backgroundSize: "0% 100%"}}, {{backgroundSize: "100% 100%", '
                          f'duration: 0.08}}, {num(ws)});')
        if style != 'K06':  # K03 lớp nhấn: từ khoá vào 0.9→1 một lần (K06 đã nảy từng chữ)
            for j in sorted(marks):
                js.append(f'tl.fromTo("#{cid}-w{j}", {{scale: 0.9}}, {{scale: 1, duration: 0.18, '
                          f'ease: "back.out(1.4)"}}, {num(starts[j])});')
        out = 0.12 if style in ('K04', 'K12') else 0.1
        js.append(f'tl.to("{sel}", {{opacity: 0, duration: {num(out)}, ease: "power2.in"}}, {num(max(t0, cap.t1 - out))});')
    return markup, js


ROLES = ('hook', 'cta', 'label', 'price', 'note', 'bullets', 'chapter')  # #141: nhãn giá, chú thích, gạch đầu dòng, chương
CTA_LOOKS = ('dark', 'outline', 'arrow')  # kiểu CTA khác nền vàng mặc định (style.look)
CHECK = ('<svg class="ck" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" /><path d="M7 12.5l3.2 3.2L17 9" /></svg>')
ARROW = '<svg class="ar" viewBox="0 0 24 24"><path d="M4 12h15M13 6l6 6-6 6" /></svg>'


def text_role(t) -> str:
    role = str(t.style.get('role') or '').lower()
    if role in ROLES:
        return role
    if is_price_card(t):  # #92: thẻ giá của agent vẽ như nhãn giá
        return 'price'
    return {'top': 'hook', 'bottom': 'cta'}.get(t.pos, 'label')


# --- Hook chuyên nghiệp (#119): 8 kiểu, từ nhấn, dải 20–34 % chiều cao ---
PF = ('Playfair Display', '400 900', 'PlayfairDisplay-Variable')
BLACK, XB, SB, PFD = ('BeVietnamPro-Black', 1), ('BeVietnamPro-ExtraBold', 1), ('BeVietnamPro-SemiBold', 1), \
    ('PlayfairDisplay-Variable', 1.03)  # Playfair 800 rộng hơn bản 400 trong hmtx khoảng 3 %
# up = VIẾT HOA bằng CSS (đo bề rộng theo chữ hoa); m / ms = (file font, hệ số) đo bề rộng dòng chính / dòng dẫn nhỏ
# (H03, H08); small = cỡ dòng nhỏ so với dòng chốt;
# pad = đệm ngang mỗi dòng (em); track = giãn chữ dòng nhỏ (em); lh / lhs = line-height dòng chính / nhỏ.
HOOK_PRESETS = {
    'H01': dict(name='Nhấn màu', fonts=[], up=False, m=BLACK, em=1.12, lh=1.14),
    'H02': dict(name='Vệt dạ quang', fonts=[], up=False, m=XB, em=1.0, lh=1.2, pad=0.3),
    'H03': dict(name='Hai cỡ chữ', fonts=[('Anton', 400, 'Anton-Regular')], up=True, m=('Anton-Regular', 1), ms=XB,
                small=0.38, track=0.06, lh=1.0, lhs=1.3),
    'H04': dict(name='Hộp nghiêng', fonts=[('Paytone One', 400, 'PaytoneOne-Regular')], up=False,
                m=('PaytoneOne-Regular', 1), em=1.0, lh=1.34, pad=0.7),
    'H05': dict(name='Từng chữ cái', fonts=[], up=True, m=BLACK, em=1.0, lh=1.22),
    'H06': dict(name='Lướt sáng', fonts=[PF], up=False, m=PFD, em=1.12, lh=1.16),
    'H07': dict(name='Viền dày bóng cứng', fonts=[], up=True, m=BLACK, em=1.0, lh=1.2, pad=0.12),
    'H08': dict(name='Sang trọng', fonts=[PF], up=False, m=PFD, ms=SB, small=0.4, track=0.16, lh=1.1, lhs=1.6, pad=1.0),
}
HOOK_DEFAULT = 'H02'
HOOK_W, HOOK_H = 930, 236  # rộng 86 % khung, cao tối đa; tâm khối ở y 518 = 27 % (dải 384–653, CSS .hookband)
TWO_SIZE = ('H03', 'H08')  # dòng dẫn nhỏ + dòng chốt lớn (cụm nhấn)
FILLER = {'nè', 'nha', 'nhé', 'nhe', 'coi', 'đi', 'luôn', 'á', 'ạ', 'à', 'thôi', 'rồi', 'quá', 'ơi', 'mà', 'vậy',
          'là', 'thì', 'có', 'cái', 'này', 'nào', 'gì', 'ai', 'của', 'và', 'với', 'cho'}


@functools.lru_cache(maxsize=None)
def advances(file: str) -> tuple[dict, float]:
    """Bề rộng glyph (em) theo mã ký tự: đọc thẳng bảng cmap (format 4, Windows Unicode) + hmtx của file TTF."""
    data = (FONTS / f'{file}.ttf').read_bytes()
    u16 = lambda at: struct.unpack_from('>H', data, at)[0]  # noqa: E731
    tables = {data[12 + 16 * i:16 + 16 * i].decode('latin-1'): struct.unpack_from('>I', data, 20 + 16 * i)[0]
              for i in range(u16(4))}
    upm, n_metrics = u16(tables['head'] + 18), u16(tables['hhea'] + 34)
    widths = [u16(tables['hmtx'] + 4 * i) for i in range(n_metrics)]
    cmap = tables['cmap']
    sub = next(cmap + struct.unpack_from('>I', data, cmap + 8 + 8 * i)[0] for i in range(u16(cmap + 2))
               if (u16(cmap + 4 + 8 * i), u16(cmap + 6 + 8 * i)) == (3, 1))
    seg = u16(sub + 6) // 2
    ends, starts, deltas, ranges = (sub + 14, sub + 16 + 2 * seg, sub + 16 + 4 * seg, sub + 16 + 6 * seg)
    out = {}
    for k in range(seg):
        lo, hi, delta, ro = u16(starts + 2 * k), u16(ends + 2 * k), u16(deltas + 2 * k), u16(ranges + 2 * k)
        for c in range(lo, min(hi, 0xFFFE) + 1):
            g = (c + delta) & 0xFFFF if ro == 0 else u16(ranges + 2 * k + ro + 2 * (c - lo))
            if ro and g:
                g = (g + delta) & 0xFFFF
            if g:
                out[c] = widths[min(g, n_metrics - 1)] / upm
    return out, sum(out.values()) / max(len(out), 1)


def text_em(text: str, font: tuple[str, float], track: float = 0.0) -> float:
    adv, avg = advances(font[0])
    text = unicodedata.normalize('NFC', text)
    return sum(adv.get(ord(c), avg) + track for c in text) * font[1]


def hook_fonts(preset: str) -> list[tuple]:
    return HOOK_PRESETS[preset]['fonts']


def norm(w: str) -> str:
    return re.sub(r'[^\w]', '', unicodedata.normalize('NFC', w).lower())


def auto_emph(text: str) -> str:
    """Từ nhấn khi agent không chỉ định: tối đa 2 âm tiết có nghĩa cuối câu (lợi ích / sản phẩm hay nằm ở cuối hook)."""
    words = text.split()
    if not words:
        return ''
    idx = [i for i, w in enumerate(words) if norm(w) and norm(w) not in FILLER] or list(range(len(words)))
    last = idx[-1]
    first = last - 1 if len(idx) > 1 and idx[-2] == last - 1 else last
    return ' '.join(words[first:last + 1])


def emph_marks(words: list[str], emph) -> set[int]:
    """Vị trí âm tiết của cụm nhấn đầu tiên khớp (không phân biệt hoa thường, bỏ dấu câu)."""
    clean = [norm(w) for w in words]
    for phrase in ([emph] if isinstance(emph, str) else list(emph or [])):
        parts = [norm(p) for p in str(phrase).split() if norm(p)]
        for i in range(len(clean) - len(parts) + 1):
            if parts and clean[i:i + len(parts)] == parts:
                return set(range(i, i + len(parts)))
    return set()


def hook_layout(preset: str, words: list[str], marks: set[int], size) -> tuple[list[list[int]], int]:
    """Chia dòng cân + cỡ chữ vừa khung 930 × 236 px. H03 / H08: dòng chốt là cụm nhấn. Không cắt đôi cụm nhấn."""
    p = HOOK_PRESETS[preset]
    n = len(words)

    def units(line, font, track=0.0):  # bề rộng dòng theo em, đo trên bảng hmtx của file font thật
        upper = p['up'] or track
        return sum(text_em(words[j].upper() if upper else words[j], font, track) * (p.get('em', 1) if j in marks else 1)
                   for j in line) + (len(line) - 1) * text_em(' ', font, track) + p.get('pad', 0)

    if preset in TWO_SIZE and marks:
        lo, hi = min(marks), max(marks) + 1
        lines = [ln for ln in (list(range(0, lo)), list(range(lo, hi)), list(range(hi, n))) if ln]
        big = [bool(set(ln) & marks) for ln in lines]
        widths = [units(ln, p['m']) if b else units(ln, p['ms'], p['track']) * p['small'] for ln, b in zip(lines, big)]
        height = sum(p['lh'] if b else p['small'] * p['lhs'] for b in big)
    else:
        rows = 1 if n <= 2 else 2 if n <= 8 else 3
        best = None
        for cuts in itertools.combinations(range(1, n), rows - 1):
            if any(c in marks and c - 1 in marks for c in cuts):
                continue
            bounds = (0, *cuts, n)
            cand = [list(range(bounds[k], bounds[k + 1])) for k in range(rows)]
            key = max(units(ln, p['m']) for ln in cand)
            if best is None or key < best[0]:
                best = (key, cand)
        lines = best[1] if best else [list(range(n))]
        widths = [units(ln, p['m']) for ln in lines]
        height = p['lh'] * len(lines)
    if isinstance(size, (int, float)):
        return lines, max(40, min(160, int(size)))
    return lines, int(max(56, min(118, HOOK_W * 0.97 / max(widths), HOOK_H / height)))


def hook_markup(preset: str, words: list[str], marks: set[int], lines: list[list[int]]) -> str:
    out = []
    for ln in lines:
        parts, j = [], 0
        while j < len(ln):
            k = ln[j]
            run = [k]
            while k in marks and j + len(run) < len(ln) and ln[j + len(run)] in marks:
                run.append(ln[j + len(run)])
            def one(m):
                w = words[m]
                inner = ''.join(f'<span class="c">{esc(g)}</span>' for g in graphemes(w)) if preset == 'H05' else esc(w)
                return f'<span class="w">{inner}</span>'
            body = ' '.join(one(m) for m in run)
            parts.append(f'<span class="em">{body}</span>' if k in marks else body)
            j += len(run)
        cls = 'ln sm' if preset in TWO_SIZE and not (set(ln) & marks) else 'ln bx' if preset == 'H04' else 'ln'
        out.append(f'<span class="{cls}">{" ".join(parts)}</span>')
    return ' '.join(out)  # khoảng trắng giữa dòng: textContent đọc đúng câu


def hook_js(preset: str, sel: str, at: float, cover: bool) -> list[str]:
    """Một chuyển động vào rồi đứng yên (không lặp). cover = hook mở video: chữ đọc được ngay khung 0 (ảnh bìa),
    chỉ phần nhấn chạy một lần mà không ẩn chữ; hook vào sau 0 s thì chạy đủ chuyển động vào của kiểu."""
    a, a2 = num(at), num(at + (0.12 if cover else 0.24))
    color = (f'tl.fromTo("{sel} .em", {{color: "#FFFFFF"}}, {{color: "{{accent}}", duration: 0.25, '
             f'ease: "power1.out"}}, {a2});')
    enter = {
        'H01': f'tl.fromTo("{sel} .ln > .w", {{opacity: 0, y: 46}}, {{opacity: 1, y: 0, duration: 0.32, stagger: 0.05, '
               f'ease: "power3.out"}}, {a});',
        'H02': f'tl.fromTo("{sel} .ln", {{opacity: 0, filter: "blur(10px)"}}, {{opacity: 1, filter: "blur(0px)", '
               f'duration: 0.28, stagger: 0.06, ease: "power2.out"}}, {a});',
        'H03': f'tl.fromTo("{sel} .sm", {{opacity: 0, y: -24}}, {{opacity: 1, y: 0, duration: 0.3, stagger: 0.08, '
               f'ease: "power3.out"}}, {a});',
        'H04': f'tl.fromTo("{sel} .bx", {{clipPath: "inset(0% 100% 0% 0%)"}}, {{clipPath: "inset(0% 0% 0% 0%)", '
               f'duration: 0.3, stagger: 0.09, ease: "power3.out"}}, {a});',
        'H05': f'tl.fromTo("{sel} .ln > .w .c", {{opacity: 0, y: 60}}, {{opacity: 1, y: 0, duration: 0.3, stagger: 0.022, '
               f'ease: "power3.out"}}, {a});',
        'H06': f'tl.fromTo("{sel} .ln", {{opacity: 0, filter: "blur(12px)"}}, {{opacity: 1, filter: "blur(0px)", '
               f'duration: 0.35, stagger: 0.08, ease: "power2.out"}}, {a});',
        'H07': f'tl.fromTo("{sel} .ln", {{opacity: 0, y: -70}}, {{opacity: 1, y: 0, duration: 0.36, stagger: 0.08, '
               f'ease: "back.out(1.7)"}}, {a});',
        'H08': f'tl.fromTo("{sel} .sm", {{opacity: 0, y: 16, filter: "blur(6px)"}}, {{opacity: 1, y: 0, '
               f'filter: "blur(0px)", duration: 0.5, stagger: 0.1, ease: "power3.out"}}, {a});',
    }
    accent = {
        'H01': f'tl.fromTo("{sel} .em .w", {{opacity: 0, y: 46}}, {{opacity: 1, y: 0, duration: 0.3, '
               f'ease: "power3.out"}}, {a2});',
        'H02': f'tl.fromTo("{sel} .em", {{backgroundSize: "0% 72%", color: "#FFFFFF"}}, {{backgroundSize: "100% 72%", '
               f'color: "#111111", duration: 0.35, ease: "power2.inOut"}}, {a2});',
        'H03': f'tl.fromTo("{sel} .ln:not(.sm)", {{clipPath: "inset(0% -10% 100% -10%)", y: 50}}, '
               f'{{clipPath: "inset(-20% -10% -20% -10%)", y: 0, duration: 0.34, ease: "power3.out"}}, {a2});',
        'H04': color,
        'H05': f'tl.fromTo("{sel} .em .c", {{opacity: 0, y: 60}}, {{opacity: 1, y: 0, duration: 0.3, stagger: 0.03, '
               f'ease: "power3.out"}}, {a2});',
        'H06': f'tl.fromTo("{sel} .em .w", {{backgroundPosition: "100% 50%"}}, {{backgroundPosition: "0% 50%", '
               f'duration: 1.0, ease: "power1.inOut"}}, {a2});',
        'H07': color,
        'H08': f'tl.fromTo("{sel} .em", {{opacity: 0, filter: "blur(10px)"}}, {{opacity: 1, filter: "blur(0px)", '
               f'duration: 0.45, ease: "power2.out"}}, {a2});',
    }
    if cover:  # không ẩn chữ nào ở khung 0
        accent |= {'H01': color, 'H03': color,
                   'H05': f'tl.fromTo("{sel} .em .c", {{color: "#FFFFFF"}}, {{color: "{{accent}}", duration: 0.12, '
                          f'stagger: 0.04}}, {a2});',
                   'H08': color.replace('{accent}', '#F3D9A4')}
    return [f'tl.set("{sel}", {{opacity: 1}}, {a});'] + ([] if cover else [enter[preset]]) + [accent[preset]]


def hook_preset(t, warn: Callable[[str], None]) -> str:
    p = str(t.style.get('preset') or HOOK_DEFAULT).upper()
    if p not in HOOK_PRESETS:
        warn(f'Kiểu hook {p} chưa có, dùng {HOOK_DEFAULT}')
        p = HOOK_DEFAULT
    return p


def text_parts(edit, warn: Callable[[str], None] = print) -> tuple[list[str], list[str]]:
    """Chữ chèn: hook trong dải 20–34 % chiều cao (kiểu H01–H08), nhãn giữa khung (chừa cột nút phải),
    CTA ngay trên dải phụ đề."""
    markup, js = [], []
    hidden = hidden_tracks(edit)
    for i, t in enumerate(edit.texts):
        if t.track in hidden:  # #143: track chữ đang ẩn
            continue
        tid = f'txt-{i}'
        role = text_role(t)
        if is_price_card(t) and t.text.strip() != str(edit.meta.get('price') or '').strip():
            warn('Thẻ giá bỏ qua: chưa có giá người dùng nhập hoặc chữ khác giá đã nhập')  # #92
            continue
        pos = t.pos if t.pos in ('top', 'center', 'middle', 'bottom') else {'hook': 'top', 'cta': 'bottom'}.get(role, 'center')
        css = []
        if t.style.get('color'):
            css.append(f'color: {esc(str(t.style["color"]))}')
        if t.style.get('bg') and role != 'hook':  # #173 nền nhãn theo video mẫu
            css.append(f'background: {esc(str(t.style["bg"]))}')
        sel = f'#{tid}-in'
        cls, body = role, esc(t.text)
        if role == 'hook':
            preset = hook_preset(t, warn)
            words = t.text.split()
            marks = emph_marks(words, t.style.get('emph')) or emph_marks(words, auto_emph(t.text))
            lines, size = hook_layout(preset, words, marks, t.style.get('size'))
            css.append(f'font-size: {size}px')
            if t.style.get('accent'):
                css.append(f'--acc: {esc(str(t.style["accent"]))}')
            cls, body = f'hook {preset.lower()}', hook_markup(preset, words, marks, lines)
        elif role == 'price':  # giá mới to trên nhãn màu nhấn, giá cũ (style.old) gạch ngang phía trên
            old = str(t.style.get('old') or '').strip()
            body = (f'<s class="old">{esc(old)}</s>' if old else '') + f'<span class="now">{esc(t.text)}</span>'
        elif role == 'bullets':  # mỗi dòng một ý (xuống dòng hoặc " · "), dấu tích SVG, hiện lần lượt
            rows = [r.strip() for r in re.split(r'\n|\s+·\s+|\s+\|\s+', t.text) if r.strip()]
            body = ''.join(f'<span class="li">{CHECK}<span>{esc(r)}</span></span>' for r in rows)
        elif role == 'chapter':  # "01 · Chất liệu": số / nhãn nhỏ màu nhấn + tiêu đề, gạch chân vẽ ra
            head, _, rest = t.text.partition(' · ')
            body = (f'<span class="no">{esc(head)}</span><span class="ti">{esc(rest)}</span>' if rest
                    else f'<span class="ti">{esc(head)}</span>') + '<span class="rule"></span>'
        elif role == 'cta':
            look = str(t.style.get('look') or '').lower()
            if look in CTA_LOOKS:
                cls = f'cta {look}'
                if look == 'arrow':
                    body += ARROW
        if role != 'hook' and isinstance(t.style.get('size'), (int, float)):
            css.append(f'font-size: {max(40, min(160, int(t.style["size"])))}px')
        inner_style = f' style="{"; ".join(css)}"' if css else ''
        band = 'hookband ' if role == 'hook' and pos == 'top' else ''
        markup.append(f'<div id="{tid}" class="clip txt {band}pos-{"center" if pos == "middle" else pos}" '
                      f'data-start="{num(t.t0)}" data-duration="{num(max(t.t1 - t.t0, 0.05))}" data-track-index="3"'
                      f'{text_box_style(t, bool(band))}>'
                      f'<div id="{tid}-in" class="txt-in {cls}"{inner_style}>{body}</div></div>')
        if role == 'cta':
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, scale: 0.9}}, {{opacity: 1, scale: 1, duration: 0.2, '
                      f'ease: "back.out(1.4)"}}, {num(t.t0)});')
        elif role == 'price':  # vào một lần: trượt lên, nghiêng về góc đứng yên
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, y: 40, rotation: -8}}, {{opacity: 1, y: 0, rotation: -3, '
                      f'duration: 0.3, ease: "back.out(1.3)"}}, {num(t.t0)});')
        elif role == 'note':  # quét lộ từ trái
            js.append(f'tl.set("{sel}", {{opacity: 1}}, {num(t.t0)});')
            js.append(f'tl.fromTo("{sel}", {{clipPath: "inset(0% 100% 0% 0%)"}}, {{clipPath: "inset(0% 0% 0% 0%)", '
                      f'duration: 0.28, ease: "power2.out"}}, {num(t.t0)});')
        elif role == 'bullets':
            js.append(f'tl.set("{sel}", {{opacity: 1}}, {num(t.t0)});')
            js.append(f'tl.fromTo("{sel} .li", {{opacity: 0, x: -30}}, {{opacity: 1, x: 0, duration: 0.25, stagger: 0.18, '
                      f'ease: "power2.out"}}, {num(t.t0)});')
        elif role == 'chapter':
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, y: 24}}, {{opacity: 1, y: 0, duration: 0.3, ease: "power3.out"}}, '
                      f'{num(t.t0)});')
            js.append(f'tl.fromTo("{sel} .rule", {{scaleX: 0}}, {{scaleX: 1, duration: 0.4, ease: "power2.out"}}, '
                      f'{num(t.t0 + 0.15)});')
        elif role == 'hook':  # hook mở video: có sẵn từ khung đầu (ảnh bìa), chỉ phần nhấn chạy vào
            accent = esc(str(t.style.get('accent') or edit.caption_style.get('accent') or ACCENT))
            js += [s.replace('{accent}', accent) for s in hook_js(preset, sel, 0 if t.t0 < 0.05 else t.t0, t.t0 < 0.05)]
        else:
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, y: 40}}, {{opacity: 1, y: 0, duration: 0.2, '
                      f'ease: "power3.out"}}, {num(t.t0)});')
        out = 0.15 if role == 'hook' else 0.12
        js.append(f'tl.to("{sel}", {{opacity: 0, duration: {num(out)}, ease: "power2.in"}}, {num(max(t.t0, t.t1 - out))});')
    return markup, js


TEXT_W = {True: 930, False: 860}  # bề rộng khung chữ mặc định (px trên khung 1080): dải hook / chữ thường


def text_box_style(t, band: bool) -> str:
    """#154: chữ có khung đặt → tâm ở (x, y), co giãn theo bề rộng khung so với bề rộng mặc định, xoay; không có: ''."""
    box = getattr(t, 'box', None)
    if box is None:
        return ''
    base = TEXT_W[band]
    return (f' style="left: {num(box.x * W)}px; top: {num(box.y * H)}px; bottom: auto; width: {base}px; '
            f'transform: translate(-50%, -50%) rotate({num(box.rot)}deg) scale({num(box.w * W / base)})"')


def is_price_card(t) -> bool:
    """Thẻ giá agent đặt theo recipe R-text-price-card (#92): chỉ vẽ khi đúng giá người dùng nhập (meta.price)."""
    return t.style.get('block') in ('custom:price-card', 'price-card')


BROLL_CSS = '.broll { position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: cover; z-index: 1; }\n'


def broll_name(i: int, src: str) -> str:
    """Tên file B-roll trong dự án / bản xem trước (#92), đổi theo nguồn như clip_name."""
    return f'broll/{i}-{hashlib.sha1(src.encode()).hexdigest()[:8]}.mp4'


def broll_layer(edit) -> list[str]:
    """Lớp B-roll (#92): mỗi đoạn một <video> câm phủ toàn khung trên clip chính trong [t0, t1], tiếng vẫn của clip
    chính. Hàm riêng để mô hình nhiều track (#143) nối vào track overlay."""
    return [f'<video id="broll-{i}" class="clip broll" data-start="{num(b.t0)}" '
            f'data-duration="{num(max(b.t1 - b.t0, 0.05))}" data-media-start="{num(b.in_)}" data-track-index="1" '
            f'muted playsinline src="{broll_name(i, b.src)}"></video>' for i, b in enumerate(getattr(edit, 'broll', []))]


LIBRARY = ROOT / 'skills' / 'post' / 'library.json'


@functools.lru_cache(maxsize=1)
def block_meta() -> dict[str, dict]:
    """#154: khối hiệu ứng → {name, box, fullframe} từ library.json. box = chỗ khối tự vẽ trong khung (tâm + cỡ, tỉ lệ
    0–1); fullframe = hiệu ứng phủ cả khung (grain, viền tối…), không đặt theo khung."""
    items = json.loads(LIBRARY.read_text()).get('items', [])
    return {it['block']: {'name': it.get('name', ''), 'box': it.get('box'), 'fullframe': bool(it.get('fullframe'))}
            for it in items if it.get('tab') == 'hieu-ung' and it.get('block')}


def lanes(items: list[tuple]) -> dict[int, int]:
    """#154: dòng con của các mục trùng giờ trên cùng một track (như PostTimeline.lanes). Mục (i, t0, t1[, lane]):
    #175: mục có lane (kéo tay tới) vào đúng dòng đó nếu không trùng giờ mục đã ở đó; còn lại xếp theo (t0, index),
    vào dòng đầu tiên trống suốt [t0, t1]. Dòng trống ở giữa gọn đi. Trả {index: dòng}, dòng 0 trên cùng."""
    rows: dict[int, list[tuple[float, float]]] = {}
    out = {}
    free = lambda k, t0, t1: all(t1 <= a + 1e-3 or t0 >= b - 1e-3 for a, b in rows.get(k, []))  # noqa: E731
    rest = []
    for it in sorted(items, key=lambda x: (x[1], x[0])):
        i, t0, t1, pin = (*it, None)[:4]
        if pin is not None and free(pin, t0, t1):
            rows.setdefault(pin, []).append((t0, t1))
            out[i] = pin
        else:
            rest.append((i, t0, t1))
    for i, t0, t1 in rest:
        k = next(k for k in range(len(items) + 21) if free(k, t0, t1))
        rows.setdefault(k, []).append((t0, t1))
        out[i] = k
    rank = {k: n for n, k in enumerate(sorted(set(out.values())))}
    return {i: rank[k] for i, k in out.items()}


def fx_order(edit) -> list[int]:
    """Thứ tự vẽ các hiệu ứng (dưới trước, trên sau): track xếp trên và dòng trên vẽ đè (#154). Track hiệu ứng ẩn bỏ."""
    tracks = [t.id for t in edit.tracks if t.kind == 'fx'] or ['']
    hidden = {t.id for t in edit.tracks if t.kind == 'fx' and t.muted}
    out = []
    for tid in reversed(tracks):
        if tid in hidden:
            continue
        mine = [(i, f.t0, f.t1, getattr(f, 'lane', None)) for i, f in enumerate(edit.fx) if (getattr(f, 'track', '') or tracks[0]) == tid]
        lane = lanes(mine)
        out += sorted((i for i, *_ in mine), key=lambda i: (-lane[i], i))
    return out


def fx_box_style(f) -> str:
    """Khối đặt theo khung (#154): cả lớp khối (vẽ cho khung 1080×1920) dời + co giãn + xoay sao cho chỗ khối tự vẽ
    (box trong library.json) trùng khung đã đặt. Không có khung / hiệu ứng toàn khung: '' (HTML như cũ)."""
    meta = block_meta().get(f.block) or {}
    box, nat = getattr(f, 'box', None), meta.get('box')
    keyed = bool(getattr(f, 'keys', None))
    if (box is None and not keyed) or not nat or meta.get('fullframe'):
        return ''
    head = (f'position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 4; pointer-events: none; '
            f'transform-origin: {num(nat["x"] * 100)}% {num(nat["y"] * 100)}%')
    if keyed:  # #174: chỗ theo thời gian do GSAP đặt (fx_keys_js)
        return head
    sx, sy = box.w / nat['w'], box.h / nat['h']
    return (f'{head}; '
            f'transform: translate({num((box.x - nat["x"]) * 100)}%, {num((box.y - nat["y"]) * 100)}%) '
            f'rotate({num(box.rot)}deg) scale({num(sx)}, {num(sy)})')


def clip_cuts(edit) -> list[float]:
    """#174: mốc nối clip trên timeline: vòng khoanh theo keys nhảy ở đây, không trượt qua cảnh khác."""
    if len(getattr(edit, 'clips', None) or []) < 2:
        return []
    from post_edit import starts
    return [round(t, 3) for t in starts(edit)[1:]]


def _key(k) -> tuple[float, dict, bool]:
    if isinstance(k, dict):
        return float(k['t']), dict(k['box']), bool(k.get('cut'))
    return k.t, k.box.model_dump(), k.cut


def key_plan(keys, cuts=()) -> list[tuple]:
    """#174: keys → các bước ("set", t, box) / ("to", t, t_end, box_from, box_to). Hai key liền nhau cùng cảnh: trượt
    đều; có chỗ nối clip ở giữa: giữ key trước tới chỗ nối rồi nhảy; key `cut`: giữ tới mốc của nó rồi nhảy."""
    ks = [_key(k) for k in keys]
    if not ks:
        return []
    out = [('set', ks[0][0], ks[0][1])]
    for (ta, a, _), (tb, b, cut) in zip(ks, ks[1:]):
        at = tb if cut else next((c for c in cuts if ta < c <= tb), None)
        if at is not None:
            out.append(('set', at, b))
        elif tb > ta:
            out.append(('to', ta, tb, a, b))
        else:
            out.append(('set', tb, b))
    return out


def box_at(keys, t: float, cuts=()) -> dict:
    """#174: box của hiệu ứng theo keys ở mốc t (đúng như composition vẽ). Trước key đầu: key đầu."""
    plan = key_plan(keys, cuts)
    box = dict(plan[0][2])
    for step in plan:
        if step[1] > t + 1e-9:
            break
        if step[0] == 'set':
            box = dict(step[2])
        else:
            _, ta, tb, a, b = step
            u = min(1.0, (t - ta) / (tb - ta))
            box = {k: a[k] + (b[k] - a[k]) * u for k in ('x', 'y', 'w', 'h', 'rot')}
    return box


def key_vars(box: dict, nat: dict) -> str:
    """GSAP vars đặt lớp khối theo box (như fx_box_style: dời theo % khung, xoay, co giãn quanh chỗ khối tự vẽ)."""
    return (f'{{xPercent: {num((box["x"] - nat["x"]) * 100)}, yPercent: {num((box["y"] - nat["y"]) * 100)}, '
            f'rotation: {num(box.get("rot", 0.0))}, scaleX: {num(box["w"] / nat["w"])}, '
            f'scaleY: {num(box["h"] / nat["h"])}}}')


def fx_keys_js(edit) -> list[str]:
    """#174: lệnh GSAP cho hiệu ứng có keys: đặt / trượt / nhảy #fxbox-i theo key_plan. Không keys: [] (HTML như cũ)."""
    js, cuts = [], None
    for i in fx_order(edit):
        f = edit.fx[i]
        meta = block_meta().get(f.block) or {}
        nat = meta.get('box')
        if not getattr(f, 'keys', None) or not nat or meta.get('fullframe') or f.block not in installed_blocks():
            continue
        cuts = clip_cuts(edit) if cuts is None else cuts
        sel = f'#fxbox-{i}'
        for n, step in enumerate(key_plan(f.keys, cuts)):
            if step[0] == 'set':
                at = min(f.t0, step[1]) if n == 0 else step[1]
                js.append(f'tl.set("{sel}", {key_vars(step[2], nat)}, {num(at)});')
            else:
                _, ta, tb, a, b = step
                js.append(f'tl.fromTo("{sel}", {key_vars(a, nat)}, {key_vars(b, nat)[:-1]}, duration: {num(tb - ta)}, '
                          f'ease: "none", immediateRender: false}}, {num(ta)});')
    return js


def fx_parts(edit, width: int, height: int, warn: Callable[[str], None]) -> tuple[list[str], set[str]]:
    have = installed_blocks()
    markup, used = [], set()
    for i in fx_order(edit):
        f = edit.fx[i]
        if f.block not in have:
            warn(f'Hiệu ứng {f.block} chưa cài trong flowfit/hf, bỏ qua')
            continue
        used.add(f.block)
        host = (f'<div id="fx-{i}" data-composition-id="{esc(f.block)}" '
                f'data-composition-src="compositions/{esc(f.block)}.html" data-start="{num(f.t0)}" '
                f'data-duration="{num(max(f.t1 - f.t0, 0.1))}" data-track-index="4" data-track-kind="graphics" '
                f'data-width="{width}" data-height="{height}" style="z-index: 4"></div>')
        style = fx_box_style(f)
        markup.append(f'<div id="fxbox-{i}" class="fxbox" style="{style}">{host}</div>' if style else host)
    return markup, used


def hook_presets_used(edit) -> list[str]:
    return sorted({hook_preset(t, lambda _: None) for t in edit.texts if text_role(t) == 'hook'})


def fonts(edit) -> list[tuple]:
    """(family, weight, file) mọi font bản dựng cần: Be Vietnam Pro 600–900 + font riêng của kiểu phụ đề / hook đã dùng."""
    style = str(edit.caption_style.get('style') or 'K01').upper()
    faces = [('Be Vietnam Pro', w, f'BeVietnamPro-{name}') for w, name in WEIGHTS.items()] + EXTRA_FONTS.get(style, [])
    for p in hook_presets_used(edit):
        faces += [f for f in hook_fonts(p) if f not in faces]
    return faces


def font_faces(faces: list[tuple]) -> str:
    return '\n'.join(f'@font-face {{ font-family: "{family}"; font-weight: {w}; '
                     f'src: url("assets/fonts/{file}.ttf") format("truetype"); }}' for family, w, file in faces)


CSS = """
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: %(w)spx; height: %(h)spx; overflow: hidden; background: #000; }
#root { position: relative; width: %(w)spx; height: %(h)spx; overflow: hidden; font-family: "Be Vietnam Pro", sans-serif; }
#base, .base { position: absolute; left: 0; top: 0; width: %(w)spx; height: %(h)spx; object-fit: cover; z-index: 1; }
#stage { position: absolute; left: 0; top: 0; width: 1080px; height: 1920px; transform: scale(%(s)s);
  transform-origin: 0 0; z-index: 2; pointer-events: none; }
.cap { position: absolute; left: 60px; width: 860px; bottom: 520px; text-align: center; overflow: visible; }
.cap-in { display: inline-block; opacity: 0; line-height: 1.22; color: #fff; text-wrap: balance; }
.cap .w { display: inline-block; }
.k01 .cap-in { background: rgba(17,17,17,.72); border-radius: 28px; padding: 18px 30px; font-weight: 700;
  font-size: calc(62px * var(--cs, 1)); }
.k02 .cap-in { font-weight: 800; font-size: calc(68px * var(--cs, 1)); -webkit-text-stroke: 9px #000; paint-order: stroke fill;
  text-shadow: 0 4px 14px rgba(0,0,0,.45); }
.k02 .w { opacity: 0; }
.k05 { bottom: auto; top: 900px; }
.k05 .cap-in { font-weight: 900; font-size: calc(128px * var(--cs, 1)); -webkit-text-stroke: 10px #000; paint-order: stroke fill;
  text-shadow: 0 4px 14px rgba(0,0,0,.45); }
.cap .kw { color: %(accent)s; font-weight: 900; font-size: 1.2em; }
.txt { position: absolute; left: 60px; width: 860px; text-align: center; overflow: visible; }
.pos-top { top: 240px; }
.pos-center { top: 860px; }
.pos-bottom { bottom: 790px; }
.txt-in { display: inline-block; opacity: 0; color: #fff; line-height: 1.15; text-wrap: balance; }
.txt-in.hook { font-weight: 900; font-size: 100px; -webkit-text-stroke: 10px #000; paint-order: stroke fill;
  text-shadow: 0 4px 14px rgba(0,0,0,.45); }
.txt-in.cta { font-weight: 800; font-size: 66px; color: #111; background: %(accent)s; border-radius: 24px;
  padding: 16px 36px; }
.txt-in.label { font-weight: 700; font-size: 48px; background: rgba(17,17,17,.72); border-radius: 20px;
  padding: 12px 24px; }
"""
ROLE_CSS = {  # #141: CSS riêng của vai chữ mới / kiểu CTA, chỉ gắn khi bản dựng dùng
    'price': """.txt-in.price { display: inline-flex; flex-direction: column; align-items: center; gap: 2px; font-weight: 900;
  color: #111; background: %(accent)s; border-radius: 22px; padding: 14px 40px 18px; box-shadow: 0 10px 30px rgba(0,0,0,.35); }
.txt-in.price .now { font-size: 112px; line-height: 1; letter-spacing: -0.02em; }
.txt-in.price .old { font-size: 46px; font-weight: 700; color: rgba(17,17,17,.6); text-decoration-thickness: 5px; }""",
    'note': """.txt-in.note { font-weight: 600; font-size: 44px; text-align: left; background: rgba(17,17,17,.78);
  border-left: 10px solid %(accent)s; border-radius: 6px 18px 18px 6px; padding: 14px 26px; max-width: 760px; }""",
    'bullets': """.txt-in.bullets { display: inline-flex; flex-direction: column; gap: 14px; text-align: left; font-weight: 700;
  font-size: 54px; background: rgba(17,17,17,.72); border-radius: 26px; padding: 26px 36px; }
.txt-in.bullets .li { display: flex; align-items: center; gap: 18px; }
.txt-in.bullets .ck { width: 1em; height: 1em; flex: none; }
.txt-in.bullets .ck circle { fill: %(accent)s; }
.txt-in.bullets .ck path { fill: none; stroke: #111; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }""",
    'chapter': """.txt-in.chapter { display: inline-flex; flex-direction: column; align-items: center; font-weight: 800; color: #fff;
  -webkit-text-stroke: 8px #111; paint-order: stroke fill; text-shadow: 0 4px 14px rgba(0,0,0,.45); }
.txt-in.chapter .no { font-size: 46px; color: %(accent)s; letter-spacing: 0.12em; }
.txt-in.chapter .ti { font-size: 92px; line-height: 1.1; }
.txt-in.chapter .rule { display: block; width: 60%%; height: 10px; margin-top: 12px; background: %(accent)s; border-radius: 5px;
  transform-origin: 0 50%%; }""",
    'dark': """.txt-in.cta.dark { color: #fff; background: #111; border: 4px solid %(accent)s; }""",
    'outline': """.txt-in.cta.outline { color: #fff; background: rgba(17,17,17,.25); border: 6px solid #fff;
  -webkit-text-stroke: 6px #111; paint-order: stroke fill; }""",
    'arrow': """.txt-in.cta.arrow { display: inline-flex; align-items: center; gap: 16px; }
.txt-in.cta .ar { width: 0.9em; height: 0.9em; }
.txt-in.cta .ar path { fill: none; stroke: #111; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }""",
}


def roles_used(edit) -> list[str]:
    """Khoá ROLE_CSS cần gắn: vai chữ mới + kiểu CTA (look) bản dựng có dùng."""
    out = set()
    for t in edit.texts:
        role = text_role(t)
        out.add(role)
        if role == 'cta':
            out.add(str(t.style.get('look') or '').lower())
    return sorted(out & set(ROLE_CSS))


STYLE_CSS = {  # CSS riêng của K04, K06–K15, chỉ gắn khi kiểu đó dùng (K01–K05 giữ nguyên HTML)
    'K04': """.k04 .cap-in, .k12 .cap-in { font-weight: 600; font-size: calc(56px * var(--cs, 1));
  -webkit-text-stroke: 4px rgba(17,17,17,.8); paint-order: stroke fill;
  text-shadow: 0 2px 10px rgba(0,0,0,.55); }""",
    'K06': """.k06 .cap-in { font-weight: 800; font-size: calc(64px * var(--cs, 1)); -webkit-text-stroke: 8px #000;
  paint-order: stroke fill; text-shadow: 0 4px 14px rgba(0,0,0,.45); }
.k06 .w { opacity: 0; }""",
    'K07': """.k07 .cap-in { background: rgba(17,17,17,.7); border-radius: 20px; padding: 16px 28px; font-weight: 500;
  font-size: calc(54px * var(--cs, 1)); }
.k07 .c { opacity: 0; position: relative; }
.k07 .c::after { content: ""; position: absolute; right: -.07em; top: .14em; bottom: .1em; width: .08em;
  background: %(accent)s; opacity: var(--cur, 0); }""",
    'K08': """.k08 .cap-in { font-weight: 700; font-size: calc(58px * var(--cs, 1)); color: #111; line-height: 1.42; }
.k08 .ln { background: #fff; border-radius: 14px; padding: 4px 20px; -webkit-box-decoration-break: clone;
  box-decoration-break: clone; }
.k08 .kw { color: #111; background: %(accent)s; border-radius: 8px; padding: 0 .1em; }""",
    'K09': """.k09 .cap-in { font-weight: 600; font-size: calc(56px * var(--cs, 1));
  -webkit-text-stroke: 4px rgba(17,17,17,.8); paint-order: stroke fill;
  text-shadow: 0 2px 10px rgba(0,0,0,.55); }
.k09 .w { clip-path: inset(-30%% 100%% -30%% -10%%); }""",
    'K10': """.k10 .cap-in { font-size: calc(58px * var(--cs, 1)); -webkit-text-stroke: 4px rgba(17,17,17,.8); paint-order: stroke fill;
  text-shadow: 0 2px 10px rgba(0,0,0,.55); }
.k10 .w { font-weight: 400; }
.k10 .w:not(.kw) { color: rgba(255,255,255,.8); }
.k10 .w::after { content: attr(data-t); display: block; height: 0; overflow: hidden; visibility: hidden; font-weight: 700; }""",
    'K11': """.k11 .cap-in { background: #FFF8E7; color: #111; border-radius: 12px; padding: 14px 30px; font-weight: 800;
  font-size: calc(52px * var(--cs, 1)); box-shadow: 0 6px 18px rgba(0,0,0,.25); }
.k11 .kw { color: #111; background: %(accent)s; border-radius: 8px; padding: 0 .1em; }""",
    'K13': """.k13 .cap-in { font-family: "Pangolin", "Be Vietnam Pro", sans-serif; font-weight: 400;
  font-size: calc(66px * var(--cs, 1)); -webkit-text-stroke: 6px #1A1A1A; paint-order: stroke fill;
  text-shadow: 0 3px 10px rgba(0,0,0,.5); }
.k13 .w { opacity: 0; }
.k13 .kw { position: relative; font-weight: 400; }
.k13 .ul { position: absolute; left: -4%%; bottom: -.12em; width: 108%%; height: .3em; overflow: visible; }
.k13 .ul path { fill: none; stroke: %(accent)s; stroke-width: 6px; stroke-linecap: round; stroke-dasharray: 100;
  stroke-dashoffset: 100; vector-effect: non-scaling-stroke; }""",
    'K14': """.k14 .cap-in { font-weight: 700; font-size: calc(62px * var(--cs, 1)); -webkit-text-stroke: 4px rgba(17,17,17,.8); paint-order: stroke fill;
  text-shadow: 0 2px 10px rgba(0,0,0,.55); }
.k14 .w { padding: 0 .1em; margin: 0 -.08em; border-radius: 10px;
  background: linear-gradient(%(bar)s, %(bar)s) no-repeat 0%% 50%% / 0%% 100%%; }""",
    'K15': """#capstage { position: absolute; left: 0; top: 0; width: 1080px; height: 1920px; transform: scale(%(s)s);
  transform-origin: 0 0; z-index: 2; pointer-events: none; mix-blend-mode: difference; }
.k15 .cap-in { font-weight: 800; font-size: calc(64px * var(--cs, 1)); color: #fff; }
.k15 .kw { color: #fff; }""",
}
HOOK_BASE_CSS = """.txt.hookband { top: 518px; left: 75px; width: 930px; transform: translateY(-50%); display: flex;
  justify-content: center; }
.txt-in.hook { --acc: {acc}; }
.txt-in.hook .ln { display: block; white-space: nowrap; }
.txt-in.hook .w, .txt-in.hook .em, .txt-in.hook .c { display: inline-block; }"""
HOOK_CSS = {  # CSS riêng từng kiểu hook, chỉ gắn khi bản dựng dùng kiểu đó; --acc = màu nhấn
    'H01': """.txt-in.h01 { font-weight: 900; line-height: 1.14; letter-spacing: -0.01em; -webkit-text-stroke: 9px #111;
  paint-order: stroke fill; text-shadow: 0 6px 0 rgba(0,0,0,.3), 0 10px 26px rgba(0,0,0,.4); }
.h01 .em { color: var(--acc); font-size: 1.12em; }""",
    'H02': """.txt-in.h02 { font-weight: 800; line-height: 1.2; -webkit-text-stroke: 8px #111; paint-order: stroke fill;
  text-shadow: 0 4px 14px rgba(0,0,0,.45); }
.h02 .em { color: #111; -webkit-text-stroke: 0; text-shadow: none; padding: 0 .14em; margin: 0 -.02em;
  border-radius: .12em; transform: rotate(-1.5deg);
  background: linear-gradient(var(--acc), var(--acc)) no-repeat 0% 78% / 100% 72%; }""",
    'H03': """.txt-in.h03 { font-weight: 800; line-height: 1.08; color: #fff; text-transform: uppercase; }
.h03 .sm { font-size: max(.38em, 40px); letter-spacing: .06em; line-height: 1.3; -webkit-text-stroke: 5px #111; paint-order: stroke fill;
  text-shadow: 0 3px 10px rgba(0,0,0,.5); }
.h03 .ln:not(.sm) { font-family: "Anton", "Be Vietnam Pro", sans-serif; font-weight: 400; color: var(--acc);
  line-height: 1.0; -webkit-text-stroke: 10px #111; paint-order: stroke fill; text-shadow: 0 8px 0 #111; }""",
    'H04': """.txt-in.h04 { font-family: "Paytone One", "Be Vietnam Pro", sans-serif; font-weight: 400; line-height: 1.3;
  color: #fff; transform: rotate(-3deg); -webkit-text-stroke: 0; text-shadow: 0 2px 0 rgba(0,0,0,.18); }
.h04 .bx { display: table; margin: 0 auto .08em; padding: .04em .34em .12em; border-radius: .16em; background: #FF2D55;
  box-shadow: 0 .1em 0 rgba(0,0,0,.28); }
.h04 .em { color: var(--acc); }""",
    'H05': """.txt-in.h05 { font-weight: 900; line-height: 1.22; text-transform: uppercase; -webkit-text-stroke: 8px #111; paint-order: stroke fill;
  text-shadow: 0 5px 16px rgba(0,0,0,.45); }
.h05 .em { color: var(--acc); }""",
    'H06': """.txt-in.h06 { font-family: "Playfair Display", serif; font-weight: 800; line-height: 1.16; color: #fff; -webkit-text-stroke: 0;
  text-shadow: 0 2px 0 rgba(0,0,0,.55), 0 4px 18px rgba(0,0,0,.6); }
.h06 .em { font-size: 1.12em; padding: 0 .04em; }
.h06 .em .w { text-shadow: none; color: transparent; -webkit-text-fill-color: transparent;
  background: linear-gradient(100deg, #F2D27E 0%, #FFF3C9 16%, #EDC56A 30%, #FFFFFF 45%, #EDC56A 60%, #B8892E 100%);
  background-size: 250% 100%; background-position: 0% 50%; -webkit-background-clip: text; background-clip: text;
  filter: drop-shadow(0 2px 0 rgba(0,0,0,.85)) drop-shadow(0 4px 10px rgba(0,0,0,.6)); }""",
    'H07': """.txt-in.h07 { font-weight: 900; line-height: 1.2; text-transform: uppercase; color: #fff; transform: rotate(-2deg); -webkit-text-stroke: 14px #111;
  paint-order: stroke fill; text-shadow: 7px 9px 0 #FF2D55; }
.h07 .em { color: var(--acc); }""",
    'H08': """.txt-in.h08 { font-family: "Playfair Display", serif; font-weight: 800; line-height: 1.1; color: #fff; -webkit-text-stroke: 0;
  text-shadow: 0 2px 0 rgba(0,0,0,.4), 0 3px 14px rgba(0,0,0,.5); background: rgba(17,17,17,.42); border-radius: 26px;
  padding: .16em .5em .2em; }
.h08 .sm { font-family: "Be Vietnam Pro", sans-serif; font-weight: 600; font-size: max(.4em, 40px); letter-spacing: .16em;
  text-transform: uppercase; line-height: 1.6; }
.h08 .em { color: #F3D9A4; }""",
}


STYLE_CSS['K12'] = STYLE_CSS['K04'] + """
.k12 .tr { display: block; margin-top: 10px; font-weight: 600; font-size: calc(39px * var(--cs, 1));
  color: rgba(255,255,255,.85); }"""


def caption_scale(edit) -> float:
    """Cỡ phụ đề so với kiểu gốc (caption_style.scale, nút "Chữ to hơn" #108): 0,8–1,6 để K01 không dưới sàn 48 px."""
    try:
        return round(min(1.6, max(0.8, float(edit.caption_style.get('scale') or 1))), 3)
    except (TypeError, ValueError):
        return 1.0


def composition(edit, duration: float, scale: float = 1.0, warn: Callable[[str], None] = print,
                media: tuple[list[str], list[str]] | None = None) -> tuple[str, set[str]]:
    """HTML gốc (index.html) và tên các khối hiệu ứng được dùng. media = (markup, lệnh GSAP) thay lớp nền base.mp4
    (xem trước #107: clip + nhạc có tiếng, kèm runtime HyperFrames để player không tải CDN)."""
    width, height = round(W * scale), round(H * scale)
    caps, cap_js, style = caption_parts(edit, warn)
    texts, text_js = text_parts(edit, warn)
    fx, used = fx_parts(edit, width, height, warn)
    accent = edit.caption_style.get('accent') or ACCENT
    css = CSS % {'w': width, 'h': height, 's': num(scale), 'accent': esc(str(accent))}
    if style in STYLE_CSS:
        bar = edit.caption_style.get('accent') or K14_BAR
        css += STYLE_CSS[style] % {'s': num(scale), 'accent': esc(str(accent)), 'bar': esc(str(bar))} + '\n'
    for key in roles_used(edit):
        css += ROLE_CSS[key] % {'accent': esc(str(accent))} + '\n'
    broll = broll_layer(edit)
    if broll:
        css += BROLL_CSS
    hooks = hook_presets_used(edit)
    if hooks:
        css += '\n'.join([HOOK_BASE_CSS.replace('{acc}', esc(str(accent)))] + [HOOK_CSS[p] for p in hooks]) + '\n'
    captions = (f'<div id="captions" data-track-kind="captions" style="--cs: {num(caption_scale(edit))}">\n'
                f'{chr(10).join(caps)}\n</div>')
    stage = f'<div id="stage" data-layout-allow-overflow>\n{captions}\n{chr(10).join(texts)}\n</div>'
    if style == 'K15':  # đảo màu: phụ đề ở lớp riêng trộn difference với video (#stage cô lập nên không trộn được)
        stage = (f'<div id="capstage" data-layout-allow-overflow>\n{captions}\n</div>\n'
                 f'<div id="stage" data-layout-allow-overflow>\n{chr(10).join(texts)}\n</div>')
    d = num(duration)
    base = (f'<video id="base" class="clip" data-start="0" data-duration="{d}" data-track-index="0" '
            f'src="assets/base.mp4" muted playsinline></video>')
    runtime, media_js = '', []
    if media is not None:
        runtime = '\n<script src="assets/hyperframe.runtime.js"></script>'
    elif needs_clip_layer(edit):  # #120: bản xuất vẽ chỗ nối HyperFrames trên lớp clip câm, tiếng vẫn từ base.mp4
        media = clip_layer(edit, scale, audio=False)[:2]
    if media is not None:
        base, media_js = chr(10).join(media[0]), media[1]
        css += JOIN_CSS
        used = used | join_blocks(edit)
    ovl, ovl_js = overlay_parts(edit)
    if ovl:
        base += chr(10) + chr(10).join(ovl)
        css += OVL_CSS
    doc = f"""<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width={width}, height={height}" />
<script src="assets/gsap.min.js"></script>{runtime}
<style>
{font_faces(fonts(edit))}
{css}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="{d}" data-width="{width}" data-height="{height}" data-fps="{FPS}">
{base}{"".join(chr(10) + b for b in broll)}
{stage}
{chr(10).join(fx)}
</div>
<script>
window.__timelines = window.__timelines || {{}};
const tl = gsap.timeline({{ paused: true }});
tl.to({{}}, {{ duration: {d} }}, 0);
{chr(10).join(media_js + ovl_js + cap_js + text_js + fx_keys_js(edit))}
window.__timelines["main"] = tl;
</script>
</body>
</html>
"""
    return doc, used


def clip_name(i: int, src: str) -> str:
    """Tên clip trong bản xem trước, đổi theo nguồn để trình duyệt không dùng lại bản cũ trong cache."""
    return f'clips/{i}-{hashlib.sha1(src.encode()).hexdigest()[:8]}.mp4'


JOIN_BLOCKS = {'light-leak': 'organic-light-leak-overlay', 'flash': 'editorial-flash-overlay'}  # khối đã cài (#120)
JOIN_WASH = {'fade-through': '#f8f5ec', 'flash': '#ffffff', 'fadeblack': '#000000'}  # màu lớp phủ giữa chỗ nối (fade-through: giấy ngà)
JOIN_CSS = '.jwash { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 1; opacity: 0; }\n'


def needs_clip_layer(edit) -> bool:
    """Bản xuất vẽ hình bằng từng clip (như xem trước) khi có kiểu nối chỉ HyperFrames vẽ được (#120)."""
    import post_edit
    return any(j.type in post_edit.HF_JOINS for j in edit.joins)


def join_tweens(kind: str, a: str, b: str, t: float, d: float, scale: float, wash: str) -> list[str]:
    """Lệnh GSAP của một chỗ nối: a = clip trước, b = clip sau (cùng lúc trên khung trong [t, t+d]), wash = lớp phủ.
    Dựng lại bằng CSS/GSAP theo khối HyperFrames cùng tên (catalog --tag=transition): khối shader gốc chỉ chụp DOM
    tĩnh thành texture một lần nên không lấy được khung video; filter / transform / clip-path thì HyperFrames chép sang
    khung render của <video>, xem trước và bản xuất giống nhau."""
    T, D, h = num(t), num(d), num(d / 2)
    no = 'immediateRender: false'
    blur = lambda px: f'"blur({num(px * scale)}px)"'  # noqa: E731
    if kind in ('fade', 'dissolve'):  # dissolve (#229, xfade chấm tan): xem trước hòa tan như fade
        return [f'tl.fromTo("{b}", {{opacity: 0}}, {{opacity: 1, duration: {D}}}, {T});']
    # #229 kiểu xfade của ffmpeg: bản xuất vẽ bằng ffmpeg, xem trước dựng lại cùng hình học, tiến độ tuyến tính như xfade
    lin = 'ease: "none"'
    if kind == 'fadeblack':  # xfade fadeblack: tối hẳn về đen rồi sáng lên clip sau
        return [f'tl.fromTo("{wash}", {{opacity: 0}}, {{opacity: 1, duration: {h}, {lin}, {no}}}, {T});',
                f'tl.to("{wash}", {{opacity: 0, duration: {h}, {lin}}}, {num(t + d / 2)});',
                f'tl.fromTo("{b}", {{opacity: 0}}, {{opacity: 1, duration: 0.01}}, {num(t + d / 2)});']
    if kind == 'slideleft':  # xfade slideleft: hai hình cùng trượt sang trái
        return [f'tl.fromTo("{a}", {{xPercent: 0}}, {{xPercent: -100, duration: {D}, {lin}, {no}}}, {T});',
                f'tl.fromTo("{b}", {{xPercent: 100}}, {{xPercent: 0, duration: {D}, {lin}}}, {T});']
    if kind == 'smoothleft':  # xfade smoothleft: mép mềm quét từ phải sang trái lộ hình sau
        return [f'tl.fromTo("{b}", {{clipPath: "inset(0% 0% 0% 100%)"}}, {{clipPath: "inset(0% 0% 0% 0%)", '
                f'duration: {D}, {lin}}}, {T});']
    if kind == 'circleopen':  # xfade circleopen: vòng tròn mở từ giữa khung
        return [f'tl.fromTo("{b}", {{clipPath: "circle(0% at 50% 50%)"}}, {{clipPath: "circle(71% at 50% 50%)", '
                f'duration: {D}, {lin}}}, {T});']
    if kind == 'blur':  # transitions-blur: hình trước nhoè dần, hình sau hiện ra từ nhoè
        return [f'tl.fromTo("{a}", {{filter: {blur(0)}}}, {{filter: {blur(32)}, duration: {D}, ease: "power1.in", {no}}}, {T});',
                f'tl.fromTo("{b}", {{opacity: 0, filter: {blur(32)}}}, {{opacity: 1, filter: {blur(0)}, duration: {D}, '
                f'ease: "power1.out"}}, {T});']
    if kind == 'fade-through':  # fade-through: lớp giấy ngà phủ kín ở giữa, clip sau hiện dưới lớp phủ
        return [f'tl.fromTo("{wash}", {{opacity: 0}}, {{opacity: 1, duration: {h}, ease: "power2.inOut", {no}}}, {T});',
                f'tl.to("{wash}", {{opacity: 0, duration: {h}, ease: "power2.inOut"}}, {num(t + d / 2)});',
                f'tl.fromTo("{b}", {{opacity: 0}}, {{opacity: 1, duration: {num(d * 0.1)}}}, {num(t + d * 0.4)});']
    if kind == 'flash':  # flash-through-white / editorial-flash-overlay: cháy sáng lên trắng rồi lộ clip sau
        up, m = num(d * 0.4), num(t + d * 0.4)
        return [f'tl.fromTo("{a}", {{filter: "brightness(1)"}}, {{filter: "brightness(2.2)", duration: {up}, '
                f'ease: "power2.in", {no}}}, {T});',
                f'tl.fromTo("{wash}", {{opacity: 0}}, {{opacity: 0.85, duration: {up}, ease: "power2.in", {no}}}, {T});',
                f'tl.to("{wash}", {{opacity: 0, duration: {num(d * 0.6)}, ease: "power2.out"}}, {m});',
                f'tl.fromTo("{b}", {{opacity: 0, filter: "brightness(2.2)"}}, {{opacity: 1, filter: "brightness(1)", '
                f'duration: {num(d * 0.6)}, ease: "power2.out"}}, {m});']
    if kind == 'light-leak':  # light-leak: hình trước ửng sáng ấm, mờ chéo sang hình sau dưới vệt sáng
        warm, flat = '"brightness(1.35) sepia(0.3)"', '"brightness(1) sepia(0)"'
        return [f'tl.fromTo("{a}", {{filter: {flat}}}, {{filter: {warm}, duration: {D}, ease: "sine.in", {no}}}, {T});',
                f'tl.fromTo("{b}", {{opacity: 0, filter: {warm}}}, {{opacity: 1, filter: {flat}, duration: {D}, '
                f'ease: "sine.inOut"}}, {T});']
    if kind == 'whip':  # whip-pan-cut: hai hình trên một dải lia ngang, nhoè đỉnh ở giữa
        return [f'tl.fromTo("{a}", {{xPercent: 0}}, {{xPercent: -100, duration: {D}, ease: "power3.inOut", {no}}}, {T});',
                f'tl.fromTo("{a}", {{filter: {blur(0)}}}, {{filter: {blur(28)}, duration: {h}, ease: "power3.in", {no}}}, {T});',
                f'tl.fromTo("{b}", {{xPercent: 100}}, {{xPercent: 0, duration: {D}, ease: "power3.inOut"}}, {T});',
                f'tl.fromTo("{b}", {{filter: {blur(28)}}}, {{filter: {blur(0)}, duration: {h}, ease: "power3.out"}}, '
                f'{num(t + d / 2)});']
    if kind == 'iris':  # iris-reveal: vòng tròn mở từ giữa, hình trước tối và nhạt màu
        return [f'tl.fromTo("{a}", {{filter: "brightness(1) saturate(1)"}}, {{filter: "brightness(0.7) saturate(0.6)", '
                f'duration: {D}, {no}}}, {T});',
                f'tl.fromTo("{b}", {{clipPath: "circle(0% at 50% 50%)"}}, {{clipPath: "circle(75% at 50% 50%)", '
                f'duration: {D}, ease: "power2.inOut"}}, {T});']
    if kind == 'push':  # directional-wipe / page-slide: hình sau đẩy hình trước ra trái, không nhoè
        return [f'tl.fromTo("{a}", {{xPercent: 0}}, {{xPercent: -100, duration: {D}, ease: "power2.inOut", {no}}}, {T});',
                f'tl.fromTo("{b}", {{xPercent: 100}}, {{xPercent: 0, duration: {D}, ease: "power2.inOut"}}, {T});']
    if kind == 'slide':  # page-slide dọc: hình sau trượt từ dưới lên phủ hình trước, hình trước tối nhẹ
        return [f'tl.fromTo("{a}", {{filter: "brightness(1)"}}, {{filter: "brightness(0.75)", duration: {D}, {no}}}, {T});',
                f'tl.fromTo("{b}", {{yPercent: 100}}, {{yPercent: 0, duration: {D}, ease: "power3.out"}}, {T});']
    if kind == 'wipe':  # directional-wipe: mép quét trái → phải lộ hình sau
        return [f'tl.fromTo("{b}", {{clipPath: "inset(0% 100% 0% 0%)"}}, {{clipPath: "inset(0% 0% 0% 0%)", '
                f'duration: {D}, ease: "power2.inOut"}}, {T});']
    if kind == 'mask':  # mặt nạ chéo (colorama-wipe): mép nghiêng quét qua khung
        return [f'tl.fromTo("{b}", {{clipPath: "polygon(0% 0%, 0% 0%, -40% 100%, 0% 100%)"}}, '
                f'{{clipPath: "polygon(0% 0%, 140% 0%, 100% 100%, 0% 100%)", duration: {D}, ease: "power2.inOut"}}, {T});']
    if kind == 'morph':  # morph-swap: hình trước nhoè tan, hình sau hiện từ nhoè, co giãn rất nhẹ một lần
        return [f'tl.fromTo("{a}", {{scale: 1, filter: {blur(0)}}}, {{scale: 1.04, filter: {blur(18)}, duration: {D}, '
                f'ease: "sine.in", {no}}}, {T});',
                f'tl.fromTo("{b}", {{opacity: 0, scale: 0.97, filter: {blur(18)}}}, {{opacity: 1, scale: 1, '
                f'filter: {blur(0)}, duration: {D}, ease: "sine.out"}}, {T});']
    if kind == 'glitch':  # chromatic-aberration-wipe nhẹ: vài khung lệch ngang + đổi màu, đổi hình ở giữa
        px = lambda v: num(v * scale)  # noqa: E731
        steps = [(a, 14, 'hue-rotate(20deg) contrast(1.2)'), (a, -10, 'hue-rotate(-25deg) saturate(1.4)'),
                 (b, 12, 'hue-rotate(25deg) contrast(1.2)'), (b, -8, 'hue-rotate(-15deg)'), (b, 0, 'none')]
        out = [f'tl.fromTo("{b}", {{opacity: 0}}, {{opacity: 1, duration: 0.01}}, {num(t + d * 0.45)});']
        for k, (el, x, f) in enumerate(steps):
            out.append(f'tl.set("{el}", {{x: {px(x)}, filter: "{f}"}}, {num(t + d * k / 5)});')
        out.append(f'tl.set("{a}", {{x: 0, filter: "none"}}, {num(t + d * 0.45)});')
        return out
    if kind == 'spin':  # xoay nhẹ một lần (tối đa 1 lần mỗi video): phóng vừa đủ che góc khi nghiêng
        return [f'tl.fromTo("{a}", {{rotation: 0, scale: 1, filter: {blur(0)}}}, {{rotation: 7, scale: 1.18, '
                f'filter: {blur(16)}, duration: {D}, ease: "power2.in", {no}}}, {T});',
                f'tl.fromTo("{b}", {{opacity: 0, rotation: -7, scale: 1.18, filter: {blur(16)}}}, {{opacity: 1, rotation: 0, '
                f'scale: 1, filter: {blur(0)}, duration: {D}, ease: "power2.out"}}, {T});']
    if kind == 'zoom':  # cinematic-zoom: phóng vào nhoè rồi hiện hình sau (tối đa 1 lần mỗi video)
        return [f'tl.fromTo("{a}", {{scale: 1, filter: {blur(0)}}}, {{scale: 1.35, filter: {blur(24)}, duration: {D}, '
                f'ease: "power2.in", {no}}}, {T});',
                f'tl.fromTo("{b}", {{opacity: 0, scale: 1.2, filter: {blur(24)}}}, {{opacity: 1, scale: 1, '
                f'filter: {blur(0)}, duration: {num(d * 0.6)}, ease: "power2.out"}}, {num(t + d * 0.4)});']
    return []


def join_blocks(edit) -> set[str]:
    return {JOIN_BLOCKS[j.type] for j in edit.joins if j.type in JOIN_BLOCKS} & installed_blocks()


def clip_layer(edit, scale: float, audio: bool) -> tuple[list[str], list[str], float]:
    """Lớp clip: mỗi clip một <video> (data-media-start = điểm vào), chỗ nối chồng hình theo post_edit.overlap và vẽ
    bằng join_tweens. audio=True (xem trước #107): clip có tiếng + nhạc nền <audio>; False (bản xuất #120): clip câm,
    tiếng lấy từ base.mp4 đã trộn. Trả (markup, lệnh GSAP, độ dài)."""
    import audio_bed
    import post_edit
    markup, js, end = [], [], 0.0
    have = installed_blocks()
    starts = post_edit.starts(edit)
    width, height = round(W * scale), round(H * scale)
    for i, (c, t0) in enumerate(zip(edit.clips, starts)):
        dur = max(c.out - c.in_, 0.05)
        j = edit.joins[i - 1] if i > 0 else None
        fades = f' data-fade-in="{num(post_edit.overlap(j))}"' if j is not None and j.type == 'fade' else ''
        sound = ' data-has-audio="true"' if audio else ' muted'
        markup.append(f'<video id="clip-{i}" class="clip base" data-start="{num(t0)}" data-duration="{num(dur)}" '
                      f'data-media-start="{num(c.in_)}" data-track-index="0"{sound}{fades} '
                      f'src="{clip_name(i, c.src)}" playsinline></video>')
        end = max(end, t0 + dur)
    for i, j in enumerate(edit.joins[:len(edit.clips) - 1]):
        t, d = starts[i + 1], post_edit.overlap(j)
        if not d:
            continue
        wash = ''
        if j.type in JOIN_WASH:
            wash = f'#jw-{i}'
            markup.append(f'<div id="jw-{i}" class="jwash" style="background: {JOIN_WASH[j.type]}"></div>')
        js += join_tweens(j.type, f'#clip-{i}', f'#clip-{i + 1}', t, d, scale, wash)
        block = JOIN_BLOCKS.get(j.type)
        if block in have:  # vệt sáng / chớp sáng thật của khối overlay, bao quanh chỗ nối
            span = 2 * d if j.type == 'light-leak' else 0.8
            b0 = max(t - d / 2, 0.0) if j.type == 'light-leak' else max(t + d * 0.45 - 0.58 * span, 0.0)
            markup.append(f'<div id="jfx-{i}" data-composition-id="{block}" data-composition-src="compositions/{block}.html" '
                          f'data-start="{num(b0)}" data-duration="{num(span)}" data-track-index="3" '
                          f'data-track-kind="graphics" data-width="{width}" data-height="{height}" style="z-index: 1"></div>')
    music = edit.audio.music
    if audio and music and music in audio_bed.catalog():
        vol = 10 ** ((edit.audio.volume_db - audio_bed.MUSIC_UNDER_VOICE_DB) / 20)
        markup.append(f'<audio id="music" data-start="0" data-duration="{num(end)}" data-track-index="5" '
                      f'data-volume="{vol:.3f}" src="music/{esc(music)}"></audio>')
    return markup, js, end


OVL_CSS = ('.ovl { position: absolute; z-index: 1; height: auto; transform: translate(-50%, -50%); border-radius: 12px; '
           'object-fit: cover; }\n')


def hidden_tracks(edit) -> set[str]:
    """Id các track hình (video chồng / chữ) đang ẩn (#143)."""
    return {t.id for t in edit.tracks if t.muted and t.kind in ('overlay', 'text')}


def visible_overlays(edit) -> list[tuple[int, object]]:
    """(index, lớp chồng) trên track video chồng có thật và không ẩn."""
    ids = {t.id for t in edit.tracks if t.kind == 'overlay'} - hidden_tracks(edit)
    return [(i, o) for i, o in enumerate(edit.overlays) if o.track in ids and o.t1 > o.t0]


def overlay_name(i: int, src: str) -> str:
    """Tên file lớp chồng trong dự án / bản xem trước, đổi theo nguồn (không dùng nhầm cache)."""
    return f'overlays/{i}-{hashlib.sha1(src.encode()).hexdigest()[:8]}{Path(src).suffix.lower() or ".png"}'


def overlay_parts(edit) -> tuple[list[str], list[str]]:
    """Ảnh / video chồng (#143): mỗi lớp một phần tử .clip đặt theo tâm (x, y) và bề rộng w (tỉ lệ khung), độ mờ,
    mờ vào / ra bằng GSAP. Track xếp trên thì nằm trên (thứ tự track trong edit.tracks, sau lớp clip)."""
    order = {t.id: k for k, t in enumerate(edit.tracks)}
    markup, js = [], []
    for i, o in sorted(visible_overlays(edit), key=lambda p: (order.get(p[1].track, 0), p[0])):
        d = max(o.t1 - o.t0, 0.05)
        style = f'left: {num(o.x * 100)}%; top: {num(o.y * 100)}%; width: {num(o.w * 100)}%; opacity: {num(o.opacity)}'
        if getattr(o, 'rot', 0):  # #154: lớp chồng xoay
            style += f'; transform: translate(-50%, -50%) rotate({num(o.rot)}deg)'
        common = (f'id="ov-{i}" class="clip ovl" data-start="{num(o.t0)}" data-duration="{num(d)}" '
                  f'data-track-index="{2 + order.get(o.track, 0)}"')
        if o.kind == 'video':
            markup.append(f'<video {common} data-media-start="{num(o.in_)}" muted playsinline '
                          f'src="{overlay_name(i, o.src)}" style="{style}"></video>')
        else:
            markup.append(f'<img {common} src="{overlay_name(i, o.src)}" style="{style}" alt="" />')
        if o.fade_in:
            js.append(f'tl.fromTo("#ov-{i}", {{opacity: 0}}, {{opacity: {num(o.opacity)}, duration: {num(o.fade_in)}}}, '
                      f'{num(o.t0)});')
        if o.fade_out:
            js.append(f'tl.to("#ov-{i}", {{opacity: 0, duration: {num(o.fade_out)}}}, {num(max(o.t0, o.t1 - o.fade_out))});')
    return markup, js


def preview_media(edit, mix: str = '') -> tuple[list[str], list[str], float]:
    """Lớp nền xem trước (#107) không cần ffmpeg. mix = đường dẫn bản trộn tiếng của bản xuất (#118): clip câm + một
    <audio> bản trộn; '' = clip có tiếng + nhạc nền (đang trộn lần đầu, hoặc trộn lỗi). Trả (markup, lệnh GSAP, độ dài)."""
    if not mix:
        return clip_layer(edit, DRAFT_SCALE, audio=True)
    markup, js, end = clip_layer(edit, DRAFT_SCALE, audio=False)
    markup.append(f'<audio id="mix" data-start="0" data-duration="{num(end)}" data-track-index="5" data-volume="1" '
                  f'src="{esc(mix)}"></audio>')
    return markup, js, end


def preview_html(edit, mix: str = '') -> str:
    """index.html bản xem trước: cùng composition() với bản xuất, cỡ nháp 540×960, nền là clip gốc."""
    markup, js, end = preview_media(edit, mix)
    return composition(edit, end, DRAFT_SCALE, lambda _: None, (markup, js))[0]


def preview_asset(name: str) -> Path | str | None:
    """Tài nguyên tĩnh của bản xem trước theo đường dẫn tương đối (gsap, runtime, font, khối); None = không có."""
    if name == 'assets/gsap.min.js':
        return GSAP
    if name == 'assets/hyperframe.runtime.js':
        return RUNTIME
    m = re.fullmatch(r'assets/fonts/((?:BeVietnamPro|Pangolin|Anton|PaytoneOne|PlayfairDisplay)-[A-Za-z]+\.ttf)', name)
    if m and (FONTS / m[1]).is_file():
        return FONTS / m[1]
    m = re.fullmatch(r'compositions/([\w-]+)\.html', name)
    if m and m[1] in installed_blocks():
        return CDN_GSAP.sub('<script src="assets/gsap.min.js"></script>', (HF / 'compositions' / m[0].split('/')[1]).read_text())
    return None


def link(src: Path, target: Path):
    if target.exists() or target.is_symlink():
        target.unlink()
    try:
        os.link(src, target)
    except OSError:
        shutil.copy(src, target)


def build(edit, base: Path, duration: float, out: Path, scale: float = 1.0,
          warn: Callable[[str], None] = print, clips: list[Path] | None = None, broll: list[Path] | None = None) -> Path:
    """Ghi dự án HyperFrames vào out/: index.html, assets (video nền, font, gsap), khối đã dùng. clips = file gốc của
    từng clip, chép vào clips/ khi bản xuất vẽ hình bằng lớp clip (#120: kiểu nối HyperFrames)."""
    (out / 'assets' / 'fonts').mkdir(parents=True, exist_ok=True)
    (out / 'compositions').mkdir(exist_ok=True)
    doc, used = composition(edit, duration, scale, warn)
    (out / 'index.html').write_text(doc)
    shutil.copy(HF / 'hyperframes.json', out / 'hyperframes.json')
    shutil.copy(GSAP, out / 'assets' / 'gsap.min.js')
    for _, _, name in fonts(edit):
        shutil.copy(FONTS / f'{name}.ttf', out / 'assets' / 'fonts')
    link(base, out / 'assets' / 'base.mp4')
    if needs_clip_layer(edit):
        (out / 'clips').mkdir(exist_ok=True)
        for i, (c, src) in enumerate(zip(edit.clips, clips or [Path(c.src) for c in edit.clips])):
            link(Path(src), out / clip_name(i, c.src))
    if visible_overlays(edit):
        (out / 'overlays').mkdir(exist_ok=True)
        for i, o in visible_overlays(edit):
            link(Path(o.src).expanduser(), out / overlay_name(i, o.src))
    if getattr(edit, 'broll', None):  # #92: file B-roll (đã giải đường dẫn) vào broll/
        (out / 'broll').mkdir(exist_ok=True)
        for i, (b, src) in enumerate(zip(edit.broll, broll or [Path(b.src) for b in edit.broll])):
            link(Path(src), out / broll_name(i, b.src))
    for name in used:
        src = (HF / 'compositions' / f'{name}.html').read_text()
        (out / 'compositions' / f'{name}.html').write_text(CDN_GSAP.sub('<script src="assets/gsap.min.js"></script>', src))
    return out


def cli(*args: str) -> list[str]:
    if not BIN.exists():
        raise RuntimeError('Chưa cài HyperFrames ghim riêng: cd flowfit/hf && npm ci')
    return [str(BIN), *args]


NVIDIA = {'__NV_PRIME_RENDER_OFFLOAD': '1', '__GLX_VENDOR_LIBRARY_NAME': 'nvidia', '__VK_LAYER_NV_optimus': 'NVIDIA_only'}


def env() -> dict:
    """Laptop 2 GPU: POST_HF_NVIDIA=1 (mặc định khi có nvidia-smi) để Chrome vẽ bằng card NVIDIA (PRIME offload)."""
    extra = NVIDIA if os.environ.get('POST_HF_NVIDIA', '1' if shutil.which('nvidia-smi') else '0') == '1' else {}
    return {**os.environ, **ENV, **extra}


def lint(project: Path) -> dict:
    """`hyperframes lint --json` của dự án: {ok, errorCount, findings…}."""
    r = subprocess.run(cli('lint', '--json', str(project)), capture_output=True, text=True, env=env(), cwd=project)
    return json.loads(r.stdout[r.stdout.find('{'):])


def other_hf_renders(own: set[int] = frozenset()) -> list[int]:
    """PID các tiến trình `hyperframes … render` đang chạy trên máy (của dự án video khác hoặc job khác)."""
    found = []
    for proc in Path('/proc').iterdir():
        if not proc.name.isdigit() or int(proc.name) in own or int(proc.name) == os.getpid():
            continue
        try:
            argv = (proc / 'cmdline').read_bytes().split(b'\0')
        except OSError:
            continue
        names = [Path(a.decode(errors='replace')).name for a in argv if a]
        if any(n.startswith('hyperframes') for n in names) and 'render' in names:
            found.append(int(proc.name))
    return found


def wait_machine(say: Callable[[list[int]], None], poll: float = 2.0, timeout: float = 3600.0):
    """Chờ tới khi không còn tiến trình render HyperFrames nào khác trên máy (khoá toàn máy theo tên tiến trình)."""
    end = time.time() + timeout
    while (pids := other_hf_renders()):
        if time.time() > end:
            raise RuntimeError(f'Chờ render HyperFrames khác quá lâu (PID {pids})')
        say(pids)
        time.sleep(poll)


def latest_frame(out_dir: Path) -> Path | None:
    # 1 worker: work-*/captured-frames/frame_*.jpg; nhiều worker (#98) ghi thư mục con theo worker → tìm đệ quy, lấy mới nhất
    frames = list(out_dir.glob('work-*/**/frame_*.jpg')) + list(out_dir.glob('work-*/**/frame_*.png'))
    return max(frames, key=lambda p: p.stat().st_mtime) if frames else None


def render_flags(gpu: bool | None = None) -> list[str]:
    """GPU (người dùng 28/10: máy có RTX 3050): Chrome vẽ bằng GPU + mã hoá NVENC, 2 worker. POST_HF_GPU=0 tắt."""
    gpu = os.environ.get('POST_HF_GPU', '1') != '0' if gpu is None else gpu
    if not gpu:
        return ['--workers', '1', '--no-browser-gpu']
    return ['--workers', os.environ.get('POST_HF_WORKERS', '4'), '--browser-gpu', '--gpu']


def render(project: Path, dst: Path, draft: bool, progress: Callable[[float, str, Path | None], None],
           gpu: bool | None = None) -> Path:
    """Chạy `hyperframes render` (Chrome headless; GPU nếu được, lỗi thì chạy lại bằng CPU 1 worker). Đọc dòng `@hf-progress` của CLI để báo tiến độ 0..1
    và khung hình vừa chụp (khung ghi ra đĩa: tắt streaming encode để UI có ảnh xem trước)."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    args = cli('render', str(project), '--output', str(dst), '--quality', 'draft' if draft else 'looks',
               '--fps', str(FPS), *render_flags(gpu))
    proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, cwd=project,
                            env={**env(), 'PRODUCER_ENABLE_STREAMING_ENCODE': 'false'})
    tail: list[str] = []
    last = 0.0
    for line in proc.stdout:
        line = line.strip()
        if not line.startswith('@hf-progress'):
            if line:
                tail = (tail + [line])[-30:]
            continue
        try:
            info = json.loads(line[len('@hf-progress'):])
        except ValueError:
            continue
        frame = None
        if info.get('code') == 'capture' and time.time() - last >= 1.0:
            frame, last = latest_frame(dst.parent), time.time()
        stage = f"Render khung {info['done']}/{info['total']}" if info.get('code') == 'capture' else info.get('code', '')
        progress(min(float(info.get('pct', 0)), 100.0) / 100, stage, frame)
    if proc.wait() != 0 or not dst.is_file():
        if '--gpu' in args:  # GPU / NVENC lỗi: chạy lại đường CPU cũ
            progress(0.0, 'GPU lỗi, render lại bằng CPU', None)
            return render(project, dst, draft, progress, gpu=False)
        raise RuntimeError('hyperframes render lỗi: ' + ' | '.join(tail[-6:])[-400:])
    return dst


def mux(video: Path, audio: Path, dst: Path):
    """Hình từ HyperFrames + tiếng đã trộn/master (AAC) → MP4 H.264 + AAC."""
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(video), '-i', str(audio), '-map', '0:v:0', '-map', '1:a:0',
                    '-c:v', 'copy', '-c:a', 'copy', '-movflags', '+faststart', '-shortest', str(dst)],
                   check=True)
