"""Render bản dựng bằng HyperFrames (#80): composition hợp lệ, render nháp có phụ đề + AAC, khoá render toàn máy."""
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import post_edit  # noqa: E402
import post_hf  # noqa: E402

needs_cli = pytest.mark.skipif(not post_hf.BIN.exists(), reason='chưa cài HyperFrames ghim riêng (cd flowfit/hf && npm ci)')


def clip(path: Path, seconds: float, color: str):
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', f'color=c={color}:s=360x640:r=24:d={seconds}',
                    '-f', 'lavfi', '-i', f'sine=frequency=220:sample_rate=48000:duration={seconds}', '-af', 'volume=-12dB',
                    '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(path)], check=True)


def words(text: str, t0: float, step: float = 0.3) -> list[dict]:
    return [{'w': w, 't0': round(t0 + i * step, 3), 't1': round(t0 + (i + 1) * step, 3)} for i, w in enumerate(text.split())]


CAPTIONS = [
    {'t0': 0.1, 't1': 1.3, 'text': 'Đầm yếm len\ntôn dáng', 'words': words('Đầm yếm len tôn dáng', 0.1, 0.24)},
    {'t0': 1.5, 't1': 2.4, 'text': 'mặc đi chơi', 'words': words('mặc đi chơi', 1.5)},
    {'t0': 2.6, 't1': 3.6, 'text': 'giỏ hàng nè', 'words': words('giỏ hàng nè', 2.6)},
]


def sample_edit(a: str, b: str) -> post_edit.Edit:
    """2 clip giả, 3 phụ đề, 1 hook, 1 CTA, 1 fx."""
    return post_edit.Edit.model_validate({
        'id': 'abcdef0123',
        'clips': [{'src': a, 'in': 0, 'out': 2, 'dur': 2}, {'src': b, 'in': 0, 'out': 2, 'dur': 2}],
        'joins': [{'type': 'cut'}],
        'captions': CAPTIONS,
        'caption_style': {'style': 'K01', 'keywords': ['tôn dáng']},
        'texts': [{'t0': 0, 't1': 1.5, 'text': 'Ai dáng nhỏ coi nè', 'pos': 'top'},
                  {'t0': 3.0, 't1': 4.0, 'text': 'Bấm giỏ hàng ngay', 'pos': 'bottom'}],
        'fx': [{'t0': 1.7, 't1': 2.3, 'block': 'editorial-flash-overlay'}],
    })


@pytest.fixture
def clips(tmp_path):
    paths = [tmp_path / 'a.mp4', tmp_path / 'b.mp4']
    clip(paths[0], 2.0, 'red')
    clip(paths[1], 2.0, 'blue')
    return paths


def test_vietnamese_fonts_and_blocks_are_in_repo():
    for name in post_hf.WEIGHTS.values():
        assert (post_hf.FONTS / f'BeVietnamPro-{name}.ttf').stat().st_size > 50_000
    assert 'editorial-flash-overlay' in post_hf.installed_blocks()
    pkg = json.loads((post_hf.HF / 'package.json').read_text())
    assert pkg['dependencies']['hyperframes'][0].isdigit()  # ghim đúng một bản, không ^ / ~


@needs_cli
def test_sample_edit_builds_composition_that_passes_lint(tmp_path, clips):
    edit = sample_edit(str(clips[0]), str(clips[1]))
    notes = []
    project = post_hf.build(edit, clips[0], 4.0, tmp_path / 'hf', warn=notes.append)
    doc = (project / 'index.html').read_text()
    assert doc.count('class="clip cap k01"') == 3
    assert 'id="txt-0-in" class="txt-in hook h02"' in doc and 'class="txt-in cta"' in doc  # hook mặc định có kiểu (#119)
    assert 'data-composition-src="compositions/editorial-flash-overlay.html"' in doc
    assert 'cdn.jsdelivr' not in (project / 'compositions' / 'editorial-flash-overlay.html').read_text()
    assert 'https://' not in doc  # chạy offline: không tải gì
    assert '@font-face' in doc and (project / 'assets' / 'fonts' / 'BeVietnamPro-Black.ttf').is_file()
    assert 'class="w kw"' in doc  # K03: từ khoá "tôn dáng" được nhấn
    assert notes == []
    report = post_hf.lint(project)
    assert report['ok'] and report['errorCount'] == 0, report


def test_unknown_caption_style_falls_back_to_k01_and_missing_block_is_skipped(clips):
    edit = sample_edit(str(clips[0]), str(clips[1])).model_copy(update={
        'caption_style': {'style': 'K16'},
        'fx': [post_edit.Fx(t0=0, t1=1, block='khong-co-khoi-nay')]})
    notes = []
    doc, used = post_hf.composition(edit, 4.0, warn=notes.append)
    assert doc.count('class="clip cap k01"') == 3 and used == set()
    assert 'khong-co-khoi-nay' not in doc
    assert any('K16' in n for n in notes) and any('khong-co-khoi-nay' in n for n in notes)


# --- Đủ kiểu phụ đề K01–K15 (#117) ---

STYLE_MARKS = {  # dấu riêng của từng kiểu trong HTML: class, cấu trúc hoặc lệnh GSAP
    'K01': 'color: "#FFD400"', 'K02': '.k02 .w { opacity: 0; }', 'K03': 'class="w kw"', 'K05': 'TÔN',
    'K04': 'filter: "blur(6px)"', 'K06': 'ease: "back.out(1.6)"', 'K07': 'class="c"', 'K08': 'class="ln"',
    'K09': 'clipPath: "inset(', 'K10': 'fontWeight: 700', 'K11': 'rotation: ', 'K12': 'filter: "blur(6px)"',
    'K13': 'class="ul"', 'K14': 'backgroundSize: "100% 100%"', 'K15': 'id="capstage"',
}


@pytest.mark.parametrize('style', sorted(STYLE_MARKS))
def test_every_caption_style_draws_its_own_look_not_k01(style):
    edit = sample_edit('a.mp4', 'b.mp4')
    edit.caption_style = {'style': style, 'keywords': ['tôn dáng'], 'scale': 1.3}
    notes = []
    doc, _ = post_hf.composition(edit, 4.0, warn=notes.append)
    assert notes == [] and doc.count(f'class="clip cap {"k01" if style == "K03" else style.lower()}"') == 3
    assert STYLE_MARKS[style] in doc and '--cs: 1.3' in doc
    css = doc[doc.index('<style>'):doc.index('</style>')]
    if style in post_hf.OLD_STYLES:  # K01–K05: không gắn CSS / font của kiểu mới
        assert all(f'.{s.lower()} .cap-in' not in css for s in post_hf.NEW_STYLES) and 'Pangolin' not in css
    else:
        assert f'.{style.lower()} .cap-in' in css and 'var(--cs, 1)' in css.split(f'.{style.lower()} .cap-in', 1)[1]
    script = doc[doc.index('<script>\nwindow.__timelines'):]
    assert 'repeat' not in script and 'yoyo' not in script and 'infinite' not in css and '@keyframes' not in css
    assert '😀' not in doc and not re.search('[\U0001F300-\U0001FAFF]', doc)  # không emoji


@needs_cli
def test_every_caption_style_passes_hyperframes_lint(tmp_path, clips):
    for style in sorted(STYLE_MARKS):  # lần lượt, không chạy song song
        edit = sample_edit(str(clips[0]), str(clips[1]))
        edit.caption_style = {'style': style, 'keywords': ['tôn dáng']}
        project = post_hf.build(edit, clips[0], 4.0, tmp_path / style, warn=lambda n: None)
        report = post_hf.lint(project)
        assert report['ok'] and report['errorCount'] == 0, (style, report)
        for src in re.findall(r'url\("(assets/fonts/[^"]+)"\)', (project / 'index.html').read_text()):
            assert (project / src).is_file() and post_hf.preview_asset(src) is not None, (style, src)


def test_k12_shows_translation_only_when_given_and_k07_types_by_grapheme():
    edit = sample_edit('a.mp4', 'b.mp4')
    edit.caption_style = {'style': 'K12'}
    assert 'class="tr"' not in post_hf.composition(edit, 4.0)[0]
    edit.captions[1].tr = 'easy to wear'
    doc = post_hf.composition(edit, 4.0)[0]
    assert doc.count('class="tr"') == 1 and 'easy to wear' in doc
    edit.caption_style = {'style': 'K07'}
    edit.captions[0].words[4].w = 'da\u0301ng'  # dấu tổ hợp: đếm theo grapheme sau NFC
    doc = post_hf.composition(edit, 4.0)[0]
    word = re.search(r'id="cap-0-w4" class="w">(.*?)</span></span>', doc)[0]
    assert word.count('class="c"') == 4 and 'dáng' not in word and 'á' in word


def test_draft_composition_is_540x960():
    edit = post_edit.Edit(id='abcdef0123', texts=[post_edit.Text(t0=0, t1=1, text='Xin chào', pos='top')])
    doc, _ = post_hf.composition(edit, 2.0, scale=post_hf.DRAFT_SCALE)
    assert 'data-width="540" data-height="960"' in doc and 'scale(0.5)' in doc


# --- Xem trước bằng <hyperframes-player> (#107) ---

def test_preview_is_export_composition_with_clips_as_base(clips):
    edit = sample_edit(str(clips[0]), str(clips[1]))
    edit.joins[0].type = 'fade'
    doc = post_hf.preview_html(edit)
    export, _ = post_hf.composition(edit, 3.75, scale=post_hf.DRAFT_SCALE)
    cut = lambda d: d[d.index('<div id="stage"'):d.index('<script>', d.index('<div id="stage"'))]  # noqa: E731
    assert cut(doc) == cut(export)  # phụ đề, chữ, khối: y hệt bản xuất
    assert 'assets/base.mp4' not in doc and 'https://' not in doc
    assert '<script src="assets/hyperframe.runtime.js"></script>' in doc  # player không tải runtime từ CDN
    assert f'src="{post_hf.clip_name(0, str(clips[0]))}"' in doc and 'data-has-audio="true"' in doc
    assert 'id="clip-1" class="clip base" data-start="1.75" data-duration="2" data-media-start="0"' in doc
    assert 'data-fade-in="0.25"' in doc and 'tl.fromTo("#clip-1", {opacity: 0}' in doc
    assert 'data-width="540" data-height="960"' in doc and 'data-duration="3.75"' in doc
    assert post_hf.clip_name(0, 'a') != post_hf.clip_name(0, 'b')


@needs_cli
def test_preview_composition_passes_lint(tmp_path, clips):
    edit = sample_edit(str(clips[0]), str(clips[1]))
    project = tmp_path / 'pv'
    (project / 'clips').mkdir(parents=True)
    (project / 'index.html').write_text(post_hf.preview_html(edit))
    for i, c in enumerate(edit.clips):
        (project / post_hf.clip_name(i, c.src)).symlink_to(c.src)
    for name in ('assets/gsap.min.js', 'assets/hyperframe.runtime.js', 'assets/fonts/BeVietnamPro-Black.ttf',
                 'compositions/editorial-flash-overlay.html'):
        found = post_hf.preview_asset(name)
        (project / name).parent.mkdir(parents=True, exist_ok=True)
        (project / name).write_text(found) if isinstance(found, str) else (project / name).symlink_to(found)
    shutil.copy(post_hf.HF / 'hyperframes.json', project / 'hyperframes.json')
    report = post_hf.lint(project)
    assert report['ok'] and report['errorCount'] == 0, report


def test_preview_route_serves_html_clips_with_range_and_assets(api, clips):
    client, _ = api
    eid = client.post('/api/post/edits', json={'clips': [{'src': str(clips[0])}, {'src': str(clips[1])}]}).json()['id']
    ops = [{'op': 'text.add', 't0': 0, 't1': 1.5, 'text': 'Hook một', 'pos': 'top'}]
    assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': ops}).status_code == 200
    base = f'/api/post/edits/{eid}/preview/'
    r = client.get(base)
    plain = lambda html: re.sub('<[^>]+>', '', html)  # noqa: E731  (hook tách từng chữ thành span, #119)
    assert r.status_code == 200 and r.headers['cache-control'] == 'no-store' and 'Hook một' in plain(r.text)
    ops = [{'op': 'text.update', 'index': 0, 'text': 'Hook hai'}]
    assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': ops}).status_code == 200
    assert 'Hook hai' in plain(client.get(base + 'index.html?rev=2').text)  # dựng lại theo rev mới
    clip0 = base + post_hf.clip_name(0, str(clips[0]))
    r = client.get(clip0, headers={'Range': 'bytes=0-99'})
    assert r.status_code == 206 and len(r.content) == 100  # tua được trong <video>
    for name in ('assets/gsap.min.js', 'assets/hyperframe.runtime.js', 'assets/fonts/BeVietnamPro-Bold.ttf',
                 'compositions/editorial-flash-overlay.html'):
        assert client.get(base + name).status_code == 200, name
    assert 'cdn.jsdelivr' not in client.get(base + 'compositions/editorial-flash-overlay.html').text
    for bad in ('../edit.json', 'assets/fonts/../../server.py', 'clips/0-00000000.mp4', 'music/khong-co'):
        assert client.get(base + bad).status_code == 404, bad
    import audio_bed
    song = next(k for k in audio_bed.catalog() if k.startswith('music-'))
    assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': [{'op': 'audio.set', 'music': song}]}).status_code == 200
    assert client.get(base + 'audio.m4a').status_code == 200  # #118: tiếng = bản trộn có nhạc của bản xuất
    html = client.get(base).text
    assert '<audio id="mix" data-start="0"' in html and f'src="music/{song}"' not in html
    assert client.get(base + f'music/{song}').status_code == 200  # nghe thử nhạc vẫn được
    empty = client.post('/api/post/edits', json={'clips': []}).json()['id']
    assert client.get(f'/api/post/edits/{empty}/preview/').status_code == 404


# --- Khoá render toàn máy ---

def fake_hf_render() -> subprocess.Popen:
    """Tiến trình giả có tên như `hyperframes render` của một dự án video khác."""
    return subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)', 'hyperframes', 'render'])


def test_other_hyperframes_render_process_is_found():
    proc = fake_hf_render()
    try:
        time.sleep(0.2)
        assert proc.pid in post_hf.other_hf_renders()
    finally:
        proc.kill()
        proc.wait()
    assert proc.pid not in post_hf.other_hf_renders()


@pytest.fixture
def server(monkeypatch, tmp_path):
    monkeypatch.setenv('KOL_DATA_DIR', str(tmp_path / 'data'))
    monkeypatch.syspath_prepend(str(ROOT))
    spec = importlib.util.spec_from_file_location('flowfit_server_hf_test', ROOT / 'server.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def api(server):
    import post_render
    app = FastAPI()
    app.include_router(post_render.create_router(server.DATA, server.assemble, server.probe_duration, server.rel,
                                                 server.absf))
    with TestClient(app) as client:
        yield client, server


def wait_jobs(client, ids: list[str], timeout: float = 300) -> dict:
    end = time.time() + timeout
    while time.time() < end:
        jobs = {j['id']: j for j in client.get('/api/post/jobs').json()['jobs']}
        if all(jobs.get(i, {}).get('status') in ('done', 'failed') for i in ids):
            return jobs
        time.sleep(0.3)
    raise AssertionError('job chưa xong')


def make_edit(client, clips) -> str:
    a, b = clips
    eid = client.post('/api/post/edits', json={'clips': [{'src': str(a)}, {'src': str(b)}]}).json()['id']
    r = client.post(f'/api/post/edits/{eid}/ops', json={'ops': [
        {'op': 'join.set', 'index': 0, 'type': 'cut'},  # mặc định giờ là mờ chéo (#120); các test này đo cắt thẳng
        {'op': 'caption.set', 'captions': CAPTIONS},
        {'op': 'caption.style', 'style': {'style': 'K01'}},
        {'op': 'text.add', 't0': 0, 't1': 1.5, 'text': 'Ai dáng nhỏ coi nè', 'pos': 'top'},
        {'op': 'text.add', 't0': 3.0, 't1': 4.0, 'text': 'Bấm giỏ hàng ngay', 'pos': 'bottom'},
        {'op': 'fx.add', 't0': 1.7, 't1': 2.3, 'block': 'editorial-flash-overlay'},
        {'op': 'fx.add', 't0': 0.5, 't1': 1.0, 'block': 'khoi-chua-cai'},
    ]})
    assert r.status_code == 200, r.text
    return eid


def events_of(server, eid: str) -> list[dict]:
    return [json.loads(line) for line in (server.DATA / 'post' / eid / 'events.jsonl').read_text().splitlines()]


def test_two_overlay_renders_run_in_turn_and_wait_for_other_hyperframes_process(api, clips, monkeypatch):
    """HyperFrames thay bằng bản giả chép lớp nền: kiểm thứ tự job và việc chờ tiến trình render khác trên máy."""
    client, server = api
    runs = []

    def fake_render(project, dst, draft, progress):
        start = time.time()
        frame = project / 'assets' / 'base.mp4'
        dst.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(frame), '-frames:v', '1', str(dst.parent / 'f.jpg')],
                       check=True)
        progress(0.5, 'Render khung 1/2', dst.parent / 'f.jpg')
        time.sleep(0.3)
        shutil.copy(frame, dst)
        runs.append((start, time.time()))
        return dst

    monkeypatch.setattr(post_hf, 'render', fake_render)
    monkeypatch.setattr(post_hf, 'lint', lambda project: {'ok': True, 'findings': []})
    blocker = fake_hf_render()
    eid = make_edit(client, clips)
    ids = [client.post(f'/api/post/edits/{eid}/render', json={'draft': True}).json()['id'] for _ in range(2)]
    end = time.time() + 120
    while time.time() < end:  # job đầu phải dừng ở bước chờ khi tiến trình render khác còn chạy
        jobs = {j['id']: j for j in client.get('/api/post/jobs').json()['jobs']}
        if jobs[ids[0]]['stage'].startswith('Chờ render HyperFrames khác'):
            break
        assert jobs[ids[0]]['status'] in ('queued', 'running'), jobs[ids[0]]
        time.sleep(0.1)
    time.sleep(1.0)
    assert not runs  # vẫn đang chờ
    released = time.time()
    blocker.kill()
    blocker.wait()
    jobs = wait_jobs(client, ids)
    assert all(jobs[i]['status'] == 'done' for i in ids), jobs
    assert jobs[ids[0]]['finished'] <= jobs[ids[1]]['started']
    assert len(runs) == 2 and runs[0][1] <= runs[1][0]
    assert runs[0][0] >= released  # chỉ render sau khi tiến trình render HyperFrames giả đã dừng
    events = events_of(server, eid)
    renders = [e['data'] for e in events if e['event'] == 'render']
    assert any(r['stage'].startswith('Chờ render HyperFrames khác') for r in renders)
    assert any(r.get('frame') and r['frame'].endswith('frame.jpg') for r in renders)
    assert any(e['event'] == 'step' and 'khoi-chua-cai' in e['data']['text'] for e in events)
    out = server.absf(jobs[ids[0]]['file'])
    assert abs(server.probe_duration(out) - 4.0) <= 0.1
    assert not (out.parent / 'hf').exists() and not (out.parent / 'nen').exists()


def stream_info(path: Path) -> dict:
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height',
                          '-of', 'json', str(path)], capture_output=True, text=True, check=True).stdout
    return {s['codec_type']: s for s in json.loads(out)['streams']}


def frame_at(video: Path, t: float, dst: Path):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t:.3f}', '-i', str(video), '-frames:v', '1', str(dst)],
                   check=True)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(dst), '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
                         capture_output=True, check=True).stdout
    return raw


@pytest.mark.slow
@needs_cli
def test_draft_render_has_captions_aac_and_right_duration(api, clips, tmp_path):
    client, server = api
    eid = make_edit(client, clips)
    job_id = client.post(f'/api/post/edits/{eid}/render', json={'draft': True}).json()['id']
    job = wait_jobs(client, [job_id])[job_id]
    assert job['status'] == 'done', job
    out = server.absf(job['file'])
    info = stream_info(out)
    assert info['video']['codec_name'] == 'h264' and (info['video']['width'], info['video']['height']) == (540, 960)
    assert info['audio']['codec_name'] == 'aac'
    assert abs(server.probe_duration(out) - 4.0) <= 0.1
    w, h = 540, 960
    band = slice(int(h * 0.67) * w, int(h * 0.72) * w)  # dải phụ đề (đáy chữ ở y ~1400/1920 từ #98)
    with_cap = frame_at(out, 2.0, tmp_path / 'cap.png')  # phụ đề "mặc đi chơi", clip xanh
    without = frame_at(out, 2.5, tmp_path / 'nocap.png')  # giữa hai nhóm phụ đề, cùng clip xanh
    diff = sum(abs(a - b) for a, b in zip(with_cap[band], without[band])) / (band.stop - band.start)
    assert diff > 5, diff
    keep = os.environ.get('HF_FRAME_DIR')  # lưu khung để người xem dấu tiếng Việt ở review
    if keep:
        Path(keep).mkdir(parents=True, exist_ok=True)
        for t, name in ((0.5, 'hook-k01.png'), (2.0, 'phu-de.png'), (3.4, 'cta.png')):
            frame_at(out, t, Path(keep) / name)
    renders = [e['data'] for e in events_of(server, eid) if e['event'] == 'render']
    assert any(r.get('frame') for r in renders) and any(0 < r['progress'] < 1 for r in renders)


@pytest.mark.slow
@needs_cli
@pytest.mark.parametrize('style', ['K07', 'K14'])
def test_draft_render_k07_and_k14_has_captions_audio_and_right_duration(api, clips, tmp_path, style):
    client, server = api
    eid = make_edit(client, clips)
    assert client.post(f'/api/post/edits/{eid}/ops', json={'ops': [
        {'op': 'caption.style', 'style': {'style': style}}]}).status_code == 200
    job_id = client.post(f'/api/post/edits/{eid}/render', json={'draft': True}).json()['id']
    job = wait_jobs(client, [job_id])[job_id]
    assert job['status'] == 'done', job
    out = server.absf(job['file'])
    assert stream_info(out)['audio']['codec_name'] == 'aac'
    assert abs(server.probe_duration(out) - 4.0) <= 0.1
    w, h = 540, 960
    band = slice(int(h * 0.62) * w, int(h * 0.74) * w)
    with_cap = frame_at(out, 2.2, tmp_path / 'cap.png')
    without = frame_at(out, 2.5, tmp_path / 'nocap.png')
    diff = sum(abs(a - b) for a, b in zip(with_cap[band], without[band])) / (band.stop - band.start)
    assert diff > 3, (style, diff)
    assert not any('chưa vẽ được' in e['data'].get('text', '') for e in events_of(server, eid) if e['event'] == 'step')


def test_render_flags_gpu_default_and_cpu_switch(monkeypatch):
    import post_hf
    monkeypatch.delenv('POST_HF_GPU', raising=False)
    monkeypatch.delenv('POST_HF_WORKERS', raising=False)
    assert post_hf.render_flags() == ['--workers', '4', '--browser-gpu', '--gpu']  # đo 28/10: 84 s so với 197 s CPU
    monkeypatch.setenv('POST_HF_GPU', '0')
    assert post_hf.render_flags() == ['--workers', '1', '--no-browser-gpu']
