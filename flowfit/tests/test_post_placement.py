"""#154: khung đặt {x, y, w, h, rot} cho hiệu ứng / chữ / lớp chồng, track hiệu ứng + dòng con trùng giờ, composition
đặt theo khung (xem trước = bản xuất)."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import post_edit  # noqa: E402
import post_hf  # noqa: E402
import post_render  # noqa: E402
from test_post_edit import make_app, server  # noqa: E402,F401  (fixture server)
from test_post_preview_audio import new_edit, ops, silent_clip  # noqa: E402
from test_post_tracks import bad  # noqa: E402
from test_post_agent import fakes  # noqa: E402,F401  (fixture: phân tích / agy giả)

FIX = Path(__file__).resolve().parent / 'fixtures'
needs_cli = pytest.mark.skipif(not post_hf.BIN.exists(), reason='chưa cài HyperFrames ghim riêng (cd flowfit/hf && npm ci)')


@pytest.fixture
def api(server):  # noqa: F811
    post_render.SPANS.clear()
    with TestClient(make_app(server)) as client:
        yield client, server


@pytest.fixture
def clips(tmp_path):
    paths = [tmp_path / 'a.mp4', tmp_path / 'b.mp4']
    silent_clip(paths[0], 3.0, 'gray')
    silent_clip(paths[1], 3.0, 'gray')
    return paths


# --- mô hình + ops ---

def test_fx_update_box_is_saved_out_of_range_is_422_and_undo_restores(api, clips):
    client, _ = api
    eid = new_edit(client, clips)
    e = ops(client, eid, {'op': 'fx.add', 't0': 0.5, 't1': 2.0, 'block': 'fx-circle'})
    assert 'box' not in e['fx'][0] and e['fx'][0]['track'] == 'fx-1'
    box = {'x': 0.3, 'y': 0.4, 'w': 0.3, 'h': 0.12, 'rot': 15}
    e = ops(client, eid, {'op': 'fx.update', 'index': 0, 'box': box})
    assert e['fx'][0]['box'] == box
    for wrong in ({'x': 1.2, 'y': 0.4, 'w': 0.3, 'h': 0.1}, {'x': 0.3, 'y': -0.1, 'w': 0.3, 'h': 0.1},
                  {'x': 0.3, 'y': 0.4, 'w': 0, 'h': 0.1}, {'x': 0.3, 'y': 0.4, 'w': 0.3, 'h': 0.1, 'rot': 400}):
        r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'fx.update', 'index': 0, 'box': wrong}]})
        assert r.status_code == 422, (wrong, r.text)
    e = ops(client, eid, {'op': 'fx.update', 'index': 0, 'box': {**box, 'x': 0.6}}, {'op': 'undo'})
    assert e['fx'][0]['box'] == box
    e = ops(client, eid, {'op': 'text.add', 't0': 0, 't1': 1, 'text': 'Hook', 'pos': 'top'})
    e = ops(client, eid, {'op': 'text.update', 'index': 0, 'box': {'x': 0.5, 'y': 0.12, 'w': 0.8, 'h': 0.08}})
    assert e['texts'][0]['box']['y'] == 0.12


def test_fx_tracks_add_move_and_remove(api, clips):
    client, _ = api
    eid = new_edit(client, clips)
    e = ops(client, eid, {'op': 'track.add', 'kind': 'fx'},
            {'op': 'fx.add', 't0': 0, 't1': 1, 'block': 'fx-circle', 'track': 'fx-2'},
            {'op': 'fx.add', 't0': 0, 't1': 1, 'block': 'fx-arrow'})
    assert [(t['id'], t['name']) for t in e['tracks'] if t['kind'] == 'fx'] == [('fx-1', 'Hiệu ứng'), ('fx-2', 'Hiệu ứng 2')]
    assert [f['track'] for f in e['fx']] == ['fx-2', 'fx-1']
    e = ops(client, eid, {'op': 'fx.update', 'index': 0, 'track': 'fx-1'})
    assert e['fx'][0]['track'] == 'fx-1'
    assert 'không phải track hiệu ứng' in bad(client, eid, {'op': 'fx.update', 'index': 0, 'track': 'audio-1'})
    e = ops(client, eid, {'op': 'fx.update', 'index': 1, 'track': 'fx-2'}, {'op': 'track.remove', 'id': 'fx-2'})
    assert [f['block'] for f in e['fx']] == ['fx-circle']


def test_overlay_box_maps_to_center_width_and_rotation(api, clips, tmp_path):
    client, _ = api
    eid = new_edit(client, clips)
    img = tmp_path / 'tui.png'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=yellow:s=200x200', '-frames:v', '1',
                    str(img)], check=True)
    e = ops(client, eid, {'op': 'overlay.add', 'src': str(img), 't0': 0, 't1': 1},
            {'op': 'overlay.update', 'index': 0, 'box': {'x': 0.25, 'y': 0.7, 'w': 0.3, 'h': 0.17, 'rot': -10}})
    o = e['overlays'][0]
    assert (o['x'], o['y'], o['w'], o['rot']) == (0.25, 0.7, 0.3, -10)
    doc, _ = post_hf.composition(post_edit.Edit.model_validate(e), 3.0)
    assert 'transform: translate(-50%, -50%) rotate(-10deg)' in doc


def test_old_sound_routes_music_and_sfx_to_separate_tracks(api, clips):
    """người dùng 29/10: chime CTA đè khối nhạc trên cùng track. Bản dựng mới: nhạc track Nhạc, SFX track Hiệu ứng âm thanh."""
    client, _ = api
    eid = new_edit(client, clips)
    e = ops(client, eid, {'op': 'audio.set', 'music': 'music-calm-loop', 'chime': True},
            {'op': 'audio.add', 'src': 'bell-ding', 't0': 1.0}, {'op': 'sfx.add', 'id': 'pop-1', 'at': 2.0})
    assert {s['src']: s['track'] for s in e['sounds']} == {
        'music-calm-loop': 'audio-1', 'cash-register-cha-ching': 'audio-2', 'bell-ding': 'audio-2', 'pop-1': 'audio-2'}


def test_edit_of_143_without_fx_track_gets_one_after_video():
    e = post_edit.Edit.model_validate({'id': '0123456789', 'tracks': [
        {'id': 'text-1', 'kind': 'text'}, {'id': 'video', 'kind': 'video'}, {'id': 'audio-1', 'kind': 'audio'}],
        'fx': [{'t0': 0, 't1': 1, 'block': 'fx-circle'}]})
    assert [t.id for t in e.tracks] == ['text-1', 'video', 'fx-1', 'audio-1'] and e.fx[0].track == 'fx-1'
    assert len(post_edit.Edit.model_validate(post_edit.dump(e)).tracks) == 4  # mở lại: không thêm lần hai


# --- composition ---

def test_edit_without_box_builds_the_same_html_as_before():
    """Bản dựng cũ (không box, hiệu ứng không trùng giờ): index.html giống từng byte bản trước #154."""
    e = post_edit.Edit.model_validate(json.loads((FIX / 'edit-no-box.json').read_text()))
    doc, _ = post_hf.composition(e, 6.0, 0.5, warn=lambda m: None)
    assert doc == (FIX / 'composition-no-box.html').read_text()


def test_lanes_stack_overlapping_items_and_upper_lane_draws_on_top():
    assert post_hf.lanes([(0, 0, 10), (1, 2, 4), (2, 3, 5), (3, 4.5, 6)]) == {0: 0, 1: 1, 2: 2, 3: 1}
    e = post_edit.Edit.model_validate({'id': '0123456789', 'fx': [
        {'t0': 0, 't1': 10, 'block': 'fx-film-grain'}, {'t0': 2, 't1': 4, 'block': 'fx-circle'},
        {'t0': 3, 't1': 5, 'block': 'fx-arrow'}]})
    assert post_hf.fx_order(e) == [2, 1, 0]  # dòng 2 vẽ trước (dưới), dòng 0 vẽ sau cùng (trên)
    e.tracks.insert(3, post_edit.Track(id='fx-2', kind='fx', name='Hiệu ứng 2'))
    e.fx[0].track = 'fx-2'  # track hiệu ứng thứ hai nằm dưới track đầu
    assert post_hf.fx_order(e)[0] == 0
    e.tracks[3].muted = True
    assert 0 not in post_hf.fx_order(e)


def test_fx_with_box_wraps_block_and_fullframe_ignores_box():
    e = post_edit.Edit.model_validate({'id': '0123456789', 'fx': [
        {'t0': 0, 't1': 2, 'block': 'fx-circle', 'box': {'x': 0.3, 'y': 0.4, 'w': 0.3, 'h': 0.111, 'rot': 0}},
        {'t0': 0, 't1': 2, 'block': 'fx-vignette', 'box': {'x': 0.3, 'y': 0.4, 'w': 0.3, 'h': 0.1}}]})
    doc, _ = post_hf.composition(e, 3.0)
    assert '<div id="fxbox-0" class="fxbox"' in doc and 'id="fxbox-1"' not in doc
    meta = post_hf.block_meta()
    assert meta['fx-circle']['box'] and meta['fx-vignette']['fullframe'] and meta['fx-circle']['name'] == 'Vòng khoanh'
    lib = json.loads(post_hf.LIBRARY.read_text())['items']
    fx = [it for it in lib if it.get('tab') == 'hieu-ung']
    assert all(bool(it.get('box')) != bool(it.get('fullframe')) for it in fx)  # mỗi hiệu ứng: có chỗ hoặc toàn khung


def red_box(png: Path) -> tuple[float, float, float, float]:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(png), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True, check=True).stdout
    img = np.frombuffer(raw, np.uint8).reshape(960, 540, 3).astype(int)
    ys, xs = np.nonzero((img[..., 0] > 170) & (img[..., 1] < 110) & (img[..., 2] < 140))
    assert len(xs) > 200, 'không thấy vòng khoanh đỏ'
    return ((xs.min() + xs.max()) / 2 / 540, (ys.min() + ys.max()) / 2 / 960, (xs.max() - xs.min()) / 540,
            (ys.max() - ys.min()) / 960)


@pytest.mark.slow
@needs_cli
def test_draft_render_places_fx_circle_on_its_box(tmp_path, clips):
    """fx-circle box (x 0.3, y 0.4, w 0.3): vòng đỏ trên khung render nháp đúng chỗ ±2%."""
    nat = post_hf.block_meta()['fx-circle']['box']
    box = {'x': 0.3, 'y': 0.4, 'w': 0.3, 'h': round(0.3 * nat['h'] / nat['w'], 4)}
    e = post_edit.Edit.model_validate({'id': 'abcdef0123', 'clips': [{'src': str(clips[0]), 'in': 0, 'out': 3, 'dur': 3}],
                                       'fx': [{'t0': 0.2, 't1': 2.8, 'block': 'fx-circle', 'box': box}]})
    project = post_hf.build(e, clips[0], 3.0, tmp_path / 'hf', scale=post_hf.DRAFT_SCALE, warn=lambda m: None)
    out = post_hf.render(project, tmp_path / 'nhap.mp4', True, lambda *a: None)
    png = tmp_path / 'khung.png'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', '1.5', '-i', str(out), '-frames:v', '1', str(png)], check=True)
    x, y, w, h = red_box(png)
    assert abs(x - 0.3) <= 0.02 and abs(y - 0.4) <= 0.02 and abs(w - 0.3) <= 0.02, (x, y, w, h)


# --- agent đặt vị trí (skills/post/placement.md) ---

import placement  # noqa: E402

PRODUCT = (200, 300, 130, 160)  # x, y, w, h (px trên khung 360×640): "sản phẩm" cam trên nền xám, tự dựng
TRUTH = {'x0': 200 / 360, 'y0': 300 / 640, 'x1': 330 / 360, 'y1': 460 / 640}


def product_clip(path: Path, seconds: float = 4.0):
    x, y, w, h = PRODUCT
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i',
                    f'color=c=gray:s=360x640:r=24:d={seconds},drawbox=x={x}:y={y}:w={w}:h={h}:color=orange:t=fill',
                    '-f', 'lavfi', '-i', f'sine=frequency=220:sample_rate=48000:duration={seconds}', '-shortest',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(path)], check=True)


def iou(box: dict, b: dict) -> float:
    a = {'x0': box['x'] - box['w'] / 2, 'x1': box['x'] + box['w'] / 2, 'y0': box['y'] - box['h'] / 2,
         'y1': box['y'] + box['h'] / 2}
    ix = max(0.0, min(a['x1'], b['x1']) - max(a['x0'], b['x0']))
    iy = max(0.0, min(a['y1'], b['y1']) - max(a['y0'], b['y0']))
    inter = ix * iy
    area = lambda r: (r['x1'] - r['x0']) * (r['y1'] - r['y0'])  # noqa: E731
    return inter / (area(a) + area(b) - inter)


def test_sentences_are_parsed_into_object_asks_and_moves():
    assert placement.object_ask('khoanh tròn vào sản phẩm') == ('fx-circle', 'sản phẩm')
    assert placement.object_ask('khoanh vào cái bikini nha') == ('fx-circle', 'bikini')
    assert placement.object_ask('mũi tên chỉ vào túi') == ('fx-arrow', 'túi')
    assert placement.object_ask('khoanh to hơn') is None and placement.object_ask('thêm nhạc vui') is None
    assert placement.moves('dời chữ lên góc trên phải') == ['top-right']
    assert placement.moves('to hơn chút') == ['bigger'] and placement.moves('nhỏ lại') == ['smaller']
    assert placement.moves('dời chữ lên trên') == ['up'] and placement.moves('thêm nhạc') == []
    b = placement.nudge({'x': 0.5, 'y': 0.5, 'w': 0.3, 'h': 0.1, 'rot': 0}, ['top-right'])
    assert b['y'] - b['h'] / 2 >= placement.SAFE['top'] - 1e-6 and b['x'] + b['w'] / 2 <= placement.SAFE['right'] + 1e-6
    low = placement.nudge({'x': 0.5, 'y': 0.5, 'w': 0.3, 'h': 0.1, 'rot': 0}, ['bottom-right'])
    assert low['x'] + low['w'] / 2 <= placement.SAFE['rail'] + 1e-6  # tránh cột nút TikTok bên phải
    assert low['y'] + low['h'] / 2 <= placement.SAFE['bottom'] + 1e-6


@pytest.fixture
def agent_api(server, fakes, monkeypatch, tmp_path):  # noqa: F811
    """Agent với 'model xem ảnh' giả: đọc đúng ảnh khung agent gửi, tìm vùng cam (thay model thật trong test)."""
    import post_agent
    seen = []

    async def locate(image, thing, model):
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(image), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                             capture_output=True, check=True).stdout
        img = np.frombuffer(raw, np.uint8).reshape(640, 360, 3).astype(int)
        ys, xs = np.nonzero((img[..., 0] > 200) & (img[..., 1] > 100) & (img[..., 1] < 200) & (img[..., 2] < 80))
        seen.append(thing)
        return {'x0': xs.min() / 360, 'y0': ys.min() / 640, 'x1': (xs.max() + 1) / 360, 'y1': (ys.max() + 1) / 640}

    monkeypatch.setattr(post_agent, 'locate', locate)
    monkeypatch.setattr(post_agent, 'PAUSE', 0.01)
    a = tmp_path / 'sp.mp4'
    product_clip(a)
    with TestClient(make_app(server)) as client:
        r = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]})
        yield client, server, r.json()['id'], seen


def chat(client, server, eid, text, at=None, n=1, model=None):
    from test_post_agent import wait_agent
    body = {'text': text} if at is None else {'text': text, 'at': at}
    if model:
        body['model'] = model
    assert client.post(f'/api/post/edits/{eid}/chat', json=body).status_code == 200
    wait_agent(server, eid, n)
    return client.get(f'/api/post/edits/{eid}').json()


def test_agent_circles_the_product_from_the_frame_and_moves_text_up(agent_api):
    client, server, eid, seen = agent_api
    e = chat(client, server, eid, 'khoanh tròn vào sản phẩm', at=1.0)
    assert seen == ['sản phẩm']
    f = e['fx'][0]
    assert f['block'] == 'fx-circle' and f['t0'] == 1.0 and iou(f['box'], TRUTH) >= 0.4, f
    (op,) = ops_of(server, eid)
    assert (op['op'], op['t0'], op['t1'], op['block'], op['box']) == ('fx.add', 1.0, 4.0, 'fx-circle', f['box'])
    # hiệu ứng đã có: câu chỉ vị trí đổi box, không xem ảnh
    e = chat(client, server, eid, 'vòng khoanh to hơn', at=1.5, n=2)
    assert e['fx'][0]['box']['w'] > f['box']['w'] and seen == ['sản phẩm']
    assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': [
        {'op': 'text.add', 't0': 0, 't1': 3, 'text': 'Ai dáng nhỏ coi nè', 'pos': 'center'}]}).is_success
    e = chat(client, server, eid, 'dời chữ lên trên', at=0.5, n=3)
    assert e['texts'][0]['box']['y'] < placement.TEXT_Y['center']


def test_agent_scans_whole_video_when_playhead_at_0(server, fakes, monkeypatch, tmp_path):  # noqa: F811
    """#168: đầu đọc 0, vật chỉ có ở ô 4–7 của lưới 8 ô → 1 lượt xem lưới, fx đặt đúng [t0, t1] + box."""
    import post_agent
    calls, single = [], []

    async def locate_grid(image, thing, n, model):
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(image), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                             capture_output=True, check=True).stdout
        w, h = post_agent.CELL
        cols = min(placement.GRID_COLS, n)
        img = np.frombuffer(raw, np.uint8).reshape(-(-n // cols) * h, cols * w, 3).astype(int)
        calls.append((thing, n))
        out = []
        for k in range(n):
            c = img[(k // cols) * h:(k // cols + 1) * h, (k % cols) * w:(k % cols + 1) * w]
            ys, xs = np.nonzero((c[..., 0] > 200) & (c[..., 1] > 100) & (c[..., 1] < 200) & (c[..., 2] < 80))
            if len(xs) > 50:
                out.append({'cell': k + 1, 'x0': xs.min() / w, 'y0': ys.min() / h, 'x1': (xs.max() + 1) / w,
                            'y1': (ys.max() + 1) / h})
        return out

    async def locate(image, thing, model):
        single.append(thing)
        return None

    monkeypatch.setattr(post_agent, 'locate_grid', locate_grid)
    monkeypatch.setattr(post_agent, 'locate', locate)
    a = tmp_path / 'giua.mp4'
    x, y, w, h = PRODUCT
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i',
                    f"color=c=gray:s=360x640:r=24:d=12,drawbox=x={x}:y={y}:w={w}:h={h}:color=orange:t=fill:"
                    "enable='between(t,4.5,10.5)'", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(a)], check=True)
    with TestClient(make_app(server)) as client:
        eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
        e = chat(client, server, eid, 'khoanh tròn vào bộ bikini', at=0)
    assert calls == [('bikini', 8)] and single == []
    f = e['fx'][0]
    assert (f['block'], f['t0'], f['t1']) == ('fx-circle', 4.5, 10.5) and iou(f['box'], TRUTH) >= 0.4, f
    say = json.loads((server.DATA / 'post' / eid / 'chat.json').read_text())[-1]['text']
    assert say == 'Đã khoanh bikini ở 4,5–10,5 s.', say
    # không thấy ở đâu: nói rõ, không đặt gì; lưới lấy lại từ cache
    calls.clear()
    monkeypatch.setattr(post_agent, 'locate_grid', lambda *a: _none())
    with TestClient(make_app(server)) as client:
        e = chat(client, server, eid, 'mũi tên chỉ vào túi', at=0, n=2)
    assert len(e['fx']) == 1
    assert 'Không thấy túi trong video' in json.loads((server.DATA / 'post' / eid / 'chat.json').read_text())[-1]['text']
    assert len(list((server.DATA / 'post' / eid).glob('placement-grid-*.jpg'))) == 1


async def _none():
    return []


def test_grid_span_picks_longest_run_and_times():
    assert placement.grid_times(12) == [0.75, 2.25, 3.75, 5.25, 6.75, 8.25, 9.75, 11.25]
    assert len(placement.grid_times(60)) == 16 and placement.grid_times(0.5) == [0.25]
    c = lambda k, x: {'cell': k, 'x0': x, 'y0': 0.2, 'x1': x + 0.2, 'y1': 0.4}  # noqa: E731
    t0, t1, b = placement.span([c(1, 0.1), c(4, 0.3), c(5, 0.5), c(6, 0.4)], 8, 12.0)
    assert (t0, t1) == (4.5, 9.0) and b == {'x0': 0.4, 'y0': 0.2, 'x1': 0.6, 'y1': 0.4}
    assert placement.span([], 8, 12.0) is None
    assert placement.valid_grid(8)({'cells': [{'cell': 2, 'box_2d': [500, 0, 400, 100]}]})  # ymin > ymax
    assert placement.valid_grid(8)({'cells': [{'cell': 2, 'x0': 0, 'y0': 0, 'x1': 1, 'y1': 1}]})  # thiếu box_2d
    assert placement.valid_grid(8)({'cells': []}) == []


def test_grid_box_2d_on_whole_image_maps_to_the_cell_under_its_center():
    """#174: lưới 13 ô (4 cột × 4 hàng); box_2d trên toàn ảnh → ô chứa tâm + toạ độ trong ô."""
    cells = placement.grid_cells([{'cell': 1, 'box_2d': [31, 18, 108, 133]},  # ô 1: y 0,125–0,43, x 0,074–0,53
                                  {'cell': 7, 'box_2d': [400, 570, 470, 740]},  # tâm ở hàng 2, cột 3 → ô 7
                                  {'cell': 14, 'box_2d': [800, 800, 900, 900]}], 13)  # ô 16 không có: bỏ
    assert cells == [{'cell': 1, 'x0': 0.072, 'y0': 0.124, 'x1': 0.532, 'y1': 0.432},
                     {'cell': 7, 'x0': 0.28, 'y0': 0.6, 'x1': 0.96, 'y1': 0.88}]
    assert placement.grid_shape(13) == (4, 4) and placement.grid_shape(3) == (3, 1)


def ops_of(server, eid) -> list[dict]:
    evs = [json.loads(x) for x in (server.DATA / 'post' / eid / 'events.jsonl').read_text().splitlines()]
    return [e['data']['op'] for e in evs if e['event'] == 'op' and e['data'].get('by') == 'agent']


def test_only_clear_placement_sentences_skip_the_model():
    for yes in ('dời chữ lên trên', 'vòng khoanh to hơn', 'tem sang góc trên phải', 'chữ hook nhỏ lại chút', 'dời chữ ra giữa'):
        assert placement.only_placement(yes), yes
    for no in ('nhạc nhỏ lại', 'to hơn', 'thêm chữ rồi dời lên trên', 'dời chữ lên trên và thêm nhạc', 'phụ đề to hơn'):
        assert not placement.only_placement(no), no
    assert placement.object_ask('khoanh vào túi rồi thêm nhạc') is None


def test_skill_select_picks_placement_and_agent_loads_it():
    """#161 bộ chọn chung: câu khoanh / chỉ / dời chọn skill placement (đứng đầu), agent nạp placement.md."""
    import post_agent
    import skill_select
    for q in ('khoanh tròn sản phẩm', 'mũi tên chỉ vào cái túi', 'dời chữ lên trên'):
        assert skill_select.select(q, 'hau-ky')['picks'][0]['key'] == 'post/placement', q
        assert post_agent.wants_placement(q)
    assert not post_agent.wants_placement('thêm nhạc vui')


def test_loading_warms_viewer_session_and_prebuilds_grid(server, fakes, monkeypatch, tmp_path):  # noqa: F811
    """#168: GET chat lúc nạp bản dựng mở sẵn phiên agy viewer + dựng sẵn lưới; câu khoanh đầu dùng lại lưới đó."""
    import time

    import agy_session
    import post_agent
    import skill_select
    warmed, built = [], []

    async def warm(models, agent='router'):
        warmed.append((tuple(models), agent))

    async def locate_grid(image, thing, n, model):
        built.append(image.stat().st_mtime_ns)
        return []

    real = post_agent._build_grid
    builds = []
    monkeypatch.setattr(post_agent, '_build_grid', lambda *a: (builds.append(1), real(*a)))
    monkeypatch.setattr(post_agent, 'live', lambda: True)
    monkeypatch.setattr(agy_session, 'warm', warm)
    monkeypatch.setattr(skill_select, 'select', lambda *a, **k: {'picks': []})
    monkeypatch.setattr(post_agent, 'locate_grid', locate_grid)
    a = tmp_path / 'sp.mp4'
    product_clip(a)
    with TestClient(make_app(server)) as client:
        eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
        assert client.get(f'/api/post/edits/{eid}/chat').is_success
        folder = server.DATA / 'post' / eid
        t0 = time.time()
        while not list(folder.glob('placement-grid-*.jpg')) and time.time() - t0 < 20:
            time.sleep(0.1)
        (grid,) = folder.glob('placement-grid-*.jpg')
        assert ((post_agent.POST_MODEL,), 'viewer') in warmed, warmed
        chat(client, server, eid, 'khoanh tròn vào sản phẩm', at=0)
    assert builds == [1] and built == [grid.stat().st_mtime_ns]


# --- #174: vòng khoanh bám vật theo cảnh (Fx.keys) ---

def kbox(x, y, w=0.3, h=0.2):
    return {'x': x, 'y': y, 'w': w, 'h': h, 'rot': 0.0}


def test_fx_keys_are_saved_sorted_box_only_update_drops_them_and_undo_restores(api, clips):
    client, _ = api
    eid = new_edit(client, clips)
    keys = [{'t': 4.0, 'box': kbox(0.7, 0.6), 'cut': True}, {'t': 0.5, 'box': kbox(0.3, 0.3)}]
    e = ops(client, eid, {'op': 'fx.add', 't0': 0.5, 't1': 5.5, 'block': 'fx-circle', 'box': kbox(0.3, 0.3), 'keys': keys})
    assert [k['t'] for k in e['fx'][0]['keys']] == [0.5, 4.0] and e['fx'][0]['keys'][1]['cut'] is True
    e = ops(client, eid, {'op': 'fx.update', 'index': 0, 'keys': keys[:1]})
    assert e['fx'][0]['keys'] == [{'t': 4.0, 'box': kbox(0.7, 0.6), 'cut': True}]
    e = ops(client, eid, {'op': 'fx.update', 'index': 0, 'box': kbox(0.5, 0.5)})  # box đứng yên: bỏ keys
    assert 'keys' not in e['fx'][0] and e['fx'][0]['box'] == kbox(0.5, 0.5)
    e = ops(client, eid, {'op': 'undo'})
    assert len(e['fx'][0]['keys']) == 1
    bad_key = {'t': 1, 'box': {'x': 1.3, 'y': 0.5, 'w': 0.3, 'h': 0.2}}
    r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'fx.update', 'index': 0, 'keys': [bad_key]}]})
    assert r.status_code == 422
    e = ops(client, eid, {'op': 'fx.add', 't0': 0, 't1': 1, 'block': 'fx-arrow'})
    assert 'keys' not in e['fx'][1]  # bản không keys: edit.json như cũ


def test_keys_slide_inside_a_shot_and_jump_at_clip_joins_and_cut_keys():
    keys = [{'t': 1.0, 'box': kbox(0.2, 0.2)}, {'t': 2.0, 'box': kbox(0.4, 0.2)},
            {'t': 4.0, 'box': kbox(0.8, 0.8)}, {'t': 8.0, 'box': kbox(0.5, 0.5), 'cut': True}]
    cuts = [3.0]  # nối clip ở 3 s
    at = lambda t: post_hf.box_at(keys, t, cuts)  # noqa: E731
    assert at(0.0)['x'] == 0.2 and abs(at(1.5)['x'] - 0.3) < 1e-9  # trước key đầu: key đầu; trong cảnh: trượt
    assert at(2.9)['x'] == 0.4 and at(3.0)['x'] == 0.8  # giữ tới chỗ nối rồi nhảy, không trượt qua cảnh khác
    assert at(7.9)['x'] == 0.8 and at(8.0)['x'] == 0.5 and at(30)['x'] == 0.5  # key cut: nhảy ở mốc của nó
    e = post_edit.Edit.model_validate({'id': '0123456789', 'clips': [
        {'src': 'a.mp4', 'in': 0, 'out': 3, 'dur': 3}, {'src': 'b.mp4', 'in': 0, 'out': 6, 'dur': 6}], 'joins': [{'type': 'cut'}],
        'fx': [{'t0': 0.5, 't1': 9, 'block': 'fx-circle', 'box': kbox(0.2, 0.2), 'keys': keys}]})
    assert post_hf.clip_cuts(e) == [3.0]
    doc, _ = post_hf.composition(e, 9.0)
    nat = post_hf.block_meta()['fx-circle']['box']
    assert '<div id="fxbox-0" class="fxbox"' in doc and 'transform: translate' not in doc.split('id="fxbox-0"')[1][:400]
    js = [x for x in doc.splitlines() if '"#fxbox-0"' in x]
    assert js[0].startswith('tl.set("#fxbox-0", {xPercent: ') and js[0].endswith(', 0.5);')
    assert js[1].startswith('tl.fromTo("#fxbox-0"') and 'duration: 1, ease: "none"' in js[1] and js[1].endswith(', 1);')
    assert js[2].startswith('tl.set("#fxbox-0"') and js[2].endswith(', 3);') and js[3].endswith(', 8);') and len(js) == 4
    assert f'xPercent: {post_hf.num((0.8 - nat["x"]) * 100)},' in js[2]


def test_circle_box_never_overflows_the_frame():
    for bbox in ({'x0': 0.55, 'y0': 0.4, 'x1': 1.0, 'y1': 0.97}, {'x0': 0.0, 'y0': 0.0, 'x1': 0.3, 'y1': 0.2},
                 {'x0': 0.0, 'y0': 0.0, 'x1': 1.0, 'y1': 1.0}, {'x0': 0.85, 'y0': 0.85, 'x1': 1.0, 'y1': 1.0}):
        for block in ('fx-circle', 'fx-spotlight', 'fx-arrow'):
            b = placement.box_around(block, bbox)
            assert b['x'] - b['w'] / 2 >= -1e-9 and b['x'] + b['w'] / 2 <= 1 + 1e-9, (block, bbox, b)
            assert b['y'] - b['h'] / 2 >= -1e-9 and b['y'] + b['h'] / 2 <= 1 + 1e-9, (block, bbox, b)


SCENES = ((0, 7, (30, 60, 110, 130)), (7, 14, (220, 420, 110, 130)), (14, 20, (120, 250, 110, 130)))  # px trên 360×640


def scenes_clip(path: Path):
    """Video tự dựng 20 s: 3 cảnh (nền khác màu), "sản phẩm" cam đổi chỗ mỗi cảnh."""
    draws = ','.join(f"drawbox=x={x}:y={y}:w={w}:h={h}:color=orange:t=fill:enable='between(t,{a},{b - 0.001})'"
                     for a, b, (x, y, w, h) in SCENES)
    bg = ','.join(f"drawbox=x=0:y=0:w=360:h=640:color={c}:t=fill:enable='between(t,{a},{b - 0.001})'"
                  for (a, b, _), c in zip(SCENES, ('gray', 'navy', 'darkgreen')))
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'color=c=gray:s=360x640:r=24:d=20,{bg},{draws}',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(path)], check=True)


def test_scan_builds_one_key_per_scene_cut_at_the_real_scene_change(server, fakes, monkeypatch, tmp_path):  # noqa: F811
    """#174: 1 lượt xem lưới (giả, đọc điểm ảnh) → vòng khoanh 1 key / cảnh, nhảy đúng chỗ cắt, IoU mỗi cảnh ≥ 0,4."""
    import post_agent
    calls = []

    async def locate_grid(image, thing, n, model):
        calls.append(model)
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(image), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                             capture_output=True, check=True).stdout
        w, h = post_agent.CELL
        cols = min(placement.GRID_COLS, n)
        img = np.frombuffer(raw, np.uint8).reshape(-(-n // cols) * h, cols * w, 3).astype(int)
        out = []
        for k in range(n):
            c = img[(k // cols) * h:(k // cols + 1) * h, (k % cols) * w:(k % cols + 1) * w]
            ys, xs = np.nonzero((c[..., 0] > 200) & (c[..., 1] > 100) & (c[..., 1] < 200) & (c[..., 2] < 80))
            if len(xs) > 50:
                out.append({'cell': k + 1, 'x0': xs.min() / w, 'y0': ys.min() / h, 'x1': (xs.max() + 1) / w,
                            'y1': (ys.max() + 1) / h})
        return out

    monkeypatch.setattr(post_agent, 'locate_grid', locate_grid)
    a = tmp_path / 'ba-canh.mp4'
    scenes_clip(a)
    with TestClient(make_app(server)) as client:
        eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
        e = chat(client, server, eid, 'khoanh tròn vào sản phẩm', at=0, model='gemini-3.8-flash-medium')
    assert calls == [post_agent.BBOX_MODEL]  # model chat nặng không dùng cho bbox
    f = e['fx'][0]
    assert (f['t0'], f['t1']) == (0.0, 20.0) and len(f['keys']) == 3, f
    assert [k['t'] for k in f['keys']] == [0.0, 7.0, 14.0] and [k.get('cut') for k in f['keys']] == [False, True, True]
    keys = post_edit.Edit.model_validate(e).fx[0].keys
    for a0, b0, (x, y, w, h) in SCENES:
        truth = {'x0': x / 360, 'y0': y / 640, 'x1': (x + w) / 360, 'y1': (y + h) / 640}
        box = post_hf.box_at(keys, (a0 + b0) / 2)
        assert iou(box, truth) >= 0.4, (a0, box, truth)
        assert box['x'] + box['w'] / 2 <= 1 and box['y'] + box['h'] / 2 <= 1


def test_moving_a_keyed_circle_moves_every_key():
    e = post_edit.Edit.model_validate({'id': '0123456789', 'fx': [
        {'t0': 0, 't1': 9, 'block': 'fx-circle', 'box': kbox(0.3, 0.3),
         'keys': [{'t': 0, 'box': kbox(0.3, 0.3)}, {'t': 5, 'box': kbox(0.6, 0.6), 'cut': True}]}]})
    import asyncio
    (op,), _ = asyncio.run(placement.plan(e, 'vòng khoanh to hơn', 1.0, None, None))
    assert op['box']['w'] > 0.3 and len(op['keys']) == 2 and op['keys'][1]['cut'] is True
    assert op['keys'][1]['box']['w'] == op['box']['w'] and op['keys'][1]['box']['x'] == 0.6


@pytest.mark.slow
@needs_cli
def test_draft_render_moves_keyed_circle_to_each_scene(tmp_path, clips):
    """#174: vòng khoanh có keys: render nháp thấy vòng đỏ ở chỗ cảnh 1 rồi nhảy sang chỗ cảnh 2 sau chỗ nối clip."""
    nat = post_hf.block_meta()['fx-circle']['box']
    h = round(0.3 * nat['h'] / nat['w'], 4)
    keys = [{'t': 0.2, 'box': {'x': 0.3, 'y': 0.3, 'w': 0.3, 'h': h}}, {'t': 4.0, 'box': {'x': 0.65, 'y': 0.65, 'w': 0.3, 'h': h}}]
    e = post_edit.Edit.model_validate({'id': 'abcdef0123', 'joins': [{'type': 'cut'}], 'clips': [
        {'src': str(clips[0]), 'in': 0, 'out': 3, 'dur': 3}, {'src': str(clips[1]), 'in': 0, 'out': 3, 'dur': 3}],
        'fx': [{'t0': 0.2, 't1': 5.8, 'block': 'fx-circle', 'box': keys[0]['box'], 'keys': keys}]})
    base = tmp_path / 'base.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(clips[0]), '-i', str(clips[1]), '-filter_complex',
                    '[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]', '-map', '[v]', '-map', '[a]', str(base)], check=True)
    project = post_hf.build(e, base, 6.0, tmp_path / 'hf', scale=post_hf.DRAFT_SCALE, warn=lambda m: None)
    out = post_hf.render(project, tmp_path / 'nhap.mp4', True, lambda *a: None)
    for t, want in ((2.0, 0.3), (4.5, 0.65)):  # 2,0 s: cảnh 1 (trượt chưa bắt đầu); 4,5 s: đã nhảy qua chỗ nối 3 s
        png = tmp_path / f'k{t}.png'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(t), '-i', str(out), '-frames:v', '1', str(png)], check=True)
        x, y, w, _ = red_box(png)
        assert abs(x - want) <= 0.02 and abs(y - want) <= 0.02 and abs(w - 0.3) <= 0.02, (t, x, y, w)


def test_single_frame_asks_light_model_for_box_2d_and_maps_it(server, fakes, monkeypatch, tmp_path):  # noqa: F811
    """#174: đầu đọc > 0 → một khung qua agy viewer (giả) bằng BBOX_MODEL dù model chat nặng; box_2d 0–1000 trên toàn
    ảnh → box đúng vật (IoU ≥ 0,4) và trong khung; trả sai định dạng thì hỏi lại kèm lỗi."""
    import agy_session
    import post_agent
    asks = []

    async def ask_files(prompt, files, model, timeout=None, agent='viewer'):
        asks.append((prompt, model))
        if len(asks) == 1:
            return '```json\n{"found": true, "x0": 0.5, "y0": 0.4, "x1": 0.9, "y1": 0.7}\n```'  # kiểu cũ: phải hỏi lại
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(files['khung.jpg']), '-f', 'rawvideo', '-pix_fmt',
                              'rgb24', '-'], capture_output=True, check=True).stdout
        img = np.frombuffer(raw, np.uint8).reshape(640, 360, 3).astype(int)
        ys, xs = np.nonzero((img[..., 0] > 200) & (img[..., 1] > 100) & (img[..., 1] < 200) & (img[..., 2] < 80))
        box = [round(ys.min() / 640 * 1000), round(xs.min() / 360 * 1000), round((ys.max() + 1) / 640 * 1000),
               round((xs.max() + 1) / 360 * 1000)]
        return '```json\n' + json.dumps({'found': True, 'box_2d': box}) + '\n```'

    monkeypatch.setattr(agy_session, 'ask_files', ask_files)
    monkeypatch.setattr(post_agent, 'PAUSE', 0.01)
    a = tmp_path / 'sp.mp4'
    product_clip(a)
    with TestClient(make_app(server)) as client:
        eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}]}).json()['id']
        e = chat(client, server, eid, 'khoanh tròn vào sản phẩm', at=1.0, model='gemini-3.8-flash-medium')
    assert [m for _, m in asks] == [post_agent.BBOX_MODEL] * 2
    assert 'box_2d' in asks[0][0] and 'box_2d' in asks[1][0] and 'LẦN TRƯỚC BẠN TRẢ SAI' in asks[1][0]
    f = e['fx'][0]
    assert (f['block'], f['t0']) == ('fx-circle', 1.0) and iou(f['box'], TRUTH) >= 0.4, f
    assert f['box']['x'] + f['box']['w'] / 2 <= 1 and f['box']['y'] + f['box']['h'] / 2 <= 1
    assert placement.frame_bbox({'found': False}) is None
    assert placement.valid_bbox({'found': True, 'box_2d': [500, 0, 400, 100]})


# --- #182: vòng khoanh theo keys trên clip thật ---

def test_block_compositions_read_duration_the_preview_runtime_renamed():
    """#182: runtime xem trước đổi data-duration của host thành data-hf-authored-duration trước khi chạy script khối;
    khối đọc cả hai, không thì vòng khoanh dài hơn mặc định (3 s) mờ hẳn giữa chừng trên xem trước."""
    for p in sorted((post_hf.HF / 'compositions').glob('*.html')):
        src = p.read_text()
        if 'getAttribute("data-duration")' in src:
            assert 'getAttribute("data-hf-authored-duration")' in src, p.name


def test_grid_drops_cells_whose_box_is_near_the_whole_frame_or_tiny():
    """#182: ô model trả box gần cả khung (w hoặc h > 0,9) hoặc vật quá nhỏ: bỏ, không khoanh cả khung."""
    n = 4  # 4 cột × 1 hàng: box_2d x theo cột, y = cả ô
    cells = placement.grid_cells([{'cell': 1, 'box_2d': [300, 50, 600, 200]},  # ô 1: vừa
                                  {'cell': 2, 'box_2d': [0, 252, 1000, 498]},  # ô 2: gần cả khung
                                  {'cell': 3, 'box_2d': [100, 510, 700, 740]},  # ô 3: rộng 0,92
                                  {'cell': 4, 'box_2d': [500, 800, 510, 803]}], n)  # ô 4: quá nhỏ
    assert [c['cell'] for c in cells] == [1], cells


def test_track_splits_into_segments_where_the_object_is_missing():
    """#182: đoạn ô không có vật thì vòng ẩn: mỗi đoạn ô liền nhau có vật (≥ 2 ô, hoặc đoạn dài nhất) là một hiệu ứng."""
    c = lambda k, x: {'cell': k, 'x0': x, 'y0': 0.5, 'x1': x + 0.2, 'y1': 0.7}  # noqa: E731
    segs = placement.tracks([c(1, 0.5), c(2, 0.5), c(3, 0.5), c(6, 0.2), c(7, 0.2), c(9, 0.6)], 10, 15.0, 'fx-circle')
    assert [(t0, t1) for t0, t1, _, _ in segs] == [(0.0, 4.5), (7.5, 10.5)]  # ô 9 lẻ một mình: bỏ
    assert segs[1][2]['x'] == segs[1][3][0]['box']['x'] and abs(segs[1][2]['x'] - 0.3) < 0.01
    assert placement.tracks([], 10, 15.0, 'fx-circle') == []
    assert [(t0, t1) for t0, t1, _, _ in placement.tracks([c(4, 0.5)], 10, 15.0, 'fx-circle')] == [(4.5, 6.0)]


def test_plan_adds_one_circle_per_segment():
    import asyncio
    e = post_edit.Edit.model_validate({'id': '0123456789'})
    segs = [(0.0, 4.5, kbox(0.6, 0.6), [{'t': 0.0, 'box': kbox(0.6, 0.6)}]),
            (7.5, 10.5, kbox(0.3, 0.6), [{'t': 7.5, 'box': kbox(0.3, 0.6)}])]

    async def scan(thing, block):
        return segs

    ops, say = asyncio.run(placement.plan(e, 'khoanh tròn vào bikini', 0, None, None, scan))
    assert [(o['op'], o['t0'], o['t1'], o['box']['x']) for o in ops] == [('fx.add', 0.0, 4.5, 0.6), ('fx.add', 7.5, 10.5, 0.3)]
    assert say == 'Đã khoanh bikini ở 0,0–4,5 s, 7,5–10,5 s.', say


def test_circle_box_keeps_a_sane_aspect_around_tall_or_wide_objects():
    """#182: vòng khoanh quanh vật cao / dẹt: tỉ lệ co giãn dọc / ngang so với hình tự nhiên ≤ ASPECT (nới cạnh ngắn,
    vật vẫn nằm trong box), không méo thành vệt dài."""
    nat = post_hf.block_meta()['fx-circle']['box']
    for bbox in ({'x0': 0.6, 'y0': 0.45, 'x1': 0.85, 'y1': 0.95}, {'x0': 0.1, 'y0': 0.5, 'x1': 0.9, 'y1': 0.56},
                 {'x0': 0.4, 'y0': 0.1, 'x1': 0.48, 'y1': 0.6}):
        b = placement.box_around('fx-circle', bbox)
        sx, sy = b['w'] / nat['w'], b['h'] / nat['h']
        assert 1 / placement.ASPECT - 0.01 <= sy / sx <= placement.ASPECT + 0.01, (bbox, b, sy / sx)
        assert b['x'] - b['w'] / 2 <= bbox['x0'] + 1e-3 and b['x'] + b['w'] / 2 >= bbox['x1'] - 1e-3, (bbox, b)
        assert b['y'] - b['h'] / 2 <= bbox['y0'] + 1e-3 and b['y'] + b['h'] / 2 >= bbox['y1'] - 1e-3, (bbox, b)
