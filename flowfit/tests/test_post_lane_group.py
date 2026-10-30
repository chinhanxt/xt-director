"""#175: khối giữ hàng con (lane) đã kéo tới; ops gửi kèm group hoàn tác một lần; thời lượng ô Nguồn qua API."""
import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import post_edit  # noqa: E402
import post_hf  # noqa: E402
from test_post_edit import clip, make_app, server  # noqa: E402,F401  (fixture server)


def new_edit(client) -> str:
    r = client.post('/api/post/edits', json={'clips': []})
    assert r.status_code == 200, r.text
    return r.json()['id']


def post(client, eid, ops, **extra):
    r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': ops, 'by': 'user', **extra})
    assert r.status_code == 200, r.text
    return r.json()


def test_lane_is_kept_on_text_fx_sound_overlay_and_dropped_when_unset(server):  # noqa: F811
    with TestClient(make_app(server)) as client:
        eid = new_edit(client)
        e = post(client, eid, [{'op': 'text.add', 't0': 0, 't1': 1, 'text': 'A'},
                               {'op': 'fx.add', 't0': 0, 't1': 1, 'block': 'flash'}])
        assert 'lane' not in e['texts'][0] and 'lane' not in e['fx'][0]  # chưa đặt: edit.json giữ dạng cũ
        e = post(client, eid, [{'op': 'text.update', 'index': 0, 'lane': 1}, {'op': 'fx.update', 'index': 0, 'lane': 2}])
        assert e['texts'][0]['lane'] == 1 and e['fx'][0]['lane'] == 2
        assert client.get(f'/api/post/edits/{eid}').json()['texts'][0]['lane'] == 1  # tải lại vẫn ở hàng con 2
        s = post_edit.Sound(src='x', lane=1)
        o = post_edit.Overlay(src='a.png', t0=0, t1=1, lane=3)
        assert s.model_dump()['lane'] == 1
        assert o.model_dump()['lane'] == 3
        assert 'lane' not in post_edit.Sound(src='x').model_dump() and 'lane' not in post_edit.Overlay(src='a', t0=0, t1=1).model_dump()
        for op in ('audio.update', 'overlay.update'):
            post_edit.OP.validate_python({'op': op, 'index': 0, 'lane': 1})


def test_group_undoes_in_one_step_and_plain_ops_still_one_by_one(server):  # noqa: F811
    with TestClient(make_app(server)) as client:
        eid = new_edit(client)
        before = post(client, eid, [{'op': 'text.add', 't0': 0, 't1': 1, 'text': 'A'}])
        moved = post(client, eid, [{'op': 'track.add', 'kind': 'text'}, {'op': 'text.update', 'index': 0, 'track': 'text-2'}],
                     group='g1')
        assert moved['texts'][0]['track'] == 'text-2'
        # lô thứ hai cùng group (ví dụ gọn track cũ gửi sau) vẫn thuộc nhóm
        post(client, eid, [{'op': 'text.update', 'index': 0, 'lane': 0}], group='g1')
        undone = post(client, eid, [{'op': 'undo'}])
        assert {k: v for k, v in undone.items() if k != 'rev'} == {k: v for k, v in before.items() if k != 'rev'}
        # thao tác không group: hoàn tác từng cái như cũ
        post(client, eid, [{'op': 'text.add', 't0': 1, 't1': 2, 'text': 'B'}, {'op': 'text.add', 't0': 2, 't1': 3, 'text': 'C'}])
        assert [t['text'] for t in post(client, eid, [{'op': 'undo'}])['texts']] == ['A', 'B']
        assert [t['text'] for t in post(client, eid, [{'op': 'undo'}])['texts']] == ['A']
        r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'undo'}, {'op': 'undo'}]})
        assert r.status_code == 422  # nhóm g1 đã lùi, chỉ còn text.add 'A' → lùi 2 lần là quá


def test_op_event_carries_group(server):  # noqa: F811
    with TestClient(make_app(server)) as client:
        eid = new_edit(client)
        post(client, eid, [{'op': 'track.add', 'kind': 'fx'}], group='kk')
        lines = (server.DATA / 'post' / eid / 'events.jsonl').read_text().splitlines()
        assert '"group": "kk"' in lines[-1]


def test_render_lanes_respect_pinned_lane_and_compact_empty_ones():
    # 0 và 1 trùng giờ; 2 không trùng ai nhưng được ghim hàng 1 → ở hàng 1
    assert post_hf.lanes([(0, 0, 2, None), (1, 1, 3, None), (2, 4, 5, 1)]) == {0: 0, 1: 1, 2: 1}
    # ghim hàng 5 mà hàng 1–4 trống → gọn về hàng 1
    assert post_hf.lanes([(0, 0, 2, None), (1, 3, 4, 5)]) == {0: 0, 1: 1}
    # ghim trùng giờ với khối đã ở hàng đó → tự xếp lại
    assert post_hf.lanes([(0, 0, 2, 0), (1, 1, 3, 0)]) == {0: 0, 1: 1}
    assert post_hf.lanes([(0, 0, 2), (1, 1, 3)]) == {0: 0, 1: 1}  # dạng cũ 3 phần tử


def test_durations_api_measures_each_source_once_and_caches_next_to_posters(server, tmp_path):  # noqa: F811
    a, b = tmp_path / 'a.mp4', tmp_path / 'b.mp4'
    clip(a, 1.5, 'red')
    clip(b, 2.25, 'blue')
    with TestClient(make_app(server)) as client:
        r = client.get('/api/post/durations', params=[('src', str(a)), ('src', str(b)), ('src', str(tmp_path / 'khong.mp4'))])
        assert r.status_code == 200, r.text
        d = r.json()
        assert abs(d[str(a)] - 1.5) < 0.1 and abs(d[str(b)] - 2.25) < 0.1 and d[str(tmp_path / 'khong.mp4')] is None
        cached = list((server.DATA / 'posters').glob('*.dur'))
        assert len(cached) == 2
        mt = cached[0].stat().st_mtime_ns
        assert client.get('/api/post/durations', params={'src': str(a)}).json()[str(a)] == d[str(a)]
        assert cached[0].stat().st_mtime_ns == mt
