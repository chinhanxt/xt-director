// QA e2e #158 + #190: tab Đăng bài trên app thật (MuseServer + FlowFit thật ở cổng riêng, dữ liệu tạm, Chrome headless CDP).
// Chạy: flock /tmp/embong-heavy.lock node test/e2e/publish-ui.e2e.js [thư-mục-ảnh]
// Không đăng thật: không bấm Kết nối (cửa sổ), lịch đăng hẹn ngày mai rồi Hủy; trạng thái hàng đợi dựng sẵn trong SQLite tạm.
// Nhập cookie: file cookie giả, worker thật chạy với Playwright giả (FLOWFIT_PLAYWRIGHT_MODULE) — không mở trang mạng xã hội nào.
// Video thử do ffmpeg lavfi sinh (60 bản xuất + 60 video Thư viện), không dùng data/ của chinhan.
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

const PRODUCTS = ["Váy hoa", "Áo len", "Giày thể thao", "Túi xách", "Quần jean", "Mũ cói"];
const SECRET = "GIA-sessionid-e2e-khong-that";

// Playwright giả cho worker: "đăng nhập" khi profile có cookie sessionid, không có trình duyệt thật
function fakePlaywright(dir) {
  const pw = path.join(dir, "node_modules", "playwright");
  fs.mkdirSync(pw, { recursive: true });
  fs.writeFileSync(path.join(pw, "package.json"), '{"name":"playwright","main":"index.js"}');
  fs.writeFileSync(path.join(pw, "index.js"), `exports.chromium = { launchPersistentContext: async () => { let jar = [];
    const page = { goto: async () => {}, waitForTimeout: (ms) => new Promise((r) => setTimeout(r, 50)), url: () => "https://studio.youtube.com/x",
      request: { get: async () => ({ json: async () => jar.some((c) => c.name === "sessionid") ? { message: "success", data: { user_id: "9", username: "Shop.Gia" } } : { message: "error" } }) },
      evaluate: async () => ({}), context: () => ({ cookies: async () => jar }) };
    return { pages: () => [page], newPage: async () => page, close: async () => {}, addCookies: async (c) => { jar = c; } }; } };`);
  fs.mkdirSync(path.join(dir, "node_modules", "dotenv"), { recursive: true });
  fs.writeFileSync(path.join(dir, "node_modules", "dotenv", "index.js"), "exports.config = () => ({});");
  return path.join(pw, "package.json");
}

// 60 bản Xuất Hậu kỳ giả (đúng định dạng post_edit: hau_ky.mp4 + receipt.json + cover.jpg) + 60 video Thư viện
function seed(appDir) {
  const ffData = path.join(appDir, "flowfit");
  const folder = path.join(ffData, "post", "e158", "render-j158");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(ffData, "post", "e158", "edit.json"), JSON.stringify({ id: "e158", meta: { title: "Váy hoa nhí đi biển" } }));
  const mp4 = path.join(folder, "hau_ky.mp4");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=360x640:r=24:d=3", "-f", "lavfi", "-i", "sine=frequency=330:duration=3",
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", mp4]);
  const media = path.join(appDir, "media");
  fs.mkdirSync(media, { recursive: true });
  const other = path.join(media, "clip-chua-xuat.mp4");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=teal:s=360x640:r=24:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", other]);
  fs.copyFileSync(mp4, path.join(media, "hau-ky-20261030-101500.mp4")); // bản Hậu kỳ đã lưu vào Thư viện
  const base = fs.readFileSync(other);
  for (let i = 0; i < 58; i++) { // nội dung khác nhau (đuôi khác) để mỗi video có sha256 riêng
    const name = `thu-vien-${String(i).padStart(2, "0")}-${PRODUCTS[i % PRODUCTS.length].toLowerCase().replace(/ /g, "-")}.mp4`;
    fs.writeFileSync(path.join(media, name), Buffer.concat([base, Buffer.from(`e2e-${i}`)]));
    const t = new Date(Date.now() - (i + 2) * 3600e3);
    fs.utimesSync(path.join(media, name), t, t);
  }
  const script = `
import sys, json, time, shutil
sys.path.insert(0, ${JSON.stringify(FF)})
from pathlib import Path
import export_receipt
from post_plan import digest
from publish_store import Store
mp4 = Path(${JSON.stringify(mp4)})
export_receipt.record({'id': 'j158', 'edit': 'e158'}, mp4)
# #231: video cuối của Khoe đồ đã dọn (thư mục bản dựng đã xoá): chỉ còn trong Thư viện + sổ biên nhận theo sha256
export_receipt.ledger_add(mp4.parents[3], Path(${JSON.stringify(media)}) / 'thu-vien-03-túi-xách.mp4', edit='e231', job='j231',
                          title='Túi xách khoe đồ')
sha = digest(mp4)
products = ${JSON.stringify(PRODUCTS)}
now = time.time()
for i in range(1, 60):
    e = f'e{i:03d}'
    folder = mp4.parents[1].parent / e / f'render-j{i:03d}'
    folder.mkdir(parents=True)
    (folder.parent / 'edit.json').write_text(json.dumps({'id': e, 'meta': {'title': f'{products[i % len(products)]} mẫu {i:02d}'}}, ensure_ascii=False))
    shutil.copyfile(mp4, folder / 'hau_ky.mp4'); shutil.copyfile(mp4.parent / 'cover.jpg', folder / 'cover.jpg')
    (folder / 'receipt.json').write_text(json.dumps({'kind': 'hau-ky-export', 'file': 'hau_ky.mp4', 'sha256': sha, 'edit': e,
        'job': f'j{i:03d}', 'exported_at': now - 86400 - i * 600}))
store = Store(Path(${JSON.stringify(appDir)}) / '.publishing-runtime')
yt = store.add_account('youtube', 'Kênh thử', ${JSON.stringify(YT)}); store.account_status(yt['id'], 'ready')
store.add_account('tiktok', 'TikTok thử', 'shop.thu')
cases = [('scheduled', 'Chờ lịch: váy hoa', 86400 * 2, ''), ('uploading', 'Đang đăng: áo len', 0, ''),
         ('published', 'Đã đăng: quần jean', -3600, ''), ('failed', 'Lỗi: giày', -7200, 'Chưa kết nối được nền tảng'),
         ('unknown', 'Cần kiểm tra: túi', -9000, 'Chưa xác nhận bài đăng; cần đối soát')]
for i, (state, cap, dt, err) in enumerate(cases):
    jid = f'{i:012x}'
    payload = {'platform': 'youtube', 'source': '/files/post/e158/render-j158/hau_ky.mp4', 'caption': cap, 'video_sha256': 'a' * 64,
               'qa_sha256': 'b' * 64, 'timezone': 'Asia/Ho_Chi_Minh', 'made_for_kids': False, 'account_id': yt['id'], 'request': {}}
    store.insert(jid, f'seed_{i:04d}', payload, f'd{i}', now + dt)
    (store.root / 'jobs' / jid).mkdir(parents=True)  # như Publishing.create: ảnh bìa lưu cạnh video.mp4 của lệnh
    (store.root / 'jobs' / jid / 'cover.jpg').write_bytes((mp4.parent / 'cover.jpg').read_bytes())
    receipt = json.dumps({'post_id': 'abcdefghijk', 'post_url': 'https://www.youtube.com/watch?v=abcdefghijk'}) if state == 'published' else None
    with store.connect() as db: db.execute('UPDATE jobs SET state=?, error=?, receipt=? WHERE id=?', (state, err, receipt, jid))
`;
  execFileSync(PY, ["-c", script], { cwd: os.tmpdir() });
  return ffData;
}

async function startFlowfit(ffData, playwright) {
  const port = await freePort();
  const child = spawn(PY, ["-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", String(port)], {
    cwd: FF, stdio: ["ignore", "ignore", "pipe"], detached: true,
    env: { ...process.env, KOL_DATA_DIR: ffData, FLOWFIT_AGY_SESSION: "0", POST_AUTO_ANALYZE: "0", PYTEST_CURRENT_TEST: "e2e-158", FLOWFIT_PUBLISH_ENABLED: "0", FLOWFIT_PLAYWRIGHT_MODULE: playwright },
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
  const appDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e190-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e190-chrome-"));
  const ffData = seed(appDir);
  const playwright = fakePlaywright(path.join(appDir, "fake-pw"));
  const ff = await startFlowfit(ffData, playwright);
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
  const metrics = {};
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
    await send("DOM.enable");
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
      await sleep(700);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    const theme = (t) => ev(`document.documentElement.setAttribute('data-theme', ${JSON.stringify(t)})`);
    const both = async (name) => { await theme("light"); await shot(`${name}-light.png`); await theme("dark"); await shot(`${name}-dark.png`); await theme("light"); };
    const setFile = async (selector, file) => {
      const { root } = await send("DOM.getDocument", { depth: -1 });
      const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
      if (!nodeId) throw new Error(`không thấy ${selector}`);
      await send("DOM.setFileInputFiles", { files: [file], nodeId });
    };
    const tiles = () => ev(`return document.querySelectorAll('#pbGrid .pb-tile').length`);
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    await send("Page.navigate", { url: `${base}/` });
    await waitFor(`document.readyState==='complete' && window.PublishView && window.EmBongUI`);
    await ev(`window.__toasts=[]; const o=window.EmBongUI.showToast; window.EmBongUI.showToast=(m,e)=>{window.__toasts.push([String(m),!!e]); return o(m,e);};
      window.__asked=[]; window.confirm=(m)=>{window.__asked.push(m); return true;}`);

    await check("Đăng bài tắt mặc định: tab báo tắt, nút Đăng khóa", async () => {
      await ev(`document.querySelector('.nav-item[data-view="publish"]').click()`);
      await waitFor(`document.querySelector('#publishBody .pb-off') && document.querySelector('#pbPublish')`);
      assert.strictEqual(await ev(`return document.querySelector('#pbPublish').disabled`), true);
    });

    await check("Cài đặt: công tắc Bật đăng bài lưu vào FlowFit", async () => {
      await ev(`window.EmBongUI.switchView('api')`);
      await waitFor(`document.querySelector('#setPublishEnabled') && !document.querySelector('#setPublishEnabled').checked`);
      await ev(`document.querySelector('#setPublishEnabled').click()`);
      await waitFor(`window.PublishView.state.enabled === true`);
      const r = await fetch(`${base}/flowfit/api/publishing/accounts`).then((x) => x.json());
      assert.strictEqual(r.enabled, true);
    });

    await check("Bố cục 2 cột: bước bên trái, xem trước 9:16 + nút Đăng bên phải; ảnh trước / sau", async () => {
      await ev(`window.EmBongUI.switchView('publish')`);
      await waitFor(`document.querySelector('.pb-layout .pb-flow') && document.querySelector('.pb-side .pb-phone') && document.querySelectorAll('#pbGrid .pb-tile').length`);
      const box = await ev(`const f=document.querySelector('.pb-flow').getBoundingClientRect(), s=document.querySelector('.pb-side').getBoundingClientRect(), p=document.querySelector('.pb-phone').getBoundingClientRect();
        return {flowRight: f.right, sideLeft: s.left, ratio: p.height / p.width}`);
      assert.ok(box.sideLeft >= box.flowRight, JSON.stringify(box));
      assert.ok(Math.abs(box.ratio - 16 / 9) < 0.02, JSON.stringify(box));
      const order = await ev(`return [...document.querySelectorAll('.pb-flow [data-pb-step]')].map((s) => s.dataset.pbStep)`);
      assert.deepStrictEqual(order, ["video", "account", "content", "schedule"]);
      await both("publish-compose");
    });

    await check("60 bản xuất: lưới cuộn trong khung cố định, vẽ dần khi cuộn, cuộn mượt", async () => {
      assert.match(await ev(`return document.querySelector('.pb-grid-count').textContent`), /60 video/);
      assert.strictEqual(await tiles(), 48);
      const fixed = await ev(`const g=document.querySelector('#pbGrid'); return {h: g.clientHeight, sh: g.scrollHeight}`);
      assert.ok(fixed.h > 300 && fixed.h < 420 && fixed.sh > fixed.h, JSON.stringify(fixed));
      // Máy đang chạy nhiều việc song song: đo tối đa 3 lượt, lấy lượt tốt nhất
      const measure = async () => {
        let best = null;
        for (let i = 0; i < 3 && !(best && best.p95 < 34); i++) {
          const r = await ev(`const g=document.querySelector('#pbGrid'); g.scrollTop=0; const gaps=[]; let last=0;
            await new Promise((res)=>{ let n=0; const f=(t)=>{ if(last) gaps.push(t-last); last=t; g.scrollTop+=60; if(++n<120) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
            gaps.sort((a,b)=>a-b); return {p95: Math.round(gaps[Math.floor(gaps.length*0.95)]), max: Math.round(gaps.at(-1)), tiles: document.querySelectorAll('#pbGrid .pb-tile').length}`);
          if (!best || r.p95 < best.p95) best = r;
        }
        return best;
      };
      metrics.scroll60 = await measure();
      assert.ok(metrics.scroll60.p95 < 50, `khung hình chậm: ${JSON.stringify(metrics.scroll60)}`);
      const toEnd = async (n) => { for (let i = 0; i < 20 && (await tiles()) < n; i++) await ev(`const g=document.querySelector('#pbGrid'); g.scrollTop=g.scrollHeight; g.dispatchEvent(new Event('scroll')); await new Promise((r)=>requestAnimationFrame(r))`); };
      await toEnd(60);
      assert.strictEqual(await tiles(), 60, "cuộn tới cuối đủ 60 ô");
      // 240 mục (nhân bản danh sách trong trang): vẫn chỉ vẽ 48 ô đầu, nối dần khi cuộn, vẫn mượt
      await ev(`const S=window.PublishView.state; window.__ex=S.exports; S.exports=Array.from({length:240},(_, i)=>({...S.exports[i%60], source: S.exports[i%60].source+'?n='+i, title: 'Mục '+i}));
        document.querySelector('[data-pb-src="library"]').click(); document.querySelector('[data-pb-src="export"]').click()`);
      assert.strictEqual(await tiles(), 48);
      metrics.scroll240 = await measure();
      assert.ok(metrics.scroll240.p95 < 50 && metrics.scroll240.tiles >= 48, `240 mục: ${JSON.stringify(metrics.scroll240)}`);
      await toEnd(240);
      assert.strictEqual(await tiles(), 240, "cuộn tới cuối đủ 240 ô");
      await ev(`const S=window.PublishView.state; S.exports=window.__ex; document.querySelector('[data-pb-src="library"]').click(); document.querySelector('[data-pb-src="export"]').click()`);
    });

    await check("Tìm theo tên (bỏ dấu) ra đúng, sắp xếp theo tên", async () => {
      await ev(`const s=document.querySelector('#pbSearch'); s.focus(); s.value='giay the thao'; s.dispatchEvent(new Event('input',{bubbles:true}))`);
      const names = await ev(`return [...document.querySelectorAll('#pbGrid .pb-tile-name')].map((n)=>n.textContent)`);
      assert.strictEqual(names.length, 10, names.join(" | ")); // i % 6 === 2 trong 1..59
      assert.ok(names.every((n) => /^Giày thể thao mẫu \d\d$/.test(n)), names.join(" | "));
      assert.strictEqual(await ev(`return document.activeElement.id`), "pbSearch", "ô tìm giữ con trỏ khi gõ");
      await ev(`const s=document.querySelector('#pbSort'); s.value='name'; s.dispatchEvent(new Event('change',{bubbles:true}))`);
      const sorted = await ev(`return [...document.querySelectorAll('#pbGrid .pb-tile-name')].map((n)=>n.textContent)`);
      assert.deepStrictEqual(sorted, [...sorted].sort());
      assert.strictEqual(sorted[0], "Giày thể thao mẫu 02");
      await ev(`const s=document.querySelector('#pbSearch'); s.value=''; s.dispatchEvent(new Event('input',{bubbles:true}));
        const o=document.querySelector('#pbSort'); o.value='new'; o.dispatchEvent(new Event('change',{bubbles:true}))`);
    });

    await check("Thư viện: 60 video có ảnh bìa (lazy), tìm ra đúng, chọn thì hỏi xác nhận 1 lần + ghi biên nhận", async () => {
      await ev(`document.querySelector('[data-pb-src="library"]').click()`);
      await waitFor(`/60 video/.test(document.querySelector('.pb-grid-count')?.textContent)`);
      await waitFor(`[...document.querySelectorAll('#pbGrid .pb-tile img')].slice(0, 8).every((i) => i.complete && i.naturalWidth > 0)`, 30000);
      await ev(`const s=document.querySelector('#pbSearch'); s.value='thu vien 07'; s.dispatchEvent(new Event('input',{bubbles:true}))`);
      const names = await ev(`return [...document.querySelectorAll('#pbGrid .pb-tile-name')].map((n)=>n.textContent)`);
      assert.deepStrictEqual(names, ["thu-vien-07-áo-len.mp4"]);
      await ev(`window.__asked=[]; document.querySelector('#pbGrid .pb-tile').click()`);
      await waitFor(`window.PublishView.state.source.startsWith('/files/picks/') && document.querySelector('[data-pb-step="video"].is-folded')`);
      const asked = await ev(`return window.__asked`);
      assert.strictEqual(asked.length, 1);
      assert.match(asked[0], /Video chưa qua Hậu kỳ, vẫn đăng\?/);
      assert.match(await ev(`return document.querySelector('[data-pb-step="video"]').innerText`), /thu-vien-07-áo-len\.mp4[\s\S]*Thư viện/);
      assert.match(await ev(`return document.querySelector('.pb-side').innerText`), /chưa qua Hậu kỳ/);
      const src = await ev(`return window.PublishView.state.source`);
      const receipt = JSON.parse(fs.readFileSync(path.join(ffData, src.replace("/files/", "")).replace(/video\.mp4$/, "receipt.json"), "utf8"));
      assert.strictEqual(receipt.kind, "library");
      assert.strictEqual(receipt.name, "thu-vien-07-áo-len.mp4");
      assert.match(receipt.sha256, /^[a-f0-9]{64}$/);
      await ev(`const s=document.querySelector('#pbSearch'); s && (s.value=''); window.PublishView.state.q=''`);
    });

    await check("Thư viện: video có trong sổ biên nhận Hậu kỳ hiện Đã qua Hậu kỳ, chọn không hỏi xác nhận (#231)", async () => {
      await ev(`document.querySelector('[data-pb-open="video"]')?.click()`);
      await waitFor(`document.querySelector('[data-pb-src="library"]')`);
      await ev(`document.querySelector('[data-pb-src="library"]').click()`);
      const approved = await ev(`return window.PublishView.state.library.filter((v) => v.approved).map((v) => v.name).sort()`);
      assert.deepStrictEqual(approved, ["hau-ky-20261030-101500.mp4", "thu-vien-03-túi-xách.mp4"]);
      await ev(`const s=document.querySelector('#pbSearch'); s.value='thu vien 0'; s.dispatchEvent(new Event('input',{bubbles:true}))`);
      await waitFor(`document.querySelectorAll('#pbGrid .pb-tile').length >= 2`);
      const badges = await ev(`return [...document.querySelectorAll('#pbGrid .pb-tile')].map((t) => [t.querySelector('.pb-tile-name').textContent, Boolean(t.querySelector('.pb-tile-ok'))])`);
      assert.deepStrictEqual(badges.filter(([, b]) => b).map(([n]) => n), ["thu-vien-03-túi-xách.mp4"]);
      assert.match(await ev(`return document.querySelector('.pb-tile-ok').innerText`), /Đã qua Hậu kỳ/);
      await both("publish-library-approved");
      await ev(`window.__asked=[]; [...document.querySelectorAll('#pbGrid .pb-tile')].find((t) => t.querySelector('.pb-tile-ok')).click()`);
      await waitFor(`window.PublishView.state.picks[window.PublishView.state.source]?.kind === 'hau-ky-export' && document.querySelector('[data-pb-step="video"].is-folded')`);
      assert.strictEqual((await ev(`return window.__asked`)).length, 0);
      assert.match(await ev(`return document.querySelector('.pb-side').innerText`), /Bản Xuất Hậu kỳ, đã kiểm toàn vẹn/);
      assert.match(await ev(`return document.querySelector('[data-pb-step="video"]').innerText`), /Túi xách khoe đồ/);
      const src = await ev(`return window.PublishView.state.source`);
      const receipt = JSON.parse(fs.readFileSync(path.join(ffData, src.replace("/files/", "")).replace(/video\.mp4$/, "receipt.json"), "utf8"));
      assert.deepStrictEqual([receipt.kind, receipt.edit, receipt.job], ["hau-ky-export", "e231", "j231"]);
      await ev(`const s=document.querySelector('#pbSearch'); s && (s.value=''); window.PublishView.state.q=''`);
    });

    await check("Máy: tải video lên (hỏi xác nhận) thành video đã chọn", async () => {
      const file = path.join(appDir, "tu-may-e2e.mp4");
      execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=navy:s=360x640:r=24:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
      await ev(`document.querySelector('[data-pb-open="video"]').click()`);
      await waitFor(`document.querySelector('[data-pb-src="upload"]')`);
      await ev(`document.querySelector('[data-pb-src="upload"]').click()`);
      await waitFor(`document.querySelector('#pbVideoFile')`);
      await ev(`window.__asked=[]`);
      await setFile("#pbVideoFile", file);
      await waitFor(`window.PublishView.state.uploads.length === 1 && document.querySelector('[data-pb-step="video"].is-folded')`, 20000);
      assert.strictEqual((await ev(`return window.__asked`)).length, 1);
      const pick = await ev(`return window.PublishView.state.picks[window.PublishView.state.source]`);
      assert.strictEqual(pick.kind, "upload");
      assert.strictEqual(pick.title, "tu-may-e2e.mp4");
    });

    await check("Nhập file cookie: sai domain báo rõ, cookie TikTok giả thì Đã kết nối kèm @tên; giá trị không lộ", async () => {
      const bad = path.join(appDir, "cookie-sai.json");
      const good = path.join(appDir, "cookie-tiktok.json");
      const c = (name, domain) => ({ domain, name, value: SECRET, path: "/", expirationDate: 1893456000, httpOnly: true, secure: true, sameSite: "no_restriction" });
      fs.writeFileSync(bad, JSON.stringify([c("SID", ".google.com")]));
      fs.writeFileSync(good, JSON.stringify([c("sessionid", ".tiktok.com"), c("SID", ".google.com")]));
      await ev(`document.querySelector('[data-pb-open="account"]')?.click()`);
      await waitFor(`document.querySelector('[data-pb-plat="tiktok"]')`);
      await ev(`document.querySelector('[data-pb-plat="tiktok"]').click()`);
      await ev(`window.__toasts=[]; document.querySelector('#pbAddLabel').value='Shop cookie'`);
      await shot("publish-account-light.png");
      await setFile("#pbCookieFile", bad);
      await waitFor(`window.__toasts.some(([m,e]) => e && /tiktok\\.com/.test(m))`);
      await ev(`document.querySelector('#pbAddLabel').value='Shop cookie'`);
      await setFile("#pbCookieFile", good);
      await waitFor(`window.PublishView.state.accounts.some((a) => a.username === 'shop.gia' && a.status === 'ready')`, 20000);
      await ev(`document.querySelector('[data-pb-open="account"]')?.click()`);
      const row = await ev(`return [...document.querySelectorAll('.pb-acc')].map((a) => a.innerText.replace(/\\s+/g, ' ')).find((t) => /shop\\.gia/.test(t))`);
      assert.match(row, /Shop cookie · @shop\.gia/);
      assert.match(row, /Đã kết nối/);
      const all = await ev(`return document.documentElement.outerHTML + JSON.stringify(window.__toasts) + JSON.stringify(window.PublishView.state.accounts)`);
      assert.ok(!all.includes(SECRET), "giá trị cookie lộ ra giao diện");
      const runtime = path.join(appDir, ".publishing-runtime");
      const leak = [];
      const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (fs.readFileSync(p).includes(SECRET)) leak.push(p); });
      walk(runtime);
      assert.deepStrictEqual(leak, [], "giá trị cookie bị ghi ra file của FlowFit");
    });

    await check("Ô ngày giờ dd/mm/yyyy 24 giờ, nút nhanh đặt đúng giờ, lịch tháng", async () => {
      const p2 = (n) => String(n).padStart(2, "0");
      const vn = (d) => [`${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`, `${p2(d.getHours())}:${p2(d.getMinutes())}`];
      const fields = () => ev(`return [document.querySelector('#pbDate').value, document.querySelector('#pbTime').value]`);
      assert.strictEqual(await ev(`return document.querySelector('#pbDate').placeholder`), "dd/mm/yyyy");
      assert.strictEqual(await ev(`return document.querySelectorAll('#publishBody input[type="datetime-local"]').length`), 0);
      await ev(`document.querySelector('[data-pb-quick="tomorrow"]').click()`);
      const tm = new Date(); tm.setDate(tm.getDate() + 1); tm.setHours(11, 0, 0, 0);
      assert.deepStrictEqual(await fields(), vn(tm));
      const t0 = Date.now();
      await ev(`document.querySelector('[data-pb-quick="hour"]').click()`);
      const [d1, h1] = await fields();
      const ok = [new Date(t0 + 3600e3), new Date(t0 + 3600e3 + 60e3)].map(vn).some(([d, h]) => d === d1 && h === h1);
      assert.ok(ok, `${d1} ${h1}`);
      const tonight = new Date(); tonight.setHours(20, 0, 0, 0);
      const off = await ev(`return document.querySelector('[data-pb-quick="tonight"]').disabled`);
      assert.strictEqual(off, Date.now() >= tonight.getTime());
      if (!off) { await ev(`document.querySelector('[data-pb-quick="tonight"]').click()`); assert.deepStrictEqual(await fields(), vn(tonight)); }
      await ev(`const d=document.querySelector('#pbDate'), t=document.querySelector('#pbTime'); d.value='31/12/2030'; t.value='21:15'; t.dispatchEvent(new Event('change',{bubbles:true}))`);
      assert.strictEqual(await ev(`return window.PublishView.state.when`), "2030-12-31T21:15");
      assert.match(await ev(`return document.querySelector('.pb-side').innerText`), /21:15 · 31\/12\/2030/);
      await ev(`const d=document.querySelector('#pbDate'); d.value='31/02/2030'; d.dispatchEvent(new Event('change',{bubbles:true}))`);
      assert.match(await ev(`return document.querySelector('#pbWhy').textContent`), /dd\/mm\/yyyy/);
      assert.ok(await ev(`return document.querySelector('.pb-when.is-bad') !== null && document.querySelector('#pbPublish').disabled`));
      assert.strictEqual(await ev(`return document.querySelector('#pbDate').value`), "31/02/2030", "giữ chữ đã gõ để sửa");
      assert.match(await ev(`return document.querySelector('.pb-side').innerText`), /Giờ hẹn chưa hợp lệ/);
      await ev(`document.querySelector('#pbCalBtn').click()`);
      await waitFor(`document.querySelector('#pbCal')`);
      assert.match(await ev(`return document.querySelector('#pbCal').innerText`), /T2[\s\S]*CN/);
      await ev(`document.querySelector('#pbCal').scrollIntoView({block: 'center'})`);
      await both("publish-calendar");
      await ev(`document.querySelector('[data-pb-cal="1"]').click()`);
      await ev(`[...document.querySelectorAll('[data-pb-day]')].find((b) => b.textContent === '15').click()`);
      const w = await ev(`return window.PublishView.state.when`);
      assert.match(w, /^\d{4}-\d{2}-15T21:15$/);
      assert.strictEqual(await ev(`return document.querySelector('#pbCal')`), null);
      await ev(`document.querySelector('[data-pb-quick="now"]').click()`);
      assert.strictEqual(await ev(`return window.PublishView.state.scheduleOn`), false);
    });

    await check("Thư viện \"Gửi sang Đăng bài\": bản Hậu kỳ khớp sha256 → chọn bản Xuất; clip chưa xuất → hỏi rồi chọn từ Thư viện", async () => {
      await ev(`window.EmBongUI.switchView('media')`);
      await waitFor(`document.querySelector('[data-publish-name="hau-ky-20261030-101500.mp4"]')`);
      await ev(`document.querySelector('[data-publish-name="hau-ky-20261030-101500.mp4"]').click()`);
      await waitFor(`document.querySelector('#view-publish.active') && window.PublishView.state.source === '/files/post/e158/render-j158/hau_ky.mp4'`);
      assert.match(await ev(`return document.querySelector('[data-pb-step="video"]').innerText`), /Váy hoa nhí đi biển/);
      await ev(`window.EmBongUI.switchView('media')`);
      await waitFor(`document.querySelector('[data-publish-name="clip-chua-xuat.mp4"]')`);
      await ev(`window.__asked=[]; document.querySelector('[data-publish-name="clip-chua-xuat.mp4"]').click()`);
      await waitFor(`document.querySelector('#view-publish.active') && window.PublishView.state.source.startsWith('/files/picks/')`);
      assert.strictEqual((await ev(`return window.__asked`)).length, 1);
      assert.match(await ev(`return document.querySelector('[data-pb-step="video"]').innerText`), /clip-chua-xuat\.mp4/);
    });

    await check("Đăng video Thư viện lên YouTube giả: xác nhận 1 lần → Hàng đợi Chờ lịch, Hủy được — không đăng thật", async () => {
      await ev(`document.querySelector('[data-pb-open="account"]')?.click()`);
      await waitFor(`document.querySelector('.pb-acc')`);
      await ev(`[...document.querySelectorAll('.pb-acc input')].find((i) => i.closest('.pb-acc').innerText.includes('Kênh thử')).click()`);
      await waitFor(`document.querySelector('[data-pb-kids="0"]')`);
      assert.match(await ev(`return document.querySelector('#pbWhy').textContent`), /trẻ em/);
      await ev(`document.querySelector('[data-pb-kids="0"]').click()`);
      await ev(`const t=document.querySelector('#pbCaption'); t.value='Clip thử nghiệm. #thu #e2e'; t.dispatchEvent(new Event('input',{bubbles:true}))`);
      assert.match(await ev(`return document.querySelector('#pbPvCap').textContent`), /Clip thử nghiệm/);
      await ev(`document.querySelector('[data-pb-quick="tomorrow"]').click()`);
      await waitFor(`!document.querySelector('#pbPublish').disabled`);
      await both("publish-ready");
      await ev(`window.__asked=[]`);
      await ev(`document.querySelector('#pbPublish').click()`);
      await waitFor(`document.querySelector('.pb-queue') && [...document.querySelectorAll('.pb-job')].some((j) => /Clip thử nghiệm/.test(j.innerText))`);
      const asked = await ev(`return window.__asked`);
      assert.strictEqual(asked.length, 1);
      assert.match(asked[0], /YouTube[\s\S]*11:00/);
      const jobs = await fetch(`${base}/flowfit/api/publishing/jobs`).then((x) => x.json());
      const mine = jobs.find((j) => j.caption.startsWith("Clip thử nghiệm"));
      assert.strictEqual(mine.status, "scheduled");
      assert.ok(mine.source.startsWith("/files/picks/"));
      assert.ok(new Date(mine.scheduled_at).getTime() > Date.now() + 3600000);
      assert.ok(mine.cover);
      await ev(`document.querySelector('[data-pb-job="${mine.id}"][data-pb-act="cancel"]').click()`);
      await waitFor(`/Đã hủy/.test(document.querySelector('.pb-queue').innerText)`);
      const after = await fetch(`${base}/flowfit/api/publishing/jobs/${mine.id}`).then((x) => x.json());
      assert.strictEqual(after.status, "cancelled");
    });

    await check("Tab Hàng đợi: mọi trạng thái tiếng Việt + nút đúng, 0 ảnh bìa trống", async () => {
      const text = await ev(`return document.querySelector('.pb-queue').innerText`);
      for (const w of ["Chờ lịch", "Đang đăng", "Đã đăng", "Lỗi", "Cần kiểm tra", "Thử lại", "Kiểm tra lại", "Xem bài", "Hủy"]) assert.match(text, new RegExp(w), w);
      assert.doesNotMatch(text, /scheduled|uploading|published|failed|unknown/);
      await waitFor(`[...document.querySelectorAll('.pb-queue img')].every((i) => i.complete)`);
      const imgs = await ev(`return [...document.querySelectorAll('.pb-queue img')].map((i) => i.naturalWidth)`);
      assert.ok(imgs.length >= 6, `ít ảnh bìa: ${imgs.length}`);
      assert.deepStrictEqual(imgs.filter((w) => !w), [], "có ảnh bìa trống");
      await both("publish-queue");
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
  console.log(`số đo: ${JSON.stringify(metrics)}`);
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
