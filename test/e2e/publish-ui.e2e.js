// QA e2e #158: tab Đăng bài trên app thật (MuseServer + FlowFit thật ở cổng riêng, dữ liệu tạm, Chrome headless CDP).
// Chạy: flock /tmp/embong-heavy.lock node test/e2e/publish-ui.e2e.js [thư-mục-ảnh]
// Không đăng thật: không bấm Kết nối, lịch đăng hẹn ngày mai rồi Hủy; trạng thái hàng đợi được dựng sẵn trong SQLite tạm.
// Video thử do ffmpeg lavfi sinh, không dùng data/ của chinhan.
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const FF = path.join(ROOT, "flowfit");
const PY = path.join(FF, ".venv", "bin", "python");
const outArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const OUT = outArg ? path.resolve(outArg) : null;
const W = 1520;
const H = 980;
const CHROME = process.env.CHROME_BIN || "google-chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const YT = "UC" + "x".repeat(22);

async function freePort() {
  const net = require("net");
  return new Promise((r) => {
    const s = net.createServer();
    s.listen(0, () => {
      const p = s.address().port;
      s.close(() => r(p));
    });
  });
}

async function cdpConnect(port) {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
      const page = list.find((t) => t.type === "page");
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
        let id = 0;
        const pending = new Map();
        const listeners = [];
        ws.onmessage = (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
          } else if (msg.method) listeners.forEach((fn) => fn(msg));
        };
        const send = (method, params = {}) =>
          new Promise((resolve, reject) => {
            const n = ++id;
            pending.set(n, { resolve, reject });
            ws.send(JSON.stringify({ id: n, method, params }));
          });
        return { ws, send, on: (fn) => listeners.push(fn) };
      }
    } catch {}
    await sleep(250);
  }
  throw new Error("không nối được Chrome CDP");
}

// Bản Xuất Hậu kỳ giả lập đúng như post_edit: hau_ky.mp4 + receipt.json + cover.jpg (export_receipt.record)
function seed(appDir) {
  const ffData = path.join(appDir, "flowfit");
  const folder = path.join(ffData, "post", "e158", "render-j158");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(ffData, "post", "e158", "edit.json"), JSON.stringify({ id: "e158", meta: { title: "Váy hoa nhí đi biển" } }));
  const mp4 = path.join(folder, "hau_ky.mp4");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=360x640:r=24:d=3", "-f", "lavfi", "-i", "sine=frequency=330:duration=3",
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", mp4]);
  const other = path.join(appDir, "media", "clip-chua-xuat.mp4");
  fs.mkdirSync(path.dirname(other), { recursive: true });
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=teal:s=360x640:r=24:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", other]);
  fs.copyFileSync(mp4, path.join(appDir, "media", "hau-ky-20261030-101500.mp4")); // bản Hậu kỳ đã lưu vào Thư viện
  const script = `
import sys, json, time
sys.path.insert(0, ${JSON.stringify(FF)})
from pathlib import Path
import export_receipt
from publish_store import Store
export_receipt.record({'id': 'j158', 'edit': 'e158'}, Path(${JSON.stringify(mp4)}))
store = Store(Path(${JSON.stringify(appDir)}) / '.publishing-runtime')
yt = store.add_account('youtube', 'Kênh thử', ${JSON.stringify(YT)}); store.account_status(yt['id'], 'ready')
store.add_account('tiktok', 'TikTok thử', 'shop.thu')
now = time.time()
cases = [('scheduled', 'Chờ lịch: váy hoa', 86400 * 2, ''), ('uploading', 'Đang đăng: áo len', 0, ''),
         ('published', 'Đã đăng: quần jean', -3600, ''), ('failed', 'Lỗi: giày', -7200, 'Chưa kết nối được nền tảng'),
         ('unknown', 'Cần kiểm tra: túi', -9000, 'Chưa xác nhận bài đăng; cần đối soát')]
for i, (state, cap, dt, err) in enumerate(cases):
    jid = f'{i:012x}'
    payload = {'platform': 'youtube', 'source': '/files/post/e158/render-j158/hau_ky.mp4', 'caption': cap, 'video_sha256': 'a' * 64,
               'qa_sha256': 'b' * 64, 'timezone': 'Asia/Ho_Chi_Minh', 'made_for_kids': False, 'account_id': yt['id'], 'request': {}}
    store.insert(jid, f'seed_{i:04d}', payload, f'd{i}', now + dt)
    (store.root / 'jobs' / jid).mkdir(parents=True)  # như Publishing.create: ảnh bìa lưu cạnh video.mp4 của lệnh
    (store.root / 'jobs' / jid / 'cover.jpg').write_bytes((Path(${JSON.stringify(mp4)}).parent / 'cover.jpg').read_bytes())
    receipt = json.dumps({'post_id': 'abcdefghijk', 'post_url': 'https://www.youtube.com/watch?v=abcdefghijk'}) if state == 'published' else None
    with store.connect() as db: db.execute('UPDATE jobs SET state=?, error=?, receipt=? WHERE id=?', (state, err, receipt, jid))
`;
  execFileSync(PY, ["-c", script], { cwd: os.tmpdir() });
  return ffData;
}

async function startFlowfit(ffData) {
  const port = await freePort();
  const child = spawn(PY, ["-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", String(port)], {
    cwd: FF, stdio: ["ignore", "ignore", "pipe"], detached: true,
    env: { ...process.env, KOL_DATA_DIR: ffData, FLOWFIT_AGY_SESSION: "0", POST_AUTO_ANALYZE: "0", PYTEST_CURRENT_TEST: "e2e-158", FLOWFIT_PUBLISH_ENABLED: "0" },
  });
  let log = "";
  child.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/status`)).ok) return { port, child };
    } catch {}
    await sleep(250);
  }
  throw new Error(`FlowFit không lên:\n${log.slice(-1500)}`);
}

async function main() {
  const appDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e158-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e158-chrome-"));
  const ffData = seed(appDir);
  const ff = await startFlowfit(ffData);
  const store = new Store(appDir);
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir: appDir, port: 0, engine, store });
  server.flowfit = { status: () => ({ running: true, port: ff.port }), start: async () => true, stop: async () => {} };
  const base = await server.start();
  const cdpPort = await freePort();
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
  const { ws, send, on } = await cdpConnect(cdpPort);
  const errors = [];
  const failed = [];
  const check = async (name, fn) => {
    try {
      await fn();
      console.log(`ok - ${name}`);
    } catch (err) {
      failed.push(name);
      console.log(`not ok - ${name}\n  ${String(err.stack || err.message).split("\n").slice(0, 6).join("\n  ")}`);
    }
  };
  try {
    await send("Runtime.enable");
    on((m) => m.method === "Runtime.exceptionThrown" && errors.push(m.params.exceptionDetails.exception?.description || "exception"));
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    const ev = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const waitFor = async (expr, ms = 15000) => {
      const t = Date.now();
      while (Date.now() - t < ms) {
        if (await ev(`return Boolean(${expr})`).catch(() => false)) return;
        await sleep(80);
      }
      throw new Error(`hết giờ chờ: ${expr}`);
    };
    const shot = async (name) => {
      if (!OUT) return;
      await sleep(600);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    await send("Page.navigate", { url: `${base}/` });
    await waitFor(`document.readyState==='complete' && window.PublishView && window.EmBongUI`);

    await check("Đăng bài tắt mặc định: tab báo tắt, nút Đăng khóa", async () => {
      await ev(`document.querySelector('.nav-item[data-view="publish"]').click()`);
      await waitFor(`document.querySelector('#publishBody .pb-off') && document.querySelector('#pbPublish')`);
      assert.strictEqual(await ev(`return document.querySelector('#pbPublish').disabled`), true);
      await shot("publish-off.png");
    });

    await check("Cài đặt: công tắc Bật đăng bài lưu vào FlowFit", async () => {
      await ev(`window.EmBongUI.switchView('api')`);
      await waitFor(`document.querySelector('#setPublishEnabled') && !document.querySelector('#setPublishEnabled').checked`);
      await ev(`document.querySelector('#setPublishEnabled').click()`);
      await waitFor(`window.PublishView.state.enabled === true`);
      const r = await fetch(`${base}/flowfit/api/publishing/accounts`).then((x) => x.json());
      assert.strictEqual(r.enabled, true);
      await shot("settings-switch.png");
    });

    await check("Thư viện: video chưa Xuất → tab báo rõ, không chọn", async () => {
      await ev(`window.EmBongUI.switchView('media')`);
      await waitFor(`document.querySelector('[data-publish-name="clip-chua-xuat.mp4"]')`);
      await ev(`document.querySelector('[data-publish-name="clip-chua-xuat.mp4"]').click()`);
      await waitFor(`document.querySelector('#view-publish.active') && /chưa phải bản Xuất MP4/.test(document.querySelector('#publishBody .pb-note')?.textContent || '')`);
      assert.strictEqual(await ev(`return document.querySelectorAll('.pb-video.is-active').length`), 0);
    });

    await check("Thư viện \"Gửi sang Đăng bài\" → tab có video chọn sẵn (khớp sha256 bản Xuất)", async () => {
      await ev(`window.EmBongUI.switchView('media')`);
      await waitFor(`document.querySelector('[data-publish-name="hau-ky-20261030-101500.mp4"]')`);
      await ev(`document.querySelector('[data-publish-name="hau-ky-20261030-101500.mp4"]').click()`);
      await waitFor(`document.querySelector('#view-publish.active') && document.querySelector('.pb-video.is-active')`);
      assert.strictEqual(await ev(`return document.querySelector('.pb-video.is-active').dataset.pbVideo`), "/files/post/e158/render-j158/hau_ky.mp4");
      assert.match(await ev(`return document.querySelector('.pb-video.is-active').textContent`), /Váy hoa nhí đi biển/);
    });

    await check("Mọi trạng thái hàng đợi tiếng Việt + nút đúng, 0 ảnh bìa trống", async () => {
      const text = await ev(`return document.querySelector('.pb-queue').innerText`);
      for (const w of ["Chờ lịch", "Đang đăng", "Đã đăng", "Lỗi", "Cần kiểm tra", "Thử lại", "Kiểm tra lại", "Xem bài", "Hủy"]) assert.match(text, new RegExp(w), w);
      assert.doesNotMatch(text, /scheduled|uploading|published|failed|unknown/);
      await waitFor(`[...document.querySelectorAll('#publishBody img')].every((i) => i.complete)`);
      const imgs = await ev(`return [...document.querySelectorAll('#publishBody img')].map((i) => i.naturalWidth)`);
      assert.ok(imgs.length >= 6, `ít ảnh bìa: ${imgs.length}`);
      assert.deepStrictEqual(imgs.filter((w) => !w), [], "có ảnh bìa trống");
      assert.strictEqual(await ev(`return document.querySelectorAll('.pb-job-ph').length`), 0);
    });

    await check("Luồng đến nút Đăng: tài khoản Đã kết nối, caption, hẹn giờ, YouTube trẻ em", async () => {
      const acc = await ev(`return [...document.querySelectorAll('.pb-acc')].map((a) => a.innerText.replace(/\\s+/g, ' '))`);
      assert.ok(acc.some((a) => /Kênh thử/.test(a) && /Đã kết nối/.test(a)), acc.join(" | "));
      assert.ok(acc.some((a) => /TikTok thử/.test(a) && /Chưa kết nối/.test(a) && /Kết nối/.test(a)), acc.join(" | "));
      await ev(`[...document.querySelectorAll('.pb-acc input')].find((i) => i.closest('.pb-acc').innerText.includes('Kênh thử')).click()`);
      await waitFor(`document.querySelector('[data-pb-kids="0"]')`);
      assert.match(await ev(`return document.querySelector('#pbWhy').textContent`), /trẻ em/);
      await ev(`document.querySelector('[data-pb-kids="0"]').click()`);
      await ev(`const t=document.querySelector('#pbCaption'); t.value='Váy hoa nhí đi biển, mặc là xinh. #vayhoa #dibien #ootd'; t.dispatchEvent(new Event('input',{bubbles:true}))`);
      await ev(`document.querySelector('[data-pb-when="later"]').click()`);
      await waitFor(`document.querySelector('#pbWhen')`);
      const d = new Date(Date.now() + 86400000);
      const p2 = (n) => String(n).padStart(2, "0");
      const local = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T09:30`;
      await ev(`const w=document.querySelector('#pbWhen'); w.value=${JSON.stringify(local)}; w.dispatchEvent(new Event('input',{bubbles:true}))`);
      await waitFor(`!document.querySelector('#pbPublish').disabled`);
      await shot("publish-ready.png");
    });

    await check("Bấm Đăng: xác nhận 1 lần → hàng đợi Chờ lịch (hẹn ngày mai), Hủy được — không đăng thật", async () => {
      await ev(`window.__asked=[]; window.confirm=(m)=>{window.__asked.push(m); return true;}`);
      const before = await ev(`return document.querySelectorAll('.pb-job').length`);
      await ev(`document.querySelector('#pbPublish').click()`);
      await waitFor(`document.querySelectorAll('.pb-job').length === ${before + 1}`);
      const asked = await ev(`return window.__asked`);
      assert.strictEqual(asked.length, 1);
      assert.match(asked[0], /YouTube/);
      const jobs = await fetch(`${base}/flowfit/api/publishing/jobs`).then((x) => x.json());
      const mine = jobs.find((j) => j.caption.startsWith("Váy hoa nhí"));
      assert.strictEqual(mine.status, "scheduled");
      assert.ok(new Date(mine.scheduled_at).getTime() > Date.now() + 3600000);
      assert.ok(mine.cover);
      await shot("publish-queued.png");
      await ev(`document.querySelector('[data-pb-job="${mine.id}"][data-pb-act="cancel"]').click()`);
      await waitFor(`/Đã hủy/.test(document.querySelector('.pb-queue').innerText)`);
      const after = await fetch(`${base}/flowfit/api/publishing/jobs/${mine.id}`).then((x) => x.json());
      assert.strictEqual(after.status, "cancelled");
    });

    await check("không lỗi JS", async () => assert.deepStrictEqual(errors, []));
  } finally {
    ws.close();
    chrome.kill("SIGKILL");
    await server.stop();
    try { process.kill(-ff.child.pid, "SIGTERM"); } catch {}
    await sleep(500);
    try { process.kill(-ff.child.pid, "SIGKILL"); } catch {}
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(appDir, { recursive: true, force: true });
  }
  if (failed.length) {
    console.log(`\n${failed.length} lỗi`);
    process.exit(1);
  }
  console.log("\ntất cả ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
