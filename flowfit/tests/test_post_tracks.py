"""Timeline nhiều track (#143): tracks, mục tiếng, lớp chồng; chuyển bản dựng cũ; ops track.* / audio.* / overlay.*;
bản xuất trộn theo mục tiếng (âm lượng, vị trí) và composition có lớp chồng."""
import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import post_edit  # noqa: E402
import post_render  # noqa: E402
from test_post_edit import make_app, server  # noqa: E402,F401  (fixture server)
from test_post_preview_audio import SR, db, fake_whisper, mix, new_edit, ops, pcm, silent_clip  # noqa: E402


@pytest.fixture
def api(server, monkeypatch):  # noqa: F811
    post_render.SPANS.clear()
    with TestClient(make_app(server)) as client:
        yield client, server


@pytest.fixture
def clips(tmp_path):
    paths = [tmp_path / 'a.mp4', tmp_path / 'b.mp4']
    silent_clip(paths[0], 3.0, 'red')
    silent_clip(paths[1], 3.0, 'blue')
    return paths


def bad(client, eid: str, *items) -> str:
    r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': list(items)})
    assert r.status_code == 422, r.text
    return r.json()['detail']


# --- mô hình + chuyển bản dựng cũ ---

def test_new_edit_has_default_tracks():
    e = post_edit.Edit(id='0123456789')
    # #154: hiệu ứng có track riêng; nhạc nền và hiệu ứng âm thanh hai track riêng như CapCut
    assert [(t.id, t.kind, t.name) for t in e.tracks] == [
        ('text-1', 'text', 'Chữ'), ('video', 'video', 'Video'), ('fx-1', 'fx', 'Hiệu ứng'), ('audio-1', 'audio', 'Nhạc'),
        ('audio-2', 'audio', 'Hiệu ứng âm thanh')]
    assert e.sounds == [] and e.overlays == []


def test_old_edit_audio_becomes_sound_items_without_losing_data():
    old = {'id': '0123456789', 'rev': 4, 'texts': [{'t0': 0, 't1': 1, 'text': 'Hook'}],
           'audio': {'music': 'music-lofi-chill-loop', 'volume_db': -4, 'duck': False, 'whoosh': True, 'chime': True,
                     'voice_lock': True}}
    e = post_edit.Edit.model_validate(old)
    assert [t.kind for t in e.tracks] == ['text', 'video', 'fx', 'audio', 'audio']
    music, whoosh, chime = e.sounds
    assert (music.kind, music.src, music.track, music.t0, music.loop) == ('music', 'music-lofi-chill-loop', 'audio-1', 0, True)
    assert whoosh.track == chime.track == 'audio-2'  # #154: SFX nằm track Hiệu ứng âm thanh, không đè khối nhạc
    assert (music.volume_db, music.duck, music.fade_in, music.fade_out) == (-4, False, 0.3, 1.2)
    assert (whoosh.anchor, whoosh.kind, chime.anchor, chime.kind) == ('cuts', 'sfx', 'cta', 'sfx')
    assert e.texts[0].track == 'text-1'
    # edit.audio vẫn phản chiếu đúng để agent / thư viện đọc như cũ; khoá giọng giữ nguyên
    assert (e.audio.music, e.audio.volume_db, e.audio.duck, e.audio.whoosh, e.audio.chime, e.audio.voice_lock) == \
        ('music-lofi-chill-loop', -4, False, True, True, True)
    again = post_edit.Edit.model_validate(post_edit.dump(e))  # mở lại: không chuyển lần hai
    assert len(again.sounds) == 3


def test_legacy_audio_set_still_drives_items():
    e = post_edit.Edit(id='0123456789')
    e = post_edit.apply(e, post_edit.OP.validate_python({'op': 'audio.set', 'volume_db': -6}))
    e = post_edit.apply(e, post_edit.OP.validate_python({'op': 'audio.set', 'music': 'music-calm-loop', 'chime': True}))
    assert [(s.kind, s.src, s.volume_db) for s in e.sounds] == [('music', 'music-calm-loop', -6), ('sfx', 'cash-register-cha-ching', 2.0)]
    e = post_edit.apply(e, post_edit.OP.validate_python({'op': 'audio.set', 'music': 'music-lofi-tea'}))
    assert [s.src for s in e.sounds if s.kind == 'music'] == ['music-lofi-tea'] and e.audio.music == 'music-lofi-tea'
    e = post_edit.apply(e, post_edit.OP.validate_python({'op': 'audio.set', 'music': '', 'chime': False}))
    assert e.sounds == [] and e.audio.music == '' and not e.audio.chime


# --- ops ---

def test_track_and_audio_ops(api, clips):
    client, _ = api
    eid = new_edit(client, clips)
    e = ops(client, eid, {'op': 'track.add', 'kind': 'audio'}, {'op': 'track.add', 'kind': 'text', 'name': 'Chú thích'},
            {'op': 'track.add', 'kind': 'overlay'})
    assert [t['id'] for t in e['tracks']] == ['text-1', 'video', 'fx-1', 'audio-1', 'audio-2', 'audio-3', 'text-2', 'overlay-1']
    assert e['tracks'][6]['name'] == 'Chú thích' and e['tracks'][5]['name'] == 'Âm thanh 3'
    e = ops(client, eid, {'op': 'audio.add', 'track': 'audio-3', 'src': 'bell-ding', 't0': 3.0, 'volume_db': -6})
    s = e['sounds'][0]
    assert (s['track'], s['src'], s['kind'], s['t0'], s['volume_db']) == ('audio-3', 'bell-ding', 'sfx', 3.0, -6)
    assert s['dur'] > 0 and s['name']
    e = ops(client, eid, {'op': 'audio.update', 'index': 0, 't0': 1.5, 'fade_in': 0.1, 'out': 0.2})
    assert (e['sounds'][0]['t0'], e['sounds'][0]['fade_in'], e['sounds'][0]['out']) == (1.5, 0.1, 0.2)
    e = ops(client, eid, {'op': 'track.set', 'id': 'audio-3', 'muted': True, 'volume_db': -3, 'name': 'SFX'})
    assert e['tracks'][5] | {} == {'id': 'audio-3', 'kind': 'audio', 'name': 'SFX', 'muted': True, 'locked': False,
                                   'volume_db': -3}
    e = ops(client, eid, {'op': 'text.add', 't0': 0, 't1': 1, 'text': 'Ghi chú', 'track': 'text-2'})
    assert e['texts'][0]['track'] == 'text-2'
    assert 'không có âm thanh' in bad(client, eid, {'op': 'audio.add', 'src': 'khong-co', 't0': 0})
    assert 'không phải track âm thanh' in bad(client, eid, {'op': 'audio.add', 'track': 'text-1', 'src': 'bell-ding', 't0': 0})
    assert 'không có track' in bad(client, eid, {'op': 'track.set', 'id': 'audio-9', 'muted': True})
    assert 'track Video chính' in bad(client, eid, {'op': 'track.remove', 'id': 'video'})
    e = ops(client, eid, {'op': 'track.remove', 'id': 'audio-3'}, {'op': 'track.remove', 'id': 'text-2'})
    assert e['sounds'] == [] and e['texts'] == [] and 'audio-3' not in [t['id'] for t in e['tracks']]
    e = ops(client, eid, {'op': 'audio.add', 'src': 'music-calm-loop', 't0': 0, 'kind': 'music', 'loop': True},
            {'op': 'audio.remove', 'index': 0})
    assert e['sounds'] == []
    e = ops(client, eid, {'op': 'undo'})  # hoàn tác phát lại base + ops: mục tiếng quay lại
    assert e['sounds'][0]['src'] == 'music-calm-loop' and e['audio']['music'] == 'music-calm-loop'


def test_overlay_ops_need_a_real_file_and_add_overlay_track(api, clips, tmp_path):
    client, _ = api
    eid = new_edit(client, clips)
    img = tmp_path / 'tui.png'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=yellow:s=200x200', '-frames:v', '1',
                    str(img)], check=True)
    e = ops(client, eid, {'op': 'overlay.add', 'src': str(img), 't0': 3.0, 't1': 4.5, 'x': 0.7, 'y': 0.3, 'w': 0.35})
    assert [t['id'] for t in e['tracks'] if t['kind'] == 'overlay'] == ['overlay-1']  # chưa có track: tự thêm
    o = e['overlays'][0]
    assert (o['track'], o['t0'], o['t1'], o['x'], o['y'], o['w'], o['kind']) == ('overlay-1', 3.0, 4.5, 0.7, 0.3, 0.35, 'image')
    e = ops(client, eid, {'op': 'overlay.update', 'index': 0, 'opacity': 0.8, 'fade_in': 0.2})
    assert (e['overlays'][0]['opacity'], e['overlays'][0]['fade_in']) == (0.8, 0.2)
    assert 'Không thấy' in bad(client, eid, {'op': 'overlay.add', 'src': str(tmp_path / 'khong.png'), 't0': 0, 't1': 1})
    assert 't1 phải lớn hơn t0' in bad(client, eid, {'op': 'overlay.update', 'index': 0, 't1': 2.0})
    e = ops(client, eid, {'op': 'overlay.remove', 'index': 0})
    assert e['overlays'] == []


# --- trộn tiếng theo mục ---

def test_old_edit_with_music_and_chime_exports_like_before(api, clips, tmp_path, monkeypatch):
    """Bản dựng cũ (audio.music + chime, chưa có tracks) mở ra thành mục tiếng; bản xuất −14 LUFS, chime ở CTA."""
    client, server = api
    fake_whisper(monkeypatch, [(0.3, 1.0), (0.2, 1.0)])
    eid = new_edit(client, clips)
    folder = server.DATA / 'post' / eid
    for name in ('base.json', 'edit.json'):  # ghi lại như bản dựng trước #143: không tracks / sounds
        data = json.loads((folder / name).read_text())
        for k in ('tracks', 'sounds', 'overlays'):
            data.pop(k, None)
        data['audio'].update(chime=True)
        (folder / name).write_text(json.dumps(data))
    e = client.get(f'/api/post/edits/{eid}').json()
    assert [s['anchor'] for s in e['sounds']] == ['cta'] and e['tracks'][3]['kind'] == 'audio'
    x = pcm(mix(client, eid).content, tmp_path / 'old.m4a')
    cta = 3.0 - 0.3 + 1.0 + 0.1
    assert db(x, cta, cta + 0.3) > -40 and db(x, 0.5, cta - 0.3) < -60, (db(x, cta, cta + 0.3), db(x, 0.5, cta - 0.3))
    import audio_bed
    lufs = audio_bed.loudness(tmp_path / 'old.m4a')['lufs']
    assert lufs is not None and abs(lufs + 14) <= 1.0, lufs


def onset(x: np.ndarray) -> float:
    """Mốc (giây) tiếng bắt đầu vượt ngưỡng −50 dBFS (cửa sổ 5 ms)."""
    win = int(0.005 * SR)
    env = 20 * np.log10(np.sqrt((x[:len(x) // win * win].reshape(-1, win) ** 2).mean(axis=1)) + 1e-9)
    return float(np.argmax(env > -50) * win / SR)


def test_sfx_at_3s_peaks_at_3s_and_music_volume_moves_the_level(api, clips, tmp_path, monkeypatch):
    client, _ = api
    fake_whisper(monkeypatch, [(None, None), (None, None)])
    eid = new_edit(client, clips)
    ops(client, eid, {'op': 'audio.add', 'src': 'bell-ding', 't0': 3.0, 'volume_db': -6})
    x = pcm(mix(client, eid).content, tmp_path / 'sfx.m4a')
    assert abs(onset(x) - 3.0) <= 0.05, onset(x)
    # nhạc + một "giọng" cố định: hạ nhạc 6 dB (−6 → −12) thì phần nhạc trong bản trộn giảm ≈ 6 dB
    voiced = [tmp_path / 'va.mp4', tmp_path / 'vb.mp4']
    for c, color in zip(voiced, ('red', 'blue')):
        silent_clip(c, 3.0, color, voice=220)
    fake_whisper(monkeypatch, [(0.0, 3.0), (0.0, 3.0)])
    eid = new_edit(client, voiced)
    ops(client, eid, {'op': 'audio.add', 'src': 'music-calm-loop', 'kind': 'music', 't0': 0, 'loop': True,
                      'volume_db': -6, 'duck': False})
    only_music = ','.join(['bandreject=f=220:width_type=h:w=30'] * 6)
    a = pcm(mix(client, eid).content, tmp_path / 'm6.m4a', only_music)
    ops(client, eid, {'op': 'audio.update', 'index': 0, 'volume_db': -12})
    b = pcm(mix(client, eid).content, tmp_path / 'm12.m4a', only_music)
    drop = db(a, 1.0, 4.5) - db(b, 1.0, 4.5)
    assert 4.5 <= drop <= 7.5, drop
    ops(client, eid, {'op': 'track.set', 'id': 'audio-1', 'muted': True})  # tắt tiếng track: nhạc biến mất
    c = pcm(mix(client, eid).content, tmp_path / 'mute.m4a', only_music)
    assert db(c, 1.0, 4.5) < db(b, 1.0, 4.5) - 15


# --- lớp chồng trong composition ---

def test_overlay_layer_in_preview_matches_export_composition(api, clips, tmp_path):
    import post_hf
    client, _ = api
    eid = new_edit(client, clips)
    img = tmp_path / 'tui.png'
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=yellow:s=200x200', '-frames:v', '1',
                    str(img)], check=True)
    ops(client, eid, {'op': 'overlay.add', 'src': str(img), 't0': 3.0, 't1': 4.5, 'x': 0.7, 'y': 0.3, 'w': 0.35,
                      'fade_in': 0.2})
    html = client.get(f'/api/post/edits/{eid}/preview/').text
    name = post_hf.overlay_name(0, str(img))
    assert f'<img id="ov-0" class="clip ovl" data-start="3" data-duration="1.5"' in html and f'src="{name}"' in html
    assert 'left: 70%; top: 30%; width: 35%' in html
    assert 'tl.fromTo("#ov-0", {opacity: 0}, {opacity: 1, duration: 0.2}, 3);' in html
    assert client.get(f'/api/post/edits/{eid}/preview/{name}').status_code == 200
    edit = post_edit.Edit.model_validate(client.get(f'/api/post/edits/{eid}').json())
    export, _ = post_hf.composition(edit, 6.0)
    assert '<img id="ov-0" class="clip ovl" data-start="3" data-duration="1.5"' in export  # bản xuất cùng lớp
    assert post_render.has_overlay(edit)
    out = post_hf.build(edit, clips[0], 6.0, tmp_path / 'hf')
    assert (out / name).is_file()
    ops(client, eid, {'op': 'track.set', 'id': 'overlay-1', 'muted': True})  # ẩn track: không vẽ lớp
    assert 'id="ov-0"' not in client.get(f'/api/post/edits/{eid}/preview/').text


def test_peaks_give_real_waveform_of_catalog_sound_and_local_file(api, clips):
    client, _ = api
    r = client.get('/api/post/peaks', params={'src': 'bell-ding', 'n': 100})
    assert r.status_code == 200, r.text
    p = r.json()
    assert abs(p['dur'] - 0.619) < 0.05 and 90 <= len(p['peaks']) <= 101 and max(p['peaks']) == 1.0
    assert p['peaks'][0] > p['peaks'][-1]  # tiếng chuông: đầu to, cuối tắt dần
    assert client.get('/api/post/peaks', params={'src': str(clips[0])}).status_code == 200
    assert client.get('/api/post/peaks', params={'src': 'khong-co'}).status_code == 400


def test_old_sfx_cues_of_141_become_sound_items_and_sfx_ops_still_work():
    old = {'id': '0123456789', 'audio': {'sfx': [{'id': 'pop-1', 'at': 2.0, 'gain_db': -3}]}}
    e = post_edit.Edit.model_validate(old)
    assert [(s.src, s.t0, s.volume_db, s.kind) for s in e.sounds] == [('pop-1', 2.0, -3, 'sfx')]
    assert [(c.id, c.at, c.gain_db) for c in e.audio.sfx] == [('pop-1', 2.0, -3)]  # gương cho thư viện / agent
    e = post_edit.apply(e, post_edit.OP.validate_python({'op': 'sfx.add', 'id': 'bell-ding', 'at': 1.0}))
    assert [s.src for s in e.sounds] == ['pop-1', 'bell-ding'] and e.sounds[1].track == 'audio-2'
    e = post_edit.apply(e, post_edit.OP.validate_python({'op': 'sfx.remove', 'index': 0}))  # index theo thời gian
    assert [s.src for s in e.sounds] == ['pop-1']


def test_levels_one_source_music_12_duck_6_whoosh_8_cta_6_under_voice():
    """#143 (người dùng 29/10 không nghe nhạc / SFX): mức chuẩn mới, cùng một nguồn cho xem trước + bản xuất."""
    import audio_bed
    assert (audio_bed.MUSIC_UNDER_VOICE_DB, audio_bed.DUCK_DB, audio_bed.SFX_UNDER_VOICE_DB) == (12.0, 6.0, 8.0)
    assert post_edit.MUSIC_DUCK_DB == -audio_bed.DUCK_DB
    assert audio_bed.UNDER['sfx'] - post_edit.WHOOSH_DB == audio_bed.WHOOSH_UNDER_VOICE_DB == 8.0
    assert audio_bed.UNDER['sfx'] - post_edit.CTA_DB == audio_bed.CTA_UNDER_VOICE_DB == 6.0
    old = post_edit.Edit.model_validate({'id': '0123456789', 'audio': {'music': 'music-calm-loop', 'volume_db': -3}})
    assert old.sounds[0].volume_db == -3 and old.sounds[0].duck_db == -6.0  # chỉnh tay giữ tương đối, chỉ đổi mức chuẩn
