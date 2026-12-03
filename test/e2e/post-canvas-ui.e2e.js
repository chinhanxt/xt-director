// e2e #154: kéo / đổi cỡ / xoá hiệu ứng, kéo chữ ngay trên khung xem trước; timeline xếp dòng con khi trùng giờ (hiệu ứng,
// tiếng), nhãn + tooltip tiếng Việt. App thật + FlowFit Python thật (dữ liệu tạm, cổng ngẫu nhiên), Chrome headless.
// Chỉ chặn POST /chat (không gọi AI). Clip tự dựng màu trơn.
// Chạy: CHROME_BIN=<chrome> node test/e2e/post-canvas-ui.e2e.js [thư-mục-ảnh]
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const outArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const OUT = outArg ? path.resolve(outArg) : null;
const W = 1920;
const H = 1200;
const CHROME = process.env.CHROME_BIN || "google-chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.POST_HF_GPU ??= "0";
process.env.POST_AUTO_ANALYZE ??= "0"; // không chạy Whisper ngầm cùng lúc Chrome headless

function makeClip(file, seconds, color, freq) {
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=360x640:r=24:d=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=${freq}:sample_rate=48000:duration=${seconds}`,
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file]);
}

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
  for (let i = 0; i < 80; i++) {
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

const overlap = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e154-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e154-chrome-"));
  const store = new Store(dataDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  const names = ["Mot.mp4", "Hai.mp4"];
  makeClip(path.join(store.mediaDir, names[0]), 3, "0x6b6b6b", 220);
  makeClip(path.join(store.mediaDir, names[1]), 3, "0x5d5d66", 330);
  const clipUrl = (n) => `/v1/media/${encodeURIComponent(n)}`;
  store.saveBatchRows([{ id: "r1", prompt: "Đạo diễn AI · Thử đồ · Mẫu trung tính", productTitle: "Mẫu trung tính", status: "done", clips: names.map((n) => ({ url: clipUrl(n), filename: n })) }]);
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store, flowfit: { flowfitDir: path.join(ROOT, "flowfit") } });
  const base = await server.start();
  assert.ok(await server.flowfitReady, "FlowFit Python không bật được");
  const api = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${JSON.stringify(data)}`);
    return data;
  };
  let chrome = null;
  const results = [];
  const failed = [];
  const notes = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push(name);
      console.log(`ok - ${name}`);
    } catch (err) {
      failed.push(name);
      console.log(`not ok - ${name}\n  ${String(err.stack || err.message).split("\n").slice(0, 4).join("\n  ")}`);
    }
  };
  try {
    const cdpPort = await freePort();
    chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required",
      `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
    const { ws, send, on } = await cdpConnect(cdpPort);
    const errors = [];
    on((m) => m.method === "Runtime.exceptionThrown" && errors.push(m.params.exceptionDetails.exception?.description || "exception"));
    on((m) => {
      if (m.method !== "Fetch.requestPaused") return;
      send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from("{}").toString("base64") }).catch(() => {});
    });
    await send("Runtime.enable");
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/chat" }] });
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.navigate", { url: `${base}/` });
    const ev = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const waitFor = async (expr, ms = 15000) => {
      const t = Date.now();
      while (Date.now() - t < ms) {
        if (await ev(`return Boolean(${expr})`).catch(() => false)) return Date.now() - t;
        await sleep(25);
      }
      throw new Error(`hết giờ chờ: ${expr}`);
    };
    const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...extra });
    const drag = async (from, to, steps = 12, modifiers = 0) => {
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x, y: from.y });
      await mouse("mousePressed", from.x, from.y, { modifiers });
      for (let k = 1; k <= steps; k++) {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x + ((to.x - from.x) * k) / steps, y: from.y + ((to.y - from.y) * k) / steps, button: "left", buttons: 1, modifiers });
        await sleep(16);
      }
      await mouse("mouseReleased", to.x, to.y, { modifiers });
    };
    const P = `document.querySelector('#paLive')`;
    const TL = "window.PostTimeline.state";
    const canvasRect = () => ev(`const r=document.querySelector('#paCanvas').getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height}`);
    const shot = async (name, clip) => {
      if (!OUT) return;
      const { data } = await send("Page.captureScreenshot", clip ? { format: "png", clip: { ...clip, scale: 1 } } : { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });

    await waitFor(`document.readyState==='complete' && window.PostAgent && window.PostTimeline && window.PostCanvas && customElements.get('hyperframes-player')`);
    await sleep(500);
    await ev(`document.querySelector('.nav-item[data-view="post"]').click()`);
    await waitFor(`document.querySelector('[data-open-row]')`);
    await ev(`document.querySelector('[data-open-row]').click()`);
    await waitFor(`document.querySelector('#postAgent').dataset.mode==='hien' && window.PostAgent.state.job`);
    const id = await ev(`return window.PostAgent.state.job.id`);
    await ev(`document.querySelector('[data-speed="skip"]').click()`);
    await waitFor(`window.PostLibrary.state.lib && window.PostLibrary.state.lib.items.length`);
    await check("#175 mọi ô Nguồn có nhãn thời lượng đúng ±0,1 s (API, không nạp <video>)", async () => {
      await waitFor(`document.querySelectorAll('#paLibBody .ctile').length && [...document.querySelectorAll('#paLibBody .ctile .d')].every(d=>d.textContent)`, 15000);
      const d = await ev(`return [...document.querySelectorAll('#paLibBody .ctile')].map(n=>({d:n.querySelector('.d').textContent, v:n.querySelectorAll('video').length}))`);
      notes.push(`nhãn ô Nguồn: ${d.map((x) => x.d).join(", ")}`);
      assert.ok(d.length >= 2 && d.every((x) => Math.abs(parseFloat(x.d.replace(",", ".")) - 3) <= 0.1 && !x.v), JSON.stringify(d));
    });
    const r0 = await ev(`return ${TL}.rev`);
    await api("POST", `/flowfit/api/post/edits/${id}/ops`, { by: "agent", ops: [
      { op: "text.add", t0: 0, t1: 0.9, text: "Ai dáng nhỏ coi nè", pos: "top", style: { role: "hook", preset: "H02" } },
      { op: "fx.add", t0: 0.5, t1: 2.5, block: "fx-circle" },
      { op: "fx.add", t0: 0, t1: 4, block: "fx-film-grain" },
      { op: "fx.add", t0: 1, t1: 3, block: "fx-arrow" },
      { op: "audio.add", src: "music-calm-loop", kind: "music", t0: 0, track: "audio-1" },
      { op: "audio.add", src: "bell-ding", t0: 1, track: "audio-1" },
      { op: "audio.add", src: "pop-1", t0: 1.05, track: "audio-1" },
    ] });
    await waitFor(`${TL}.rev===${r0 + 7}`, 20000);
    await sleep(300);

    const blocks = (sel) => ev(`return [...document.querySelectorAll(${JSON.stringify(sel)})].map(n=>{const r=n.getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height,label:n.innerText.trim(),title:n.title}})`);
    await check("3 hiệu ứng trùng giờ: 3 dòng con trên track Hiệu ứng, không khối nào che khối nào, hàng + nhãn cao theo số dòng", async () => {
      const b = await blocks('#paTlTracks .tc[data-k="fx"]');
      assert.strictEqual(b.length, 3);
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(!overlap(b[i], b[j]), `khối ${i} đè khối ${j}: ${JSON.stringify([b[i], b[j]])}`);
      assert.strictEqual(new Set(b.map((x) => Math.round(x.y))).size, 3, "3 dòng khác nhau");
      const rows = await ev(`const t=document.querySelector('#paTlTracks .track[data-tid="fx-1"]').getBoundingClientRect(), l=document.querySelector('#paTlLabels [data-tid="fx-1"]').getBoundingClientRect(); return {t:t.height, l:l.height, y:t.top, ly:l.top}`);
      assert.ok(rows.t >= 3 * 36 - 1 && Math.abs(rows.t - rows.l) <= 1, JSON.stringify(rows));
      notes.push(`hàng Hiệu ứng ${rows.t}px, nhãn ${rows.l}px`);
    });

    await check("nhãn + tooltip khối hiệu ứng / tiếng là tên tiếng Việt từ library.json, không còn id thô", async () => {
      const fx = await blocks('#paTlTracks .tc[data-k="fx"]');
      const au = await blocks('#paTlTracks .tc[data-k="au"]');
      const all = [...fx, ...au].map((x) => `${x.label} | ${x.title}`);
      notes.push(`nhãn: ${all.join(" ; ")}`);
      assert.ok(fx.some((x) => x.label === "Vòng khoanh" && /Vòng khoanh/.test(x.title)) && fx.some((x) => /Grain phim/.test(x.title)) && fx.some((x) => /Mũi tên chỉ/.test(x.label)));
      assert.ok(all.every((s) => !/fx-|film-grain|bell-ding|pop-1/.test(s)), all.join(" ; "));
      assert.ok(au.some((x) => /Chuông ding/.test(x.label)) && au.some((x) => /Pop nhãn/.test(x.title)));
    });

    await check("nhạc + 2 SFX trùng giờ trên cùng track: xếp dòng con, không giao nhau; track mặc định là Nhạc và Hiệu ứng âm thanh", async () => {
      const b = await blocks('#paTlTracks .track[data-tid="audio-1"] .tc[data-k="au"]');
      assert.strictEqual(b.length, 3);
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(!overlap(b[i], b[j]), `khối tiếng ${i} đè ${j}`);
      const labels = await ev(`return [...document.querySelectorAll('#paTlLabels [data-track="au"] .nm')].map(n=>n.textContent)`);
      assert.deepStrictEqual(labels, ["Nhạc", "Hiệu ứng âm thanh"]);
    });
    await check("kéo khối hiệu ứng xuống hàng trống cuối nhóm: thêm hàng mới (fx-2); kéo về lại thì hàng thừa tự gọn", async () => {
      const blk = await ev(`const n=document.querySelector('#paTlTracks .tc[data-k="fx"][data-i="2"]'); const r=n.getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2}`);
      const rev = await ev(`return ${TL}.rev`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: blk.x, y: blk.y });
      await mouse("mousePressed", blk.x, blk.y);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: blk.x, y: blk.y + 6, button: "left", buttons: 1 });
      await waitFor(`document.querySelector('#paTlTracks .track.tr-new[data-track="fx"]')`, 3000);
      const sp = await ev(`const r=document.querySelector('#paTlTracks .track.tr-new').getBoundingClientRect(); return {x:r.left, y:r.top+r.height/2}`);
      for (let k = 1; k <= 8; k++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: blk.x, y: blk.y + ((sp.y - blk.y) * k) / 8, button: "left", buttons: 1 }), await sleep(16);
      await mouse("mouseReleased", blk.x, sp.y);
      await waitFor(`${TL}.rev>=${rev + 2} && ${TL}.edit.fx[2].track==='fx-2'`, 8000);
      await waitFor(`document.querySelector('#paTlTracks .track[data-tid="fx-2"] .tc[data-k="fx"][data-i="2"]') && !document.querySelector('.tr-new')`, 4000);
      const b = await ev(`const n=document.querySelector('#paTlTracks .tc[data-k="fx"][data-i="2"]'); const r=n.getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2}`);
      const to = await ev(`const r=document.querySelector('#paTlTracks .track[data-tid="fx-1"]').getBoundingClientRect(); return {y:r.top+r.height-10}`);
      const rev2 = await ev(`return ${TL}.rev`);
      await drag(b, { x: b.x, y: to.y }, 8);
      await waitFor(`${TL}.rev>=${rev2 + 2} && ${TL}.edit.fx[2].track==='fx-1' && !${TL}.edit.tracks.some(t=>t.id==='fx-2')`, 8000);
    });
    // ---------- #175: hàng con cố định, hoàn tác 1 bước, nhãn thời lượng ô Nguồn ----------
    await check("#175 kéo khối từ hàng con 2 sang 3 (không trùng giờ) thì ở lại hàng 3, cả sau khi tải lại", async () => {
      const r = await ev(`return ${TL}.rev`);
      await api("POST", `/flowfit/api/post/edits/${id}/ops`, { by: "agent", ops: [{ op: "fx.add", t0: 3.2, t1: 3.8, block: "fx-arrow" }] });
      await waitFor(`${TL}.rev>${r} && ${TL}.edit.fx.length===4 && document.querySelector('#paTlTracks .tc[data-k="fx"][data-i="3"]')`, 8000);
      await sleep(300);
      const laneOf = () => ev(`return Number(document.querySelector('#paTlTracks .tc[data-k="fx"][data-i="3"]').dataset.lane)`);
      assert.strictEqual(await laneOf(), 1, "tự xếp: hàng con 2 (chỉ trùng grain phim)");
      const b = await ev(`const n=document.querySelector('#paTlTracks .tc[data-k="fx"][data-i="3"]'); const r=n.getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2, h:r.height}`);
      const lh = await ev(`const t=document.querySelector('#paTlTracks .track[data-tid="fx-1"]'); return t.getBoundingClientRect().height/Number(t.dataset.lanes)`);
      const rev = await ev(`return ${TL}.rev`);
      await drag(b, { x: b.x, y: b.y + lh }, 8);
      await waitFor(`${TL}.rev>${rev} && ${TL}.edit.fx[3].lane===2`, 8000);
      await sleep(200);
      assert.strictEqual(await laneOf(), 2, "sau khi server trả về vẫn ở hàng con 3");
      const fresh = await api("GET", `/flowfit/api/post/edits/${id}`);
      assert.strictEqual(fresh.fx[3].lane, 2);
      await ev(`window.PostTimeline.load(${JSON.stringify(fresh)})`);
      await waitFor(`document.querySelector('#paTlTracks .tc[data-k="fx"][data-i="3"]')`);
      assert.strictEqual(await laneOf(), 2, "tải lại vẫn ở hàng con 3");
      await api("POST", `/flowfit/api/post/edits/${id}/ops`, { by: "user", ops: [{ op: "undo" }, { op: "undo" }] });
      await waitFor(`${TL}.edit.fx.length===3`, 8000);
    });

    await check("#175 kéo khối tạo track mới rồi Hoàn tác 1 lần thì về như cũ (không còn fx-2)", async () => {
      await sleep(300);
      const before = await api("GET", `/flowfit/api/post/edits/${id}`);
      const blk = await ev(`const n=document.querySelector('#paTlTracks .tc[data-k="fx"][data-i="2"]'); const r=n.getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2}`);
      const rev = await ev(`return ${TL}.rev`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: blk.x, y: blk.y });
      await mouse("mousePressed", blk.x, blk.y);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: blk.x, y: blk.y + 6, button: "left", buttons: 1 });
      await waitFor(`document.querySelector('#paTlTracks .track.tr-new[data-track="fx"]')`, 3000);
      const sp = await ev(`const r=document.querySelector('#paTlTracks .track.tr-new').getBoundingClientRect(); return {x:r.left, y:r.top+r.height/2}`);
      for (let k = 1; k <= 8; k++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: blk.x, y: blk.y + ((sp.y - blk.y) * k) / 8, button: "left", buttons: 1 }), await sleep(16);
      await mouse("mouseReleased", blk.x, sp.y);
      await waitFor(`${TL}.rev>=${rev + 2} && ${TL}.edit.fx[2].track==='fx-2'`, 8000);
      await sleep(200);
      const rev2 = await ev(`return ${TL}.rev`);
      await ev(`document.querySelector('#btnTlUndo').click()`);
      await waitFor(`${TL}.rev>${rev2} && ${TL}.edit.fx[2].track==='fx-1' && !${TL}.edit.tracks.some(t=>t.id==='fx-2')`, 8000);
      const after = await api("GET", `/flowfit/api/post/edits/${id}`);
      const strip = (e) => JSON.stringify({ ...e, rev: 0 });
      assert.strictEqual(strip(after), strip(before), "một lần Hoàn tác về đúng bản trước khi kéo");
      assert.ok(!(await ev(`return document.querySelector('#btnTlRedo').disabled`)), "Làm lại bật");
      await ev(`document.querySelector('#btnTlRedo').click()`);
      await waitFor(`${TL}.edit.fx[2].track==='fx-2'`, 8000);
      await sleep(200);
      await ev(`document.querySelector('#btnTlUndo').click()`);
      await waitFor(`${TL}.edit.fx[2].track==='fx-1' && !${TL}.edit.tracks.some(t=>t.id==='fx-2')`, 8000);
    });
    await shot("154-timeline-dong-con.png", await ev(`const r=document.querySelector('#paTl').getBoundingClientRect(); return {x:r.left,y:r.top,width:r.width,height:r.height}`));

    // ---------- khung xem trước ----------
    const pt = (R, b) => ({ x: R.x + b.x * R.w, y: R.y + b.y * R.h });
    let start = null;
    await check("bấm vòng khoanh trên khung xem trước: khung chọn + tay cầm hiện, timeline sáng đúng khối", async () => {
      await ev(`window.PostTimeline.seek(1.5)`);
      await waitFor(`${P}.ready && Math.abs(${P}.currentTime-1.5)<=0.1`, 20000);
      await sleep(600);
      const R = await canvasRect();
      start = await ev(`return window.PostCanvas.shown().find(s=>s.k==='fx'&&s.i===0).box`);
      const c = pt(R, start);
      await mouse("mousePressed", c.x, c.y);
      await mouse("mouseReleased", c.x, c.y);
      await waitFor(`${TL}.sel && ${TL}.sel.track==='fx' && ${TL}.sel.index===0`);
      const s = await ev(`const sel=document.querySelector('#paCanvasSel'); return {shown:!sel.classList.contains('hidden'), handles:sel.querySelectorAll('.pc-h').length, rot:Boolean(sel.querySelector('.pc-rot')), tl:document.querySelector('#paTlTracks .tc[data-k="fx"][data-i="0"]').classList.contains('sel')}`);
      assert.deepStrictEqual(s, { shown: true, handles: 4, rot: true, tl: true });
      await shot("154-khung-chon.png", await ev(`const r=document.querySelector('#paPlayerCard').getBoundingClientRect(); return {x:r.left,y:r.top,width:r.width,height:r.height}`));
    });

    await check("kéo vòng khoanh sang phải 20 % khung: box.x tăng ≈ 0,2, xem trước vẽ theo box (#fxbox-0 trong player)", async () => {
      const R = await canvasRect();
      const c = pt(R, start);
      const rev = await ev(`return ${TL}.rev`);
      await drag(c, { x: c.x + 0.2 * R.w, y: c.y });
      await waitFor(`${TL}.rev>${rev} && ${TL}.edit.fx[0].box`, 8000);
      const b = await ev(`return ${TL}.edit.fx[0].box`);
      notes.push(`kéo: x ${start.x} → ${b.x}`);
      assert.ok(Math.abs(b.x - start.x - 0.2) <= 0.02 && Math.abs(b.y - start.y) <= 0.01, JSON.stringify(b));
      await waitFor(`${P}.iframeElement?.contentDocument?.querySelector('#fxbox-0')`, 8000);
    });

    await check("hoàn tác: vòng khoanh về chỗ cũ (không còn box)", async () => {
      const rev = await ev(`return ${TL}.rev`);
      await ev(`document.querySelector('#btnTlUndo').click()`);
      await waitFor(`${TL}.rev>${rev} && !${TL}.edit.fx[0].box`, 8000);
    });

    await check("kéo góc dưới phải ra ngoài: w đổi (giữ tỉ lệ), Delete xoá, hoàn tác về lại", async () => {
      await sleep(400);
      const R = await canvasRect();
      await ev(`window.PostTimeline.select({track:'fx', index:0})`);
      const h = await ev(`const r=document.querySelector('#paCanvasSel .pc-h.se').getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2}`);
      const rev = await ev(`return ${TL}.rev`);
      await drag(h, { x: h.x + 0.08 * R.w, y: h.y + 0.04 * R.h });
      await waitFor(`${TL}.rev>${rev} && ${TL}.edit.fx[0].box`, 8000);
      const b = await ev(`return ${TL}.edit.fx[0].box`);
      notes.push(`đổi cỡ: w ${start.w} → ${b.w}, h ${start.h} → ${b.h}`);
      assert.ok(b.w > start.w + 0.05 && Math.abs(b.w / b.h - start.w / start.h) < 0.02, JSON.stringify(b));
      const n = await ev(`return ${TL}.edit.fx.length`);
      await ev(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Delete', bubbles:true}))`);
      await waitFor(`${TL}.edit.fx.length===${n - 1}`, 8000);
      await sleep(300);
      await ev(`document.querySelector('#btnTlUndo').click()`);
      await waitFor(`${TL}.edit.fx.length===${n} && ${TL}.edit.fx[0].box && Math.abs(${TL}.edit.fx[0].box.w-${b.w})<1e-6`, 8000);
    });

    await check("mũi tên trên bàn phím dịch 1 % khung", async () => {
      await ev(`window.PostTimeline.select({track:'fx', index:0})`);
      const x0 = await ev(`return ${TL}.edit.fx[0].box.x`);
      await sleep(300);
      await ev(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight', bubbles:true}))`);
      await waitFor(`Math.abs(${TL}.edit.fx[0].box.x-${x0}-0.01)<1e-6`, 8000);
    });

    await check("agent đặt vị trí (op có box): con trỏ agent bay tới khung xem trước, kéo từ chỗ cũ tới chỗ mới", async () => {
      await ev(`document.querySelector('[data-speed="1"]').click()`);
      const rev = await ev(`return ${TL}.rev`);
      const moves = await ev(`return ${TL}.stats.moves.length`);
      await api("POST", `/flowfit/api/post/edits/${id}/ops`, { by: "agent", ops: [{ op: "fx.update", index: 0, box: { x: 0.35, y: 0.3, w: 0.4, h: 0.15, rot: 0 } }] });
      await waitFor(`${TL}.rev>${rev} && ${TL}.stats.moves.length>${moves}`, 15000);
      const s = await ev(`const L=document.querySelector('#paCurLayer').getBoundingClientRect(), C=document.querySelector('#paCanvas').getBoundingClientRect(), c=${TL}.cur;
        return {x:(c.x+L.left-C.left)/C.width, y:(c.y+L.top-C.top)/C.height}`);
      notes.push(`con trỏ agent dừng ở khung xem trước (${s.x.toFixed(3)}, ${s.y.toFixed(3)})`);
      assert.ok(Math.abs(s.x - 0.35) < 0.03 && Math.abs(s.y - 0.3) < 0.03, JSON.stringify(s));
      await ev(`document.querySelector('[data-speed="skip"]').click()`);
    });

    await check("kéo chữ hook lên trên: box.y giảm, xem trước đổi bản không chớp (không thẻ loading, luôn có khung đang thấy)", async () => {
      await ev(`window.PostTimeline.select(null)`);
      await ev(`window.PostTimeline.seek(0.3)`);
      await waitFor(`${P}.ready && Math.abs(${P}.currentTime-0.3)<=0.1`, 20000);
      await sleep(600);
      const hook = await ev(`return window.PostCanvas.shown().find(s=>s.k==='txt').box`);
      const R = await canvasRect();
      const c = pt(R, hook);
      await ev(`window.__pv={s:[]}; const loop=()=>{ const ps=[...document.querySelectorAll('#paPlayerCard hyperframes-player')];
        window.__pv.s.push({card:ps.some(p=>Boolean(p.shadowRoot&&p.shadowRoot.querySelector('.hfp-visible'))), vis:ps.some(p=>+getComputedStyle(p).opacity>0.99)});
        if(!window.__pv.stop) requestAnimationFrame(loop); }; requestAnimationFrame(loop);`);
      const rev = await ev(`return ${TL}.rev`);
      const swaps = await ev(`return ${TL}.swaps||0`);
      await drag(c, { x: c.x, y: c.y - 0.1 * R.h });
      await waitFor(`${TL}.rev>${rev} && ${TL}.edit.texts[0].box`, 8000);
      const b = await ev(`return ${TL}.edit.texts[0].box`);
      notes.push(`chữ: y ${hook.y} → ${b.y}`);
      assert.ok(b.y < hook.y - 0.08, JSON.stringify({ hook, b }));
      await waitFor(`${TL}.swaps>${swaps}`, 8000);
      await sleep(300);
      const s = await ev(`window.__pv.stop=true; return window.__pv.s`);
      assert.ok(s.length > 10 && s.every((x) => !x.card && x.vis), `chớp: ${JSON.stringify(s.filter((x) => x.card || !x.vis).slice(0, 3))}`);
      const top = await ev(`const d=${P}.iframeElement.contentDocument; const r=d.getElementById('txt-0').getBoundingClientRect(), R=d.getElementById('root').getBoundingClientRect(); return (r.top+r.height/2-R.top)/R.height`);
      assert.ok(Math.abs(top - b.y) <= 0.02, `chữ trong xem trước ở y ${top}, box ${b.y}`);
    });
    await shot("154-hau-ky-man.png");

    await check("#182 vòng khoanh theo keys dài hơn 3 s: xem trước vẫn vẽ vòng đỏ quanh box của key (± 5 %) ở 4,3 s sau khi hiện", async () => {
      const box = (x, y) => ({ x, y, w: 0.3, h: 0.111, rot: 0 }); // h = w theo tỉ lệ hình tự nhiên của fx-circle
      const rev = await ev(`return ${TL}.rev`);
      await api("POST", `/flowfit/api/post/edits/${id}/ops`, { by: "agent", ops: [{ op: "fx.add", t0: 0.2, t1: 5.8, block: "fx-circle", box: box(0.3, 0.3),
        keys: [{ t: 0.2, box: box(0.3, 0.3) }, { t: 4.0, box: box(0.65, 0.65), cut: true }] }] });
      await waitFor(`${TL}.rev>${rev} && ${TL}.edit.fx.some(f=>f.keys)`, 20000);
      await ev(`window.PostTimeline.seek(4.5)`);
      await waitFor(`${P}.ready && Math.abs(${P}.currentTime-4.5)<=0.1 && ${P}.iframeElement?.contentDocument?.querySelector('[id^=fxbox-] path')`, 20000);
      await sleep(800);
      const R = await canvasRect();
      const { data } = await send("Page.captureScreenshot", { format: "png", clip: { x: R.x, y: R.y, width: R.w, height: R.h, scale: 1 } });
      const png = path.join(os.tmpdir(), `e2e182-${process.pid}.png`);
      fs.writeFileSync(png, Buffer.from(data, "base64"));
      const [GW, GH] = [270, 480];
      const px = execFileSync("ffmpeg", ["-v", "error", "-i", png, "-vf", `scale=${GW}:${GH}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 24 });
      fs.rmSync(png, { force: true });
      let x0 = GW, x1 = -1, y0 = GH, y1 = -1, n = 0;
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
        const i = (y * GW + x) * 3;
        if (px[i] > 170 && px[i + 1] < 110 && px[i + 2] < 140) (n++, (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y)));
      }
      const got = { n, x: +((x0 + x1) / 2 / GW).toFixed(3), y: +((y0 + y1) / 2 / GH).toFixed(3), w: +((x1 - x0) / GW).toFixed(3) };
      notes.push(`#182 vòng đỏ ở 4,5 s: ${JSON.stringify(got)}`);
      assert.ok(n > 100 && Math.abs(got.x - 0.65) <= 0.05 && Math.abs(got.y - 0.65) <= 0.05 && Math.abs(got.w - 0.3) <= 0.05, JSON.stringify(got));
    });
    if (errors.length) console.log(`  lỗi JS trang: ${errors.join(" | ")}`);
    assert.deepStrictEqual(errors, [], "không lỗi JS");
    ws.close();
  } finally {
    notes.forEach((n) => console.log(`  # ${n}`));
    if (chrome) chrome.kill("SIGKILL");
    await server.stop().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(`\n${results.length} ok, ${failed.length} lỗi`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
