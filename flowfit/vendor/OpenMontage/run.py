"""Cửa gọi công cụ OpenMontage (AGPLv3, xem LICENSE / NOTICE.md) như một tiến trình riêng cho EM BÔNG (#159).

App chỉ gọi file này bằng subprocess và đọc JSON trên stdout; không import mã OpenMontage vào tiến trình FlowFit.

    python run.py analyze <video> <out_dir>          → VideoAnalysisBrief (tools/analysis/video_analyzer.py)
    python run.py bridge  <playbook.json>            → {css_vars, design_md} (lib/hyperframes_style_bridge.py)
    python run.py beats   <cuts.json> <bpm> <end>    → {aligned, errors} cắt có rơi đúng phách (lib/verify_scene_pacing.py)
"""
import contextlib
import io
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
os.chdir(HERE)


def analyze(video, out_dir):
    from tools.analysis.video_analyzer import VideoAnalyzer
    with contextlib.redirect_stdout(io.StringIO()):
        result = VideoAnalyzer().execute({'source': str(Path(video).resolve()), 'analysis_depth': 'standard',
                                          'max_keyframes': 12, 'output_dir': str(Path(out_dir).resolve())})
    if not result.success:
        raise SystemExit(result.error or 'OpenMontage video_analyzer lỗi')
    return result.data


def bridge(playbook_path):
    from lib.hyperframes_style_bridge import style_bridge
    css, md = style_bridge(json.loads(Path(playbook_path).read_text()))
    return {'css_vars': css, 'design_md': md}


def beats(cuts_path, bpm, end, tolerance=0.08):
    """Mỗi chỗ cắt là một 'cue'; lưới phách là chuỗi bước pill + pause của verify_scene_pacing."""
    from lib.verify_scene_pacing import assert_alignment
    cuts = json.loads(Path(cuts_path).read_text())
    beat, end = 60 / float(bpm), float(end)
    steps, t = [], 0.0
    while t < end:
        steps += [{'kind': 'pill', 'text': f'beat {t:.2f}'}, {'kind': 'pause', 'seconds': beat}]
        t += beat
    try:
        assert_alignment(steps, 0.0, t, [(c, f'cut {c:.2f}') for c in cuts], tolerance=tolerance, fps=1000)
        return {'aligned': True, 'errors': []}
    except AssertionError as exc:
        errors = [line.strip(' -') for line in str(exc).splitlines()[1:] if line.strip().startswith('- cue')]
        return {'aligned': not errors, 'errors': errors}


if __name__ == '__main__':
    cmd, *args = sys.argv[1:]
    out = {'analyze': analyze, 'bridge': bridge, 'beats': beats}[cmd](*args)
    sys.stdout.write(json.dumps(out, ensure_ascii=False, default=str))
