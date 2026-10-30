// e2e #108: Hậu kỳ kiểu CapCut — thư viện kéo thả, nút "+", phụ đề tự động, gợi ý chat không gọi AI, bánh răng con trỏ,
// bảng Xuất MP4. App thật (server + Chrome headless, CDP) với FlowFit giả: đọc library.json thật, áp ops tối giản rồi phát
// sự kiện op như post_edit; không Whisper, không render, không agent.
// Chạy: node test/e2e/post-library-ui.e2e.js [thư-mục-ảnh]   (có thư mục: chụp 108-*.png tối + một ảnh sáng)
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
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
const EDIT = "e1a2b3c4d5";
const FRAME = 1 / 24;
const FLOWFIT = path.join(ROOT, "flowfit");
const PY = path.join(FLOWFIT, ".venv/bin/python"); // npm run check:py tạo venv; chỉ dùng để dựng HTML xem trước
const LIBRARY = JSON.parse(fs.readFileSync(path.join(ROOT, "flowfit/skills/post/library.json"), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (o) => JSON.parse(JSON.stringify(o));

function makeClip(file, seconds, c0, c1) {
  execFileSync("ffmpeg", [
    "-y", "-v", "error", "-f", "lavfi", "-i", `gradients=s=360x640:c0=${c0}:c1=${c1}:x0=0:y0=0:x1=360:y1=640:d=${seconds}:r=24`,
    "-f", "lavfi", "-i", `sine=frequency=220:sample_rate=48000:duration=${seconds}`,
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file,
  ]);
}

// FlowFit giả theo hợp đồng post_edit: /library, /edits, /ops (áp tối giản + phát op), /analysis 404 → /analyze → done.
function fakeFlowfit(mediaDir, finalFile) {
  const calls = [];
  const events = [];
  const streams = new Set();
  const state = { rev: 0, edit: null, analyzed: false };
  const frame = (ev) => `id: ${ev.id}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`;
  const push = (event, data) => {
    const ev = { id: events.length + 1, event, data };
    events.push(ev);
    for (const s of streams) s.write(frame(ev));
  };
  const CAPS = [
    { t0: 0.1, t1: 1.4, text: "Ai dáng nhỏ", words: [] },
    { t0: 1.6, t1: 2.9, text: "coi nè mọi người", words: [] },
    { t0: 3.2, t1: 4.6, text: "váy lụa xanh", words: [] },
    { t0: 4.8, t1: 5.9, text: "vải rủ mát lắm", words: [] },
    { t0: 6.1, t1: 7.4, text: "bấm giỏ hàng", words: [] },
    { t0: 7.5, t1: 8.8, text: "chọn size nha", words: [] },
  ];
  // #143: thao tác track / mục tiếng / lớp chồng áp bằng post_edit.apply thật (Python của FlowFit, không đo file)
  const REAL = /^(track\.|audio\.(add|update|remove)|overlay\.|sfx\.)/;
  function applyReal(e, o) {
    const code = "import sys, json, post_edit as P; d=json.load(sys.stdin); e=P.apply(P.Edit.model_validate(d['e']), P.OP.validate_python(d['o'])); print(json.dumps(P.dump(e), ensure_ascii=False))";
    try {
      return JSON.parse(execFileSync(PY, ["-c", code], { cwd: FLOWFIT, input: JSON.stringify({ e, o }), encoding: "utf8" }));
    } catch (err) {
      throw new Error(String(err.stderr || err.message).trim().split("\n").pop());
    }
  }
  function apply(e, o) {
    if (REAL.test(o.op || "")) return applyReal(e, o);
    if (o.op === "text.add") e.texts.push({ t0: o.t0, t1: o.t1, text: o.text, style: o.style || {}, pos: o.pos || "" });
    else if (o.op === "caption.from_words") {
      if (!state.analyzed) throw new Error("caption.from_words: chưa phân tích bản dựng, gọi POST /analyze trước");
      e.captions = clone(CAPS);
    } else if (o.op === "caption.style") e.caption_style = clone(o.style);
    else if (o.op === "audio.set") Object.assign(e.audio, Object.fromEntries(Object.entries(o).filter(([k]) => k !== "op")));
    else if (o.op === "join.set") e.joins[o.index].type = o.type;
    else if (o.op === "fx.add") e.fx.push({ t0: o.t0, t1: o.t1, block: o.block, params: {} });
    else if (o.op === "clip.add") {
      const at = o.at ?? e.clips.length;
      if (e.clips.length) e.joins.splice(Math.min(at, e.joins.length), 0, { type: "cut" });
      e.clips.splice(at, 0, { src: o.src, in: 0, out: 3, dur: 3 });
    }
    return e;
  }
  const srv = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = req.url.split("?")[0];
      const body = raw ? JSON.parse(raw) : null;
      if (url === "/api/post/library") return send(200, LIBRARY);
      if (url === "/api/post/jobs") return send(200, { jobs: [] });
      if (url === "/api/post/peaks") return send(200, { dur: 1, peaks: Array.from({ length: 200 }, (_, i) => Math.abs(Math.sin(i / 7)) * (1 - i / 220)) });
      if (url.startsWith("/api/post/music/")) {
        res.writeHead(200, { "Content-Type": "audio/wav" });
        return fs.createReadStream(path.join(mediaDir, "..", "nghe-thu.wav")).pipe(res);
      }
      if (url === "/api/post/edits" && req.method === "POST") {
        calls.push({ kind: "edits", body });
        state.edit = {
          id: EDIT, rev: 0, clips: body.clips.map((c) => ({ src: c.src, in: 0, out: 3, dur: 3 })),
          joins: body.clips.slice(1).map(() => ({ type: "cut" })), captions: [], caption_style: {}, texts: [], fx: [],
          audio: { music: "", volume_db: 0, duck: true, whoosh: false, chime: false, voice_lock: false, voice: "" }, meta: body.meta,
        };
        return send(200, state.edit);
      }
      const pv = url.match(/^\/api\/post\/edits\/(\w+)\/preview\/(.*)$/);
      if (pv && state.edit) {
        // xem trước: composition thật của post_hf.preview_html (Python của FlowFit, không render) cho bản dựng giả
        const name = decodeURIComponent(pv[2]);
        const file = (f, type) => (res.writeHead(200, { "Content-Type": type }), fs.createReadStream(f).pipe(res));
        if (name === "" || name === "index.html") {
          try {
            const html = execFileSync(PY, ["-c", "import sys, post_edit, post_hf; print(post_hf.preview_html(post_edit.Edit.model_validate_json(sys.stdin.read())))"],
              { cwd: FLOWFIT, input: JSON.stringify(state.edit), encoding: "utf8" });
            res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" });
            return res.end(html);
          } catch (err) {
            return send(500, { detail: String(err.message).slice(-300) });
          }
        }
        const clip = name.match(/^clips\/(\d+)-/);
        if (clip && state.edit.clips[Number(clip[1])]) return file(state.edit.clips[Number(clip[1])].src, "video/mp4");
        if (name === "assets/gsap.min.js") return file(path.join(FLOWFIT, "hf/node_modules/hyperframes/dist/vendor/npm/gsap@3.15.0/dist/gsap.min.js"), "text/javascript");
        if (name === "assets/hyperframe.runtime.js") return file(path.join(FLOWFIT, "vendor/hyperframes/hyperframe.runtime.min.js"), "text/javascript");
        const font = name.match(/^assets\/fonts\/(BeVietnamPro-[A-Za-z]+\.ttf)$/);
        if (font) return file(path.join(FLOWFIT, "assets/fonts", font[1]), "font/ttf");
        if (name.startsWith("music/")) return file(path.join(mediaDir, "..", "nghe-thu.wav"), "audio/wav");
        const block = name.match(/^compositions\/([\w-]+\.html)$/);
        if (block) {
          const html = fs.readFileSync(path.join(FLOWFIT, "hf/compositions", block[1]), "utf8").replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/gsap@[^"]*\/gsap\.min\.js"><\/script>/, '<script src="assets/gsap.min.js"></script>');
          res.writeHead(200, { "Content-Type": "text/html" });
          return res.end(html);
        }
        return send(404, { detail: "Không có tài nguyên này" });
      }
      const m = url.match(/^\/api\/post\/edits\/(\w+)\/(chat|ops|cancel|render|stream|analysis|analyze)$/);
      if (m && m[1] === EDIT) {
        const kind = m[2];
        if (kind === "stream") {
          const last = Number(req.headers["last-event-id"] || 0);
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
          for (const ev of events.filter((e) => e.id > last)) res.write(frame(ev));
          streams.add(res);
          res.on("close", () => streams.delete(res));
          return;
        }
        calls.push({ kind, body });
        if (kind === "analysis") return state.analyzed ? send(200, { clips: [] }) : send(404, { detail: "Bản dựng chưa phân tích" });
        if (kind === "analyze") {
          setTimeout(() => push("step", { text: `Đang chép lời ${state.edit.clips.length} clip…` }), 100);
          setTimeout(() => ((state.analyzed = true), push("done", { analysis: true, clips: state.edit.clips.length })), 400);
          return send(200, { status: "queued", clips: state.edit.clips.length });
        }
        if (kind === "ops") {
          try {
            let e = clone(state.edit);
            const out = [];
            for (const o of body.ops) out.push([o, clone((e = apply(e, o)))]);
            for (const [o, st] of out) {
              state.rev += 1;
              state.edit = { ...st, rev: state.rev };
              push("op", { rev: state.rev, op: o, edit: clone(state.edit), by: body.by || "agent" });
            }
            return send(200, clone(state.edit));
          } catch (err) {
            return send(422, { detail: err.message });
          }
        }
        if (kind === "render") return send(200, { id: "xuat01", status: "queued" });
        return send(200, { queued: true });
      }
      if (url.startsWith("/files/")) {
        res.writeHead(200, { "Content-Type": "video/mp4" });
        return fs.createReadStream(finalFile).pipe(res);
      }
      send(404, { detail: "Not Found" });
    });
  });
  // agent giả (#109): áp op lên bản server rồi phát sự kiện op như post_agent (by agent, kèm item / use của mục thư viện)
  const agent = (o, item, use) => {
    state.rev += 1;
    state.edit = { ...apply(clone(state.edit), o), rev: state.rev };
    push("op", { rev: state.rev, op: o, edit: clone(state.edit), by: "agent", ...(item ? { item, use } : {}) });
  };
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, calls, push, agent, state, streams, port: srv.address().port })));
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

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e108-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e108-chrome-"));
  const store = new Store(dataDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  const names = ["Clip 1.mp4", "Clip 2.mp4", "Clip 3.mp4"];
  const colors = [["0xe3dccf", "0xb9ad99"], ["0xd8dde0", "0x9fa8ad"], ["0xe6d6d3", "0xb3928c"]];
  names.forEach((n, i) => makeClip(path.join(store.mediaDir, n), 3, ...colors[i]));
  makeClip(path.join(store.mediaDir, "B-roll vải.mp4"), 3, "0xe8e2d4", "0xa99c86");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2", path.join(dataDir, "nghe-thu.wav")]);
  const clipUrl = (n) => `/v1/media/${encodeURIComponent(n)}`;
  store.saveBatchRows([
    { id: "r1", prompt: "Đạo diễn AI · Thử đồ · Váy lụa xanh", productTitle: "Váy lụa xanh", status: "done", clips: names.map((n) => ({ url: clipUrl(n), filename: n })) },
  ]);
  store.saveSettings({ aiModel: "claude-sonnet-4-6-thinking" });
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  const fake = await fakeFlowfit(store.mediaDir, path.join(store.mediaDir, names[0]));
  server.flowfit = { status: () => ({ running: true, port: fake.port }), start: async () => true, stop: async () => {} };
  const base = await server.start();

  const cdpPort = await freePort();
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required",
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
  const { ws, send, on } = await cdpConnect(cdpPort);
  const errors = [];
  const results = [];
  const failed = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push(name);
      console.log(`ok - ${name}`);
    } catch (err) {
      failed.push(name);
      console.log(`not ok - ${name}\n  ${String(err.message).split("\n").join("\n  ")}`);
    }
  };
  try {
    await send("Runtime.enable");
    on((m) => m.method === "Runtime.exceptionThrown" && errors.push(m.params.exceptionDetails.exception?.description || "exception"));
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.navigate", { url: `${base}/` });
    const ev = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const waitFor = async (expr, ms = 10000) => {
      const t = Date.now();
      while (Date.now() - t < ms) {
        if (await ev(`return Boolean(${expr})`).catch(() => false)) return;
        await sleep(50);
      }
      throw new Error(`hết giờ chờ: ${expr}`);
    };
    const shot = async (name) => {
      if (!OUT) return;
      await sleep(400);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    const rect = (sel) => ev(`const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height,x:r.left+r.width/2,y:r.top+r.height/2}`);
    const opsCalls = () => fake.calls.filter((c) => c.kind === "ops").map((c) => c.body);
    const chatCalls = () => fake.calls.filter((c) => c.kind === "chat").length;
    const tab = (k) => ev(`document.querySelector('[data-lib-tab="${k}"]').click()`);
    // #141: bấm một gợi ý theo nhãn; không có trên thanh (menu đóng) thì mở menu Gợi ý trước
    const sug = (label) =>
      ev(`const f=()=>[...document.querySelectorAll('#paQuickHien [data-sug]')].find(c=>c.textContent.trim()===${JSON.stringify(label)}); if(!f()) document.querySelector('#paSugBtn').click(); f().click();`);
    // kéo bằng chuột thật (CDP): nhấn ở ô, đi từng bước tới đích; mid() chạy khi đang giữ chuột ở đích
    const dragTo = async (from, to, mid) => {
      await mouse("mouseMoved", from.x, from.y);
      await mouse("mousePressed", from.x, from.y);
      for (let i = 1; i <= 12; i++) await mouse("mouseMoved", from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
      await sleep(60);
      if (mid) await mid();
      await mouse("mouseReleased", to.x, to.y);
    };
    const TL = "window.PostTimeline.state";

    await waitFor(`document.readyState==='complete' && window.PostAgent && window.PostTimeline && window.PostLibrary`);
    await ev(`document.documentElement.dataset.theme='dark'; localStorage.removeItem('pa.cursorSpeed'); window.PostAgent.state.retryMs=150; window.PostAgent.state.revealMs=5`);
    await sleep(400);

    await check("mở Hậu kỳ: vào thẳng chế độ Hiện, không màn chọn mẫu / phụ đề; thanh trên chỉ Hiện/Nền, tên clip, Xuất MP4", async () => {
      await ev(`document.querySelector('.nav-item[data-view="post"]').click()`);
      await waitFor(`document.querySelectorAll('#paLibBody .ctile').length===3 && document.querySelectorAll('#paRail [data-lib-tab]').length===8`);
      const s = await ev(`const top=document.querySelector('#postAgent .hk-top');
        return {mode:document.querySelector('#postAgent').dataset.mode, start:Boolean(document.querySelector('#paStart, #paTplGrid, #paCapGrid, #paTplLabel, #paCapLabel')),
          rail:[...document.querySelectorAll('#paRail [data-lib-tab]')].map(b=>b.textContent.trim()),
          buttons:[...top.querySelectorAll('button')].filter(b=>b.offsetParent).map(b=>b.textContent.trim()),
          group:document.querySelector('#paLibBody .src-grp .hd').textContent.trim()}`);
      assert.strictEqual(s.mode, "hien");
      assert.strictEqual(s.start, false);
      assert.deepStrictEqual(s.rail, ["Nguồn", "Chữ", "Phụ đề", "Hiệu ứng", "Chuyển cảnh", "Âm thanh", "Mẫu", "Phong cách"]);
      assert.deepStrictEqual(s.buttons, ["Hiện", "Nền", "Xuất MP4"]);
      assert.match(s.group, /^Luồng 1 · Váy lụa xanh/);
    });

    await check("Mở cả luồng: POST /edits không có mẫu / kiểu phụ đề, không gọi chat; timeline 3 clip, track trống có gợi ý kéo thả", async () => {
      await ev(`document.querySelector('[data-open-row="r1"]').click()`);
      await waitFor(`document.querySelectorAll('#paTlTracks .tc.v').length===3`);
      const dir = server.store.mediaDir;
      assert.deepStrictEqual(fake.calls[0], { kind: "edits", body: { clips: names.map((n) => ({ src: `${dir}/${n}` })), meta: { title: "Váy lụa xanh", source: "row:r1" } } });
      assert.strictEqual(chatCalls(), 0);
      const s = await ev(`return {hints:[...document.querySelectorAll('#paTlTracks .track')].map(t=>t.querySelector('.tr-empty')?.textContent.trim()||''),
        name:document.querySelector('#paClipName').textContent.trim(), stop:document.querySelector('#btnPaCancel').offsetParent!==null,
        used:document.querySelectorAll('#paLibBody .ctile.used').length}`);
      assert.deepStrictEqual(s.hints, ["Kéo chữ từ thư viện vào đây", "Kéo kiểu phụ đề vào đây, hoặc bấm Tạo phụ đề tự động", "", "Kéo hiệu ứng vào đây", "Kéo nhạc hoặc hiệu ứng âm thanh vào đây", "Kéo nhạc hoặc hiệu ứng âm thanh vào đây"]); // #143: thoại gốc vẽ trong khối video, track Âm thanh trống có gợi ý
      assert.match(s.name, /Váy lụa xanh.*Luồng 1 · 3 clip/);
      assert.strictEqual(s.stop, false, "Dừng agent chỉ hiện khi agent chạy");
      await waitFor(`document.querySelectorAll('#paLibBody .ctile.used').length===3`);
      await shot("108-09-mac-dinh.png");
    });

    await check("con trỏ agent ẩn khi không có thao tác agent; bánh răng mở bảng 1× / 2× / Bỏ qua (mặc định ẩn)", async () => {
      const s = await ev(`const c=document.querySelector('#paCur'); return {cur:!c || c.classList.contains('hidden'), pop:document.querySelector('#paCurPop').classList.contains('hidden'),
        inBar:Boolean(document.querySelector('.tl-bar #paTlSpeed'))}`);
      assert.deepStrictEqual(s, { cur: true, pop: true, inBar: false });
      await ev(`document.querySelector('#btnTlGear').click()`);
      const p = await ev(`const p=document.querySelector('#paCurPop'); return {open:!p.classList.contains('hidden') && p.offsetParent!==null,
        btns:[...p.querySelectorAll('#paTlSpeed [data-speed]')].map(b=>b.textContent.trim()), trail:p.querySelector('#paCurTrailOn').checked, txt:p.textContent}`);
      assert.ok(p.open);
      assert.deepStrictEqual(p.btns, ["1×", "2×", "Bỏ qua"]);
      assert.ok(p.trail && /Hiện vệt đường đi/.test(p.txt));
      await ev(`document.querySelector('#paTlSpeed [data-speed="2"]').click()`);
      assert.strictEqual(await ev(`return localStorage.getItem('pa.cursorSpeed')`), "2");
      await mouse("mousePressed", 900, 300);
      await mouse("mouseReleased", 900, 300);
      await waitFor(`document.querySelector('#paCurPop').classList.contains('hidden')`);
      await ev(`document.querySelector('#paTlSpeed [data-speed="1"]').click()`);
    });

    await check("kéo ô Hook (tab Chữ) thả vào track Chữ ở 0:00: khung nét đứt + nhãn giờ, gửi text.add đúng t0 (±1 khung), khối hiện trên timeline", async () => {
      await tab("chu");
      await waitFor(`document.querySelector('#paLibBody [data-item="chu-hook"]')`);
      const from = await rect('#paLibBody [data-item="chu-hook"] .face');
      const track = await rect('#paTlTracks .track[data-track="txt"]');
      const n = opsCalls().length;
      await dragTo(from, { x: track.l + 2, y: track.y }, async () => {
        const d = await ev(`return {drop:document.querySelector('#paTlTracks .track[data-track="txt"] .tc.drop.lib')?.textContent, tip:document.querySelector('#paTlTracks .drop-tip')?.textContent,
          ghost:Boolean(document.querySelector('.lib-ghost')), dashed:getComputedStyle(document.querySelector('#paTlTracks .tc.drop.lib')).borderTopStyle}`);
        assert.deepStrictEqual(d, { drop: "Hook", tip: "0:00,0 – 0:02,1", ghost: true, dashed: "dashed" });
        await shot("108-09b-keo-tha.png");
      });
      await waitFor(`document.querySelectorAll('#paTlTracks .tc.txt').length===1`);
      const sent = opsCalls().slice(n);
      assert.strictEqual(sent.length, 1);
      assert.strictEqual(sent[0].by, "user");
      const op = sent[0].ops[0];
      assert.deepStrictEqual({ ...op, t0: undefined }, { op: "text.add", t0: undefined, t1: 2.1, text: "Ai dáng nhỏ coi nè", pos: "top", style: { role: "hook", preset: "H02", emph: "dáng nhỏ" } });
      assert.ok(Math.abs(op.t0 - 0) <= FRAME + 1e-6, `t0 ${op.t0}`);
      assert.strictEqual(await ev(`return document.querySelector('#paTlTracks .tc.txt').textContent.trim()`), "Ai dáng nhỏ coi nè");
      assert.strictEqual(await ev(`return Boolean(document.querySelector('.lib-ghost, #paTlTracks .tc.drop.lib'))`), false);
    });

    await check("Tạo phụ đề tự động: chưa có lời chép → /analyze rồi caption.from_words K01 + caption.style; khối phụ đề hiện", async () => {
      await tab("phu-de");
      await waitFor(`document.querySelector('#paLibBody .auto-cap [data-run]')`);
      assert.strictEqual(await ev(`return document.querySelectorAll('#paLibBody .lt[data-item^="phu-de-k"]').length`), 16);
      const n = opsCalls().length;
      await ev(`document.querySelector('#paLibBody .auto-cap [data-run]').click()`);
      await waitFor(`document.querySelectorAll('#paTlTracks .tc.cap').length===6`, 8000);
      assert.ok(fake.calls.some((c) => c.kind === "analyze"), "chưa gọi /analyze");
      const sent = opsCalls().slice(n);
      assert.ok(sent.length === 1 && /^u/.test(sent[0].group || ""), "#175: lô nhiều thao tác tay mang group (hoàn tác 1 lần)");
      assert.deepStrictEqual(sent.map(({ group, ...c }) => c), [{ ops: [{ op: "caption.from_words", style: "K01" }, { op: "caption.style", style: { style: "K01" } }], by: "user" }]);
      assert.strictEqual(await ev(`return window.PostAgent.state.job.status`), "idle", "chép lời không làm agent chạy");
    });

    await check(`nút "+" ở ô K02 khi đã có phụ đề → caption.style K02 (giữ trường cũ), ô K02 đánh dấu trên timeline`, async () => {
      const n = opsCalls().length;
      await ev(`document.querySelector('#paLibBody [data-item="phu-de-k02"] [data-add]').click()`);
      await waitFor(`${TL}.edit.caption_style.style==='K02'`);
      assert.deepStrictEqual(opsCalls().slice(n), [{ ops: [{ op: "caption.style", style: { style: "K02" } }], by: "user" }]);
      await waitFor(`document.querySelector('#paLibBody [data-item="phu-de-k02"]').classList.contains('used')`);
      assert.strictEqual(await ev(`return document.querySelectorAll('#paTlTracks .tc.cap').length`), 6, "đổi kiểu giữ nguyên các câu");
    });

    await check("Âm thanh: nghe thử + thêm nhạc; gợi ý chat Bỏ nhạc → audio.set music rỗng, không gọi API chat", async () => {
      await tab("am-thanh");
      await waitFor(`document.querySelector('#paLibBody [data-item="nhac-cozy-acoustic"]')`);
      await ev(`document.querySelector('#paLibBody [data-item="nhac-cozy-acoustic"] [data-play]').click()`);
      await waitFor(`document.querySelector('#paLibBody [data-item="nhac-cozy-acoustic"]').classList.contains('playing')`);
      await ev(`document.querySelector('#paLibBody [data-item="nhac-cozy-acoustic"] [data-play]').click()`);
      await ev(`document.querySelector('#paLibBody [data-item="nhac-cozy-acoustic"] [data-add]').click()`);
      await waitFor(`${TL}.edit.audio.music==='music-cozy-acoustic'`);
      // #141: menu Gợi ý mặc định đóng, chỉ hiện 2–3 gợi ý hay dùng; mở ra thì đủ 8 nhóm, nhớ trạng thái
      const chips = await ev(`return [...document.querySelectorAll('#paQuickHien [data-sug]')].map(c=>c.textContent.trim())`);
      assert.deepStrictEqual(chips, ["Dựng chuyên nghiệp", "Thêm hook", "Tạo phụ đề"]);
      assert.ok(await ev(`return !document.querySelector('#paSugPanel') && localStorage.getItem('pa.suggestOpen')!=='1'`));
      await ev(`document.querySelector('#paSugBtn').click()`);
      await waitFor(`document.querySelector('#paSugPanel')`);
      const groups = await ev(`return [...document.querySelectorAll('#paSugPanel .sug-hd')].map(h=>h.textContent.trim())`);
      assert.deepStrictEqual(groups, ["Chung", "Hook", "Phụ đề", "Chữ", "Chuyển cảnh", "Hiệu ứng", "Âm thanh", "Kiểu edit"]);
      assert.strictEqual(await ev(`return localStorage.getItem('pa.suggestOpen')`), "1");
      await shot("141-goi-y-mo.png");
      const n = opsCalls().length;
      await sug("Bỏ nhạc");
      await waitFor(`${TL}.edit.audio.music===''`);
      assert.deepStrictEqual(opsCalls().slice(n), [{ ops: [{ op: "audio.set", music: "" }], by: "user" }]);
      await sug("Chữ to hơn");
      await waitFor(`${TL}.edit.caption_style.scale===1.15`);
      assert.strictEqual(chatCalls(), 0, "gợi ý chạy thẳng ops, không gọi /chat");
      await ev(`document.querySelector('#paSugBtn').click()`);
      await waitFor(`!document.querySelector('#paSugPanel')`);
      assert.strictEqual(await ev(`return localStorage.getItem('pa.suggestOpen')`), "0");
      await ev(`document.querySelector('#paLibBody [data-item="nhac-cozy-acoustic"] [data-add]').click()`);
      await waitFor(`${TL}.edit.audio.music==='music-cozy-acoustic'`);
    });

    await check("kéo Hòa vào chỗ nối clip 1–2 → join.set index 0; kéo hiệu ứng vào track Hiệu ứng → fx.add khối đã cài", async () => {
      await tab("chuyen");
      await waitFor(`document.querySelector('#paLibBody [data-item="noi-fade"]')`);
      const j = await rect('#paTlTracks .joint-mk[data-i="0"]');
      await dragTo(await rect('#paLibBody [data-item="noi-fade"] .face'), { x: j.x + 3, y: j.y }, async () => {
        assert.ok(await ev(`return document.querySelector('#paTlTracks .joint-mk[data-i="0"]').classList.contains('hot')`));
      });
      await waitFor(`${TL}.edit.joins[0].type==='fade'`);
      assert.deepStrictEqual(opsCalls().at(-1).ops, [{ op: "join.set", index: 0, type: "fade" }]);
      await tab("hieu-ung");
      await waitFor(`document.querySelector('#paLibBody [data-item="fx-organic-light-leak-overlay"]')`);
      const fx = await rect('#paTlTracks .track[data-track="fx"]');
      const pps = await ev(`return ${TL}.pps`);
      await dragTo(await rect('#paLibBody [data-item="fx-organic-light-leak-overlay"] .face'), { x: fx.l + 5 * pps, y: fx.y });
      await waitFor(`document.querySelectorAll('#paTlTracks .tc.fx').length===1`);
      const op = opsCalls().at(-1).ops[0];
      assert.strictEqual(op.block, "organic-light-leak-overlay");
      assert.ok(Math.abs(op.t0 - 5) <= FRAME * 2 && Math.abs(op.t1 - op.t0 - 0.8) < 1e-6, JSON.stringify(op));
    });

    await check("Thêm hook (gợi ý chat) thêm chữ ở 0:00; mở bánh răng cạnh timeline đầy đủ (ảnh 09d)", async () => {
      await sug("Thêm hook");
      await waitFor(`${TL}.edit.texts.length===2`);
      assert.strictEqual(opsCalls().at(-1).ops[0].t0, 0);
      await ev(`window.PostTimeline.seek(4.1); document.querySelector('#btnTlGear').click()`);
      await waitFor(`!document.querySelector('#paCurPop').classList.contains('hidden')`);
      await tab("am-thanh");
      await shot("108-09d-con-tro.png");
      await ev(`document.querySelector('#btnTlGear').click()`);
    });

    await check("Mẫu: Áp mẫu Thử đồ gửi cả lô (phụ đề, hook, CTA 3 giây cuối, nhạc) một lần", async () => {
      await tab("mau");
      await waitFor(`document.querySelectorAll('#paLibBody .tpl-row').length===13`);
      const n = opsCalls().length;
      const total = await ev(`return Math.round(window.PostTimeline.total()*1000)/1000`); // 9 s trừ mối hòa 0,25 s vừa đặt
      await ev(`document.querySelector('#paLibBody [data-item="mau-thu-do"] [data-run]').click()`);
      await waitFor(`${TL}.edit.texts.length===4`);
      const sent = opsCalls().slice(n);
      assert.strictEqual(sent.length, 1);
      assert.deepStrictEqual(sent[0].ops.map((o) => o.op), ["caption.from_words", "caption.style", "text.add", "text.add", "audio.set"]);
      const cta = sent[0].ops[3];
      assert.deepStrictEqual([cta.t0, cta.t1, cta.text], [Math.round((total - 3) * 1000) / 1000, total, "Xem giỏ hàng nha"]);
      assert.strictEqual(fake.calls.filter((c) => c.kind === "analyze").length, 1, "đã có lời chép: không chép lại");
    });

    await check("ảnh mẫu thật (#134): thẻ Mẫu 9:16, ô Chuyển cảnh / Hiệu ứng / Hook có ảnh render, webp động chỉ khi rê chuột", async () => {
      // ảnh loading="lazy": chỉ ảnh trong khung nhìn tải ngay (#141: mỗi tab nhiều mục hơn, kiểm 6 ảnh đầu)
      const loaded = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].length && [...document.querySelectorAll(${JSON.stringify(sel)})].slice(0,6).every(i=>i.complete && i.naturalWidth>100)`;
      await tab("mau");
      await waitFor(loaded("#paLibBody .tpl-row .ph img"));
      const m = await ev(`return [...document.querySelectorAll('#paLibBody .tpl-row')].map(r=>r.querySelector('.ph img').getAttribute('src')===\`/assets/thumbs/\${r.dataset.item}.jpg\`)`);
      assert.deepStrictEqual(m, Array(13).fill(true));
      await shot("134-hau-ky-mau.png");
      await tab("chuyen");
      await waitFor(loaded("#paLibBody .lt .face.shot-face img.shot"));
      const j = await ev(`return {n:document.querySelectorAll('#paLibBody .lt .shot-face').length, anim:[...document.querySelectorAll('#paLibBody img.anim')].filter(i=>i.getAttribute('src')).length}`);
      assert.deepStrictEqual(j, { n: 17, anim: 0 }); // #141: 17 kiểu nối, mục nào cũng có ảnh mẫu
      const r = await rect('#paLibBody [data-item="noi-fade"] .face');
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: r.x, y: r.y });
      await waitFor(`document.querySelector('#paLibBody [data-item="noi-fade"] img.anim').complete && document.querySelector('#paLibBody [data-item="noi-fade"] img.anim').naturalWidth>100`);
      assert.strictEqual(await ev(`return getComputedStyle(document.querySelector('#paLibBody [data-item="noi-fade"] img.anim')).display`), "block");
      await shot("134-hau-ky-chuyen-canh.png");
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
      await tab("hieu-ung");
      await waitFor(loaded("#paLibBody .lt .face.shot-face img.shot"));
      await shot("134-hau-ky-hieu-ung.png");
      await tab("chu");
      await waitFor(loaded("#paLibBody .lt .face.shot-face img.shot"));
      assert.strictEqual(await ev(`return document.querySelectorAll('#paLibBody .lt .shot-face').length`), 25);
      await shot("134-hau-ky-hook.png");
      // #141: phụ đề, âm thanh (dạng sóng), phong cách cũng có ảnh mẫu tự dựng
      await tab("phu-de");
      await waitFor(`document.querySelectorAll('#paLibBody .lt .shot-face').length===15 && [...document.querySelectorAll('#paLibBody .lt img.shot')].slice(0,3).every(i=>i.complete && i.naturalWidth>100)`);
      await shot("141-phu-de.png");
      await tab("am-thanh");
      await waitFor(`document.querySelectorAll('#paLibBody .au-row').length===129 && document.querySelectorAll('#paLibBody .au-row img.au-th').length===129`);
      await shot("141-am-thanh.png");
      await tab("kieu");
      await waitFor(loaded("#paLibBody .tpl-row .ph img"));
      assert.strictEqual(await ev(`return document.querySelectorAll('#paLibBody .tpl-row').length`), 11);
      await shot("141-phong-cach.png");
    });

    await check("Xuất MP4: nút đổi thành Đang xuất x%, bảng tiến độ (khung, còn khoảng); xong lưu vào Thư viện", async () => {
      const all = Math.round((await ev(`return window.PostTimeline.total()`)) * 24);
      await ev(`document.querySelector('#btnPaExport').click()`);
      await waitFor(`!document.querySelector('#paExpPop').classList.contains('hidden')`);
      fake.push("render", { job: "xuat01", progress: 0.2, stage: "Render" });
      await sleep(300);
      fake.push("render", { job: "xuat01", progress: 0.46, stage: "Render" });
      await waitFor(`document.querySelector('#paExpPct').textContent==='46%'`);
      const s = await ev(`return {btn:document.querySelector('#btnPaExport').textContent.trim(), frames:document.querySelector('#paExpFrames').textContent.trim(),
        left:document.querySelector('#paExpLeft').textContent.trim(), bar:document.querySelector('#paExpBar').style.width, nav:document.querySelector('.nav-item[data-view="post"] .nav-prog')?.textContent.trim()}`);
      assert.strictEqual(s.btn, "Đang xuất 46%");
      assert.strictEqual(s.frames, `Khung ${Math.round(0.46 * all)} / ${all}`);
      assert.match(s.left, /^Còn khoảng \d+ giây$/);
      assert.strictEqual(s.bar, "46%");
      assert.strictEqual(s.nav, "46%");
      await shot("108-09e-xuat.png");
      fake.push("done", { job: "xuat01", file: `/files/post/${EDIT}/render-xuat01/hau_ky.mp4` });
      await waitFor(`/Đã xuất MP4/.test(document.querySelector('#paExpHead').textContent)`, 8000);
      assert.match(await ev(`return document.querySelector('#paExpName').textContent`), /^hau-ky-\d{8}-\d{6}\.mp4$/);
      assert.strictEqual(await ev(`return document.querySelector('#btnPaExport').textContent.trim()`), "Xuất MP4");
      assert.ok(fs.readdirSync(server.store.mediaDir).some((f) => /^hau-ky-.*\.mp4$/.test(f)), "chưa lưu vào Thư viện");
      await ev(`document.querySelector('#btnPaExpHide').click()`);
    });

    await check(`Nguồn: "+" trên video Thư viện → clip.add đường dẫn tuyệt đối, cuối timeline`, async () => {
      await tab("nguon");
      await ev(`document.querySelector('#paSrcSeg [data-src="media"]').click()`);
      await waitFor(`document.querySelector('#paLibBody [data-clip="${clipUrl("B-roll vải.mp4")}"]')`);
      await ev(`document.querySelector('#paLibBody [data-clip="${clipUrl("B-roll vải.mp4")}"] [data-add]').click()`);
      await waitFor(`document.querySelectorAll('#paTlTracks .tc.v').length===4`);
      assert.deepStrictEqual(opsCalls().at(-1).ops, [{ op: "clip.add", src: `${server.store.mediaDir}/B-roll vải.mp4` }]);
      await ev(`document.querySelector('#paSrcSeg [data-src="row"]').click()`);
    });

    await check("theme sáng dùng token của app (ảnh sáng)", async () => {
      await ev(`document.documentElement.dataset.theme='light'`);
      const bg = await ev(`return getComputedStyle(document.querySelector('#paLib')).backgroundColor`);
      assert.strictEqual(bg, "rgb(255, 255, 255)");
      await shot("108-09-sang.png");
      await ev(`document.documentElement.dataset.theme='dark'`);
    });

    await check("không lỗi JS trên trang, không lần nào gọi /chat", async () => {
      assert.deepStrictEqual(errors, []);
      assert.strictEqual(chatCalls(), 0);
    });

    // ---------- #109: agent thao tác qua thư viện (mockup 09c) ----------
    const LT = "window.PostTimeline.state";
    const inside = (p, r, pad = 2) => p.x >= r.l - pad && p.x <= r.r + pad && p.y >= r.t - pad && p.y <= r.b + pad;
    const layerRect = () => rect("#paCurLayer");
    const fresh = async () => {
      // bản dựng mới tinh (3 clip, chưa chữ / phụ đề) trên cùng EDIT: agent giả áp tiếp lên đó
      const e = fake.state.edit;
      Object.assign(e, { texts: [], captions: [], fx: [], caption_style: {}, joins: e.clips.slice(1).map(() => ({ type: "cut" })), clips: e.clips.slice(0, 3) });
      e.audio.music = "";
      fake.state.analyzed = true;
      await ev(`window.PostTimeline.load(${JSON.stringify({ ...fake.state.edit, rev: fake.state.rev })}); window.PostAgent.state.job.items=[]; window.PostAgent.state.job.status='idle'`);
    };
    const frames = [];
    const rec = { on: false };
    on((m) => {
      if (m.method !== "Page.screencastFrame") return;
      send("Page.screencastFrameAck", { sessionId: m.params.sessionId }).catch(() => {});
      if (rec.on) frames.push({ t: m.params.metadata.timestamp, data: m.params.data });
    });
    // một lần kéo thả của agent: đợi ô bay lên (ghost), kiểm khối chưa có, đợi thả; trả lần diễn cuối cùng
    const dragOnce = async (count, before) => {
      await waitFor(`document.querySelector('.lib-ghost.agent')`, 8000);
      assert.strictEqual(await ev(`return ${count}`), before, "khối chỉ hiện sau khi thả");
      await waitFor(`!document.querySelector('.lib-ghost.agent') && !${LT}.acting && !${LT}.queue.length`, 8000);
      return ev(`const m=${LT}.stats.moves.at(-1); return {action:m.action,item:m.item,from:m.dragFrom,to:m.dragTo,first:m.frames[m.trailFrom],last:m.frames.at(-1)}`);
    };

    await check("agent dùng thư viện (#109): op có item → mở tab, con trỏ từ ô Hook / K01 kéo xuống đúng track, khối hiện sau khi thả; chat một dòng mỗi việc", async () => {
      await ev(`document.documentElement.dataset.theme='dark'; localStorage.setItem('pa.cursorTrail','1'); document.querySelector('#paTlSpeed [data-speed="1"]').click()`);
      await fresh();
      await ev(`window.PostTimeline.seek(1.2)`); // khung xem trước thấy hook khi agent thêm
      await tab("nguon");
      await sleep(300);
      if (OUT) await send("Page.startScreencast", { format: "jpeg", quality: 80, maxWidth: W, maxHeight: H, everyNthFrame: 1 }), (rec.on = true);
      await sleep(600);
      await ev(`document.querySelector('#paInput').value='Thêm hook'; document.querySelector('#btnPaSend').click()`);
      await sleep(900);
      fake.push("say", { text: "Thêm hook 2 giây đầu." });
      fake.agent({ op: "text.add", t0: 0, t1: 2.1, text: "Ai dáng nhỏ coi nè", pos: "top", style: { role: "hook" } }, "chu-hook", 0);
      await waitFor(`document.querySelector('[data-lib-tab="chu"]').classList.contains('on')`, 5000);
      const hookTile = await rect('#paLibBody [data-item="chu-hook"] .face');
      const L0 = await layerRect();
      const m1 = await dragOnce(`document.querySelectorAll('#paTlTracks .tc.txt').length`, 0);
      fake.push("done", { agent: true, file: null, summary: "Đã thêm hook.", passed: null, rounds: 0 });
      const txt = await rect('#paTlTracks .track[data-track="txt"]');
      const abs = (p) => ({ x: p.x + L0.l, y: p.y + L0.t });
      assert.strictEqual(m1.action, "lib");
      assert.ok(inside(abs(m1.from), hookTile) && inside(abs(m1.first), hookTile, 6), `đầu đường đi phải ở ô Hook: ${JSON.stringify(m1.from)}`);
      assert.ok(inside(abs(m1.to), txt) && inside(abs(m1.last), txt, 6), `cuối đường đi phải ở track Chữ: ${JSON.stringify(m1.to)}`);
      assert.strictEqual(await ev(`return document.querySelectorAll('#paTlTracks .tc.txt').length`), 1);
      await sleep(900);

      await ev(`document.querySelector('#paInput').value='Tạo phụ đề karaoke'; document.querySelector('#btnPaSend').click()`);
      await sleep(900);
      fake.push("step", { text: "Lên kịch bản dựng…" });
      fake.push("say", { text: "Đã chép lời 3 clip. Đặt K01 lên track Phụ đề." });
      fake.agent({ op: "caption.from_words", style: "K01" }, "K01", 0);
      setTimeout(() => fake.agent({ op: "caption.style", style: { style: "K01" } }, "K01", 0), 150);
      await waitFor(`document.querySelector('[data-lib-tab="phu-de"]').classList.contains('on')`, 5000);
      const k01 = await rect('#paLibBody [data-item="phu-de-k01"] .face');
      await waitFor(`/Đang kéo K01 vào Phụ đề/.test(document.querySelector('#paMsgs').textContent)`, 5000);
      const m2 = await dragOnce(`document.querySelectorAll('#paTlTracks .tc.cap').length`, 0);
      await waitFor(`${LT}.edit.caption_style.style==='K01' && ${LT}.rev===${fake.state.rev}`);
      fake.push("done", { agent: true, file: null, summary: "Xong.", passed: null, rounds: 1 });
      const cap = await rect('#paTlTracks .track[data-track="cap"]');
      assert.ok(inside(abs(m2.from), k01) && inside(abs(m2.first), k01, 6), `đầu đường đi phải ở ô K01: ${JSON.stringify(m2.from)}`);
      assert.ok(inside(abs(m2.to), cap) && inside(abs(m2.last), cap, 6), `cuối đường đi phải ở track Phụ đề: ${JSON.stringify(m2.to)}`);
      assert.strictEqual(await ev(`return document.querySelectorAll('#paTlTracks .tc.cap').length`), 6);
      assert.strictEqual(await ev(`return ${LT}.stats.moves.filter(m=>m.item==='phu-de-k01').length`), 1, "K01 mở thành 2 op nhưng chỉ kéo một lần");
      await sleep(1500);
      if (OUT) (rec.on = false), await send("Page.stopScreencast");
      const lines = await ev(`return [...document.querySelectorAll('#paMsgs .op')].map(o=>o.className+'|'+o.querySelector('.t').textContent.trim())`);
      assert.deepStrictEqual(lines, ["op act done|Đã thêm hook · 2,1 s", "op act done|Đã tạo phụ đề K01 · 6 câu"]);
      assert.strictEqual(await ev(`return document.querySelectorAll('#paMsgs [data-pa-undo]').length`), 1);
      assert.strictEqual(await ev(`const c=document.querySelector('#paCur'); return c.classList.contains('hidden')`), true, "xong thì con trỏ ẩn");
      // mục "nhanh" (không có ô trong thư viện): diễn trên timeline, không đổi / làm trống tab thư viện
      fake.agent({ op: "audio.set", music: "" }, "nhanh-bo-nhac", 0);
      await waitFor(`${LT}.rev===${fake.state.rev} && !${LT}.acting && !${LT}.queue.length`, 8000);
      const q = await ev(`return {tab:document.querySelector('#paRail .rail-btn.on')?.dataset.libTab, body:document.querySelectorAll('#paLibBody [data-item]').length,
        line:[...document.querySelectorAll('#paMsgs .op.act .t')].at(-1).textContent.trim()}`);
      assert.deepStrictEqual({ ...q, body: q.body > 0 }, { tab: "phu-de", body: true, line: "Đã bỏ nhạc" });
    });

    await check(`"Dừng khi tôi chạm chuột" (tắt mặc định): bật, bấm chuột giữa lúc diễn → các op còn lại áp ngay, con trỏ ẩn`, async () => {
      assert.strictEqual(await ev(`return document.querySelector('#paCurStopOn').checked`), false);
      await ev(`document.querySelector('#btnTlGear').click()`);
      await ev(`const c=document.querySelector('#paCurStopOn'); c.checked=true; c.dispatchEvent(new Event('change',{bubbles:true}))`);
      await ev(`document.querySelector('#btnTlGear').click()`);
      assert.strictEqual(await ev(`return localStorage.getItem('pa.cursorStop')`), "1");
      await fresh();
      fake.agent({ op: "text.add", t0: 0, t1: 2.1, text: "Ai dáng nhỏ coi nè", pos: "top", style: { role: "hook" } }, "chu-hook", 0);
      fake.agent({ op: "text.add", t0: 6, t1: 9, text: "Xem giỏ hàng nha", pos: "bottom", style: { role: "cta" } }, "chu-cta", 1);
      fake.agent({ op: "fx.add", t0: 1, t1: 1.8, block: "organic-light-leak-overlay" }, "fx-organic-light-leak-overlay", 2);
      fake.agent({ op: "audio.set", music: "music-lofi-tea", duck: true }, "nhac-lofi-tea", 3);
      await waitFor(`document.querySelector('.lib-ghost.agent')`, 8000);
      // đo trong trang: process test còn dựng HTML xem trước bằng execFileSync (chặn vòng sự kiện của chính test)
      await ev(`window.__t0=performance.now(); window.__dt=-1; const iv=setInterval(()=>{ if(!${LT}.acting && !${LT}.queue.length && ${LT}.rev===${fake.state.rev}) window.__dt=performance.now()-window.__t0, clearInterval(iv) }, 5)`);
      await mouse("mousePressed", 1100, 420);
      await mouse("mouseReleased", 1100, 420);
      await waitFor(`!${LT}.acting && !${LT}.queue.length && ${LT}.rev===${fake.state.rev}`, 3000);
      const s = await ev(`return {cur:document.querySelector('#paCur').classList.contains('hidden'), ghost:Boolean(document.querySelector('.lib-ghost.agent')),
        txt:document.querySelectorAll('#paTlTracks .tc.txt').length, fx:document.querySelectorAll('#paTlTracks .tc.fx').length, music:${LT}.edit.audio.music, moves:${LT}.stats.moves.filter(m=>m.item==='chu-cta').length}`);
      assert.deepStrictEqual(s, { cur: true, ghost: false, txt: 2, fx: 1, music: "music-lofi-tea", moves: 0 });
      const dt = await ev(`return window.__dt`);
      assert.ok(dt >= 0 && dt < 400, `áp ngay sau khi bấm: ${dt} ms`);
      await ev(`localStorage.removeItem('pa.cursorStop')`);
    });

    await check("Âm thanh: công tắc Tự hạ nhạc khi có thoại gửi audio.set duck", async () => {
      await tab("am-thanh");
      await waitFor(`document.querySelector('#paLibDuck')`);
      const n = opsCalls().length;
      await ev(`const c=document.querySelector('#paLibDuck'); c.checked=false; c.dispatchEvent(new Event('change',{bubbles:true}))`);
      await waitFor(`${LT}.edit.audio.duck===false`);
      assert.deepStrictEqual(opsCalls().slice(n), [{ ops: [{ op: "audio.set", duck: false }], by: "user" }]);
    });

    await check("#141: gợi ý cần AI (Dựng chuyên nghiệp, Thêm hiệu ứng) điền câu vào ô chat, không gửi chat, không gửi ops; Enter mới gửi", async () => {
      const n = opsCalls().length;
      const before = fake.calls.filter((c) => c.kind === "chat").length;
      await sug("Thêm hiệu ứng");
      assert.strictEqual(await ev(`return document.querySelector('#paInput').value`), "Thêm hiệu ứng");
      await sug("Dựng chuyên nghiệp");
      assert.strictEqual(await ev(`return document.querySelector('#paInput').value`), "Dựng chuyên nghiệp video này");
      await sleep(300);
      assert.strictEqual(fake.calls.filter((c) => c.kind === "chat").length, before);
      assert.strictEqual(opsCalls().length, n);
      await ev(`document.querySelector('#btnPaSend').click()`);
      for (let i = 0; i < 40 && chatCalls() === before; i++) await sleep(100);
      const sent = fake.calls.filter((c) => c.kind === "chat").slice(before);
      assert.strictEqual(sent.length, 1);
      assert.strictEqual(sent[0].body.text, "Dựng chuyên nghiệp video này");
      assert.strictEqual(opsCalls().length, n);
    });

    await check("#143 timeline nhiều track: + Thêm track Âm thanh, kéo SFX từ tab Âm thanh vào đúng track + mốc, chọn khối, thanh trượt âm lượng, kéo mép cắt, tắt tiếng track", async () => {
      const n = opsCalls().length;
      await ev(`document.querySelector('#btnTlAddTrack').click()`);
      await waitFor(`!document.querySelector('#paTrackPop').classList.contains('hidden')`);
      await shot("143-them-track.png");
      await ev(`document.querySelector('#paTrackPop [data-add-track="audio"]').click()`);
      await waitFor(`document.querySelector('#paTlTracks .track[data-tid="audio-3"]') && document.querySelector('#paTlLabels [data-tid="audio-3"] .tk-btn')`);
      assert.deepStrictEqual(opsCalls().slice(n)[0].ops, [{ op: "track.add", kind: "audio" }]);
      await tab("am-thanh");
      await waitFor(`document.querySelector('#paLibBody [data-item="sfx-pop"]')`);
      await ev(`document.querySelector('#paLibBody [data-item="sfx-pop"]').scrollIntoView({block:'center'})`);
      const from = await rect('#paLibBody [data-item="sfx-pop"]');
      await ev(`document.querySelector('#paTlTracks .track[data-tid="audio-3"]').scrollIntoView({block:'nearest'})`);
      const row = await rect('#paTlTracks .track[data-tid="audio-3"]');
      const at = 2.0;
      const x2 = await ev(`return document.querySelector('#paTlTracks').getBoundingClientRect().left + window.PostTimeline.x(${at})`);
      const m = opsCalls().length;
      await dragTo({ x: from.x, y: from.y }, { x: x2, y: row.y }, async () => {
        const hot = await ev(`return document.querySelector('#paTlTracks .track[data-tid="audio-3"]').classList.contains('hot')`);
        assert.ok(hot, "hàng audio-3 sáng lên khi rê SFX tới");
      });
      await waitFor(`${TL}.edit.sounds && ${TL}.edit.sounds.some(s=>s.track==='audio-3')`);
      const add = opsCalls().slice(m)[0].ops[0];
      assert.deepStrictEqual({ ...add, t0: undefined }, { op: "audio.add", track: "audio-3", src: "pop-1", t0: undefined, kind: "sfx" });
      assert.ok(Math.abs(add.t0 - at) <= 0.1, `t0 ${add.t0}`);
      const i = await ev(`return ${TL}.edit.sounds.findIndex(s=>s.track==='audio-3')`);
      const blk = `#paTlTracks .track[data-tid="audio-3"] .tc.snd[data-i="${i}"]`;
      await waitFor(`document.querySelector('${blk} svg.wave.real')`);
      const b = await rect(blk);
      await mouse("mouseMoved", b.x, b.y);
      await mouse("mousePressed", b.x, b.y);
      await mouse("mouseReleased", b.x, b.y);
      await waitFor(`!document.querySelector('#paTlProps').classList.contains('hidden') && document.querySelector('#paTlProps [data-prop="volume_db"]')`);
      await shot("143-chon-khoi-tieng.png");
      const k = opsCalls().length;
      await ev(`const r=document.querySelector('#paTlProps [data-prop="volume_db"]'); r.value='-6'; r.dispatchEvent(new Event('input',{bubbles:true})); r.dispatchEvent(new Event('change',{bubbles:true}))`);
      await waitFor(`${TL}.edit.sounds[${i}].volume_db===-6`);
      assert.deepStrictEqual(opsCalls().slice(k)[0].ops, [{ op: "audio.update", index: i, volume_db: -6 }]);
      assert.match(await ev(`return document.querySelector('${blk} .lb').textContent`), /−6 dB/);
      const e2 = await rect(blk);
      const j = opsCalls().length;
      await dragTo({ x: e2.r - 2, y: e2.y }, { x: e2.r - 2 - (e2.w * 0.5), y: e2.y });
      await waitFor(`${TL}.edit.sounds[${i}].out != null`);
      const cut = opsCalls().slice(j)[0].ops[0];
      assert.strictEqual(cut.op, "audio.update");
      assert.ok(cut.out > 0.3 && cut.out < 0.7, `cắt mép phải: ${JSON.stringify(cut)}`);
      const h = opsCalls().length;
      await ev(`document.querySelector('#paTlLabels [data-tid="audio-3"] [data-act="mute"]').click()`);
      await waitFor(`${TL}.edit.tracks.find(t=>t.id==='audio-3').muted===true && document.querySelector('#paTlTracks .track[data-tid="audio-3"]').classList.contains('off')`);
      assert.deepStrictEqual(opsCalls().slice(h)[0].ops, [{ op: "track.set", id: "audio-3", muted: true }]);
      await ev(`document.querySelector('#paTlLabels [data-tid="audio-3"] [data-act="lock"]').click()`);
      await waitFor(`document.querySelector('#paTlTracks .track[data-tid="audio-3"]').classList.contains('locked')`);
      // cuộn timeline tới cuối: hàng âm thanh cuối nằm trọn trong thẻ timeline và trong cửa sổ (không bị cắt)
      const fit = await ev(`const g=document.querySelector('#paTlGrid'); g.scrollTop=1e6; const rows=[...document.querySelectorAll('#paTlTracks .track')];
        const last=rows[rows.length-1].getBoundingClientRect(), card=document.querySelector('#paTl').getBoundingClientRect(), box=g.getBoundingClientRect();
        return {tid:rows[rows.length-1].dataset.tid, last:last.bottom, box:box.bottom, card:card.bottom, vh:innerHeight}`);
      assert.ok(fit.tid === "audio-3" && fit.last <= fit.box + 0.5 && fit.box <= fit.card && fit.card <= fit.vh, JSON.stringify(fit));
      await shot("143-nhieu-track.png");
    });

    await check("#109: không lỗi JS", async () => assert.deepStrictEqual(errors, []));

    if (OUT && frames.length) {
      // quay màn hình: khung screencast → mp4 theo đúng mốc giờ (concat demuxer + duration)
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e109-rec-"));
      let list = "";
      frames.forEach((f, i) => {
        const name = path.join(dir, `f${String(i).padStart(4, "0")}.jpg`);
        fs.writeFileSync(name, Buffer.from(f.data, "base64"));
        const d = i + 1 < frames.length ? frames[i + 1].t - f.t : 0.5;
        list += `file '${name}'\nduration ${Math.max(0.001, d).toFixed(3)}\n`;
      });
      list += `file '${path.join(dir, `f${String(frames.length - 1).padStart(4, "0")}.jpg`)}'\n`;
      fs.writeFileSync(path.join(dir, "list.txt"), list);
      const mp4 = path.join(OUT, "109-agent-thu-vien.mp4");
      execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"), "-vf", "fps=30,scale=1280:-2", "-c:v", "libx264", "-pix_fmt", "yuv420p", mp4]);
      console.log(`# quay: ${frames.length} khung · ${(frames.at(-1).t - frames[0].t).toFixed(1)} s → ${mp4}`);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    for (const s of fake.streams) s.destroy();
    await server.stop();
    fake.srv.close();
    await sleep(300);
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
  console.log(`# pass ${results.length} · fail ${failed.length}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`not ok - ${err.stack || err.message}`);
  process.exit(1);
});
