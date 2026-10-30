"""Video mẫu tự dựng cho test / e2e tab Video mẫu (#159): biết trước đáp án.

6 shot (cắt đúng phách) · 2 kiểu chữ (hook vàng viền đen ở trên, nhãn trắng nền tối ở dưới) · 1 flash trắng
giữa shot 4 · nhạc 120 BPM dựng từ tiếng gõ CC0 (flowfit/assets/audio/cc0) + nền nhạc CC0 nhỏ.

    python tools/make_ref_sample.py out.mp4 [--30]     (--30: bản 30 s đo tốc độ học, #173)
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CC0 = ROOT / 'assets' / 'audio' / 'cc0'
FONT = ROOT.parent / 'desktop' / 'assets' / 'BeVietnamPro-Bold.ttf'
W, H, FPS = 360, 640, 30
SHOTS = [1.5, 2.0, 1.0, 2.5, 1.5, 2.0]  # mốc cắt 1,5 · 3,5 · 4,5 · 7 · 8,5 (đều trên phách 0,5 s)
SOURCES = ['testsrc2', 'mandelbrot', 'smptebars', 'rgbtestsrc', 'gradients', 'testsrc']
FLASH = (5.6, 5.73)
BPM = 120
TEXTS = [  # (chữ, t0, t1, kiểu)
    ('COI NÈ MỌI NGƯỜI', 0.0, 2.5, 'hook'),
    ('Chất vải mát lạnh', 4.5, 8.5, 'label'),
    ('Theo dõi nha', 9.0, 10.5, 'label'),
]
# #173 bản 30 s (đo tốc độ học): vẫn 6 shot cắt đúng phách, 1 flash; 2 dòng chữ tiếng Việt có dấu (trên / dưới)
LONG = {'SHOTS': [4.5, 6.0, 3.0, 7.5, 4.5, 4.5], 'FLASH': (16.1, 16.23),
        'TEXTS': [('COI NÈ MỌI NGƯỜI', 0.0, 4.0, 'hook'), ('Chất vải mát lạnh', 13.5, 21.0, 'label'),
                  ('Theo dõi nha', 26.0, 30.0, 'label')]}
HOOK_COLOR, LABEL_COLOR, LABEL_BOX = '#FFD400', '#FFFFFF', '#000000'


def total(long=False):
    return sum(LONG['SHOTS'] if long else SHOTS)


def build(out: Path, long=False):
    out = Path(out)
    shots, flash, texts = (LONG['SHOTS'], LONG['FLASH'], LONG['TEXTS']) if long else (SHOTS, FLASH, TEXTS)
    args = ['ffmpeg', '-v', 'error', '-y']
    for src, d in zip(SOURCES, shots):
        extra = {'mandelbrot': ':maxiter=60', 'gradients': f':d={d}:speed=0.05:c0=0xffd400:c1=0xff00aa:nb_colors=2'}.get(src, f':d={d}')
        args += ['-f', 'lavfi', '-i', f'{src}=s={W}x{H}:r={FPS}{extra}']
    dur = sum(shots)
    args += ['-i', str(CC0 / 'sfx' / 'impact-soft-3.wav'), '-i', str(CC0 / 'music' / 'music-calm-loop.mp3')]
    n = len(shots)
    parts = []
    for i, d in enumerate(shots):
        parts.append(f'[{i}:v]trim=0:{d},setpts=PTS-STARTPTS,format=yuv420p,setsar=1[v{i}]')
    parts.append(''.join(f'[v{i}]' for i in range(n)) + f'concat=n={n}:v=1:a=0[cat]')
    chain = '[cat]'
    font = str(FONT).replace(':', r'\:')
    for k, (text, t0, t1, kind) in enumerate(texts):
        if kind == 'hook':
            style = f"fontsize=30:fontcolor={HOOK_COLOR}:borderw=5:bordercolor=black:x=(w-tw)/2:y=h*0.12"
        else:
            style = f"fontsize=22:fontcolor={LABEL_COLOR}:box=1:boxcolor={LABEL_BOX}@0.6:boxborderw=10:x=(w-tw)/2:y=h*0.80"
        parts.append(f"{chain}drawtext=fontfile='{font}':text='{text}':{style}:enable='between(t,{t0},{t1})'[t{k}]")
        chain = f'[t{k}]'
    parts.append(f"{chain}drawbox=x=0:y=0:w=iw:h=ih:color=white@1:t=fill:enable='between(t,{flash[0]},{flash[1]})'[vout]")
    beat = 60 / BPM
    parts.append(f'[{n}:a]aformat=sample_rates=48000:channel_layouts=mono,apad=whole_dur={beat},atrim=0:{beat},'
                 f'aloop=loop=-1:size={int(48000 * beat)},atrim=0:{dur},volume=2.5[beat]')
    parts.append(f'[{n + 1}:a]aformat=sample_rates=48000:channel_layouts=mono,atrim=0:{dur},volume=0.15[bed]')
    parts.append('[beat][bed]amix=inputs=2:normalize=0[aout]')
    args += ['-filter_complex', ';'.join(parts), '-map', '[vout]', '-map', '[aout]', '-t', str(dur),
             '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2', '-pix_fmt', 'yuv420p',
             '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', str(out)]
    subprocess.run(args, check=True)
    return out


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if a != '--30']
    build(Path(args[0] if args else 'ref-sample.mp4'), long='--30' in sys.argv)
