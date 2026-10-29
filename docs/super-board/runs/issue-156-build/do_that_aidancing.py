import asyncio, json, sys, time
from pathlib import Path
import httpx
WT = Path(sys.argv[1]); OUT = Path(sys.argv[2])
sys.path.insert(0, str(WT / 'flowfit'))
import aidancing as A
log = []
async def hook_req(req): log.append({'req': f'{req.method} {req.url}', 'cookie': req.headers.get('cookie', '')})
async def hook_res(res): log.append({'res': f'{res.status_code} {res.request.url}', 'set-cookie': res.headers.get_list('set-cookie'), 'ct': res.headers.get('content-type')})
orig = httpx.AsyncClient.__init__
def init(self, *a, **k):
    k['event_hooks'] = {'request': [hook_req], 'response': [hook_res]}
    orig(self, *a, **k)
httpx.AsyncClient.__init__ = init
SRC = WT / 'flowfit/tools/thumb-src'
async def main():
    res = {}
    for kind, prompt, imgs in [
        ('EDIT_IMAGE', 'Đổi màu áo sơ mi của nhân vật trong ảnh 1 thành màu xanh navy, giữ nguyên khuôn mặt, tóc, dáng và nền.', ['nguoi-somi.jpg']),
        ('OUTFIT_SWAP', 'Thay thế trang phục của nhân vật trong ảnh 1 bằng trang phục trong ảnh 2', ['nguoi-somi.jpg', 'sp-ao-moc.jpg']),
    ]:
        dest = OUT / f'{kind}.out'
        t = time.time()
        try:
            r = await A.generate(kind, prompt, [SRC / i for i in imgs], dest)
            res[kind] = {'ok': True, **r}
        except Exception as e:
            res[kind] = {'ok': False, 'error': str(e), 'kind': getattr(e, 'kind', ''), 'seconds': round(time.time() - t, 1)}
        print(kind, res[kind], flush=True)
    (OUT / 'result.json').write_text(json.dumps({'results': res, 'http': [x for x in log if 'GET' not in x.get('req', '') or True][:80]}, ensure_ascii=False, indent=1))
asyncio.run(main())
