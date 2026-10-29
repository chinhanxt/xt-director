"""Video mẫu tự dựng cho test / e2e tab Video mẫu (#159): biết trước đáp án.

6 shot (cắt đúng phách) · 2 kiểu chữ (hook vàng viền đen ở trên, nhãn trắng nền tối ở dưới) · 1 flash trắng
giữa shot 4 · nhạc 120 BPM dựng từ tiếng gõ CC0 (flowfit/assets/audio/cc0) + nền nhạc CC0 nhỏ.

    python tools/make_ref_sample.py out.mp4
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


def total():
    return sum(SHOTS)


def build(out: Path):
    out = Path(out)
    args = ['ffmpeg', '-v', 'error', '-y']
    for src, d in zip(SOURCES, SHOTS):
        extra = {'mandelbrot': ':maxiter=60', 'gradients': f':d={d}:speed=0.05:c0=0xffd400:c1=0xff00aa:nb_colors=2'}.get(src, f':d={d}')
        args += ['-f', 'lavfi', '-i', f'{src}=s={W}x{H}:r={FPS}{extra}']
    dur = total()
    args += ['-i', str(CC0 / 'sfx' / 'impact-soft-3.wav'), '-i', str(CC0 / 'music' / 'music-calm-loop.mp3')]
    n = len(SHOTS)
    parts = []
    for i, d in enumerate(SHOTS):
        parts.append(f'[{i}:v]trim=0:{d},setpts=PTS-STARTPTS,format=yuv420p,setsar=1[v{i}]')
    parts.append(''.join(f'[v{i}]' for i in range(n)) + f'concat=n={n}:v=1:a=0[cat]')
    chain = '[cat]'
    font = str(FONT).replace(':', r'\:')
    for k, (text, t0, t1, kind) in enumerate(TEXTS):
        if kind == 'hook':
            style = f"fontsize=30:fontcolor=#FFD400:borderw=5:bordercolor=black:x=(w-tw)/2:y=h*0.12"
        else:
            style = f"fontsize=22:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=10:x=(w-tw)/2:y=h*0.80"
        parts.append(f"{chain}drawtext=fontfile='{font}':text='{text}':{style}:enable='between(t,{t0},{t1})'[t{k}]")
        chain = f'[t{k}]'
    parts.append(f"{chain}drawbox=x=0:y=0:w=iw:h=ih:color=white@1:t=fill:enable='between(t,{FLASH[0]},{FLASH[1]})'[vout]")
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
    build(Path(sys.argv[1] if len(sys.argv) > 1 else 'ref-sample.mp4'))
