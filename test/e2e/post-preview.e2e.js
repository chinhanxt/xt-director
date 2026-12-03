// e2e #107: xem trước Hậu kỳ bằng <hyperframes-player> giống hệt bản xuất. App thật + FlowFit Python thật (dữ liệu tạm),
// 1 render nháp HyperFrames chạy TRƯỚC khi mở Chrome (máy chỉ chịu 1 việc nặng một lúc). Chỉ chặn POST /chat (không gọi AI).
// Chạy: CHROME_BIN=<chrome-headless-shell> node test/e2e/post-preview.e2e.js [thư-mục-ảnh]
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync, execFileSync } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const outArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const OUT = outArg ? path.resolve(outArg) : null;
const W = 1920;
const H = 1200;
const CHROME = process.env.CHROME_BIN || "google-chrome";
const AT = 1.7; // mốc so khung
const GW = 270; // ảnh xám so điểm ảnh: 270×480 (¼ cỡ 1080×1920)
const GH = 480;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.POST_HF_GPU ??= "0"; // render nháp 1 worker CPU: nhẹ máy
process.env.POST_AUTO_ANALYZE ??= "0"; // #140: không chạy Whisper ngầm cùng lúc Chrome headless (1 việc nặng một lúc)

function makeClip(file, seconds, color, freq) {
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=360x640:r=24:d=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=${freq}:sample_rate=48000:duration=${seconds}`,
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file]);
}

// ảnh bất kỳ → mảng xám GW×GH
function gray(file) {
  return execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=${GW}:${GH}:flags=area`, "-f", "rawvideo", "-pix_fmt", "gray", "-"], { maxBuffer: 1 << 24 });
}

// dải dòng chữ: hàng có ≥ 3 điểm sáng (chữ trắng trên nền tối), gộp hàng liền nhau
function bands(px) {
  const rows = [];
  for (let y = 0; y < GH; y++) {
    let n = 0;
    for (let x = 0; x < GW; x++) if (px[y * GW + x] > 215) n++;
    rows.push(n >= 3);
  }
  const out = [];
  rows.forEach((on, y) => {
    if (!on) return;
    const last = out.at(-1);
    if (last && y - last.b <= 2) last.b = y;
    else out.push({ t: y, b: y });
  });
  return out.filter((b) => b.b - b.t >= 3);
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

// Gắn trước mọi script của trang / iframe (#143): analyser trên mọi node nối ra AudioDestination. __tapLevel() = mức RMS
// (dBFS) và mức dải 1–5 kHz (dB) ở loa; nhạc có phổ rộng, "giọng" sine 220 / 330 Hz của clip test thì không.
const TAP = `(() => {
  if (!window.AudioContext || window.__tap) return;
  window.__tap = [];
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dst, ...rest) {
    if (dst instanceof AudioDestinationNode) {
      const an = dst.context.createAnalyser();
      an.fftSize = 4096;
      connect.call(this, an);
      window.__tap.push(an);
    }
    return connect.call(this, dst, ...rest);
  };
  window.__tapLevel = () => {
    let rms = -120, band = -200;
    for (const an of window.__tap) {
      const t = new Float32Array(an.fftSize), f = new Float32Array(an.frequencyBinCount);
      an.getFloatTimeDomainData(t);
      an.getFloatFrequencyData(f);
      let s = 0;
      for (const v of t) s += v * v;
      rms = Math.max(rms, 10 * Math.log10(s / t.length + 1e-12));
      const hz = an.context.sampleRate / an.fftSize;
      let e = 0, n = 0;
      for (let i = Math.round(1000 / hz); i < Math.round(5000 / hz); i++) (e += Math.pow(10, f[i] / 10)), n++;
      band = Math.max(band, 10 * Math.log10(e / n + 1e-20));
    }
    return { rms: +rms.toFixed(1), band: +band.toFixed(1), ctx: window.__tap.map((a) => a.context.state) };
  };
})();`;

const words = (text, t0, step) => text.split(/\s+/).map((w, i) => ({ w, t0: +(t0 + i * step).toFixed(3), t1: +(t0 + (i + 1) * step).toFixed(3) }));

async function main() {
  const busy = (() => {
    try {
      return execFileSync("pgrep", ["-fa", "^\\S*chrome-headless-shell|/hyperframes render"], { encoding: "utf8" }).trim();
    } catch {
      return "";
    }
  })();
  if (busy) throw new Error(`máy đang có render / Chrome headless khác, chạy lại sau:\n${busy}`);

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e107-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e107-chrome-"));
  const store = new Store(dataDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  const names = ["Hook.mp4", "CTA.mp4"];
  makeClip(path.join(store.mediaDir, names[0]), 2.5, "0x2e4a63", 220);
  makeClip(path.join(store.mediaDir, names[1]), 2.5, "0x5a3a3a", 330);
  const clipUrl = (n) => `/v1/media/${encodeURIComponent(n)}`;
  store.saveBatchRows([{ id: "r1", prompt: "Đạo diễn AI · Thử đồ · Váy lụa xanh", productTitle: "Váy lụa xanh", status: "done", clips: names.map((n) => ({ url: clipUrl(n), filename: n })) }]);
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
  const HOOK = "Ai dáng nhỏ mặc váy này là xinh";
  const CAPS = [{ t0: 1.2, t1: 2.4, text: "Đầm yếm len\ntôn dáng", words: words("Đầm yếm len tôn dáng", 1.2, 0.24) }];
  try {
    // 1) bản dựng thật + render nháp, chưa mở Chrome
    const edit = await api("POST", "/flowfit/api/post/edits", { clips: names.map((n) => ({ src: path.join(store.mediaDir, n) })), meta: { title: "e2e 107" } });
    await api("POST", `/flowfit/api/post/edits/${edit.id}/ops`, { ops: [
      { op: "caption.set", captions: CAPS },
      { op: "text.add", t0: 0, t1: 3, text: HOOK, pos: "top" },
    ], by: "agent" });
    const job = await api("POST", `/flowfit/api/post/edits/${edit.id}/render`, { draft: true });
    const t0 = Date.now();
    let done = null;
    while (Date.now() - t0 < 300000) {
      const j = (await api("GET", "/flowfit/api/post/jobs")).jobs.find((x) => x.id === job.id);
      if (j && (j.status === "done" || j.status === "failed")) {
        done = j;
        break;
      }
      await sleep(1000);
    }
    assert.ok(done && done.status === "done", `render nháp: ${JSON.stringify(done)}`);
    notes.push(`render nháp ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    const renderPng = path.join(dataDir, "render-1.7.png");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(Math.floor(AT * 24) / 24 - 0.001), "-i", path.join(dataDir, "flowfit", "post", edit.id, `render-${job.id}`, "hau_ky.mp4"), "-frames:v", "1", renderPng]);

    // 2) Chrome mở app, mở luồng ở tab Nguồn (POST /edits thật, /chat bị chặn)
    const cdpPort = await freePort();
    chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required",
      `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
    const { ws, send, on } = await cdpConnect(cdpPort);
    const errors = [];
    const requests = [];
    const exports = []; // POST /render từ nút Xuất MP4 (chặn: không render bản cuối khi Chrome đang mở)
    on((m) => m.method === "Runtime.exceptionThrown" && errors.push(m.params.exceptionDetails.exception?.description || "exception"));
    on((m) => m.method === "Network.requestWillBeSent" && requests.push(m.params.request.url));
    on((m) => {
      if (m.method !== "Fetch.requestPaused") return;
      const { url, method, postData } = m.params.request;
      if (url.endsWith("/render")) exports.push({ url, method, postData: postData || "" });
      const body = url.endsWith("/render") ? { id: "xuat000001", status: "queued" } : {};
      send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify(body)).toString("base64") }).catch(() => {});
    });
    await send("Runtime.enable");
    await send("Network.enable");
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/chat" }, { urlPattern: "*/render" }] });
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    // #143: gắn analyser vào mọi node nối ra loa (cả trong iframe của player) để đo tiếng phát ra thật
    await send("Page.addScriptToEvaluateOnNewDocument", { source: TAP });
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
    const P = `document.querySelector('#paLive')`;
    const TL = "window.PostTimeline.state";
    const inner = (sel) => `${P}.iframeElement?.contentDocument?.querySelector(${JSON.stringify(sel)})`;
    if (OUT) fs.mkdirSync(OUT, { recursive: true });

    await waitFor(`document.readyState==='complete' && window.PostAgent && window.PostTimeline && customElements.get('hyperframes-player')`);
    await sleep(500);
    let id = "";
    await check("Hậu kỳ Hiện: 2 <hyperframes-player> chồng nhau (#140, một #paLive đang hiện), không còn Nháp sống / Bản render / Xem thử", async () => {
      await ev(`document.querySelector('.nav-item[data-view="post"]').click()`);
      await waitFor(`document.querySelector('[data-open-row]')`);
      await ev(`document.querySelector('[data-open-row]').click()`); // #108: Nguồn · Mở luồng, vào thẳng timeline
      await waitFor(`document.querySelector('#postAgent').dataset.mode==='hien' && window.PostAgent.state.job`);
      id = await ev(`return window.PostAgent.state.job.id`);
      const s = await ev(`const h=document.querySelector('#paHien').innerText + document.querySelector('#postAgent .hk-top').innerText;
        return {players:document.querySelectorAll('#paHien hyperframes-player').length, front:document.querySelectorAll('#paHien #paLive').length,
          quiet:[...document.querySelectorAll('#paHien hyperframes-player')].every(p=>p.getAttribute('assets-loading-ui')==='none'), videos:document.querySelectorAll('#paHien .pa-player video').length,
          live:/Nháp sống/.test(h), render:/Bản render/.test(h), xem:/Xem thử/.test(h), same:/Giống hệt bản xuất/.test(h), exp:Boolean(document.querySelector('#btnPaExport'))}`);
      assert.deepStrictEqual(s, { players: 2, front: 1, quiet: true, videos: 0, live: false, render: false, xem: false, same: true, exp: true });
    });

    // bản dựng mới của UI: áp đúng các op như bản đã render
    await api("POST", `/flowfit/api/post/edits/${id}/ops`, { ops: [{ op: "caption.set", captions: CAPS }, { op: "text.add", t0: 0, t1: 3, text: HOOK, pos: "top" }], by: "agent" });
    await ev(`document.querySelector('[data-speed="skip"]').click()`);

    await check(`spike: tài nguyên qua route HTTP (runtime, font Be Vietnam Pro, clip) — không tải CDN`, async () => {
      await waitFor(`${TL}.rev===2 && ${P}.ready && /[?&]rev=2(&|$)/.test(${P}.getAttribute('src'))`, 20000); // bản trộn tiếng xong có thể thêm &a=<băm> sau rev
      await waitFor(`${inner("#txt-0-in")} && ${P}.iframeElement.contentDocument.fonts.status==='loaded'`);
      const s = await ev(`const d=${P}.iframeElement.contentDocument, w=${P}.iframeElement.contentWindow;
        return {runtime:Boolean(w.__player || w.__hf), fonts:[...d.fonts].filter(f=>f.status==='loaded').map(f=>f.family+' '+f.weight),
          vids:[...d.querySelectorAll('video')].map(v=>({id:v.id, rs:v.readyState, src:v.getAttribute('src')})), w:${P}.compositionWidth, h:${P}.compositionHeight, dur:${P}.duration}`);
      notes.push(`tài nguyên: ${JSON.stringify(s)}`);
      assert.ok(s.runtime, "runtime HyperFrames có trong iframe");
      assert.ok(s.fonts.some((f) => /Be Vietnam Pro/.test(f)), JSON.stringify(s.fonts));
      assert.strictEqual(s.w, 540);
      assert.ok(Math.abs(s.dur - (5 - 0.3)) < 0.05, `độ dài ${s.dur}`); // #120: nối mặc định mờ chéo chồng 0,3 s
      const ext = requests.filter((u) => !u.startsWith(base) && !u.startsWith("data:") && !u.startsWith("blob:"));
      assert.deepStrictEqual(ext, [], "không request ra ngoài (CDN)");
      assert.ok(requests.some((u) => /\/preview\/assets\/hyperframe\.runtime\.js$/.test(u)) && requests.some((u) => /\/preview\/clips\/0-/.test(u)));
    });

    await check(`khung xem trước t = ${AT} s trùng bản render nháp: hook + phụ đề cùng chỗ, cùng số dòng`, async () => {
      await ev(`window.PostTimeline.seek(${AT})`);
      await waitFor(`Math.abs(${P}.currentTime-${AT})<=1/24`); // player tua theo khung 24 fps
      await sleep(800); // khung video + GSAP vẽ xong
      const r = await ev(`const r=${P}.getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height}`);
      const { data } = await send("Page.captureScreenshot", { format: "png", clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 } });
      const pvPng = path.join(dataDir, "preview-1.7.png");
      fs.writeFileSync(pvPng, Buffer.from(data, "base64"));
      if (OUT) fs.copyFileSync(pvPng, path.join(OUT, "preview-1.7.png")), fs.copyFileSync(renderPng, path.join(OUT, "render-1.7.png"));
      const a = gray(pvPng);
      const b = gray(renderPng);
      const ba = bands(a);
      const bb = bands(b);
      let diff = 0;
      let n = 0;
      for (const band of bb) for (let y = band.t; y <= band.b; y++) for (let x = 0; x < GW; x++) (diff += Math.abs(a[y * GW + x] - b[y * GW + x])), n++;
      const mean = diff / Math.max(n, 1);
      notes.push(`so khung ${AT} s: dải chữ xem trước ${JSON.stringify(ba)} · render ${JSON.stringify(bb)} · lệch trung bình vùng chữ ${mean.toFixed(1)}/255 (ngưỡng 24)`);
      assert.strictEqual(ba.length, bb.length, "cùng số dòng chữ");
      assert.ok(bb.length >= 3, `hook + 2 dòng phụ đề, có ${bb.length} dải`);
      ba.forEach((x, i) => assert.ok(Math.abs(x.t - bb[i].t) <= 3 && Math.abs(x.b - bb[i].b) <= 3, `dòng ${i}: ${JSON.stringify(x)} ≠ ${JSON.stringify(bb[i])}`));
      assert.ok(mean <= 24, `lệch ${mean}`);
    });

    await check("text.update qua API: xem trước hiện chữ mới ≤ 1,5 s, vị trí tua giữ nguyên ±0,1 s", async () => {
      const t = Date.now();
      await api("POST", `/flowfit/api/post/edits/${id}/ops`, { ops: [{ op: "text.update", index: 0, text: "Chữ mới vừa sửa" }], by: "agent" });
      await waitFor(`${P}.ready && ${inner("#txt-0-in")}?.textContent==='Chữ mới vừa sửa' && Math.abs(${P}.currentTime-${AT})<=0.1`, 5000);
      const ms = Date.now() - t;
      const s = await ev(`return {t:${P}.currentTime, head:${TL}.t, reload:${TL}.reloadMs}`);
      notes.push(`text.update → chữ mới sau ${ms} ms (player nạp lại ${s.reload} ms), tua ${s.t.toFixed(3)} s`);
      assert.ok(ms <= 1500, `${ms} ms`);
      assert.ok(Math.abs(s.t - AT) <= 0.1 && Math.abs(s.head - AT) <= 0.1, JSON.stringify(s));
    });

    await check("#140 áp op: không có thẻ loading của player, khung mới mờ chéo vào trên khung cũ, tua giữ ±0,1 s, vệt sáng mép khung lúc nạp", async () => {
      await ev(`window.PostTimeline.seek(${AT})`);
      await waitFor(`${P}.ready && Math.abs(${P}.currentTime-${AT})<=0.1`);
      await sleep(300);
      const swaps = await ev(`${P}.dataset.mark='old'; return ${TL}.swaps||0`);
      await ev(`window.__pv={s:[]}; const loop=()=>{ const ps=[...document.querySelectorAll('#paPlayerCard hyperframes-player')];
        window.__pv.s.push({card:ps.some(p=>Boolean(p.shadowRoot&&p.shadowRoot.querySelector('.hfp-visible'))),
          streak:document.querySelector('#paPlayerCard .vframe').classList.contains('is-loading'),
          ps:ps.map(p=>({id:p.id, old:p.dataset.mark==='old', op:+getComputedStyle(p).opacity}))});
        if(!window.__pv.stop) requestAnimationFrame(loop); }; requestAnimationFrame(loop);`);
      const t = Date.now();
      await api("POST", `/flowfit/api/post/edits/${id}/ops`, { ops: [{ op: "text.update", index: 0, text: "Chuyển mượt không chớp" }], by: "agent" });
      await waitFor(`${TL}.swaps>${swaps} && ${inner("#txt-0-in")}?.textContent==='Chuyển mượt không chớp'`, 8000);
      const ms = Date.now() - t;
      await sleep(400);
      const r = await ev(`window.__pv.stop=true; const s=window.__pv.s;
        return {n:s.length, card:s.filter(x=>x.card).length, streak:s.filter(x=>x.streak).length,
          mid:s.filter(x=>x.ps.some(p=>!p.old&&p.id==='paLive'&&p.op>0.05&&p.op<0.95) && x.ps.some(p=>p.old&&p.op>0.99)).length,
          bare:s.filter(x=>!x.ps.some(p=>p.op>0.99)).length, end:s.at(-1).ps, t:${P}.currentTime, head:${TL}.t, swapMs:${TL}.swapMs, reload:${TL}.reloadMs}`);
      notes.push(`#140 text.update → khung mới sau ${ms} ms (ready ${r.reload} ms, mờ chéo bắt đầu ${r.swapMs} ms), ${r.n} khung rAF: thẻ loading ${r.card}, vệt sáng ${r.streak}, đang mờ chéo ${r.mid}, không khung nào đặc ${r.bare}, tua ${r.t.toFixed(3)} s`);
      assert.strictEqual(r.card, 0, "thẻ loading của player hiện ra");
      assert.ok(r.streak >= 1, "không thấy vệt sáng lúc nạp");
      assert.ok(r.mid >= 2, `không thấy mờ chéo: ${JSON.stringify(r)}`);
      assert.strictEqual(r.bare, 0, "có khung lộ nền (không player nào đặc)");
      assert.deepStrictEqual(r.end.map((p) => [p.id, p.old, p.op]).sort(), [["paLive", false, 1], ["paLiveNext", true, 0]]);
      assert.ok(Math.abs(r.t - AT) <= 0.1 && Math.abs(r.head - AT) <= 0.1, JSON.stringify(r));
    });

    await check("#118 tiếng xem trước = bản trộn của bản xuất: clip câm, một <audio> bản trộn chạy theo đầu phát (lệch ≤ 0,15 s khi tua)", async () => {
      const song = (await api("GET", "/flowfit/api/post/options")).music[0].id;
      const t = Date.now();
      const edit = await api("POST", `/flowfit/api/post/edits/${id}/ops`, { ops: [{ op: "audio.set", music: song, duck: false }], by: "agent" });
      const key = (await fetch(`${base}/flowfit/api/post/edits/${id}/preview/audio.m4a`)).headers.get("x-mix-key"); // chờ trộn xong
      notes.push(`audio.set → trộn xong sau ${Date.now() - t} ms`);
      await waitFor(`${TL}.rev===${edit.rev} && ${TL}.mix===${JSON.stringify(key)} && ${P}.ready && ${inner(`audio#mix[src="audio/${key}.m4a"]`)}`, 20000);
      notes.push(`audio.set → bản trộn mới ${key} vào player sau ${Date.now() - t} ms`);
      const media = `const p=${P}, d=p.iframeElement.contentDocument;
        const media=[...(p.shadowRoot?.querySelectorAll('video,audio')||[]), ...document.querySelectorAll('body > audio, body > video'), ...d.querySelectorAll('video,audio')];`;
      const state = (extra = "") => ev(`${media} return {paused:p.paused, t:p.currentTime, head:${TL}.t, ${extra}
          media:media.map(m=>({tag:m.tagName, id:m.id, src:(m.currentSrc||'').split('/').pop(), muted:m.muted, vol:m.volume, paused:m.paused, t:+m.currentTime.toFixed(3)}))}`);
      await ev(`window.PostTimeline.seek(0.2); document.querySelector('#btnLivePlay').click()`);
      await sleep(1200);
      const s = await state();
      notes.push(`âm thanh: ${JSON.stringify(s)}`);
      assert.ok(!s.paused && s.t > 0.8, JSON.stringify(s));
      assert.ok(Math.abs(s.head - s.t) < 0.2, "đầu phát timeline theo currentTime");
      const back = await ev(`const p=document.querySelector('#paLiveNext'), d=p.iframeElement?.contentDocument;
        return [...(p.shadowRoot?.querySelectorAll('video,audio')||[]), ...(d?d.querySelectorAll('video,audio'):[])].filter(m=>!m.paused).length`);
      assert.strictEqual(back, 0, "#140: player bộ đệm (bản cũ) đã dừng, không phát tiếng chồng");
      const vids = s.media.filter((m) => m.tag === "VIDEO" && /^\d-/.test(m.src));
      assert.ok(vids.length >= 2 && vids.every((m) => m.muted || m.vol === 0), "clip <video> câm");
      const mix = s.media.filter((m) => m.tag === "AUDIO" && /^[0-9a-f]{12}\.m4a$/.test(m.src) && !m.paused && !m.muted && m.vol > 0);
      assert.ok(mix.length >= 1, "<audio> bản trộn đang phát có tiếng");
      assert.ok(!s.media.some((m) => m.tag === "AUDIO" && m.src === song), "không còn <audio> nhạc riêng");
      const drift = [];
      for (const to of [3.1, 0.6, 2.2]) {
        await ev(`window.PostTimeline.seek(${to})`);
        await sleep(500);
        const r = await state();
        const a = r.media.find((m) => m.tag === "AUDIO" && /^[0-9a-f]{12}\.m4a$/.test(m.src) && !m.paused);
        assert.ok(a, `sau khi tua ${to}: ${JSON.stringify(r)}`);
        drift.push(+Math.abs(a.t - r.t).toFixed(3));
      }
      await ev(`document.querySelector('#btnLivePlay').click()`);
      const dir = path.join(dataDir, "flowfit", "post", id, "preview-audio");
      const files = fs.readdirSync(dir).filter((f) => f.endsWith(".m4a"));
      const playing = s.media.find((m) => m.tag === "AUDIO" && /\.m4a$/.test(m.src)).src;
      const loud = (f) => {
        const err = spawnSync("ffmpeg", ["-nostats", "-i", path.join(dir, f), "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" }).stderr;
        return Number((/I:\s+(-?[\d.]+) LUFS/.exec(err.slice(err.lastIndexOf("Summary:"))) || [])[1]);
      };
      const lufs = loud(playing);
      notes.push(`bản trộn đang phát ${playing}: ${lufs} LUFS · các bản giữ lại ${JSON.stringify(files.map((f) => [f, loud(f)]))} · edit ${JSON.stringify((await api("GET", `/flowfit/api/post/edits/${id}`)).audio)}`);
      assert.ok(Math.abs(lufs + 14) <= 1, `bản trộn ${lufs} LUFS, không câm`);
      notes.push(`lệch <audio> bản trộn so với player sau khi tua: ${JSON.stringify(drift)} s · bản trộn giữ lại ${files.length}`);
      assert.ok(drift.every((x) => x <= 0.15), `lệch ${JSON.stringify(drift)}`);
      assert.ok(files.length <= 2, `giữ ${files.length} bản trộn`);
    });

    await check("#143 xem trước phát ra tiếng thật ở loa (WebAudio analyser): có nhạc thì dải 1–5 kHz to hơn hẳn khi bỏ nhạc", async () => {
      const listen = async () => {
        await ev(`window.PostTimeline.seek(0.4); document.querySelector('#paLive').iframeElement.contentWindow.__tap.length || 0`);
        await ev(`document.querySelector('#btnLivePlay').click()`);
        await sleep(700);
        const got = [];
        for (let i = 0; i < 8; i++) {
          got.push(await ev(`const w=document.querySelector('#paLive').iframeElement.contentWindow; return w.__tapLevel ? w.__tapLevel() : null`));
          await sleep(120);
        }
        await ev(`document.querySelector('#btnLivePlay').click()`);
        const ok = got.filter(Boolean);
        return { rms: Math.max(...ok.map((g) => g.rms)), band: Math.max(...ok.map((g) => g.band)), ctx: ok[0] && ok[0].ctx };
      };
      const music = await listen();
      const edit = await api("POST", `/flowfit/api/post/edits/${id}/ops`, { ops: [{ op: "audio.set", music: "" }], by: "agent" });
      const key = (await fetch(`${base}/flowfit/api/post/edits/${id}/preview/audio.m4a`)).headers.get("x-mix-key");
      await waitFor(`${TL}.rev===${edit.rev} && ${TL}.mix===${JSON.stringify(key)} && ${P}.ready && ${inner(`audio#mix[src="audio/${key}.m4a"]`)}`, 20000);
      await sleep(300);
      const dry = await listen();
      notes.push(`#143 loa: có nhạc ${JSON.stringify(music)} · bỏ nhạc ${JSON.stringify(dry)}`);
      assert.ok(music.ctx && music.ctx.every((c) => c === "running"), `AudioContext của player: ${JSON.stringify(music)}`);
      assert.ok(music.rms > -45, `xem trước câm ở loa: ${music.rms} dBFS`);
      assert.ok(music.band - dry.band >= 10, `nhạc không nghe thấy ở loa: dải 1–5 kHz ${music.band} vs ${dry.band} dB`);
    });

    await check("Xuất MP4 như cũ: POST /render bản cuối (không body), toast Đang xuất MP4…", async () => {
      await ev(`document.querySelector('#btnPaExport').click()`);
      await waitFor(`[...document.querySelectorAll('#toastContainer .toast')].some(t=>/Đang xuất MP4/.test(t.textContent))`, 5000);
      assert.deepStrictEqual(exports, [{ url: `${base}/flowfit/api/post/edits/${id}/render`, method: "POST", postData: "" }]);
      assert.strictEqual(await ev(`return window.PostAgent.state.exportJob`), "xuat000001");
    });

    await check("#120 kiểu nối iris: xem trước chạy tween trên clip sau (clip-path mở dần), không cần shader", async () => {
      await api("POST", `/flowfit/api/post/edits/${id}/ops`, { ops: [{ op: "join.set", index: 0, type: "iris" }], by: "agent" });
      await waitFor(`${P}.ready && ${inner("#clip-1")}?.style && ${TL}.edit?.joins?.[0]?.type==='iris'`, 8000);
      const mid = 2.5 - 0.5 + 0.25; // clip 2 vào ở 2,0 s, iris 0,5 s
      await ev(`window.PostTimeline.seek(${mid})`);
      await waitFor(`Math.abs(${P}.currentTime-${mid})<=1/24`);
      await sleep(600);
      const s = await ev(`const d=${P}.iframeElement.contentDocument, v=d.querySelector('#clip-1');
        return {clip:getComputedStyle(v).clipPath, shader:${P}.getAttribute('shader-loading'), dur:${P}.duration}`);
      notes.push(`iris giữa chỗ nối: ${JSON.stringify(s)}`);
      const r = parseFloat((/circle\(([\d.]+)%/.exec(s.clip) || [])[1]);
      assert.ok(r > 10 && r < 65, `bán kính iris ${s.clip}`);
      assert.ok(Math.abs(s.dur - (5 - 0.5)) < 0.05, `độ dài ${s.dur}`);
      if (OUT) {
        const { data } = await send("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(path.join(OUT, "120-xem-truoc-iris.png"), Buffer.from(data, "base64"));
      }
    });

    if (OUT) {
      await ev(`window.PostTimeline.seek(${AT})`);
      await sleep(800);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, "107-hau-ky-xem-truoc.png"), Buffer.from(data, "base64"));
      // #108: cùng màn với FlowFit thật (thư viện từ library.json thật), theme tối như mockup 09
      await ev(`document.documentElement.dataset.theme='dark'; document.querySelector('[data-lib-tab="chu"]').click()`);
      await sleep(800);
      const dark = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, "108-flowfit-that.png"), Buffer.from(dark.data, "base64"));
    }
    if (errors.length) console.log(`  lỗi JS trang: ${errors.join(" | ")}`);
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
