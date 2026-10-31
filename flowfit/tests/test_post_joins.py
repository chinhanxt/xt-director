"""Nối clip mượt (#120): kiểu nối HyperFrames, crossfade tiếng ở mọi chỗ nối, J-cut / L-cut, luật chọn kiểu."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import post_edit  # noqa: E402
import post_hf  # noqa: E402
import post_render  # noqa: E402
from test_post_edit import make_app, server  # noqa: E402,F401  (fixture server)

needs_cli = pytest.mark.skipif(not post_hf.BIN.exists(), reason='chưa cài HyperFrames ghim riêng (cd flowfit/hf && npm ci)')
SR = 48000
NEW = sorted(post_edit.HF_JOINS)


def tone(path: Path, seconds: float, freq: int, color: str = 'gray', size: str = '180x320'):
    """Hình màu 24 fps + sine freq Hz −12 dB: tần số khác nhau để biết tiếng đang là của clip nào."""
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'color=c={color}:s={size}:r=24:d={seconds}',
                    '-f', 'lavfi', '-i', f'sine=frequency={freq}:sample_rate={SR}:duration={seconds}',
                    '-af', 'volume=-12dB', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
                    str(path)], check=True)


def pcm(path: Path) -> np.ndarray:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def band(x: np.ndarray, freq: float, win: float = 0.02) -> np.ndarray:
    """Biên độ thành phần freq Hz theo từng cửa sổ win giây (chiếu lên sin/cos)."""
    n = int(SR * win)
    t = np.arange(n) / SR
    c, s = np.cos(2 * np.pi * freq * t), np.sin(2 * np.pi * freq * t)
    frames = x[:len(x) // n * n].reshape(-1, n)
    return 2 * np.hypot(frames @ c, frames @ s) / n


def rms(x: np.ndarray, win: float = 0.02) -> np.ndarray:
    n = int(SR * win)
    return np.sqrt((x[:len(x) // n * n].reshape(-1, n) ** 2).mean(axis=1))


def duration(path: Path) -> float:
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)],
                         capture_output=True, text=True, check=True).stdout
    return float(out)


def render_req(tmp_path: Path, clips: list[post_render.ClipIn], name: str = 'out') -> Path:
    import server as srv  # noqa: F401  (assemble chỉ dùng ở đường cũ)
    job = {'notes': []}
    paths = [Path(c.path) for c in clips]
    req = post_render.RenderIn(clips=clips)
    return post_render.render(job, req, paths, tmp_path / name, lambda *a: None, duration)


# --- Mô hình bản dựng: kiểu nối, mặc định mượt, luật ---

def edit_of(n: int, joins: list[dict] | None = None) -> post_edit.Edit:
    clips = [{'src': f'/c{i}.mp4', 'in': 0, 'out': 2, 'dur': 2} for i in range(n)]
    return post_edit.Edit.model_validate({'id': 'abcdef0123', 'clips': clips,
                                          'joins': joins if joins is not None else [{'type': 'cut'}] * (n - 1)})


def test_unspecified_joins_are_smooth_and_never_three_same_in_a_row():
    e = post_edit.Edit(id='abcdef0123')
    for i in range(5):
        e = post_edit.apply(e, post_edit.ClipAdd(op='clip.add', src=f'/c{i}.mp4', dur=2.0))
    types = [j.type for j in e.joins]
    assert 'cut' not in types and types[:2] == ['fade', 'fade'] and e.joins[0].dur == 0.3
    assert all(not (a == b == c) for a, b, c in zip(types, types[1:], types[2:])), types
    assert post_edit.starts(e)[1] == pytest.approx(1.7)  # chồng 0,3 s


def test_join_set_takes_every_new_type_duration_and_audio_shift():
    e = edit_of(2)
    for kind in NEW:
        e = post_edit.apply(e, post_edit.OP.validate_python({'op': 'join.set', 'index': 0, 'type': kind}))
        assert post_edit.overlap(e.joins[0]) == post_edit.JOIN_DUR[kind]
        assert 0.3 <= post_edit.JOIN_DUR[kind] <= 0.6
    e = post_edit.apply(e, post_edit.OP.validate_python(
        {'op': 'join.set', 'index': 0, 'type': 'whip', 'dur': 0.45, 'audio_lead': 0.4}))
    assert post_edit.dump(e)['joins'] == [{'type': 'whip', 'dur': 0.45, 'audio_lead': 0.4}]
    assert post_edit.starts(e)[1] == pytest.approx(1.55)
    assert post_edit.dump(edit_of(2))['joins'] == [{'type': 'cut'}]  # bản dựng cũ ghi y như trước


def test_rules_refuse_third_same_type_in_a_row_and_second_zoom():
    e = edit_of(4, [{'type': 'whip'}, {'type': 'whip'}, {'type': 'cut'}])
    with pytest.raises(post_edit.OpError, match='lặp quá 2 lần'):
        post_edit.apply(e, post_edit.OP.validate_python({'op': 'join.set', 'index': 2, 'type': 'whip'}))
    e = edit_of(4, [{'type': 'zoom'}, {'type': 'fade'}, {'type': 'cut'}])
    with pytest.raises(post_edit.OpError, match='zoom tối đa 1 lần'):
        post_edit.apply(e, post_edit.OP.validate_python({'op': 'join.set', 'index': 2, 'type': 'zoom'}))
    post_edit.apply(e, post_edit.OP.validate_python({'op': 'join.set', 'index': 2, 'type': 'light-leak'}))


def test_showcase_join_exemption_only_for_its_own_ops_batch(server, tmp_path):  # noqa: F811
    """#233: lượt ghép Khoe đồ nhanh (apply_ops by='showcase') miễn luật không lặp; sửa tay sau đó trên cùng bản dựng
    (meta.source = showcase) vẫn theo luật, hoàn tác vẫn phát lại được các chỗ nối đã miễn."""
    paths = []
    for k in range(4):
        paths.append(tmp_path / f'{k}.mp4')
        tone(paths[-1], 1.5, 220 + 110 * k)
    router = post_render.create_router(server.DATA, server.assemble, server.probe_duration, server.rel, server.absf)
    app = FastAPI()
    app.include_router(router)
    edit = router.edits.create_edit([{'src': str(x)} for x in paths], {'source': 'showcase'}, analyze=False)
    fades = [{'op': 'join.set', 'index': i, 'type': 'fade', 'dur': 0.3} for i in range(3)]
    with pytest.raises(post_edit.OpError, match='lặp quá 2 lần'):
        router.edits.apply_ops(edit['id'], fades, by='agent')
    got = router.edits.apply_ops(edit['id'], fades, by='showcase')
    assert [j['type'] for j in got['joins']] == ['fade'] * 3
    with TestClient(app) as client:
        r = client.post(f"/api/post/edits/{edit['id']}/ops", json={'ops': [
            {'op': 'join.set', 'index': 2, 'type': 'blur'}]})
        assert r.status_code == 200, r.text
        r = client.post(f"/api/post/edits/{edit['id']}/ops", json={'ops': [
            {'op': 'join.set', 'index': 2, 'type': 'fade', 'dur': 0.3}]})
        assert r.status_code == 422 and 'lặp quá 2 lần' in r.text
        r = client.post(f"/api/post/edits/{edit['id']}/ops", json={'ops': [{'op': 'undo'}]})
        assert r.status_code == 200, r.text


def test_clip_add_with_out_mid_word_is_refused(server, tmp_path):  # noqa: F811
    a = tmp_path / 'a.mp4'
    tone(a, 3.0, 220)
    with TestClient(make_app(server)) as client:
        eid = client.post('/api/post/edits', json={'clips': []}).json()['id']
        (server.DATA / 'post' / eid / 'analysis.json').write_text(json.dumps({'clips': [
            {'src': str(a), 'words': [{'w': 'mua', 't0': 1.0, 't1': 1.4}, {'w': 'đi.', 't0': 1.5, 't1': 1.9}]}]}))
        r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'clip.add', 'src': str(a), 'out': 1.2}]})
        assert r.status_code == 422 and 'giữa lời nói' in r.text
        r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'clip.add', 'src': str(a), 'out': 2.1}]})
        assert r.status_code == 200, r.text


# --- Tiếng ở chỗ nối ---

def test_every_join_crossfades_audio_no_silence_no_click_and_length_is_total_minus_overlap(tmp_path):
    a, b, c = tmp_path / 'a.mp4', tmp_path / 'b.mp4', tmp_path / 'c.mp4'
    tone(a, 3.0, 220, size='720x1280')  # cỡ clip Muse thật: chung input hình + tiếng từng làm amix cụt tiếng
    tone(b, 3.0, 440, size='720x1280')
    tone(c, 3.0, 660, size='720x1280')
    clips = [post_render.ClipIn(path=str(a), trim_end=0.5),
             post_render.ClipIn(path=str(b), trim_start=0.5, trim_end=0.5, join='cut', audio_xfade=0.2),
             post_render.ClipIn(path=str(c), trim_start=0.5, join='fade', xfade=0.5, audio_xfade=0.2)]
    out = render_req(tmp_path, clips)
    assert abs(duration(out) - (2.5 + 2.0 + 2.5 - 0.5)) <= 0.06
    x = pcm(out)
    level = rms(x, 0.01)
    for join_t in (2.5, 4.5 - 0.5 + 0.25):  # cắt thẳng ở 2,5 s; giữa phần chồng 0,5 s của clip 3
        k = int(join_t / 0.01)
        assert level[k - 15:k + 15].min() > 0.5 * np.median(level[50:200]), (join_t, level[k - 15:k + 15])
    step = np.abs(np.diff(x[int(0.05 * SR):int(6.9 * SR)])).max()
    assert step < 0.008, step  # sine 660 Hz biên độ 0,031 đổi tối đa ~0,0027/mẫu; click nhảy cỡ cả biên độ
    before = band(x[:int(2.3 * SR)], 220)[5:]
    assert before.min() > 0.8 * np.median(before)  # tiếng clip 1 không bị cắt sớm


@pytest.mark.parametrize('join,xfade', [('fade', 0.3), ('cut', None)])
def test_audio_with_handles_on_both_sides_never_drops_out(tmp_path, join, xfade):
    """Clip cỡ Muse 720×1280 có phần dư hai đầu (render thật 29/10: tiếng clip trước tắt 0,2 s trước crossfade)."""
    a, b = tmp_path / 'a.mp4', tmp_path / 'b.mp4'
    tone(a, 5.0, 220, size='720x1280')
    tone(b, 5.0, 440, size='720x1280')
    clips = [post_render.ClipIn(path=str(a), trim_start=1.5, trim_end=1.5),
             post_render.ClipIn(path=str(b), trim_start=1.0, trim_end=1.5, join=join, xfade=xfade, audio_xfade=0.2)]
    level = rms(pcm(render_req(tmp_path, clips)), 0.05)
    assert level[1:-1].min() > 0.5 * np.median(level), level.min()


def test_j_cut_brings_next_clip_audio_in_exactly_before_its_picture(tmp_path):
    a, b = tmp_path / 'a.mp4', tmp_path / 'b.mp4'
    tone(a, 3.0, 220, 'red')
    tone(b, 3.0, 660, 'blue')
    clips = [post_render.ClipIn(path=str(a), trim_end=0.5),
             post_render.ClipIn(path=str(b), trim_start=1.0, join='cut', audio_xfade=0.2, audio_lead=0.4)]
    out = render_req(tmp_path, clips)
    x = pcm(out)
    win = 0.005
    hi = band(x, 660, win)
    picture = 2.5  # hình clip 2 bắt đầu ở 2,5 s (clip 1 còn 2,5 s, cắt thẳng)
    half = np.argmax(hi > 0.5 * np.median(hi[int(3.5 / win):int(4.0 / win)])) * win + win / 2
    assert abs((picture - half) - 0.4) <= 1 / 24, half  # tâm crossfade tiếng = 0,4 s trước hình
    assert band(x[int(2.6 * SR):int(3.0 * SR)], 220).max() < 0.002  # tiếng clip 1 đã tắt hẳn sau hình clip 2


def test_l_cut_keeps_previous_audio_over_next_picture(tmp_path):
    a, b = tmp_path / 'a.mp4', tmp_path / 'b.mp4'
    tone(a, 3.0, 220)
    tone(b, 3.0, 660)
    clips = [post_render.ClipIn(path=str(a), trim_end=1.0),
             post_render.ClipIn(path=str(b), join='cut', audio_xfade=0.2, audio_lag=0.5)]
    x = pcm(render_req(tmp_path, clips))
    lo = band(x, 220, 0.005)
    half = (len(lo) - np.argmax(lo[::-1] > 0.5 * np.median(lo[20:300]))) * 0.005
    assert abs(half - (2.0 + 0.5)) <= 1 / 24, half


def test_hf_join_types_need_hyperframes_and_old_ones_do_not():
    assert post_render.has_overlay(edit_of(3, [{'type': 'light-leak'}, {'type': 'cut', 'audio_lag': 0.3}]))
    assert not post_render.has_overlay(edit_of(3, [{'type': 'fade'}, {'type': 'cut'}]))
    assert not post_render.is_smooth(post_render.RenderIn(clips=[post_render.ClipIn(path='/a'),
                                                                 post_render.ClipIn(path='/b', join='fade')]))


# --- Composition HyperFrames: lớp clip + tween từng kiểu, xem trước = bản xuất ---

@pytest.mark.parametrize('kind', NEW)
def test_new_join_type_draws_on_clip_layer_in_export_and_preview(kind):
    e = edit_of(2, [{'type': kind}])
    doc, used = post_hf.composition(e, 4 - post_edit.JOIN_DUR[kind], scale=post_hf.DRAFT_SCALE)
    assert 'assets/base.mp4' not in doc
    assert 'id="clip-1" class="clip base"' in doc and ' muted ' in doc and 'data-has-audio' not in doc
    assert '"#clip-1"' in doc.split('<script>')[-1]  # có tween trên clip sau
    preview = post_hf.preview_html(e)
    cut = lambda d: d[d.index('<script>\nwindow.__timelines'):]  # noqa: E731
    assert cut(preview) == cut(doc)  # cùng lệnh GSAP: xem trước vẽ y như bản xuất
    if kind in post_hf.JOIN_BLOCKS:
        assert used == {post_hf.JOIN_BLOCKS[kind]} and f'compositions/{post_hf.JOIN_BLOCKS[kind]}.html' in doc
    if kind in post_hf.JOIN_WASH:
        assert 'id="jw-0" class="jwash"' in doc


def test_old_joins_keep_base_mp4_export():
    doc, _ = post_hf.composition(edit_of(2, [{'type': 'fade'}]), 3.75)
    assert 'src="assets/base.mp4"' in doc and 'clip-0' not in doc


@needs_cli
def test_every_new_join_composition_passes_hyperframes_lint(tmp_path):
    a = tmp_path / 'a.mp4'
    tone(a, 2.0, 220, size='360x640')
    for kind in NEW:
        e = edit_of(2, [{'type': kind}])
        e.clips = [c.model_copy(update={'src': str(a)}) for c in e.clips]
        out = post_hf.build(e, a, 4 - post_edit.JOIN_DUR[kind], tmp_path / kind, scale=post_hf.DRAFT_SCALE)
        assert (out / post_hf.clip_name(1, str(a))).is_file()
        report = post_hf.lint(out)
        assert report.get('ok'), (kind, [f for f in report.get('findings', []) if f.get('severity') == 'error'])


@pytest.mark.slow
@needs_cli
def test_draft_render_with_every_new_join_has_right_length_and_audio(server, tmp_path):  # noqa: F811
    """Một lần render nháp thật: mỗi chỗ nối một kiểu HyperFrames (máy chỉ chạy một render một lúc)."""
    base = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'white', 'cyan', 'pink']
    colors = [base[i % len(base)] for i in range(len(NEW) + 1)]
    paths = []
    for i, color in enumerate(colors):
        paths.append(tmp_path / f'{i}.mp4')
        tone(paths[-1], 1.5, 220 + 110 * i, color, '360x640')
    with TestClient(make_app(server)) as client:
        eid = client.post('/api/post/edits', json={'clips': [{'src': str(p)} for p in paths]}).json()['id']
        ops = [{'op': 'join.set', 'index': i, 'type': kind} for i, kind in enumerate(NEW)]
        r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': ops})
        assert r.status_code == 200, r.text
        from test_post_hf import wait_jobs
        job_id = client.post(f'/api/post/edits/{eid}/render', json={'draft': True}).json()['id']
        job = wait_jobs(client, [job_id])[job_id]
        assert job['status'] == 'done', job
        out = server.absf(job['file'])
    expected = len(colors) * 1.5 - sum(post_edit.JOIN_DUR[k] for k in NEW)
    assert abs(duration(out) - expected) <= 0.1, (duration(out), expected)
    level = rms(pcm(out), 0.01)
    assert level[5:-5].min() > 0.02  # không chỗ nào tụt về im lặng
