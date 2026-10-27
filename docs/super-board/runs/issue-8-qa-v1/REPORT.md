# QA v1 · issue #8 · head 8de8217

```
## AC1
$ grep -rn tools/AutoSocial flowfit/ --exclude-dir=.venv
exit=1
$ grep -n vendor/AutoSocial flowfit/publishing-*.cjs
flowfit/publishing-platforms.cjs:12:    const { _flowfit: helpers } = require(path.resolve(__dirname, `vendor/AutoSocial/src/${input.platform}-uploader.js`));
flowfit/publishing-worker.cjs:1:// AutoSocial helpers are MIT; FlowFit owns claims, account identity and publish receipts.
flowfit/publishing-worker.cjs:89:    const upstream = path.resolve(__dirname, 'vendor/AutoSocial/src/tiktok-uploader.js');
account-manager.js
autodownload-controller.js
cli.js
config.js
daemon-controller.js
daemon-registry.js
dashboard-server.js
fs-utils.js
instagram-daemon-controller.js
instagram-post-service.js
instagram-queue.js
instagram-uploader.js
migrate-queue.js
platform-ui-labels.js
post-service.js
profile-download-controller.js
queue.js
request-guard.js
scheduler.js
setup-health.js
tiktok-slideshow-downloader.js
tiktok-uploader.js
uniquifier-controller.js
video-uniquifier.js
youtube-daemon-controller.js
youtube-post-service.js
youtube-queue.js
youtube-uploader.js
## AC2
......                                                                   [100%]
=============================== warnings summary ===============================
.venv/lib/python3.12/site-packages/fastapi/testclient.py:1
  /home/chinhan/projects/em-bong-studio/.claude/worktrees/issue-8-qa/flowfit/.venv/lib/python3.12/site-packages/fastapi/testclient.py:1: StarletteDeprecationWarning: Using `httpx` with `starlette.testclient` is deprecated; install `httpx2` instead.
    from starlette.testclient import TestClient as TestClient  # noqa

-- Docs: https://docs.pytest.org/en/stable/how-to/capture-warnings.html
78 passed, 1 warning in 6.03s
exit=0
node --check flowfit/publishing-instagram.cjs OK
node --check flowfit/publishing-platforms.cjs OK
node --check flowfit/publishing-worker.cjs OK
node --check flowfit/publishing-youtube.cjs OK
## AC3

> em-bong-ai-muse-studio@1.2.0 check
> bash scripts/check.sh

check: 10 file JS hợp lệ
> bash scripts/smoke.sh

smoke: server + UI + /admin/status OK (cổng 38723)
## extra: vendored uploader resolves from worker dir
tiktok ERR MODULE_NOT_FOUND Cannot find module 'playwright'
instagram ERR MODULE_NOT_FOUND Cannot find module 'playwright'
youtube ERR MODULE_NOT_FOUND Cannot find module 'playwright'
## extra: pytest new tests
-- Docs: https://docs.pytest.org/en/stable/how-to/capture-warnings.html
21 passed, 1 warning in 4.13s
 69 files changed, 15750 insertions(+)
```
