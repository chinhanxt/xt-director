"""#92: reframe, crop, grade, speed, freeze, deflicker, J/L-cut theo clip, B-roll, thẻ giá — thao tác, xem trước, render đo."""
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_post_edit import make_app, server, wait_jobs  # noqa: E402,F401  (fixture server dùng lại)

FFMPEG = ['ffmpeg', '-y', '-v', 'error']


def make(path: Path, video: str, audio: str | None, seconds: float):
    a = ['-f', 'lavfi', '-i', f'{audio}:sample_rate=48000:duration={seconds}'] if audio else []
    head, _, rest = video.partition(',')  # r / d thuộc nguồn lavfi, trước bộ lọc
    src = f'{head}:r=24:d={seconds}' + (f',{rest}' if rest else '')
    subprocess.run([*FFMPEG, '-f', 'lavfi', '-i', src, *a, '-t', str(seconds),
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', *(['-c:a', 'aac'] if audio else []), str(path)], check=True)
    return path


@pytest.fixture
def api(server):  # noqa: F811
    with TestClient(make_app(server)) as client:
        yield client, server


@pytest.fixture
def moving(tmp_path):
    return make(tmp_path / 'move.mp4', 'testsrc2=s=180x320', 'sine=frequency=330', 4.0)


@pytest.fixture
def box(tmp_path):  # khung đen, ô trắng 40×40 giữa khung
    return make(tmp_path / 'box.mp4', 'color=c=black:s=180x320,drawbox=x=70:y=140:w=40:h=40:color=white:t=fill',
                'sine=frequency=330', 2.0)


def edit_with(client, src: Path, **clip) -> str:
    r = client.post('/api/post/edits', json={'clips': [{'src': str(src), **clip}]})
    assert r.status_code == 200, r.text
    return r.json()['id']


def ops(client, eid: str, *items: dict):
    return client.post(f'/api/post/edits/{eid}/ops', json={'ops': list(items)})


def render(client, server, eid: str) -> Path:
    job = client.post(f'/api/post/edits/{eid}/render', json={'draft': True}).json()['id']
    done = wait_jobs(client, [job], timeout=180)[job]
    assert done['status'] == 'done', done
    return server.absf(done['file'])


def frame_gray(path: Path, t: float) -> tuple[bytes, int, int]:
    w, h = map(int, subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries',
                                    'stream=width,height', '-of', 'csv=p=0', str(path)],
                                   capture_output=True, text=True).stdout.strip().split(','))
    raw = subprocess.run([*FFMPEG, '-ss', str(t), '-i', str(path), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray',
                          '-'], capture_output=True, check=True).stdout
    return raw, w, h


def mean_luma(path: Path) -> float:
    out = subprocess.run(['ffmpeg', '-v', 'info', '-i', str(path), '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG',
                          '-f', 'null', '-'], capture_output=True, text=True).stderr
    vals = [float(x) for x in re.findall(r'YAVG=([\d.]+)', out)]
    return sum(vals) / len(vals)


# --- Thao tác: hợp lệ, lưu edit.json, undo, ngoài khoảng → 422 ---

NEW_OPS = [
    ({'op': 'clip.reframe', 'index': 0, 'scale': 1.1, 'x': 0.4, 'y': 0.3}, 'reframe', {'scale': 1.1, 'x': 0.4, 'y': 0.3}),
    ({'op': 'clip.crop', 'index': 0, 'left': 0.1, 'top': 0.05}, 'crop', {'left': 0.1, 'right': 0.0, 'top': 0.05, 'bottom': 0.0}),
    ({'op': 'clip.grade', 'index': 0, 'exposure': 0.2, 'preset': 'product-polish'}, 'grade',
     {'exposure': 0.2, 'wb': 0.0, 'tint': 0.0, 'contrast': 0.0, 'saturation': 0.0, 'preset': 'product-polish'}),
    ({'op': 'clip.speed', 'index': 0, 't0': 1, 't1': 2, 'rate': 0.6}, 'speed', {'t0': 1, 't1': 2, 'rate': 0.6, 'audio': 'mute'}),
    ({'op': 'clip.freeze', 'index': 0, 't': 1.5, 'dur': 1}, 'freeze', {'t': 1.5, 'dur': 1}),
    ({'op': 'clip.deflicker', 'index': 0}, 'deflicker', {'size': 5, 'mode': 'am'}),
]


@pytest.mark.parametrize('op,field,saved', NEW_OPS, ids=[o[1] for o in NEW_OPS])
def test_clip_fx_op_saves_to_edit_json_and_undoes(api, moving, op, field, saved):
    client, server = api
    eid = edit_with(client, moving)
    r = ops(client, eid, op)
    assert r.status_code == 200, r.text
    disk = json.loads((server.DATA / 'post' / eid / 'edit.json').read_text())
    assert disk['clips'][0][field] == saved
    r = ops(client, eid, {'op': 'undo'})
    assert field not in r.json()['clips'][0]


BAD = [
    {'op': 'clip.reframe', 'index': 0, 'scale': 1.3},
    {'op': 'clip.reframe', 'index': 0, 'scale': 1.1, 'x': 1.5},
    {'op': 'clip.crop', 'index': 0, 'left': 0.4},
    {'op': 'clip.grade', 'index': 0, 'exposure': 2},
    {'op': 'clip.grade', 'index': 0, 'preset': 'neon'},
    {'op': 'clip.speed', 'index': 0, 't0': 1, 't1': 2, 'rate': 0.4},
    {'op': 'clip.speed', 'index': 0, 't0': 2, 't1': 1, 'rate': 0.8},
    {'op': 'clip.speed', 'index': 0, 't0': 1, 't1': 9, 'rate': 0.8},
    {'op': 'clip.freeze', 'index': 0, 't': 1, 'dur': 5},
    {'op': 'clip.freeze', 'index': 0, 't': 3.9, 'dur': 1},  # ngoài đoạn đang dùng (out 3)
    {'op': 'clip.deflicker', 'index': 3},
    {'op': 'clip.audio_offset', 'index': 0, 'lead': 0.4},  # clip đầu không có J-cut
    {'op': 'clip.audio_offset', 'index': 0, 'lag': 2.0},
    {'op': 'broll.add', 't0': 0, 't1': 1, 'src': '/khong/co.mp4'},
    {'op': 'broll.add', 't0': 0, 't1': 3, 'src': 'MOVE', 'in': 2},  # vượt file B-roll 4 s
    {'op': 'text.add', 't0': 0, 't1': 2, 'text': '129.000đ', 'style': {'block': 'custom:price-card'}},  # chưa có giá
]


@pytest.mark.parametrize('op', BAD, ids=range(len(BAD)))
def test_bad_new_ops_get_422_and_rev_unchanged(api, moving, op):
    client, _ = api
    eid = edit_with(client, moving, out=3.0)
    op = {k: (str(moving) if v == 'MOVE' else v) for k, v in op.items()}
    r = ops(client, eid, op)
    assert r.status_code == 422, r.text
    assert client.get(f'/api/post/edits/{eid}').json()['rev'] == 0


def test_identity_values_clear_the_field(api, moving):
    client, _ = api
    eid = edit_with(client, moving)
    ops(client, eid, {'op': 'clip.reframe', 'index': 0, 'scale': 1.1}, {'op': 'clip.freeze', 'index': 0, 't': 1, 'dur': 1},
        {'op': 'clip.speed', 'index': 0, 't0': 1, 't1': 2, 'rate': 0.8})
    c = ops(client, eid, {'op': 'clip.reframe', 'index': 0, 'scale': 1.0}, {'op': 'clip.freeze', 'index': 0, 'dur': 0},
            {'op': 'clip.speed', 'index': 0, 't0': 0, 't1': 1, 'rate': 1.0}).json()['clips'][0]
    assert set(c) == {'src', 'in', 'out', 'dur'}


def test_audio_offset_writes_join_lead_lag(api, moving, box):
    client, _ = api
    r = client.post('/api/post/edits', json={'clips': [{'src': str(box)}, {'src': str(moving)}, {'src': str(box)}]})
    eid = r.json()['id']
    e = ops(client, eid, {'op': 'clip.audio_offset', 'index': 1, 'lead': 0.4, 'lag': 0.25}).json()
    assert e['joins'][0]['audio_lead'] == 0.4 and e['joins'][1]['audio_lag'] == 0.25
    assert e['joins'][0]['type'] == 'fade'  # kiểu nối hình giữ nguyên


def test_price_card_needs_price_from_user_verbatim(api, moving):
    client, _ = api
    eid = edit_with(client, moving)
    card = {'op': 'text.add', 't0': 0, 't1': 2, 'text': '129.000đ', 'style': {'role': 'price', 'block': 'custom:price-card'}}
    assert ops(client, eid, card).status_code == 422  # chưa có giá người dùng nhập
    assert ops(client, eid, {'op': 'meta.price', 'price': '129.000đ', 'price_old': '159.000đ'}).status_code == 200
    bad = ops(client, eid, {**card, 'text': '130.000đ'})
    assert bad.status_code == 422 and '129.000đ' in bad.text
    assert ops(client, eid, {**card, 'style': {**card['style'], 'old': '999K'}}).status_code == 422
    ok = ops(client, eid, card)
    assert ok.status_code == 200, ok.text
    assert ok.json()['texts'][0]['style']['old'] == '159.000đ'  # giá gạch lấy từ giá người dùng nhập
    html = client.get(f'/api/post/edits/{eid}/preview/index.html').text
    assert '<s class="old">159.000đ</s><span class="now">129.000đ</span>' in html


def test_library_price_tag_without_card_block_is_not_restricted(api, moving):
    client, _ = api
    eid = edit_with(client, moving)
    r = ops(client, eid, {'op': 'text.add', 't0': 0, 't1': 2, 'text': '199K', 'style': {'role': 'price'}})
    assert r.status_code == 200, r.text


def test_old_edit_has_no_new_keys_and_same_preview(api, moving):
    import post_edit
    import post_hf
    client, server = api
    eid = edit_with(client, moving, out=3.0)
    disk = json.loads((server.DATA / 'post' / eid / 'edit.json').read_text())
    assert 'broll' not in disk and set(disk['clips'][0]) == {'src', 'in', 'out', 'dur'}
    edit = post_edit.Edit.model_validate(disk)
    html = client.get(f'/api/post/edits/{eid}/preview/index.html').text
    assert html == post_hf.preview_html(edit, re.search(r'src="(audio/[0-9a-f]+\.m4a)"', html)[1]
                                        if 'audio/' in html else '')
    assert 'broll' not in html and 'price' not in html


def test_preview_uses_derived_clip_with_speed_and_freeze_length(api, moving):
    import post_edit
    client, server = api
    eid = edit_with(client, moving)
    e = ops(client, eid, {'op': 'clip.speed', 'index': 0, 't0': 1, 't1': 2, 'rate': 0.6},
            {'op': 'clip.freeze', 'index': 0, 't': 3, 'dur': 1}).json()
    assert post_edit.starts(post_edit.Edit.model_validate(e)) == [0.0]
    html = client.get(f'/api/post/edits/{eid}/preview/index.html').text
    name = re.search(r'id="clip-0"[^>]*src="(clips/[^"]+)"', html)[1]
    dur = float(re.search(r'id="clip-0"[^>]*data-duration="([\d.]+)"', html)[1])
    assert abs(dur - (4 + 1 / 0.6 - 1 + 1)) < 0.01
    r = client.get(f'/api/post/edits/{eid}/preview/{name}')
    assert r.status_code == 200
    out = server.DATA / 'post' / eid / 'fx'
    derived = next(out.glob('*.mp4'))
    assert abs(server.probe_duration(derived) - dur) < 0.1


def test_broll_layer_in_preview_and_served(api, moving, box):
    client, _ = api
    eid = edit_with(client, moving)
    r = ops(client, eid, {'op': 'broll.add', 't0': 1, 't1': 2.2, 'src': str(box), 'in': 0.5})
    assert r.status_code == 200, r.text
    b = r.json()['broll'][0]
    assert b == {'t0': 1, 't1': 2.2, 'src': str(box), 'in': 0.5, 'dur': pytest.approx(2.0, abs=0.1)}
    html = client.get(f'/api/post/edits/{eid}/preview/index.html').text
    m = re.search(r'<video id="broll-0" class="clip broll" data-start="1" data-duration="1.2" data-media-start="0.5" '
                  r'data-track-index="1" muted playsinline src="(broll/[^"]+)">', html)
    assert m, html
    assert client.get(f'/api/post/edits/{eid}/preview/{m[1]}').status_code == 200
    assert ops(client, eid, {'op': 'clip.cut_ranges', 'index': 0, 'ranges': [[0, 0.5]]}).json()['broll'][0]['t0'] == 0.5
    assert ops(client, eid, {'op': 'broll.remove', 'index': 0}).json().get('broll') is None


# --- Render nháp đo đạc (AC) ---

def test_render_reframe_scales_object_within_3_percent(api, box):
    client, server = api
    eid = edit_with(client, box)
    ops(client, eid, {'op': 'clip.reframe', 'index': 0, 'scale': 1.1})
    out = render(client, server, eid)
    raw, w, h = frame_gray(out, 1.0)
    white = sum(1 for v in raw if v > 128)
    side = (white ** 0.5) / w * 180  # cạnh ô trắng quy về khung gốc 180 px
    print(f'\nĐO reframe: cạnh ô {side:.2f} px / 40 = ×{side / 40:.3f}')
    assert abs(side / 40 - 1.1) <= 0.03 * 1.1, side


def test_render_speed_06_stretches_segment(api, moving):
    client, server = api
    eid = edit_with(client, moving)
    ops(client, eid, {'op': 'clip.speed', 'index': 0, 't0': 1, 't1': 2, 'rate': 0.6})
    out = render(client, server, eid)
    print(f'\nĐO speed: {server.probe_duration(out):.3f} s (kỳ vọng {4 + 1 / 0.6 - 1:.3f})')
    assert abs(server.probe_duration(out) - (4 + 1 / 0.6 - 1)) <= 0.08


def test_render_freeze_holds_one_second(api, moving):
    client, server = api
    eid = edit_with(client, moving)
    ops(client, eid, {'op': 'clip.freeze', 'index': 0, 't': 2, 'dur': 1})
    out = render(client, server, eid)
    assert abs(server.probe_duration(out) - 5) <= 0.08
    log = subprocess.run(['ffmpeg', '-v', 'info', '-i', str(out), '-vf', 'freezedetect=n=0.001:d=0.3', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    starts = [float(x) for x in re.findall(r'freeze_start: ([\d.]+)', log)]
    durs = [float(x) for x in re.findall(r'freeze_duration: ([\d.]+)', log)]
    print(f'\nĐO freeze: bắt đầu {starts} dài {durs}')
    assert len(durs) == 1 and abs(starts[0] - 2) <= 0.08 and abs(durs[0] - 1) <= 0.08, log[-600:]


def test_render_grade_exposure_raises_mean_brightness(api, tmp_path):
    client, server = api
    gray = make(tmp_path / 'gray.mp4', 'color=c=0x707070:s=180x320', 'sine=frequency=330', 2.0)
    plain = render(client, server, edit_with(client, gray))
    eid = edit_with(client, gray)
    ops(client, eid, {'op': 'clip.grade', 'index': 0, 'exposure': 0.2})
    graded = render(client, server, eid)
    before, after = mean_luma(plain), mean_luma(graded)
    print(f'\nĐO grade: YAVG {before:.1f} → {after:.1f}')
    assert after > before * 1.08, (before, after)  # +0,2 stop ≈ ×1,15 trên giá trị điểm ảnh


def test_render_j_cut_04_audio_of_next_clip_leads_picture(api, tmp_path):
    client, server = api
    quiet = make(tmp_path / 'quiet.mp4', 'color=c=red:s=180x320', 'aevalsrc=0', 3.0)
    tone = make(tmp_path / 'tone.mp4', 'color=c=blue:s=180x320', 'sine=frequency=1000', 3.0)
    r = client.post('/api/post/edits', json={'clips': [{'src': str(quiet), 'out': 2.0}, {'src': str(tone), 'in': 1.0}]})
    eid = r.json()['id']
    ops(client, eid, {'op': 'join.set', 'index': 0, 'type': 'cut'}, {'op': 'clip.audio_offset', 'index': 1, 'lead': 0.4})
    out = render(client, server, eid)
    pcm = subprocess.run([*FFMPEG, '-i', str(out), '-ac', '1', '-ar', '8000', '-f', 's16le', '-'],
                         capture_output=True, check=True).stdout
    import array
    a = array.array('h', pcm)
    win = 80  # 10 ms
    peaks = [max(abs(x) for x in a[i:i + win]) for i in range(0, len(a) - win, win)]
    steady = max(peaks)
    # tâm crossfade (qsin đạt 0,707 mức đều) = mốc tiếng clip sau vào
    onset = next(i for i, p in enumerate(peaks) if p >= 0.707 * steady) * win / 8000
    lead = 2.0 - onset  # hình clip sau bắt đầu ở 2,0 s (nối cut)
    print(f'\nĐO J-cut: tiếng clip sau vào trước hình {lead:.3f} s')
    assert abs(lead - 0.4) <= 0.05, lead


def rgb_at(path: Path, t: float, x: int, y: int) -> tuple[int, int, int]:
    w = int(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width', '-of',
                            'csv=p=0', str(path)], capture_output=True, text=True).stdout.strip())
    raw = subprocess.run([*FFMPEG, '-ss', str(t), '-i', str(path), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
                          '-'], capture_output=True, check=True).stdout
    i = (y * w + x) * 3
    return raw[i], raw[i + 1], raw[i + 2]


@pytest.mark.slow
@pytest.mark.skipif(not __import__('post_hf').BIN.exists(), reason='chưa cài HyperFrames ghim riêng')
def test_hf_render_draws_broll_and_reframed_clip(api, tmp_path):
    """Bản xuất qua HyperFrames: B-roll phủ đúng khoảng, clip có reframe vẫn là file phái sinh như xem trước."""
    client, server = api
    red = make(tmp_path / 'red.mp4', 'color=c=red:s=180x320', 'sine=frequency=330', 3.0)
    green = make(tmp_path / 'green.mp4', 'color=c=0x00ff00:s=180x320', None, 2.0)
    eid = edit_with(client, red)
    r = ops(client, eid, {'op': 'broll.add', 't0': 1.0, 't1': 2.0, 'src': str(green)},
            {'op': 'clip.reframe', 'index': 0, 'scale': 1.1})
    assert r.status_code == 200, r.text
    out = render(client, server, eid)
    assert abs(server.probe_duration(out) - 3.0) <= 0.1
    r0, g0, _ = rgb_at(out, 0.5, 100, 200)
    r1, g1, _ = rgb_at(out, 1.5, 100, 200)
    assert r0 > 180 and g0 < 80, (r0, g0)  # clip chính đỏ
    assert g1 > 180 and r1 < 80, (r1, g1)  # B-roll xanh phủ trong [1, 2]
