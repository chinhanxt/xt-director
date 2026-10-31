"""Kiểu nối ffmpeg xfade (#229): dissolve, fadeblack, slideleft, smoothleft, circleopen vẽ thẳng bằng ffmpeg khi Xuất
(không HyperFrames, ghép nhanh), xem trước dựng lại bằng GSAP cùng hình học."""
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import post_edit  # noqa: E402
import post_hf  # noqa: E402
import post_render  # noqa: E402
from test_post_edit import make_app, server, wait_jobs  # noqa: E402,F401  (fixture server)
from test_post_joins import duration, edit_of, tone  # noqa: E402

FAST = ['dissolve', 'fadeblack', 'slideleft', 'smoothleft', 'circleopen']


def test_fast_joins_are_ffmpeg_xfade_not_hyperframes():
    assert set(FAST) | {'fade'} == set(post_edit.XFADE_JOINS)
    for kind in FAST:
        assert kind not in post_edit.HF_JOINS and post_edit.JOIN_TO_RENDER[kind] == 'fade'
        assert post_edit.XFADE_JOINS[kind] == kind and 0.3 <= post_edit.JOIN_DUR[kind] <= 0.6
    e = edit_of(len(FAST) + 1, [{'type': k, 'dur': 0.3} for k in FAST])
    assert not post_render.has_overlay(e) and not post_hf.needs_clip_layer(e)
    req = post_render.edit_request(e, [Path(c.src) for c in e.clips])
    assert [c.transition for c in req.clips[1:]] == FAST and all(c.xfade == 0.3 for c in req.clips[1:])
    # kiểu HyperFrames vẫn như cũ: lớp nền hòa tan thường, HyperFrames vẽ chỗ nối
    hf = post_render.edit_request(edit_of(2, [{'type': 'blur'}]), [Path('/a.mp4'), Path('/b.mp4')])
    assert hf.clips[1].transition == 'fade' and post_render.has_overlay(edit_of(2, [{'type': 'blur'}]))
    with pytest.raises(ValueError):
        post_render.ClipIn(path='/a.mp4', join='fade', transition='zoomin;rm')


@pytest.mark.parametrize('kind', FAST)
def test_fast_joins_have_preview_tweens(kind):
    tweens = post_hf.join_tweens(kind, '#a', '#b', 1.0, 0.3, 0.5, '#w')
    js = ' '.join(tweens)
    assert '"#b"' in js and 'repeat' not in js and 'yoyo' not in js
    if kind == 'fadeblack':
        assert post_hf.JOIN_WASH[kind] == '#000000' and '"#w"' in js


def test_timeline_js_names_fast_joins():
    js = (ROOT.parent / 'desktop' / 'assets' / 'post-timeline.js').read_text()
    for kind, name in zip(FAST, ['Tan điểm', 'Mờ qua đen', 'Trượt ngang', 'Lướt mượt', 'Mở vòng']):
        assert f'{kind}: "{name}"' in js


def test_real_final_render_with_every_fast_join_skips_hyperframes(server, tmp_path, monkeypatch):  # noqa: F811
    """Xuất thật: mỗi chỗ nối một kiểu xfade, 0,3 s; HyperFrames không được gọi; độ dài = tổng − 5 × 0,3."""
    monkeypatch.setattr(post_hf, 'render', lambda *a, **k: (_ for _ in ()).throw(AssertionError('không dùng HyperFrames')))
    calls = []
    real_run = subprocess.run

    def spy(args, *a, **k):
        calls.append(' '.join(map(str, args)) if isinstance(args, (list, tuple)) else str(args))
        return real_run(args, *a, **k)
    monkeypatch.setattr(post_render.subprocess, 'run', spy)
    colors = ['red', 'blue', 'green', 'yellow', 'purple', 'white']
    paths = []
    for i, color in enumerate(colors):
        paths.append(tmp_path / f'{i}.mp4')
        tone(paths[-1], 1.5, 220 + 110 * i, color, '180x320')
    with TestClient(make_app(server)) as client:
        eid = client.post('/api/post/edits', json={'clips': [{'src': str(p)} for p in paths]}).json()['id']
        ops = [{'op': 'join.set', 'index': i, 'type': kind, 'dur': 0.3} for i, kind in enumerate(FAST)]
        r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': ops})
        assert r.status_code == 200, r.text
        job_id = client.post(f'/api/post/edits/{eid}/render', json={}).json()['id']
        job = wait_jobs(client, [job_id])[job_id]
        assert job['status'] == 'done', job
        out = server.absf(job['file'])
    graph = next(c for c in calls if 'xfade=' in c)
    for kind in FAST:
        assert f'xfade=transition={kind}:duration=0.3000' in graph, kind
    expected = len(colors) * 1.5 - len(FAST) * 0.3
    assert abs(duration(out) - expected) <= 0.1, (duration(out), expected)
