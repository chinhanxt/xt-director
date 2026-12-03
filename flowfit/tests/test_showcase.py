"""Khoe đồ nhanh (#214): bảng quyết định ảnh gốc, kiểm khớp mẫu, prompt chuyển động, clip Muse (Node giả), tự ghép,
Thử lại sau khi ghép, nhận lại job sau khởi động. agy / công cụ ảnh / Node đều giả; một test ghép thật bằng ffmpeg."""
import asyncio
import base64
import importlib.util
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import agy_session  # noqa: E402
import image_gen  # noqa: E402
import showcase as SC  # noqa: E402

FFMPEG = shutil.which('ffmpeg') and shutil.which('ffprobe')


def video_dur(path) -> float:  # độ dài video, như server.probe_duration (hàm probe của Hậu kỳ)
    import clip_fx
    return clip_fx.probe_video(Path(path))[3]


def fenced(d) -> str:
    return '```json\n' + json.dumps(d, ensure_ascii=False) + '\n```'


def motion_prompt(k: int, extra: str = '') -> str:
    return (f'Clip {k}. [0:00-0:02] Starting Pose: she stands exactly as in the image, phone in front of her face. '
            '[0:02-0:05] Hand Actions: her free hand pinches the puff sleeve and lifts it slightly. '
            'Body Movement: tiny weight shift from left to right hip, feet planted. '
            'Dress Interaction: fingers trace the lace trim and the row of pearl buttons. '
            'Camera Behavior: Static, locked-off, eye-level. No zoom, no pan. '
            '[0:05-0:08] Ending Pose: back to the starting pose, centered in frame. ' + extra)


def clips_reply(ks, bad: int | None = None) -> str:
    return fenced({'clips': [{'k': k, 'title': f'Clip {k}', 'prompt': 'too short' if k == bad else motion_prompt(k)}
                             for k in ks]})


MASTER = fenced({'prompt': ('Edit the photo (ref-1). KEEP EXACTLY: the same woman, her white puff-sleeve lace blouse and '
                            'beige pleated midi skirt, the same bedroom background and lighting, full body, vertical 9:16. '
                            'CHANGE ONLY THE POSE: she holds a modern black smartphone with her right hand directly in front '
                            'of her face so the phone completely hides her face, left arm relaxed. Both legs straight, '
                            'feet shoulder-width apart. Do NOT lift a leg, cross the legs, walk, or add any text. '
                            'Photorealistic smartphone photo, natural indoor light.'), 'summary_vi': 'Sửa tư thế'})


class FakeAgy:
    """Thay agy_session.ask_files: trả lần lượt câu trả lời theo loại lượt (check / master / motion)."""

    def __init__(self):
        self.replies = {'check': [], 'master': [MASTER], 'motion': []}
        self.calls = []
        self.delay = 0.0

    def kind(self, prompt: str) -> str:
        return 'check' if 'KIỂM ẢNH KHOE ĐỒ' in prompt else 'master' if 'Khung prompt đã chọn' in prompt else 'motion'

    async def __call__(self, prompt, files, model, timeout=None, agent='viewer'):
        kind = self.kind(prompt)
        self.calls.append({'kind': kind, 'prompt': prompt, 'files': dict(files), 'model': model, 'agent': agent})
        await asyncio.sleep(self.delay)
        queue = self.replies[kind]
        if not queue:
            raise SC.AI.DirectorError('agy giả hết câu trả lời')
        reply = queue.pop(0) if len(queue) > 1 else queue[0]
        if isinstance(reply, Exception):
            raise reply
        return reply(prompt) if callable(reply) else reply

    def of(self, kind):
        return [c for c in self.calls if c['kind'] == kind]


class FakeNode:
    """Node giả qua httpx.MockTransport: /admin/accounts, /admin/generate (async), /admin/generate/job, /admin/tasks,
    /admin/status (media_dir), /admin/media/upload. `finish(k)` cho clip k xong (file mp4 có thật trong media)."""

    def __init__(self, media: Path, accounts: int = 3):
        self.media = media
        self.accounts = [{'id': f'a{i}', 'status': 'live'} for i in range(accounts)] + [
            {'id': 'x', 'status': 'die'}, {'id': 'y', 'status': 'active'}]  # chỉ tài khoản live được chia clip
        self.per_account_max = 0
        self.bodies, self.jobs, self.tasks, self.uploads, self.deletes = [], {}, [], [], []
        self.running_max = 0
        self.clip_src: Path | None = None
        self.clip_sec = 8
        self.times: list[float] = []

    def running(self) -> int:
        return sum(1 for j in self.jobs.values() if j['status'] == 'running')

    def handler(self, req: httpx.Request) -> httpx.Response:
        path = req.url.path
        if path == '/admin/accounts':
            return httpx.Response(200, json={'accounts': self.accounts})
        if path == '/admin/status':
            return httpx.Response(200, json={'ok': True, 'media_dir': str(self.media)})
        if path == '/admin/generate' and req.method == 'POST':
            body = json.loads(req.content)
            self.bodies.append(body)
            self.times.append(time.monotonic())
            jid = f'job_{len(self.bodies)}'
            self.jobs[jid] = {'status': 'running', 'row': body['rowId'], 'name': body['characterImage']['name'],
                              'result': None, 'error': None}
            self.jobs[jid]['account'] = body.get('accountId')
            self.running_max = max(self.running_max, self.running())
            self.per_account_max = max(self.per_account_max, max(
                sum(1 for j in self.jobs.values() if j['status'] == 'running' and j['account'] == a) for a in
                {j['account'] for j in self.jobs.values()}))
            return httpx.Response(200, json={'ok': True, 'async': True, 'jobId': jid})
        if path.startswith('/admin/generate/job/'):
            j = self.jobs.get(path.rsplit('/', 1)[1])
            if j is None:
                return httpx.Response(404, json={'ok': False, 'error': 'Job not found'})
            return httpx.Response(200, json={'ok': True, 'status': j['status'], 'progress': 50 if j['status'] == 'running' else 100,
                                             'progress_text': 'Đang tạo', 'result': j['result'], 'error': j['error']})
        if path == '/admin/tasks':
            return httpx.Response(200, json={'tasks': self.tasks})
        if path == '/admin/media/upload':
            name = req.url.params['name']
            (self.media / name).write_bytes(req.content)
            self.uploads.append(name)
            return httpx.Response(200, json={'ok': True, 'name': name, 'url': f'/v1/media/{name}'})
        if path.startswith('/admin/media/') and req.method == 'DELETE':  # như server.js: 404 khi không có file
            name = Path(httpx.URL(str(req.url)).path).name
            self.deletes.append(name)
            p = self.media / name
            if not p.is_file():
                return httpx.Response(404, json={'ok': False, 'error': 'File not found'})
            p.unlink()
            return httpx.Response(200, json={'ok': True})
        return httpx.Response(404)

    def job_of(self, row: str) -> tuple[str, dict]:
        return [(k, j) for k, j in self.jobs.items() if j['row'] == row][-1]

    def finish(self, row: str, ok: bool = True, error: str = 'Muse hết lượt'):
        jid, j = self.job_of(row)
        if ok:
            name = Path(j['name']).stem + '.mp4'  # Muse đặt tên video theo tên ảnh nhân vật
            if self.clip_src:
                shutil.copy(self.clip_src, self.media / name)
            else:  # clip thật nhỏ, mỗi clip một màu (md5 khác nhau)
                n = len([x for x in self.jobs.values() if x['status'] == 'done'])
                tiny_clip(self.media / name, f'0x{(n * 2654435761) % 0xFFFFFF:06x}', self.clip_sec)
            j.update(status='done', result={'ok': True, 'mode': 'video', 'filename': name,
                                            'video': {'url': f'/v1/media/{name}', 'filename': name}, 'clips': []})
        else:
            j.update(status='error', error=error)


class FakeEdits:
    """Hàm bản dựng giả (post_edit.register): ghi lại clip, thao tác, render; render ra một file nhỏ."""

    def __init__(self, data: Path):
        self.data, self.created, self.ops, self.renders, self.deleted = data, [], [], [], []

    def create_edit(self, clips, meta, analyze=True):
        eid = f'{len(self.created) + 1:010x}'
        self.created.append({'id': eid, 'clips': clips, 'meta': meta, 'analyze': analyze})
        return {'id': eid, 'clips': [{'src': c['src'], 'dur': 8.0} for c in clips], 'audio': {'music': ''}, 'sounds': []}

    def apply_ops(self, edit_id, ops, by='showcase', group=''):
        self.ops.append((edit_id, ops))
        return {'id': edit_id, 'audio': {'music': ''}, 'sounds': []}

    def delete_edit(self, edit_id, job):
        self.deleted.append((edit_id, job))
        return True

    def probe(self, path):
        return 0.0

    def start_render(self, edit_id, quality='draft'):
        self.renders.append((edit_id, quality))
        out = self.data / 'post' / edit_id / 'render-r1'
        out.mkdir(parents=True, exist_ok=True)
        (out / 'hau_ky.mp4').write_bytes(b'final-' + edit_id.encode())
        job = {'id': 'r1', 'status': 'queued', 'progress': 0}

        async def run():
            job.update(status='done', file=f'/files/post/{edit_id}/render-r1/hau_ky.mp4', progress=1.0)
        return job, asyncio.get_running_loop().create_task(run())


def tiny_clip(path: Path, color: str, sec: int):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c={color}:s=32x56:r=8:d={sec}',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(path)], check=True)


def png(path: Path, color: str = 'red'):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c={color}:s=36x64', '-frames:v', '1',
                    str(path)], check=True)


@pytest.fixture
def env(tmp_path, monkeypatch):
    data = tmp_path / 'data'
    (data / 'uploads').mkdir(parents=True)
    media = tmp_path / 'media'
    media.mkdir()
    for name, color in (('dressed', 'red'), ('person', 'blue'), ('outfit', 'green'), ('bg', 'white')):
        png(data / 'uploads' / f'{name}.png', color)
    agy, node_ = FakeAgy(), FakeNode(media)
    monkeypatch.setattr(agy_session, 'ask_files', agy)
    monkeypatch.setattr(image_gen, 'MUSE_URL', 'http://node.test')
    monkeypatch.setattr(image_gen, 'MUSE_TRANSPORT', httpx.MockTransport(node_.handler))
    monkeypatch.setattr(SC, 'POLL', 0.01)
    monkeypatch.setattr(SC, 'SUBMIT_GAP', 0)
    monkeypatch.setattr(SC, 'SLOTS', SC.Slots())
    drawn = []

    async def fake_generate_one(prompt, refs, dest):  # công cụ ảnh giả (engine agy) qua image_gen.draw_one
        drawn.append({'prompt': prompt, 'refs': list(refs)})
        png(dest, 'yellow')
        return 1.5
    monkeypatch.setattr(image_gen, 'generate_one', fake_generate_one)
    edits = FakeEdits(data)

    def make(edits_impl=None):
        router = SC.create_router(data, edits_impl or edits)
        app = FastAPI()
        app.include_router(router)
        return router, httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://flowfit')
    router, client = make()
    return SimpleNamespace(data=data, media=media, agy=agy, node=node_, edits=edits, client=client, router=router,
                           drawn=drawn, make=make)


async def until(fn, timeout: float = 10):
    for _ in range(int(timeout / 0.01)):
        out = fn()
        if out:
            return out
        await asyncio.sleep(0.01)
    raise AssertionError('chờ quá lâu')


def job_file(env, jid) -> dict:
    return json.loads((env.data / 'showcase' / jid / 'job.json').read_text())


async def new_job(env, **kw) -> dict:
    body = {'inputs': {'dressed': '/files/uploads/dressed.png'}, **kw}
    r = await env.client.post('/api/showcase/jobs', json=body)
    assert r.status_code == 200, r.text
    return r.json()['job']


async def ready_job(env, n_total=40, clip_sec=8, **kw) -> dict:
    """Job đã có ảnh gốc (dùng ảnh khác) + đủ prompt chuyển động."""
    job = await new_job(env, total=n_total, clip_sec=clip_sec, **kw)
    r = await env.client.put(f"/api/showcase/jobs/{job['id']}/master", json={'path': '/files/uploads/person.png'})
    assert r.status_code == 200, r.text
    for c in job['clips']:
        r = await env.client.put(f"/api/showcase/jobs/{job['id']}/clips/{c['k']}", json={'prompt': motion_prompt(c['k'])})
    return r.json()['job']


# ─── (1) bảng quyết định ──────────────────────────────────────────────────────

@pytest.mark.parametrize('inputs,bg,check,need,variant', [
    ({'dressed': 'a'}, 'keep', {'ok': True}, False, None),
    ({'dressed': 'a'}, 'keep', {'ok': False, 'reason': 'Ảnh chưa cầm điện thoại che mặt, cần tạo ảnh gốc'}, True, 'fix'),
    ({'dressed': 'a'}, 'phong-ngu', {'ok': True}, True, 'scene'),
    ({'person': 'p', 'outfits': ['o']}, 'keep', {'ok': None}, True, 'swap'),
    ({'person': 'p', 'outfits': ['o']}, 'showroom', {'ok': True}, True, 'swap-scene'),
])
def test_decision_table_five_rows(inputs, bg, check, need, variant):
    d = SC.decide({'inputs': inputs, 'background': {'id': bg}, 'check': check})
    assert (d['need'], d['variant']) == (need, variant)
    assert d['reason']


def test_clip_count_and_skill_files():
    assert SC.clip_count(40, 8) == 5 and SC.clip_count(10, 10) == 2 and SC.clip_count(80, 5) == 8
    assert SC.clip_count(18, 6) == 3 and SC.clip_count(20, 5) == 4 and SC.clip_count(15, 5) == 3
    ids = [b['id'] for b in SC.backgrounds()]
    assert ids == ['keep', 'phong-ngu', 'phong-thay-do', 'phong-khach', 'cua-go', 'tuong-tron', 'showroom', 'ref']
    for name in ('variant-fix', 'variant-scene', 'variant-swap', 'variant-swap-scene', 'pose-phone', 'pose-camera',
                 'pose-b', 'negative'):
        assert SC.block(name)
    assert 'store name' in SC.block('negative') and 'STORE_NAME' not in (SC.SKILLS / 'master.md').read_text()
    for t in ('cam-may', 'tao-dang'):
        rules = SC.motion_rules({'template': t})
        assert 'Ending Pose' in rules and 'no zoom, no pan' in rules.lower() and 'silent video' in rules.lower()
    assert 'face 100% hidden' in SC.motion_rules({'template': 'cam-may'})


@pytest.mark.asyncio
async def test_options_and_job_shape(env):
    async with env.client:
        o = (await env.client.get('/api/showcase/options')).json()
        assert o['default_background'] == 'keep' and o['pick_background'] == 'phong-ngu'
        assert [p['id'] for p in o['props']] == ['phone', 'camera']
        assert {k: o['limits'][k] for k in ('clip_min', 'clip_max', 'clips_min', 'clips_max', 'total_min', 'total_max')} \
            == {'clip_min': 5, 'clip_max': 10, 'clips_min': 2, 'clips_max': 8, 'total_min': 10, 'total_max': 40}
        assert (o['limits']['total_default'], o['limits']['clip_default']) == (18, 6)  # #221: review 15–20 s, clip 5–6 s
        assert [j['id'] for j in o['joins']] == ['random', 'random-hf', 'fade', 'dissolve', 'fadeblack', 'slideleft',
                                                 'smoothleft', 'circleopen', 'fade-through', 'blur', 'flash',
                                                 'light-leak', 'cut']
        assert o['joins'][0]['name'] == 'Ngẫu nhiên (nhanh)' and o['default_join'] == 'random'
        assert o['joins'][1]['name'] == 'Ngẫu nhiên (nâng cao)' and '10 phút' in o['joins'][1]['hint']
        assert [e['id'] for e in o['engines']] == ['agy', 'muse', 'aidancing', 'codex'] and o['default_engine'] == 'agy'
        job = await new_job(env)
        assert len(job['clips']) == 3 and (job['total'], job['clip_sec']) == (18, 6) and job['join'] == 'random'
        assert job['status'] == 'draft'
        for bad in ({'total': 41}, {'total': 9}, {'clip_sec': 4}, {'clip_sec': 11}):
            r = await env.client.post('/api/showcase/jobs', json={'inputs': {'dressed': '/files/uploads/dressed.png'}, **bad})
            assert r.status_code == 422, bad
        assert job['clips'][0]['row'] == f"showcase-{job['id']}-1"
        assert job_file(env, job['id'])['id'] == job['id']
        r = await env.client.post('/api/showcase/jobs', json={'inputs': {'person': '/files/uploads/person.png'}})
        assert r.status_code == 422
        r = await env.client.post('/api/showcase/jobs', json={'inputs': {'dressed': '/files/uploads/none.png'}})
        assert r.status_code == 400
        listed = (await env.client.get('/api/showcase/jobs')).json()['jobs']
        assert [j['id'] for j in listed] == [job['id']]
        assert set(listed[0]) == {'id', 'created', 'updated', 'template', 'status', 'cleaned', 'master', 'inputs',
                                  'assemble', 'prompted'} and listed[0]['status'] == 'draft'  # #233: tóm tắt, không log
        assert (await env.client.delete(f"/api/showcase/jobs/{job['id']}")).json() == {'ok': True}
        assert (await env.client.get(f"/api/showcase/jobs/{job['id']}")).status_code == 404


# ─── (2) kiểm khớp mẫu ────────────────────────────────────────────────────────

GOOD_A = {'prop': 'phone', 'face_covered': True, 'full_body': True, 'standing': True, 'facing': 'front', 'background': 'phòng ngủ'}


@pytest.mark.asyncio
@pytest.mark.parametrize('template,raw,ok,reason', [
    ('cam-may', GOOD_A, True, 'khớp mẫu'),
    ('cam-may', {**GOOD_A, 'prop': 'none', 'face_covered': False}, False, 'Ảnh chưa cầm điện thoại che mặt, cần tạo ảnh gốc'),
    ('cam-may', {**GOOD_A, 'prop': 'camera'}, False, 'chưa cầm điện thoại'),
    ('cam-may', {**GOOD_A, 'standing': False}, False, 'chưa đứng thẳng'),
    ('tao-dang', {**GOOD_A, 'prop': 'none', 'face_covered': False}, True, 'khớp mẫu'),
    ('tao-dang', {**GOOD_A, 'facing': 'side'}, False, 'chính diện'),
    ('cam-may', 'error', False, 'Không kiểm được ảnh'),
])
async def test_check_match(env, template, raw, ok, reason):
    env.agy.replies['check'] = [SC.AI.DirectorError('agy lỗi') if raw == 'error' else fenced(raw)]
    async with env.client:
        job = await new_job(env, template=template, prop=None if template == 'tao-dang' else 'phone')
        r = await env.client.post(f"/api/showcase/jobs/{job['id']}/check")
        assert r.json()['job']['check']['status'] == 'running'
        done = await until(lambda: (j := job_file(env, job['id']))['check']['status'] == 'done' and j)
    assert done['check']['ok'] is ok and reason in done['check']['reason']
    call = env.agy.of('check')[0]
    assert call['model'] == image_gen.DESCRIBE_MODEL and list(call['files']) == ['input.png']
    if ok:  # khớp: bỏ qua tạo ảnh, ảnh vào là ảnh gốc
        assert done['master']['status'] == 'skipped' and done['master']['path'] == '/files/uploads/dressed.png'
    else:
        assert done['decision'] == {'need': True, 'variant': 'fix', 'reason': done['check']['reason']}


@pytest.mark.asyncio
async def test_check_timeout_means_not_matching(env, monkeypatch):
    monkeypatch.setattr(SC, 'CHECK_TIMEOUT', 0.05)
    env.agy.delay = 1
    env.agy.replies['check'] = [fenced(GOOD_A)]
    async with env.client:
        job = await new_job(env)
        await env.client.post(f"/api/showcase/jobs/{job['id']}/check")
        done = await until(lambda: (j := job_file(env, job['id']))['check']['status'] == 'done' and j)
    assert done['check']['ok'] is False and done['decision']['need'] is True


@pytest.mark.asyncio
async def test_two_images_or_other_background_skip_agy_and_need_master(env):
    async with env.client:
        job = await new_job(env, inputs={'person': '/files/uploads/person.png', 'outfits': ['/files/uploads/outfit.png']})
        r = (await env.client.post(f"/api/showcase/jobs/{job['id']}/check")).json()['job']
        assert r['decision']['variant'] == 'swap' and env.agy.of('check') == []
        job2 = await new_job(env, background={'id': 'ref', 'ref': '/files/uploads/bg.png'})
        assert job2['decision']['variant'] == 'scene'


@pytest.mark.asyncio
async def test_master_prompt_written_by_ai_then_drawn_into_library(env):
    async with env.client:
        job = await new_job(env, inputs={'person': '/files/uploads/person.png', 'outfits': ['/files/uploads/outfit.png']},
                            background={'id': 'phong-ngu'})
        await env.client.post(f"/api/showcase/jobs/{job['id']}/master/prompt")
        j = await until(lambda: (j := job_file(env, job['id']))['master']['prompt'] and j)
        call = env.agy.of('master')[0]
        assert call['model'] == image_gen.WRITER_MODEL and list(call['files']) == ['ref-1.png', 'ref-2.png']
        assert 'OUTFIT SWAP' in call['prompt'] and 'sheer white curtains' in call['prompt']  # ghép đồ + phòng ngủ
        assert '{' not in call['prompt'].split('Khung prompt đã chọn')[1].split('Trả duy nhất')[0]
        r = await env.client.post(f"/api/showcase/jobs/{job['id']}/master", json={'prompt': 'Edited prompt 9:16'})
        assert r.json()['job']['master']['status'] == 'drawing'
        j = await until(lambda: (j := job_file(env, job['id']))['master']['status'] == 'done' and j)
    assert env.drawn == [{'prompt': 'Edited prompt 9:16', 'refs': ['ref-1.png', 'ref-2.png']}]
    lib = image_gen.Library(env.data)
    entry = lib.get(j['master']['image'])
    assert entry['file'] == j['master']['path'] and entry['aspect'] == '9:16' and entry['engine'] == 'agy'


@pytest.mark.asyncio
async def test_master_engine_error_is_reported(env, monkeypatch):
    async def refuse(*a, **k):
        raise image_gen.ImageError('refusal', 'Codex từ chối tạo ảnh này (bộ lọc nội dung).')
    monkeypatch.setattr(image_gen, 'draw_one', refuse)
    async with env.client:
        job = await new_job(env)
        await env.client.post(f"/api/showcase/jobs/{job['id']}/master", json={'prompt': 'x 9:16', 'engine': 'codex'})
        j = await until(lambda: (j := job_file(env, job['id']))['master']['status'] == 'error' and j)
    assert 'Codex' in j['master']['error'] and 'từ chối' in j['master']['error']


# ─── (3) chuyển động ──────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_motion_one_call_returns_n_prompts(env):
    env.agy.replies['motion'] = [clips_reply(range(1, 6))]
    async with env.client:
        job = await ready_job(env)
        await env.client.post(f"/api/showcase/jobs/{job['id']}/motion")
        j = await until(lambda: (j := job_file(env, job['id']))['motion']['status'] == 'done' and j)
    assert len(env.agy.of('motion')) == 1
    assert [c['title'] for c in j['clips']] == [f'Clip {k}' for k in range(1, 6)]
    assert all('Ending Pose' in c['prompt'] for c in j['clips'])
    assert list(env.agy.of('motion')[0]['files']) == ['master.png']


@pytest.mark.asyncio
async def test_motion_missing_clip_is_rewritten_once(env):
    env.agy.replies['motion'] = [clips_reply(range(1, 5)), clips_reply(range(1, 6))]  # thiếu clip 5 → viết lại 1 lần
    async with env.client:
        job = await ready_job(env)
        await env.client.post(f"/api/showcase/jobs/{job['id']}/motion")
        j = await until(lambda: (j := job_file(env, job['id']))['motion']['status'] == 'done' and j)
    calls = env.agy.of('motion')
    assert len(calls) == 2 and 'LẦN TRƯỚC BẠN TRẢ SAI' in calls[1]['prompt']
    assert j['clips'][4]['title'] == 'Clip 5'


@pytest.mark.asyncio
async def test_motion_falls_back_to_one_clip_each(env):
    def per_clip(prompt):
        k = int(prompt.split('viết prompt cho chỉ clip ')[1].split('.')[0].split()[0]) if 'chỉ clip' in prompt else None
        return clips_reply([k]) if k else clips_reply(range(1, 6), bad=2)
    env.agy.replies['motion'] = [per_clip]
    async with env.client:
        job = await ready_job(env)
        await env.client.post(f"/api/showcase/jobs/{job['id']}/motion")
        j = await until(lambda: (j := job_file(env, job['id']))['motion']['status'] == 'done' and j)
        assert len(env.agy.of('motion')) == 2 + 5  # gộp 2 lần, rồi 5 lượt từng clip
        await env.client.post(f"/api/showcase/jobs/{job['id']}/motion", json={'k': 3})  # Viết lại clip 3
        await until(lambda: len(env.agy.of('motion')) == 8 and job_file(env, job['id'])['motion']['status'] == 'done')
    assert all(c['prompt'] for c in j['clips'])


@pytest.mark.parametrize('sec,beats', [
    (6, 'Starting Pose (0:00-0:01), Action (0:01-0:04), Ending Pose (0:04-0:06)'),
    (5, 'Starting Pose (0:00-0:01), Action (0:01-0:03), Ending Pose (0:03-0:05)'),
    (8, 'Starting Pose (0:00-0:01), Hand Actions (0:01-0:03), Body Movement (0:03-0:06), Ending Pose (0:06-0:08)'),
    (10, 'Starting Pose (0:00-0:01), Hand Actions (0:01-0:04), Body Movement (0:04-0:08), Ending Pose (0:08-0:10)'),
])
def test_motion_prompt_length_follows_clip_sec(sec, beats):
    for t in ('cam-may', 'tao-dang'):
        job = {'template': t, 'prop': 'phone', 'clip_sec': sec, 'clips': [SC.new_clip('0123456789', k) for k in (1, 2, 3)]}
        task = SC.motion_task(job, [1, 2, 3])
        assert beats in task and f'"{sec}-second vertical' in task and f'{sec}-second vertical outfit' in task
        assert '<clipSec>' not in task
        if sec != 8:
            assert '8-second' not in task
    rules = SC.motion_rules({'template': 'cam-may', 'clip_sec': 6})
    assert 'Clip 1: đứng vào vị trí như ảnh gốc, rồi bước' in rules and 'Clip 2: tay chạm chi tiết đồ' in rules
    assert 'Clip 3: tạo dáng' in rules
    b = SC.motion_rules({'template': 'tao-dang', 'clip_sec': 6})
    assert 'Clip 1: xoay dứt khoát 360°' in b and 'Clip 2: quay hẳn ra sau' in b and 'Clip 3: chính diện tạo dáng' in b


def test_motion_validation_and_muse_prompt_use_clip_sec():
    good = '6-second vertical outfit-check clip. ' + motion_prompt(1).replace('0:05-0:08', '0:04-0:06').replace('0:02-0:05', '0:01-0:04').replace('0:00-0:02', '0:00-0:01')
    assert SC.clip_problems({'prompt': good}, 1, 6) == []
    wrong = good.replace('6-second', '8-second')
    assert any('"6-second"' in x for x in SC.clip_problems({'prompt': wrong}, 1, 6))
    assert any('quá 0:06' in x for x in SC.clip_problems({'prompt': motion_prompt(1)}, 1, 6))  # mốc 0:08 > 6 s
    job = {'template': 'tao-dang', 'prop': 'phone', 'clip_sec': 6}
    assert SC.muse_prompt(job, {'prompt': wrong}).startswith('6-second vertical outfit-check clip.')


def test_motion_rules_ask_for_lots_of_movement():
    # #227 người dùng: "ưu tiên nhiều chuyển động, hạn chế để nhân vật đứng yên, dùng tay sờ vào trang phục, xoay, pose"
    for t in ('cam-may', 'tao-dang'):
        job = {'template': t, 'prop': 'phone', 'clip_sec': 6, 'clips': [SC.new_clip('0123456789', k) for k in (1, 2, 3)]}
        task = SC.motion_task(job, [1, 2, 3])
        for must in ('Nhịp nào cũng có chuyển động', 'không nhịp nào cô ấy chỉ đứng', 'ít nhất hai trong ba nhóm',
                     'Starting Pose tối đa 1 giây', 'đã bắt đầu chuyển sang động tác', 'chạm', 'xoay người',
                     'đổi dáng', 'liền mạch', 'không đứng giữ lâu', '"stands still"', 'static, locked-off'):
            assert must.lower() in task.lower(), (t, must)
        rules = SC.motion_rules(job)
        assert 'Nhiều chuyển động' in rules and '0,5–1 giây' in rules
        # prompt mẫu trong skill: 400–700 ký tự, qua kiểm (không nhịp đứng yên), có xoay + chạm đồ
        import re
        examples = re.findall(r'^> (.*)$', (SC.SKILLS / f'motion-{t}.md').read_text(), re.M)
        assert len(examples) == 2
        for ex in examples:
            ex = ex.replace('<clipSec>', '6')
            assert 400 <= len(ex) <= 700, len(ex)
            assert SC.clip_problems({'prompt': ex}, 1, 6) == []
            assert re.search(r'\b(turn|turns|spins|swivels)\b', ex) and re.search(r'\b(smooth|pinch|tug|brush)', ex)
            assert 'standing still' not in ex and 'holding the back view' not in ex


def test_validator_rejects_beat_standing_still_over_1s():
    base = ('6-second vertical outfit-check clip. Starting Pose (0:00-0:01): exactly as in the attached image, phone over '
            'the face, already turning. Body Movement (0:01-0:04): {mid} Dress Interaction: fingers pinch the lace trim '
            'and tug the ribbon bow. Ending Pose (0:04-0:06): {end} ')
    moving = 'she turns 3/4 left then right while smoothing the camisole, weight shifting from hip to hip.'
    ok = base.format(mid=moving, end='she swivels back to center, hand dropping, phone still covering the face.')
    ok += 'x' * max(0, 320 - len(ok))
    assert SC.clip_problems({'prompt': ok}, 1, 6) == []  # "phone still covering" không phải đứng yên
    for still in ('she stands still and looks at the camera.', 'she holds still for a moment.',
                  'she holds the pose, motionless.', 'she pauses, holding the back view for a beat.'):
        bad = base.format(mid=still, end='she turns back to center.') + 'x' * 120
        probs = SC.clip_problems({'prompt': bad}, 1, 6)
        assert any('đứng yên quá 1 giây' in x and '0:01-0:04' in x for x in probs), (still, probs)
    end_hold = base.format(mid=moving, end='she stands still, centered.') + 'x' * 120
    assert any('0:04-0:06' in x for x in SC.clip_problems({'prompt': end_hold}, 1, 6))
    short = ('6-second vertical outfit-check clip. Starting Pose (0:00-0:01): standing still exactly as in the image. '
             'Body Movement (0:01-0:04): ' + moving + ' Ending Pose (0:04-0:06): she turns back to center. ' + 'x' * 150)
    assert SC.clip_problems({'prompt': short}, 1, 6) == []  # nhịp 1 giây đầu: được


@pytest.mark.asyncio
async def test_master_note_saved_and_sent_to_ai_writer(env):
    note = 'giữ túi xách, đổi giày thành sneaker trắng'
    async with env.client:
        job = await new_job(env, inputs={'person': '/files/uploads/person.png', 'outfits': ['/files/uploads/outfit.png']},
                            note=note)
        assert job['master_note'] == note and job_file(env, job['id'])['master_note'] == note
        await env.client.post(f"/api/showcase/jobs/{job['id']}/master/prompt")
        await until(lambda: job_file(env, job['id'])['master']['prompt'])
        p = env.agy.of('master')[0]['prompt']
        assert f'«{note}»' in p and 'Ghi chú của người dùng' in p and p.index(note) < p.index('Khung prompt đã chọn')
        # đổi ghi chú qua tùy chọn gửi kèm, xoá ghi chú thì không còn dòng ghi chú
        r = await env.client.post(f"/api/showcase/jobs/{job['id']}/master/prompt", json={'note': '  thêm mũ len  '})
        assert r.json()['job']['master_note'] == 'thêm mũ len'
        await until(lambda: len(env.agy.of('master')) == 2 and job_file(env, job['id'])['master']['status'] == 'idle')
        assert '«thêm mũ len»' in env.agy.of('master')[1]['prompt']
        r = await env.client.post(f"/api/showcase/jobs/{job['id']}/master/prompt", json={'note': ''})
        assert r.json()['job']['master_note'] == ''
        await until(lambda: len(env.agy.of('master')) == 3 and job_file(env, job['id'])['master']['status'] == 'idle')
        assert 'Ghi chú của người dùng' not in env.agy.of('master')[2]['prompt']
        too_long = await env.client.post('/api/showcase/jobs', json={'inputs': {'dressed': '/files/uploads/dressed.png'},
                                                                      'note': 'x' * 501})
        assert too_long.status_code == 422


# ─── (4) clip Muse ────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_clips_send_right_body_parallel_by_accounts_and_retry(env):
    # #221: mỗi tài khoản live chạy tối đa PER_ACCOUNT (2) clip; 2 tài khoản live → 4 chỗ, clip 5 xếp hàng
    assert SC.PER_ACCOUNT == 2
    env.node.accounts = [{'id': 'a0', 'status': 'live'}, {'id': 'a1', 'status': 'live'},
                         {'id': 'x', 'status': 'die'}, {'id': 'y', 'status': 'active'}]
    async with env.client:
        job = await ready_job(env)
        jid = job['id']
        r = await env.client.post(f'/api/showcase/jobs/{jid}/clips')
        assert all(c['status'] == 'queued' for c in r.json()['job']['clips'])
        await until(lambda: len(env.node.bodies) == 4)
        await asyncio.sleep(0.1)
        assert len(env.node.bodies) == 4 and env.node.running_max == 4 and env.node.per_account_max == 2
        assert [x['accountId'] for x in env.node.bodies] == ['a0', 'a1', 'a0', 'a1']  # ít việc nhất, xoay vòng
        master = (env.data / 'uploads' / 'person.png').read_bytes()
        b = env.node.bodies[0]
        assert b['mode'] == 'video' and b['duration'] == '8s' and b['aspectRatio'] == '9:16'
        assert b['audioMode'] == 'off' and b['museStitch'] is False and b['async'] is True
        assert b['rowId'] == f'showcase-{jid}-1' and base64.b64decode(b['characterImage']['b64']) == master
        assert b['characterImage']['mime'] == 'image/png'
        assert len({x['characterImage']['name'] for x in env.node.bodies}) == 4  # tên riêng: video không ghi đè nhau
        assert b['prompt'].endswith('\nCamera Behavior: static, locked-off, eye-level, no zoom, no pan.\n'
                                    'Audio: silent video, no music, no dialogue, no voice.\n'
                                    'Use the attached image as the exact first frame: same person, same outfit, '
                                    'same background, same framing. Static camera.')
        assert 'face 100% hidden' in b['prompt'] and b['prompt'].startswith(motion_prompt(1).strip())
        env.node.finish(f'showcase-{jid}-1')
        env.node.finish(f'showcase-{jid}-2', ok=False)
        await until(lambda: len(env.node.bodies) == 5)
        assert env.node.bodies[4]['rowId'] == f'showcase-{jid}-5'  # tài khoản vừa rảnh (clip 1 / clip 2 trả chỗ)
        j = await until(lambda: (j := job_file(env, jid))['clips'][1]['status'] == 'error' and j)
        assert 'Muse hết lượt' in j['clips'][1]['error'] and j['clips'][0]['status'] == 'done'
        assert j['clips'][0]['file'] == f'khoe-do-{jid}-c1-t1.mp4'
        await asyncio.sleep(0.1)
        assert len(env.node.bodies) == 5  # không tự thử lại
        r = await env.client.post(f'/api/showcase/jobs/{jid}/clips', json={'k': 2})  # Thử lại clip 2
        assert r.json()['job']['clips'][1]['tries'] == 2
        await until(lambda: len(env.node.bodies) == 6)
        assert env.node.bodies[-1]['rowId'] == f'showcase-{jid}-2'
        assert env.node.bodies[-1]['characterImage']['name'] == f'khoe-do-{jid}-c2-t2.png'
        other = ({'a0', 'a1'} - {env.node.bodies[4]['accountId']}).pop()  # tài khoản còn 1 chỗ
        assert env.node.bodies[-1]['accountId'] == other and env.node.per_account_max == 2
        env.node.finish(f'showcase-{jid}-4', ok=False, error='Không tải được file video từ Muse.ai: TypeError: Failed to fetch')
        j = await until(lambda: (j := job_file(env, jid))['clips'][3]['status'] == 'error' and j)
        assert j['clips'][3]['error'] == 'Muse tạo xong nhưng tải về lỗi, bấm Thử lại'
        events = (env.data / 'showcase' / jid / 'events.jsonl').read_text()
        rows = [json.loads(x) for x in events.splitlines()]
        assert {r['event'] for r in rows} >= {'job', 'clip'}
        assert all(r['data']['job']['id'] == jid for r in rows if r['event'] == 'job')
        # #233: tiến độ clip chỉ kèm phần đổi, không cả job
        ticks = [r['data'] for r in rows if r['event'] == 'clip']
        assert all(set(t) == {'type', 'k', 'patch'} and set(t['patch']) == {'progress', 'progress_text', 'status'}
                   for t in ticks)
        done = j['clips'][0]
        assert (done['width'], done['height'], done['dur'], done['has_audio']) == (32, 56, 8.0, False) and done['md5']
        await env.client.delete(f'/api/showcase/jobs/{jid}')


@pytest.mark.asyncio
async def test_three_accounts_run_six_clips_at_once(env):
    async with env.client:
        job = await ready_job(env, n_total=40, clip_sec=5)  # 8 clip, 3 tài khoản × 2 = 6 chỗ
        await env.client.post(f"/api/showcase/jobs/{job['id']}/clips")
        await until(lambda: len(env.node.bodies) == 6)
        await asyncio.sleep(0.1)
        assert len(env.node.bodies) == 6 and env.node.per_account_max == 2
        assert sorted(x['accountId'] for x in env.node.bodies) == ['a0', 'a0', 'a1', 'a1', 'a2', 'a2']
        await env.client.delete(f"/api/showcase/jobs/{job['id']}")


@pytest.mark.parametrize('raw,kind,text', [
    ('Muse từ chối: "Mình chưa làm được video này"', 'refused',
     'Muse từ chối: "Mình chưa làm được video này". Chỉnh ảnh gốc (vd đổi trang phục kín hơn) rồi bấm Thử lại'),
    ('Error: Muse báo giới hạn lượt, thử lại sau: "已达到上限"', 'limit',
     'Muse báo giới hạn lượt, thử lại sau: "已达到上限". Muse đang giới hạn lượt, thử lại sau ít phút'),
    ('Muse hết lượt', None, 'Muse lỗi: Muse hết lượt'),
    (None, None, 'Muse lỗi: không rõ'),
])
def test_muse_error_mapping(raw, kind, text):
    assert SC.muse_error(raw) == (text, kind)


@pytest.mark.asyncio
async def test_refused_and_limit_errors_show_on_clip_without_prefix(env):
    async with env.client:
        job = await ready_job(env, n_total=24, clip_sec=8)
        jid = job['id']
        await env.client.post(f'/api/showcase/jobs/{jid}/clips')
        await until(lambda: len(env.node.bodies) == 3)
        env.node.finish(f'showcase-{jid}-1', ok=False, error='Muse từ chối: "Nội dung vi phạm"')
        env.node.finish(f'showcase-{jid}-2', ok=False, error='Muse báo giới hạn lượt, thử lại sau: "out of credits"')
        j = await until(lambda: (j := job_file(env, jid))['clips'][1]['status'] == 'error'
                        and j['clips'][0]['status'] == 'error' and j)
        c1, c2 = j['clips'][0], j['clips'][1]
        assert c1['error_kind'] == 'refused' and not c1['error'].startswith('Muse lỗi')
        assert c1['error'] == 'Muse từ chối: "Nội dung vi phạm". ' + SC.REFUSED_HINT
        assert c2['error_kind'] == 'limit' and c2['error'] == 'Muse báo giới hạn lượt, thử lại sau: "out of credits". ' + SC.LIMIT_HINT
        r = await env.client.post(f'/api/showcase/jobs/{jid}/clips', json={'k': 1})  # Thử lại: xoá loại lỗi
        assert r.json()['job']['clips'][0]['error_kind'] is None
        await env.client.delete(f'/api/showcase/jobs/{jid}')


@pytest.mark.asyncio
async def test_clips_need_master_and_prompts(env):
    async with env.client:
        job = await new_job(env)
        assert (await env.client.post(f"/api/showcase/jobs/{job['id']}/clips")).status_code == 422
        await env.client.put(f"/api/showcase/jobs/{job['id']}/master", json={'path': '/files/uploads/person.png'})
        r = await env.client.post(f"/api/showcase/jobs/{job['id']}/clips")
        assert r.status_code == 422 and 'chưa có prompt' in r.json()['detail']


# ─── (5) ghép · (6) Thử lại sau khi ghép ──────────────────────────────────────

async def run_all(env, jid, n):
    await env.client.post(f'/api/showcase/jobs/{jid}/clips')
    for k in range(1, n + 1):
        await until(lambda: any(j['row'] == f'showcase-{jid}-{k}' for j in env.node.jobs.values()))
        env.node.finish(f'showcase-{jid}-{k}')


@pytest.mark.asyncio
async def test_all_clips_done_auto_assembles_then_retry_makes_new_edit(env):
    async with env.client:
        job = await ready_job(env, n_total=24, clip_sec=8)  # 3 clip
        jid = job['id']
        await run_all(env, jid, 3)
        j = await until(lambda: (j := job_file(env, jid))['assemble']['status'] == 'done' and j)
        [created] = env.edits.created
        assert [c['src'] for c in created['clips']] == [str(env.media / f'khoe-do-{jid}-c{k}-t1.mp4') for k in (1, 2, 3)]
        assert created['meta']['source'] == 'showcase' and created['meta']['job'] == jid and created['analyze'] is False
        [(eid, ops)] = env.edits.ops
        assert eid == created['id']
        # #221: tăng tốc SPEED cả clip theo độ dài đo thật, rồi nối Ngẫu nhiên (mặc định) 0,3 s, không trùng chỗ liền trước
        assert ops[:3] == [{'op': 'clip.speed', 'index': i, 't0': 0.0, 't1': 8.0, 'rate': 1.15, 'audio': 'mute'}
                           for i in range(3)]
        # #227: bỏ đoạn đứng yên đầu mọi clip (clip 1: 0,8 s; còn lại 1 s), clip 8 s vẫn còn ≥ 2,5 s
        assert ops[3:6] == [{'op': 'clip.trim', 'index': 0, 'in': 0.8}, {'op': 'clip.trim', 'index': 1, 'in': 1.0},
                            {'op': 'clip.trim', 'index': 2, 'in': 1.0}]
        assert j['assemble']['trims'] == [0.8, 1.0, 1.0]
        joins = [o for o in ops[6:]]
        assert [(o['op'], o['index'], o['dur']) for o in joins] == [('join.set', 0, 0.3), ('join.set', 1, 0.3)]
        types = [o['type'] for o in joins]
        assert set(types) <= set(SC.RANDOM_POOL) and types[0] != types[1]
        assert j['assemble']['joins'] == types and j['assemble']['speed'] == SC.SPEED
        assert env.edits.renders == [(created['id'], 'final')]
        [name] = env.node.uploads
        assert name.startswith('khoe-do-') and (env.media / name).read_bytes() == b'final-' + created['id'].encode()
        a = j['assemble']
        assert a['file'] == name and a['edit_id'] == created['id'] and a['export'].startswith('/files/post/')
        assert [c['dur'] for c in j['clips']] == [8.0, 8.0, 8.0]
        # (6) Thử lại clip 2 sau khi đã ghép: bản dựng mới + file mới, bản cũ giữ
        await env.client.post(f'/api/showcase/jobs/{jid}/clips', json={'k': 2})
        await until(lambda: len(env.node.bodies) == 4)
        env.node.finish(f'showcase-{jid}-2')
        j = await until(lambda: (j := job_file(env, jid))['assemble']['status'] == 'done'
                        and len(env.edits.created) == 2 and j)
        assert env.edits.created[1]['clips'][1]['src'].endswith(f'c2-t2.mp4')
        assert j['assemble']['edit_id'] == env.edits.created[1]['id']
        assert j['assemble']['history'][0]['edit_id'] == created['id'] and j['assemble']['history'][0]['file'] == name
        assert set(j['assemble']['history'][0]) == {'edit_id', 'file', 'clips', 'finished'}
        assert len(env.node.uploads) == 2 and (env.media / name).exists()
        r = await env.client.post(f'/api/showcase/jobs/{jid}/assemble')  # ghép lại bằng tay
        assert r.status_code == 200
        await until(lambda: len(env.edits.created) == 3 and job_file(env, jid)['assemble']['status'] == 'done')


@pytest.mark.asyncio
async def test_chosen_hf_join_used_everywhere_with_0_3(env):
    async with env.client:
        env.node.clip_sec = 10
        job = await ready_job(env, n_total=20, clip_sec=10, join='blur')
        await run_all(env, job['id'], 2)
        await until(lambda: job_file(env, job['id'])['assemble']['status'] == 'done')
    assert env.edits.ops[0][1] == [{'op': 'clip.speed', 'index': i, 't0': 0.0, 't1': 8.0, 'rate': SC.SPEED, 'audio': 'mute'}
                                   for i in range(2)] + [{'op': 'clip.trim', 'index': 0, 'in': 0.8},
                                                         {'op': 'clip.trim', 'index': 1, 'in': 1.0}] + [
                                       {'op': 'join.set', 'index': 0, 'type': 'blur', 'dur': 0.3}]


def test_head_trim_keeps_at_least_2_5_seconds():
    assert (SC.TRIM_HEAD, SC.TRIM_HEAD_FIRST, SC.TRIM_KEEP) == (1.0, 0.8, 2.5)
    assert [SC.head_trim(i, 6.0) for i in range(3)] == [0.8, 1.0, 1.0]
    assert SC.head_trim(1, 3.0) == 0.5 and SC.head_trim(0, 3.0) == 0.5  # clip ngắn: bỏ ít hơn
    assert SC.head_trim(1, 2.0) == 0.0 and SC.head_trim(0, 2.5) == 0.0  # quá ngắn: không bỏ
    for i in range(4):
        for dur in (2.0, 2.6, 3.0, 3.4, 5.0, 6.0, 10.0):
            assert dur - SC.head_trim(i, dur) >= SC.TRIM_KEEP - 1e-9 or SC.head_trim(i, dur) == 0


@pytest.mark.parametrize('join,pool', [('random', SC.RANDOM_POOL), ('random-hf', SC.RANDOM_HF_POOL)])
def test_random_joins_never_repeat_back_to_back(join, pool):
    import random
    for seed in range(300):
        types = SC.join_types(join, 7, random.Random(seed))
        assert len(types) == 7 and set(types) <= set(pool)
        assert all(a != b for a, b in zip(types, types[1:])), types
    seen = {t for seed in range(50) for t in SC.join_types(join, 7, random.Random(seed))}
    assert seen == set(pool)  # mọi kiểu đều được chọn
    assert SC.join_types('flash', 3) == ['flash'] * 3 and SC.join_types(join, 0) == []
    import post_edit
    for t in pool:  # 0,3 s nằm trong khoảng dur Hậu kỳ cho phép của mọi kiểu
        assert t in post_edit.JOIN_DUR and post_edit.JoinSet(op='join.set', index=0, type=t, dur=SC.JOIN_DUR).dur == 0.3


def test_fast_random_pool_is_ffmpeg_only():
    import post_edit
    assert SC.RANDOM_POOL == ('fade', 'dissolve', 'fadeblack', 'slideleft', 'smoothleft', 'circleopen')
    assert not set(SC.RANDOM_POOL) & post_edit.HF_JOINS and set(SC.RANDOM_POOL) <= set(post_edit.XFADE_JOINS)
    assert SC.RANDOM_HF_POOL == ('fade', 'blur', 'fade-through', 'flash', 'light-leak')
    assert set(SC.RANDOM_HF_POOL) - {'fade'} <= post_edit.HF_JOINS
    ids = {j['id'] for j in SC.JOINS} - {'random', 'random-hf'}
    assert ids <= set(post_edit.JOIN_DUR) | {'cut'}


def test_only_showcase_ops_batch_is_exempt_from_no_three_in_a_row():
    """#233: miễn luật theo lượt thao tác của Khoe đồ nhanh (rules=False), không theo meta.source của bản dựng."""
    import post_edit
    clips = [post_edit.Clip(src=f'/c{k}.mp4', out=8, dur=8) for k in range(5)]
    joins = [post_edit.Join(type='cut') for _ in range(4)]
    ops = [post_edit.JoinSet(op='join.set', index=i, type='fade', dur=0.3) for i in range(4)]
    for source, rules, ok in (('showcase', False, True), ('showcase', True, False), ('', True, False)):
        e = post_edit.Edit(id='0123456789', clips=clips, joins=joins, meta={'source': source} if source else {})
        try:
            for op in ops:
                e = post_edit.apply(e, op, rules)
        except post_edit.OpError as exc:
            assert not ok and 'lặp quá 2 lần' in str(exc)
        else:
            assert ok and [j.type for j in e.joins] == ['fade'] * 4 and all(j.dur == 0.3 for j in e.joins)


@pytest.mark.asyncio
async def test_live_stream_sends_snapshot_first_and_keeps_few_events(tmp_path):
    """#233: SSE của job gửi ảnh chụp job đầy đủ khi nối / nối lại rồi mới tới sự kiện mới (không phát lại lịch sử),
    RAM chỉ giữ KEEP sự kiện; id nối tiếp events.jsonl cũ."""
    path = tmp_path / 'events.jsonl'
    path.write_text('{"id": 1}\n{"id": 2}\n')
    live = SC.Live(path)
    for n in range(SC.Live.KEEP + 20):
        live.emit('clip', {'type': 'clip', 'k': 1, 'patch': {'progress': n}})
    assert live.last == SC.Live.KEEP + 22 and len(live.recent) == SC.Live.KEEP
    out = live.stream(lambda: {'type': 'job', 'job': {'id': 'x'}})
    first = await out.__anext__()
    assert first.startswith(f'id: {live.last}\nevent: job\n') and '"id": "x"' in first
    live.emit('clip', {'type': 'clip', 'k': 2, 'patch': {'progress': 5}})
    nxt = await asyncio.wait_for(out.__anext__(), 1)
    assert nxt.startswith(f'id: {live.last}\nevent: clip\n') and '"k": 2' in nxt
    await out.aclose()
    assert len(path.read_text().splitlines()) == live.last


# ─── (7) khởi động lại ────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_resume_follows_running_clips_and_marks_lost(env):
    async with env.client:
        job = await ready_job(env, n_total=24, clip_sec=8)
    jid = job['id']
    j = job_file(env, jid)
    now = __import__('time').time()
    j['clips'][0].update(status='running', muse_job='job_alive', started=now, tries=1)  # Node còn job
    j['clips'][1].update(status='running', muse_job='job_gone', started=now, tries=1)  # Node mất job, task còn
    j['clips'][2].update(status='running', muse_job='job_lost', started=now, tries=1)  # mất hẳn
    j['master'].update(status='drawing')
    (env.data / 'showcase' / jid / 'job.json').write_text(json.dumps(j))
    env.node.jobs['job_alive'] = {'status': 'running', 'row': f'showcase-{jid}-1', 'name': 'a.png', 'result': None,
                                  'error': None}
    env.node.tasks = [{'row_id': f'showcase-{jid}-2', 'status': 'succeeded', 'created_at': now + 1,
                       'result': {'video': {'url': '/v1/media/b.mp4', 'filename': 'b.mp4'}}},
                      {'row_id': f'showcase-{jid}-3', 'status': 'succeeded', 'created_at': now - 1000,  # task cũ hơn lần chạy
                       'result': {'video': {'filename': 'old.mp4'}}}]
    tiny_clip(env.media / 'b.mp4', 'purple', 8)
    router, client = env.make()  # FlowFit mới: router mới đọc lại từ đĩa
    async with client:
        await router.resume()
        j = await until(lambda: (j := job_file(env, jid))['clips'][2]['status'] == 'error'
                        and j['clips'][1]['status'] == 'done' and j)
        assert j['clips'][1]['file'] == 'b.mp4' and j['clips'][2]['error'] == SC.LOST
        assert j['clips'][0]['status'] == 'running' and j['master']['status'] == 'error'
        env.node.finish(f'showcase-{jid}-1')
        await until(lambda: job_file(env, jid)['clips'][0]['status'] == 'done')
        r = (await client.get(f'/api/showcase/jobs/{jid}')).json()['job']
        assert r['clips'][0]['file'] == 'a.mp4'


def test_server_mounts_showcase(monkeypatch, tmp_path):
    monkeypatch.setenv('KOL_DATA_DIR', str(tmp_path / 'data'))
    monkeypatch.syspath_prepend(str(ROOT))
    spec = importlib.util.spec_from_file_location('flowfit_server_showcase_test', ROOT / 'server.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    paths = {getattr(r, 'path', '') for r in module.app.routes} | {
        getattr(x, 'path', '') for r in module.app.routes for x in getattr(getattr(r, 'original_router', None) or r, 'routes', [])}
    assert {'/api/showcase/options', '/api/showcase/jobs/{jid}/stream', '/api/showcase/jobs/{jid}/clips/{k}'} <= paths
    assert callable(module.post.edits.create_edit) and callable(module.post.edits.apply_ops)


# ─── ghép thật bằng ffmpeg (5 clip 2 s) ───────────────────────────────────────

def colour_clip(path: Path, color: str, audio: bool, sec: float = 2):
    args = ['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c={color}:s=270x480:r=24:d={sec}']
    if audio:
        args += ['-f', 'lavfi', '-i', f'sine=f=440:d={sec}', '-shortest']
    subprocess.run([*args, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', *(['-c:a', 'aac'] if audio else []), str(path)],
                   check=True)


class FirstUnused:
    """random giả cho join_types: lần lượt mỗi kiểu một lần (ghép thật phủ đủ cả RANDOM_POOL)."""

    def __init__(self):
        self.used = []

    def choice(self, xs):
        x = next((t for t in xs if t not in self.used), xs[0])
        self.used.append(x)
        return x


async def real_assemble(env, monkeypatch, join: str) -> tuple[dict, float]:
    """6 clip 3,5 s (#227: đủ dài để bỏ đầu 0,8 / 1 s mà còn 2,5 s), chuyển cảnh `join` (Ngẫu nhiên: lần lượt mỗi kiểu
    một lần), tăng tốc 1,15 mọi clip; render bản cuối thật qua Hậu kỳ (bản dựng showcase miễn luật không lặp)."""
    import post_render
    monkeypatch.setattr(SC, 'random', FirstUnused())
    real = post_render.create_router(env.data, lambda *a: (_ for _ in ()).throw(RuntimeError('không dùng')),
                                     video_dur, lambda p: '/files/' + str(Path(p).relative_to(env.data)),
                                     lambda u: env.data / u.removeprefix('/files/')).edits
    router, client = env.make(real)
    async with client:
        job = await ready_job(env, n_total=10, clip_sec=5, join=join)  # 2 clip theo số; sửa thành 6 clip bên dưới
        jid = job['id']
        assert job['join'] == join
        j = job_file(env, jid)
        names = []
        for k, color in enumerate(('red', 'green', 'blue', 'yellow', 'white', 'purple'), 1):
            name = f'c{k}.mp4'
            colour_clip(env.media / name, color, audio=k == 2, sec=3.5)  # clip 2 có tiếng: phải bị tắt
            names.append(name)
        j['clips'] = [{**j['clips'][0], 'k': k, 'row': f'showcase-{jid}-{k}', 'status': 'done', 'file': n}
                      for k, n in enumerate(names, 1)]
        (env.data / 'showcase' / jid / 'job.json').write_text(json.dumps(j))
        router2, client2 = env.make(real)
        async with client2:
            t0 = time.monotonic()
            await router2.resume()
            j = await until(lambda: (j := job_file(env, jid))['assemble']['status'] in ('done', 'error') and j, 900)
            took = time.monotonic() - t0
    assert j['assemble']['status'] == 'done', j['assemble']
    edit = json.loads((env.data / 'post' / j['assemble']['edit_id'] / 'edit.json').read_text())
    assert [x['type'] for x in edit['joins']] == j['assemble']['joins'] and all(x['dur'] == 0.3 for x in edit['joins'])
    assert all(c['speed']['rate'] == SC.SPEED for c in edit['clips'])
    trims = [SC.head_trim(i, c['dur']) for i, c in enumerate(j['clips'])]
    assert trims == [0.8] + [1.0] * 5 and j['assemble']['trims'] == trims
    assert [round(c['in'], 3) for c in edit['clips']] == trims  # bỏ đầu bằng clip.trim của Hậu kỳ
    assert all(c['out'] - c['in'] >= SC.TRIM_KEEP for c in edit['clips'])
    out = env.media / j['assemble']['file']
    probe = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,width,height',
                                       '-show_entries', 'format=duration', '-of', 'json', str(out)],
                                      capture_output=True, text=True, check=True).stdout)
    video = [s for s in probe['streams'] if s['codec_type'] == 'video'][0]
    assert (video['width'], video['height']) == (1080, 1920)
    untrimmed = sum(c['dur'] for c in j['clips']) / SC.SPEED - 5 * SC.JOIN_DUR  # độ dài đo thật, ≈ 21/1,15 − 1,5
    expected = untrimmed - sum(trims) / SC.SPEED  # #227: ngắn hơn ≈ (0,8 + 5×1)/1,15 ≈ 5 s
    assert abs(float(probe['format']['duration']) - expected) < 0.25, (probe['format']['duration'], expected)
    assert abs(j['assemble']['duration'] - expected) < 0.25
    if any(s['codec_type'] == 'audio' for s in probe['streams']):  # Hậu kỳ luôn có track tiếng: phải im lặng
        vol = subprocess.run(['ffmpeg', '-v', 'info', '-i', str(out), '-af', 'volumedetect', '-f', 'null', '-'],
                             capture_output=True, text=True).stderr
        assert 'max_volume: -91' in vol or 'max_volume: -inf' in vol, vol[-300:]
    receipt = env.data / j['assemble']['export'].removeprefix('/files/')
    assert (receipt.parent / 'receipt.json').is_file()  # biên nhận Xuất: Đăng bài thấy video
    return j, took


@pytest.mark.skipif(not FFMPEG, reason='cần ffmpeg')
@pytest.mark.asyncio
async def test_real_assemble_fast_random_joins_without_hyperframes(env, monkeypatch):
    # #229 Ngẫu nhiên (nhanh): 5 chỗ nối = 5 kiểu ffmpeg xfade đầu của RANDOM_POOL, HyperFrames không được gọi
    import post_hf
    monkeypatch.setattr(post_hf, 'render', lambda *a, **k: (_ for _ in ()).throw(AssertionError('không dùng HyperFrames')))
    j, took = await real_assemble(env, monkeypatch, 'random')
    assert j['assemble']['joins'] == list(SC.RANDOM_POOL[:5])
    print(f'ghép nhanh 6 clip: {took:.1f} s')


@pytest.mark.skipif(not FFMPEG, reason='cần ffmpeg')
@pytest.mark.skipif(not __import__('post_hf').BIN.exists(), reason='cần HyperFrames (cd flowfit/hf && npm ci)')
@pytest.mark.asyncio
async def test_real_assemble_random_hf_joins_speed_silent_1080x1920(env, monkeypatch):
    # Ngẫu nhiên (nâng cao): 5 chỗ nối = đủ 5 kiểu RANDOM_HF_POOL (fade ffmpeg + 4 kiểu HyperFrames)
    j, took = await real_assemble(env, monkeypatch, 'random-hf')
    assert j['assemble']['joins'] == list(SC.RANDOM_HF_POOL)
    print(f'ghép nâng cao 6 clip: {took:.1f} s')


# ─── tùy chọn gửi kèm · kiểm file clip · giãn lượt gửi ────────────────────────

@pytest.mark.asyncio
async def test_options_sent_with_check_and_motion_update_job(env):
    env.agy.replies['check'] = [fenced(GOOD_A)]
    env.agy.replies['motion'] = [clips_reply(range(1, 4))]
    async with env.client:
        job = await new_job(env)
        r = await env.client.post(f"/api/showcase/jobs/{job['id']}/check",
                                  json={'template': 'tao-dang', 'total': 30, 'clip_sec': 10, 'join': 'cut'})
        j = r.json()['job']
        assert (j['template'], j['total'], j['clip_sec'], j['join'], len(j['clips'])) == ('tao-dang', 30, 10, 'cut', 3)
        j = await until(lambda: (j := job_file(env, job['id']))['check']['status'] == 'done' and j)
        assert j['master']['status'] == 'skipped'
        r = await env.client.post(f"/api/showcase/jobs/{job['id']}/master/prompt",
                                  json={'background': {'id': 'phong-khach'}})
        j = r.json()['job']
        assert j['background']['id'] == 'phong-khach' and j['decision']['variant'] == 'scene'
        assert j['master']['status'] == 'writing' and j['check']['status'] == 'idle'
        await until(lambda: job_file(env, job['id'])['master']['status'] == 'idle')
        await env.client.put(f"/api/showcase/jobs/{job['id']}/master", json={'path': '/files/uploads/person.png'})
        r = await env.client.post(f"/api/showcase/jobs/{job['id']}/motion", json={'clip_sec': 10, 'total': 30})
        assert r.status_code == 200, r.text
        await until(lambda: job_file(env, job['id'])['motion']['status'] == 'done')
        bad = await env.client.post(f"/api/showcase/jobs/{job['id']}/check", json={'inputs': {'dressed': '/x.png'}})
        assert bad.status_code == 400


@pytest.mark.asyncio
async def test_broken_or_duplicate_clip_file_is_an_error(env, monkeypatch):
    async with env.client:
        job = await ready_job(env, n_total=24, clip_sec=8)
        jid = job['id']
        await env.client.post(f'/api/showcase/jobs/{jid}/clips')
        await until(lambda: len(env.node.bodies) == 3)
        env.node.finish(f'showcase-{jid}-1')
        await until(lambda: job_file(env, jid)['clips'][0]['status'] == 'done')
        env.node.clip_src = env.media / f'khoe-do-{jid}-c1-t1.mp4'  # Muse trả file trùng hệt clip 1
        env.node.finish(f'showcase-{jid}-2')
        _, j3 = env.node.job_of(f'showcase-{jid}-3')
        env.node.clip_src = None
        (env.media / 'broken.mp4').write_bytes(b'\x00\x00\x00\x18ftypmp42' + b'\x17' * 4000)  # không giải mã được
        j3.update(status='done', result={'video': {'filename': 'broken.mp4'}})
        j = await until(lambda: (j := job_file(env, jid))['clips'][1]['status'] == 'error'
                        and j['clips'][2]['status'] == 'error' and j)
    assert j['clips'][1]['error'] == SC.BAD_FILE and 'trùng' in j['clips'][1]['error_detail']
    assert j['clips'][2]['error'] == SC.BAD_FILE
    assert j['assemble']['status'] == 'idle' and env.edits.created == []


@pytest.mark.asyncio
async def test_submissions_are_staggered(env, monkeypatch):
    monkeypatch.setattr(SC, 'SUBMIT_GAP', 0.3)
    async with env.client:
        job = await ready_job(env, n_total=24, clip_sec=8)
        await env.client.post(f"/api/showcase/jobs/{job['id']}/clips")
        await until(lambda: len(env.node.bodies) == 3)
        gaps = [b - a for a, b in zip(env.node.times, env.node.times[1:])]
        assert all(g >= 0.28 for g in gaps), gaps
        await env.client.delete(f"/api/showcase/jobs/{job['id']}")


# ─── #229 Dọn clip, chỉ giữ video ─────────────────────────────────────────────

async def done_job_on_disk(env, edits=('e1e1e1e1e1', 'e2e2e2e2e2')) -> dict:
    """Job đã ghép 2 lần: clip 2 thử 2 lần (file t1 ở old_files), lần ghép trước trong history, file có thật trong
    Thư viện giả (+ file lạ của job khác / người dùng không được đụng)."""
    job = await ready_job(env, n_total=24, clip_sec=8)
    jid = job['id']
    j = job_file(env, jid)
    for k in (1, 2, 3):
        c = j['clips'][k - 1]
        c.update(status='done', file=f'khoe-do-{jid}-c{k}-t{2 if k == 2 else 1}.mp4', tries=2 if k == 2 else 1)
        c['url'] = f"/v1/media/{c['file']}"
    j['clips'][1]['old_files'] = [f'khoe-do-{jid}-c2-t1.mp4']
    files = [c['file'] for c in j['clips']]
    j['assemble'].update(status='done', edit_id=edits[1], render_job='r2r2r2r2r2', file='khoe-do-20261031-120000.mp4',
                         url='/v1/media/khoe-do-20261031-120000.mp4', clips=files,
                         export=f'/files/post/{edits[1]}/render-r2r2r2r2r2/hau_ky.mp4',
                         history=[{'edit_id': edits[0], 'render_job': 'r1', 'file': 'khoe-do-20261031-110000.mp4',
                                   'url': '/v1/media/khoe-do-20261031-110000.mp4', 'export': None, 'finished': 1,
                                   'clips': [files[0], f'khoe-do-{jid}-c2-t1.mp4', files[2]]}])
    (env.data / 'showcase' / jid / 'job.json').write_text(json.dumps(j))
    for name in [*files, f'khoe-do-{jid}-c2-t1.mp4', f'khoe-do-{jid}-c3-t9.mp4',  # t9: chỉ còn theo tên file
                 'khoe-do-20261031-120000.mp4', 'khoe-do-20261031-110000.mp4', 'other.mp4', 'khoe-do-0000000000-c1-t1.mp4']:
        (env.media / name).write_bytes(b'x')
    silent = env.data / 'showcase' / jid / 'silent'
    silent.mkdir()
    (silent / 'c2-a.mp4').write_bytes(b'x')
    router, client = env.make()
    env.client = client
    return j


@pytest.mark.asyncio
async def test_cleanup_deletes_clips_and_old_finals_keeps_final_and_master(env):
    j = await done_job_on_disk(env)
    jid = j['id']
    async with env.client:
        r = await env.client.post(f'/api/showcase/jobs/{jid}/cleanup')
        assert r.status_code == 200, r.text
        out = r.json()
        job = out['job']
        left = sorted(p.name for p in env.media.iterdir())
        assert left == ['khoe-do-0000000000-c1-t1.mp4', 'khoe-do-20261031-120000.mp4', 'other.mp4']
        assert sorted(out['deleted']) == sorted([f'khoe-do-{jid}-c1-t1.mp4', f'khoe-do-{jid}-c2-t1.mp4',
                                                 f'khoe-do-{jid}-c2-t2.mp4', f'khoe-do-{jid}-c3-t1.mp4',
                                                 f'khoe-do-{jid}-c3-t9.mp4', 'khoe-do-20261031-110000.mp4'])
        assert 'khoe-do-20261031-120000.mp4' not in env.node.deletes and out['missing'] == []
        assert env.edits.deleted == [('e1e1e1e1e1', jid), ('e2e2e2e2e2', jid)]  # #231: cả bản dựng hiện tại
        assert not (env.data / 'showcase' / jid / 'silent').exists()
        assert job['cleaned'] is True and job['cleaned_at'] and job['status'] == 'done'
        a = job['assemble']
        assert (a['file'], a['edit_id'], a['history'], a['status']) == ('khoe-do-20261031-120000.mp4', None, [], 'done')
        assert job['master']['path'] == '/files/uploads/person.png' and (env.data / 'uploads' / 'person.png').is_file()
        assert all(c['file'] is None and c['url'] is None and c['cleaned'] and c['prompt'] and 'old_files' not in c
                   for c in job['clips'])
        assert job_file(env, jid)['cleaned'] is True
        # gọi lại: vẫn được, không xoá thêm gì
        r = await env.client.post(f'/api/showcase/jobs/{jid}/cleanup')
        assert r.status_code == 200 and r.json()['deleted'] == []
        assert sorted(p.name for p in env.media.iterdir()) == left
        # đã dọn: thử lại / ghép lại bị chặn kèm lý do
        for url, body in (('clips', {'k': 1}), ('clips', {}), ('assemble', {})):
            r = await env.client.post(f'/api/showcase/jobs/{jid}/{url}', json=body)
            assert r.status_code == 409 and 'Đã dọn clip' in r.json()['detail']


@pytest.mark.asyncio
async def test_cleanup_with_files_already_gone_and_not_done_job(env):
    # như job b489410b3d của người dùng: clip + bản dựng đã xoá tay, chỉ còn video cuối
    j = await done_job_on_disk(env)
    jid = j['id']
    for p in env.media.glob(f'khoe-do-{jid}-*'):
        p.unlink()
    (env.media / 'khoe-do-20261031-110000.mp4').unlink()
    async with env.client:
        assert (await env.client.get(f'/api/showcase/jobs/{jid}')).status_code == 200
        r = await env.client.post(f'/api/showcase/jobs/{jid}/cleanup')
        assert r.status_code == 200, r.text
        assert r.json()['deleted'] == [] and len(r.json()['missing']) == 5
        assert (env.media / 'khoe-do-20261031-120000.mp4').is_file() and r.json()['job']['cleaned']
        draft = await new_job(env)
        r = await env.client.post(f"/api/showcase/jobs/{draft['id']}/cleanup")
        assert r.status_code == 422 and 'Chưa có video hoàn chỉnh' in r.json()['detail']


def test_delete_edit_removes_whole_edit_and_final_stays_approved_via_ledger(env):
    """#231: Dọn clip xoá cả thư mục bản dựng (kể cả bản render); sổ biên nhận theo sha256 giữ video cuối trong Thư viện
    là "Đã qua Hậu kỳ". Biên nhận cũ (trước #231, chưa có trong sổ) được chép vào sổ trước khi xoá."""
    import export_receipt
    import post_render
    from fastapi.testclient import TestClient
    from post_plan import digest
    from publishing import Publishing
    edits = post_render.create_router(env.data, lambda *a: None, video_dur,
                                      lambda p: '/files/' + str(Path(p).relative_to(env.data)),
                                      lambda u: env.data / u.removeprefix('/files/')).edits
    colour_clip(env.media / 'a.mp4', 'red', audio=False, sec=1)
    colour_clip(env.media / 'b.mp4', 'blue', audio=False, sec=1)
    mine = edits.create_edit([{'src': str(env.media / 'a.mp4')}], {'source': 'showcase', 'job': 'abcabcabca',
                                                                   'title': 'Khoe đồ · 10:22'}, analyze=False)
    other = edits.create_edit([{'src': str(env.media / 'a.mp4')}], {'source': 'showcase', 'job': 'zzz'}, analyze=False)
    f = env.data / 'post' / mine['id']
    new, old = f / 'render-1111111111', f / 'render-2222222222'
    for d, src in ((new, 'a.mp4'), (old, 'b.mp4')):
        d.mkdir()
        (d / 'hau_ky.mp4').write_bytes((env.media / src).read_bytes())
        (d / 'job.json').write_text('{}')
    export_receipt.record({'id': '1111111111', 'edit': mine['id']}, new / 'hau_ky.mp4')
    export_receipt.record({'id': '2222222222', 'edit': mine['id']}, old / 'hau_ky.mp4')
    old_sha = digest(old / 'hau_ky.mp4')
    (env.data / 'export-ledger' / f'{old_sha}.json').unlink()  # bản Xuất trước #231: chỉ có receipt.json cạnh render
    export_receipt._backfilled.add(str(env.data.resolve()))  # chưa chép lười: delete_edit phải tự chép
    assert edits.delete_edit(other['id'], 'abcabcabca') is False and (env.data / 'post' / other['id']).is_dir()
    assert edits.delete_edit(mine['id'], 'abcabcabca') is True and not f.exists()
    assert export_receipt.ledger_get(env.data, old_sha)['edit'] == mine['id']
    entry = export_receipt.ledger_get(env.data, digest(env.media / 'a.mp4'))
    assert (entry['edit'], entry['job'], entry['title']) == (mine['id'], '1111111111', 'Khoe đồ · 10:22')
    assert edits.delete_edit(mine['id'], 'abcabcabca') is False  # không còn edit.json: bỏ qua
    assert edits.delete_edit('../x', 'abcabcabca') is False and edits.delete_edit(None, 'abcabcabca') is False
    assert edits.delete_edit(other['id'], 'zzz') is True and not (env.data / 'post' / other['id']).exists()
    # video cuối trong Thư viện (bản sao byte-giống-hệt bản render) vẫn là bản Xuất đã duyệt ở Đăng bài
    service = Publishing(env.data, lambda s: export_receipt.source(env.data, s), enabled=True, library=env.media)
    app = FastAPI(); app.include_router(service.router)
    client = TestClient(app)
    videos = {v['name']: v for v in client.get('/api/publishing/library').json()['videos']}
    assert videos['a.mp4']['approved'] is True and videos['a.mp4']['title'] == 'Khoe đồ · 10:22'
    pick = client.post('/api/publishing/picks', json={'library': 'a.mp4'}).json()
    assert pick['kind'] == 'hau-ky-export'
    assert export_receipt.source(env.data, pick['source'])['video_sha256'] == digest(env.media / 'a.mp4')
