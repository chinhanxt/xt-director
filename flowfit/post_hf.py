"""Render bản dựng bằng HyperFrames (#80): edit.json → composition 1080×1920 có phụ đề, chữ, hiệu ứng → MP4.

Lớp nền là video đã cắt / nối / trộn âm bằng đường ffmpeg cũ (post_render.render); HyperFrames chỉ vẽ phụ đề,
chữ chèn và khối hiệu ứng lên trên rồi ffmpeg ghép lại tiếng (H.264 + AAC, −14 LUFS từ audio_bed).
HyperFrames ghim riêng trong flowfit/hf (package.json), khối đã cài nằm ở flowfit/hf/compositions, font tiếng Việt
ở flowfit/assets/fonts; render không cần mạng.
"""
import hashlib
import html
import json
import os
import re
import shutil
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


def text_role(t) -> str:
    role = str(t.style.get('role') or '').lower()
    if role in ('hook', 'cta', 'label'):
        return role
    return {'top': 'hook', 'bottom': 'cta'}.get(t.pos, 'label')


def text_parts(edit) -> tuple[list[str], list[str]]:
    """Chữ chèn: hook vùng y 220–560, nhãn giữa khung (chừa cột nút phải), CTA ngay trên dải phụ đề."""
    markup, js = [], []
    for i, t in enumerate(edit.texts):
        tid = f'txt-{i}'
        role = text_role(t)
        pos = t.pos if t.pos in ('top', 'center', 'middle', 'bottom') else {'hook': 'top', 'cta': 'bottom'}.get(role, 'center')
        css = []
        if t.style.get('color'):
            css.append(f'color: {esc(str(t.style["color"]))}')
        if isinstance(t.style.get('size'), (int, float)):
            css.append(f'font-size: {max(40, min(160, int(t.style["size"])))}px')
        inner_style = f' style="{"; ".join(css)}"' if css else ''
        markup.append(f'<div id="{tid}" class="clip txt pos-{"center" if pos == "middle" else pos}" '
                      f'data-start="{num(t.t0)}" data-duration="{num(max(t.t1 - t.t0, 0.05))}" data-track-index="3">'
                      f'<div id="{tid}-in" class="txt-in {role}"{inner_style}>{esc(t.text)}</div></div>')
        sel = f'#{tid}-in'
        if role == 'cta':
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, scale: 0.9}}, {{opacity: 1, scale: 1, duration: 0.2, '
                      f'ease: "back.out(1.4)"}}, {num(t.t0)});')
        elif role == 'hook' and t.t0 < 0.05:  # hook mở video: có sẵn từ khung đầu (ảnh bìa, 1,5 s đầu)
            js.append(f'tl.set("{sel}", {{opacity: 1}}, 0);')
        else:
            js.append(f'tl.fromTo("{sel}", {{opacity: 0, y: 40}}, {{opacity: 1, y: 0, duration: 0.2, '
                      f'ease: "power3.out"}}, {num(t.t0)});')
        js.append(f'tl.to("{sel}", {{opacity: 0, duration: 0.12, ease: "power2.in"}}, {num(max(t.t0, t.t1 - 0.12))});')
    return markup, js


def fx_parts(edit, width: int, height: int, warn: Callable[[str], None]) -> tuple[list[str], set[str]]:
    have = installed_blocks()
    markup, used = [], set()
    for i, f in enumerate(edit.fx):
        if f.block not in have:
            warn(f'Hiệu ứng {f.block} chưa cài trong flowfit/hf, bỏ qua')
            continue
        used.add(f.block)
        markup.append(f'<div id="fx-{i}" data-composition-id="{esc(f.block)}" '
                      f'data-composition-src="compositions/{esc(f.block)}.html" data-start="{num(f.t0)}" '
                      f'data-duration="{num(max(f.t1 - f.t0, 0.1))}" data-track-index="4" data-track-kind="graphics" '
                      f'data-width="{width}" data-height="{height}" style="z-index: 4"></div>')
    return markup, used


def font_faces(style: str = '') -> str:
    faces = [('Be Vietnam Pro', w, f'BeVietnamPro-{name}') for w, name in WEIGHTS.items()] + EXTRA_FONTS.get(style, [])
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
    texts, text_js = text_parts(edit)
    fx, used = fx_parts(edit, width, height, warn)
    accent = edit.caption_style.get('accent') or ACCENT
    css = CSS % {'w': width, 'h': height, 's': num(scale), 'accent': esc(str(accent))}
    if style in STYLE_CSS:
        bar = edit.caption_style.get('accent') or K14_BAR
        css += STYLE_CSS[style] % {'s': num(scale), 'accent': esc(str(accent)), 'bar': esc(str(bar))} + '\n'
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
        base, media_js = chr(10).join(media[0]), media[1]
        runtime = '\n<script src="assets/hyperframe.runtime.js"></script>'
    doc = f"""<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width={width}, height={height}" />
<script src="assets/gsap.min.js"></script>{runtime}
<style>
{font_faces(style)}
{css}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="{d}" data-width="{width}" data-height="{height}" data-fps="{FPS}">
{base}
{stage}
{chr(10).join(fx)}
</div>
<script>
window.__timelines = window.__timelines || {{}};
const tl = gsap.timeline({{ paused: true }});
tl.to({{}}, {{ duration: {d} }}, 0);
{chr(10).join(media_js + cap_js + text_js)}
window.__timelines["main"] = tl;
</script>
</body>
</html>
"""
    return doc, used


def clip_name(i: int, src: str) -> str:
    """Tên clip trong bản xem trước, đổi theo nguồn để trình duyệt không dùng lại bản cũ trong cache."""
    return f'clips/{i}-{hashlib.sha1(src.encode()).hexdigest()[:8]}.mp4'


def preview_media(edit) -> tuple[list[str], list[str], float]:
    """Lớp nền xem trước (#107) không cần ffmpeg: mỗi clip một <video> có tiếng (data-media-start = điểm vào),
    mối hòa thành mờ dần 0,25 s, nhạc nền một <audio>. Trả (markup, lệnh GSAP, độ dài)."""
    import audio_bed
    import post_edit
    from post_render import XFADE
    markup, js, end = [], [], 0.0
    for i, (c, t0) in enumerate(zip(edit.clips, post_edit.starts(edit))):
        dur = max(c.out - c.in_, 0.05)
        fade = i > 0 and edit.joins[i - 1].type == 'fade'
        fades = f' data-fade-in="{num(XFADE)}"' if fade else ''
        markup.append(f'<video id="clip-{i}" class="clip base" data-start="{num(t0)}" data-duration="{num(dur)}" '
                      f'data-media-start="{num(c.in_)}" data-track-index="0" data-has-audio="true"{fades} '
                      f'src="{clip_name(i, c.src)}" playsinline></video>')
        if fade:
            js.append(f'tl.fromTo("#clip-{i}", {{opacity: 0}}, {{opacity: 1, duration: {num(XFADE)}}}, {num(t0)});')
        end = max(end, t0 + dur)
    music = edit.audio.music
    if music and music in audio_bed.catalog():
        vol = 10 ** ((edit.audio.volume_db - audio_bed.MUSIC_UNDER_VOICE_DB) / 20)
        markup.append(f'<audio id="music" data-start="0" data-duration="{num(end)}" data-track-index="5" '
                      f'data-volume="{vol:.3f}" src="music/{esc(music)}"></audio>')
    return markup, js, end


def preview_html(edit) -> str:
    """index.html bản xem trước: cùng composition() với bản xuất, cỡ nháp 540×960, nền là clip gốc."""
    markup, js, end = preview_media(edit)
    return composition(edit, end, DRAFT_SCALE, lambda _: None, (markup, js))[0]


def preview_asset(name: str) -> Path | str | None:
    """Tài nguyên tĩnh của bản xem trước theo đường dẫn tương đối (gsap, runtime, font, khối); None = không có."""
    if name == 'assets/gsap.min.js':
        return GSAP
    if name == 'assets/hyperframe.runtime.js':
        return RUNTIME
    m = re.fullmatch(r'assets/fonts/((?:BeVietnamPro|Pangolin)-[A-Za-z]+\.ttf)', name)
    if m and (FONTS / m[1]).is_file():
        return FONTS / m[1]
    m = re.fullmatch(r'compositions/([\w-]+)\.html', name)
    if m and m[1] in installed_blocks():
        return CDN_GSAP.sub('<script src="assets/gsap.min.js"></script>', (HF / 'compositions' / m[0].split('/')[1]).read_text())
    return None


def build(edit, base: Path, duration: float, out: Path, scale: float = 1.0,
          warn: Callable[[str], None] = print) -> Path:
    """Ghi dự án HyperFrames vào out/: index.html, assets (video nền, font, gsap), khối đã dùng."""
    (out / 'assets' / 'fonts').mkdir(parents=True, exist_ok=True)
    (out / 'compositions').mkdir(exist_ok=True)
    doc, used = composition(edit, duration, scale, warn)
    (out / 'index.html').write_text(doc)
    shutil.copy(HF / 'hyperframes.json', out / 'hyperframes.json')
    shutil.copy(GSAP, out / 'assets' / 'gsap.min.js')
    style = str(edit.caption_style.get('style') or 'K01').upper()
    for name in [f'BeVietnamPro-{n}' for n in WEIGHTS.values()] + [f for _, _, f in EXTRA_FONTS.get(style, [])]:
        shutil.copy(FONTS / f'{name}.ttf', out / 'assets' / 'fonts')
    target = out / 'assets' / 'base.mp4'
    if target.exists() or target.is_symlink():
        target.unlink()
    try:
        os.link(base, target)
    except OSError:
        shutil.copy(base, target)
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
    """GPU (chinhan 28/10: máy có RTX 3050): Chrome vẽ bằng GPU + mã hoá NVENC, 2 worker. POST_HF_GPU=0 tắt."""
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
