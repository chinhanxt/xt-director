// e2e #87: chế độ Hiện — timeline, con trỏ agent, xem trước nháp sống, sửa tay. App thật (server + Chrome headless, CDP)
// với FlowFit giả theo hợp đồng #76: stream SSE phát sự kiện `op` {rev, op, edit}; POST /ops ghi lại thao tác tay.
// Chạy: node test/e2e/post-timeline-ui.e2e.js [thư-mục-ảnh]   (có thư mục: chụp ảnh + quay 10 s con trỏ ra .mp4 / .gif)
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
const W = 1520;
const H = 930;
const CHROME = process.env.CHROME_BIN || "google-chrome";
const EDIT = "e1a2b3c4d5";
const FRAME = 1 / 24;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (o) => JSON.parse(JSON.stringify(o));
const r3 = (x) => Math.round(x * 1000) / 1000;

function makeClip(file, seconds, color) {
  execFileSync("ffmpeg", [
    "-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=180x320:r=24:d=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=220:sample_rate=48000:duration=${seconds}`,
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file,
  ]);
}

function fakeFlowfit(mediaDir) {
  const calls = [];
  const events = [];
  const streams = new Set();
  const state = { rev: 0, edit: null };
  const frame = (ev) => `id: ${ev.id}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`;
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
      if (url === "/api/post/jobs") return send(200, { jobs: [] });
      if (url === "/api/post/edits" && req.method === "POST") {
        calls.push({ kind: "edits", body });
        state.edit = {
          id: EDIT, rev: 0, clips: body.clips.map((c) => ({ src: c.src, in: 0, out: 3, dur: 3 })),
          joins: body.clips.slice(1).map(() => ({ type: "cut" })), captions: [], caption_style: {}, texts: [], fx: [],
          audio: { music: "", volume_db: 0, duck: true, whoosh: false, chime: false, voice_lock: false, voice: "" }, meta: body.meta,
        };
        return send(200, state.edit);
      }
      const m = url.match(/^\/api\/post\/edits\/(\w+)\/(chat|ops|cancel|render|stream)$/);
      if (m && m[1] === EDIT) {
        if (m[2] === "stream") {
          const last = Number(req.headers["last-event-id"] || 0);
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
          for (const ev of events.filter((e) => e.id > last)) res.write(frame(ev));
          streams.add(res);
          res.on("close", () => streams.delete(res));
          return;
        }
        calls.push({ kind: m[2], body });
        if (m[2] === "ops") {
          // như post_edit.ops: áp từng thao tác lên bản server, phát sự kiện op kèm `by`, trả bản sau cùng
          for (const o of body.ops) {
            const e = clone(state.edit);
            if (o.op === "caption.set") e.captions = clone(o.captions);
            if (o.op === "text.update") Object.assign(e.texts[o.index], ...["t0", "t1", "text"].filter((k) => o[k] !== undefined).map((k) => ({ [k]: o[k] })));
            if (o.op === "fx.remove") e.fx.splice(o.index, 1);
            state.rev += 1;
            state.edit = e;
            push("op", { rev: state.rev, op: o, edit: { ...clone(e), rev: state.rev }, by: body.by || "agent" });
          }
          return send(200, { ...clone(state.edit), rev: state.rev });
        }
        return send(200, { queued: true });
      }
      send(404, { detail: "Not Found" });
    });
  });
  const push = (event, data) => {
    const ev = { id: events.length + 1, event, data };
    events.push(ev);
    for (const s of streams) s.write(frame(ev));
  };
  const op = (rev, o, edit) => {
    state.rev = Math.max(state.rev, rev);
    state.edit = edit;
    push("op", { rev, op: o, edit: { ...clone(edit), rev }, by: "agent" });
  };
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, calls, push, op, state, streams, port: srv.address().port })));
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

// 6 thao tác agent, trạng thái sau mỗi thao tác viết tay (không dùng code đang test)
function agentOps(base) {
  const e1 = clone(base);
  e1.clips[0].in = 0.6;
  const e2 = clone(e1);
  e2.captions = [
    { t0: 0.1, t1: 1.2, text: "Ai dáng nhỏ", words: [{ w: "Ai", t0: 0.1, t1: 0.4 }, { w: "dáng", t0: 0.4, t1: 0.8 }, { w: "nhỏ", t0: 0.8, t1: 1.2 }] },
    { t0: 1.6, t1: 2.3, text: "vải rủ mát lắm", words: [{ w: "vải", t0: 1.6, t1: 1.8 }, { w: "rủ", t0: 1.8, t1: 1.95 }, { w: "mát", t0: 1.95, t1: 2.1 }, { w: "lắm", t0: 2.1, t1: 2.3 }] },
    { t0: 3.0, t1: 4.4, text: "che bụng luôn", words: [] },
    { t0: 6.0, t1: 7.6, text: "bấm giỏ hàng", words: [] },
  ];
  const e3 = clone(e2);
  e3.texts = [{ t0: 0, t1: 1.5, text: "Hook váy lụa", style: {}, pos: "top" }];
  const e4 = clone(e3);
  e4.captions[1].t1 = 2.62;
  const e5 = clone(e4);
  e5.fx = [{ t0: 4.6, t1: 5.4, block: "vet-sang", params: {} }];
  const e6 = clone(e5);
  e6.joins[1].type = "fade";
  return [
    [1, { op: "clip.trim", index: 0, in: 0.6 }, e1],
    [2, { op: "caption.from_words", style: "K01", words: [] }, e2],
    [3, { op: "text.add", t0: 0, t1: 1.5, text: "Hook váy lụa", style: {}, pos: "top" }, e3],
    [4, { op: "caption.set", captions: e4.captions }, e4],
    [5, { op: "fx.add", t0: 4.6, t1: 5.4, block: "vet-sang", params: {} }, e5],
    [6, { op: "join.set", index: 1, type: "fade" }, e6],
  ];
}

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e87-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e87-chrome-"));
  const store = new Store(dataDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  const names = ["Hook.mp4", "Thử màu.mp4", "CTA.mp4"];
  ["0xd8cfc0", "0xb9c0c4", "0xd9c2bd"].forEach((c, i) => makeClip(path.join(store.mediaDir, names[i]), 3, c));
  const clipUrl = (n) => `/v1/media/${encodeURIComponent(n)}`;
  store.saveBatchRows([{ id: "r1", prompt: "Đạo diễn AI · Thử đồ · Váy lụa xanh", productTitle: "Váy lụa xanh", status: "done", clips: names.map((n) => ({ url: clipUrl(n), filename: n })) }]);
  store.saveSettings({ aiModel: "claude-sonnet-4-6-thinking" });
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  const fake = await fakeFlowfit(store.mediaDir);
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
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...extra });
    const rect = (sel) => ev(`const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height}`);
    const TL = "window.PostTimeline.state";

    await waitFor(`document.readyState==='complete' && window.PostAgent && window.PostTimeline`);
    await sleep(600);
    await ev(`window.PostAgent.state.retryMs = 150; window.PostAgent.state.revealMs = 5; localStorage.removeItem('pa.cursorSpeed')`);

    await check("bắt đầu dựng ở chế độ Hiện: timeline vẽ từ edit.json — 5 track, 3 clip có thumbnail, thước giờ, đầu phát", async () => {
      await ev(`document.querySelector('.nav-item[data-view="post"]').click()`);
      await waitFor(`document.querySelectorAll('#paClips .cpk.on').length===3`);
      await ev(`document.querySelector('[data-pa-tpl="thu-do"]').click(); document.querySelector('#paText').value='Dựng video thử váy này, hook mạnh, phụ đề karaoke, CTA giỏ hàng'`);
      await ev(`document.querySelector('#btnPaStart').click()`);
      await waitFor(`document.querySelector('#postAgent').dataset.mode==='hien'`);
      await waitFor(`document.querySelectorAll('#paTlTracks .tc.v').length===3`);
      const s = await ev(`return {tracks:[...document.querySelectorAll('#paTlTracks .track')].map(t=>t.dataset.track), labels:[...document.querySelectorAll('.tl-labels [data-track]')].map(t=>t.textContent.trim()),
        thumbs:[...document.querySelectorAll('#paTlTracks .tc.v video')].map(v=>v.getAttribute('src')), ruler:document.querySelectorAll('#paTlTracks .ruler span').length,
        head:Boolean(document.querySelector('#paTlHead')), joints:document.querySelectorAll('#paTlTracks .joint-mk').length, waves:document.querySelectorAll('#paTlTracks .tc.au svg.wave').length,
        view:document.querySelector('#paPlayerCard').dataset.view, total:document.querySelector('#paTlTotal').textContent}`);
      assert.deepStrictEqual(s.tracks, ["txt", "cap", "vid", "fx", "au"]);
      assert.deepStrictEqual(s.labels, ["Chữ", "Phụ đề", "Video", "Hiệu ứng", "Âm thanh"]);
      assert.deepStrictEqual(s.thumbs, names.map((n) => `${clipUrl(n)}#t=0.00`));
      assert.ok(s.ruler >= 4 && s.head && s.joints === 2 && s.waves === 3, JSON.stringify(s));
      assert.strictEqual(s.view, "live");
      assert.strictEqual(s.total, "0:09,0");
    });

    const ops = agentOps(fake.state.edit);
    await check("kế hoạch chưa áp (plan trong say) vẽ viền đứt", async () => {
      const t0 = Date.now();
      while (!fake.streams.size && Date.now() - t0 < 5000) await sleep(50);
      fake.push("step", { text: "Chép lời 3 clip" });
      fake.push("say", { text: "Kế hoạch: mẫu Thử đồ, phụ đề karaoke K01, hook chữ to 1,5 giây đầu, CTA giỏ hàng cuối.", plan: [{ track: "txt", t0: 0, t1: 1.5, label: "Hook" }, { track: "txt", t0: 6.5, t1: 8.6, label: "CTA giỏ hàng" }, { track: "fx", t0: 4.6, t1: 5.4, label: "Vệt sáng" }] });
      await waitFor(`document.querySelectorAll('#paTlTracks .tc.plan').length===3`);
      const css = await ev(`return getComputedStyle(document.querySelector('#paTlTracks .tc.plan')).borderTopStyle`);
      assert.strictEqual(css, "dashed");
    });

    let frames = [];
    let recStart = 0;
    await check("stream giả 6 sự kiện op: con trỏ xuất hiện, timeline cập nhật đúng thứ tự rev (rev 3 tới trước rev 2)", async () => {
      if (OUT) {
        on((m) => {
          if (m.method !== "Page.screencastFrame") return;
          frames.push({ data: m.params.data, t: m.params.metadata.timestamp });
          send("Page.screencastFrameAck", { sessionId: m.params.sessionId }).catch(() => {});
        });
        await send("Page.startScreencast", { format: "jpeg", quality: 80, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
        recStart = Date.now();
      }
      const order = [0, 2, 1, 3, 4, 5];
      fake.op(...ops[order[0]]);
      await waitFor(`!document.querySelector('#paCur').classList.contains('hidden')`, 3000);
      for (const i of order.slice(1)) fake.op(...ops[i]);
      await waitFor(`${TL}.stats.applied.length>=3`, 15000);
      await sleep(250);
      await shot("08-hau-ky-hien.png");
      await waitFor(`${TL}.stats.applied.length===6 && !${TL}.busy`, 20000);
      const s = await ev(`const st=${TL}; return {applied:st.stats.applied, moves:st.stats.moves.map(m=>m.action), rev:st.rev,
        caps:[...document.querySelectorAll('#paTlTracks .tc.cap')].map(c=>c.textContent.trim()), txt:[...document.querySelectorAll('#paTlTracks .tc.txt')].map(c=>c.textContent.trim()),
        fx:document.querySelectorAll('#paTlTracks .tc.fx').length, plans:[...document.querySelectorAll('#paTlTracks .tc.plan')].map(c=>c.textContent.trim()),
        cap1:parseFloat(document.querySelector('#paTlTracks .tc.cap[data-i="1"]').style.width), pps:st.pps, join:document.querySelector('#paTlTracks .joint-mk[data-i="1"]').title}`);
      assert.deepStrictEqual(s.applied, [1, 2, 3, 4, 5, 6]);
      assert.deepStrictEqual(s.moves, ["edge-l", "drop", "drop", "edge-r", "drop", "click"]);
      assert.strictEqual(s.rev, 6);
      assert.deepStrictEqual(s.caps, ["Ai dáng nhỏ", "vải rủ mát lắm", "che bụng luôn", "bấm giỏ hàng"]);
      assert.deepStrictEqual(s.txt, ["Hook váy lụa"]);
      assert.strictEqual(s.fx, 1);
      assert.deepStrictEqual(s.plans, ["CTA giỏ hàng"], "kế hoạch đã áp thì bỏ viền đứt");
      assert.ok(Math.abs(s.cap1 / s.pps - 1.02) < 0.01, `câu 2 dài ${s.cap1 / s.pps}s`);
      assert.strictEqual(s.join, "Hòa 0,25 s");
      if (OUT) {
        await sleep(Math.max(0, 10500 - (Date.now() - recStart)));
        await send("Page.stopScreencast");
      }
    });

    await check("con trỏ 1 thao tác: ≥ 50 fps trung bình, đường cong (không thẳng hàng), vượt đích rồi về, dừng trước khi kéo", async () => {
      const e7 = clone(ops[5][2]);
      e7.captions[2].t1 = 4.9;
      fake.op(7, { op: "caption.set", captions: e7.captions }, e7);
      await waitFor(`${TL}.rev===7 && !${TL}.busy`, 8000);
      const m = await ev(`const m=${TL}.stats.moves.at(-1); return {frames:m.frames, from:m.from, to:m.to, pauseMs:m.pauseMs, action:m.action, n:m.glideFrames}`);
      assert.strictEqual(m.action, "edge-r");
      const glide = m.frames.slice(0, m.n);
      const fps = ((glide.length - 1) * 1000) / (glide.at(-1).t - glide[0].t);
      console.log(`  fps ${fps.toFixed(1)} · ${glide.length} khung · dừng ${m.pauseMs.toFixed(0)} ms`);
      assert.ok(fps >= 50, `fps ${fps}`);
      const len = Math.hypot(m.to.x - m.from.x, m.to.y - m.from.y);
      const dist = (f) => Math.abs((m.to.x - m.from.x) * (m.from.y - f.y) - (m.from.x - f.x) * (m.to.y - m.from.y)) / len;
      const dev = Math.max(...glide.map(dist));
      assert.ok(len > 50 && dev >= 0.02 * len && dev <= 0.1 * len, `lệch ${dev.toFixed(1)} px / ${len.toFixed(0)} px`);
      const past = Math.max(...glide.map((f) => ((f.x - m.from.x) * (m.to.x - m.from.x) + (f.y - m.from.y) * (m.to.y - m.from.y)) / len)) - len;
      assert.ok(past >= 1.5 && past <= 4.5, `vượt đích ${past.toFixed(2)} px`);
      const end = glide.at(-1);
      assert.ok(Math.hypot(end.x - m.to.x, end.y - m.to.y) < 0.5, "về đúng đích");
      assert.ok(m.pauseMs >= 75 && m.pauseMs <= 260, `dừng ${m.pauseMs}`);
      const gap = m.frames[m.n].t - m.frames[m.n - 1].t; // khung cuối lúc tới đích → khung đầu lúc kéo
      assert.ok(gap >= 75, `đứng yên ${gap.toFixed(0)} ms trước khi kéo`);
      assert.ok(m.frames.length > m.n + 5, "có khung kéo sau khi dừng");
      const style = await ev(`return {tr:document.querySelector('#paCur').style.transform, left:document.querySelector('#paCur').style.left}`);
      assert.match(style.tr, /^translate3d\(/);
      assert.strictEqual(style.left, "");
    });

    await check("2× nhanh gấp đôi; Bỏ qua áp ngay, không còn con trỏ", async () => {
      await ev(`document.querySelector('#paTlSpeed [data-speed="2"]').click()`);
      const e8 = clone(fake.state.edit);
      e8.captions[3].t1 = 7.9;
      fake.op(8, { op: "caption.set", captions: e8.captions }, e8);
      await waitFor(`${TL}.rev===8 && !${TL}.busy`, 8000);
      const [m7, m8] = await ev(`return ${TL}.stats.moves.slice(-2).map(m=>({ms:m.ms}))`);
      assert.ok(m8.ms < m7.ms * 0.75, `2×: ${m8.ms} so với ${m7.ms}`);
      await ev(`document.querySelector('#paTlSpeed [data-speed="skip"]').click()`);
      const n = await ev(`return ${TL}.stats.moves.length`);
      const e9 = clone(e8);
      e9.texts[0].text = "Hook váy lụa xanh";
      const t0 = Date.now();
      fake.op(9, { op: "text.update", index: 0, text: "Hook váy lụa xanh" }, e9);
      await waitFor(`${TL}.rev===9`, 3000);
      assert.ok(Date.now() - t0 < 600, `áp sau ${Date.now() - t0} ms`);
      assert.strictEqual(await ev(`return ${TL}.stats.moves.length`), n);
      assert.ok(await ev(`return document.querySelector('#paCur').classList.contains('hidden') && document.querySelector('#paCur').offsetParent===null`));
      assert.strictEqual(await ev(`return document.querySelector('#paTlTracks .tc.txt').textContent.trim()`), "Hook váy lụa xanh");
    });

    await check("kéo mép phụ đề bằng chuột gửi caption.set đúng mốc (±1 khung)", async () => {
      await ev(`document.querySelector('#btnTlMagnet').click()`);
      const pps = await ev(`return ${TL}.pps`);
      const edge = await rect('#paTlTracks .tc.cap[data-i="0"] .eg.r');
      const x0 = edge.l + edge.w / 2;
      const y = edge.t + edge.h / 2;
      const target = 1.45; // câu 1 đang kết thúc 1,2 s
      const x1 = x0 + (target - 1.2) * pps;
      await mouse("mouseMoved", x0, y, { buttons: 0 });
      await mouse("mousePressed", x0, y);
      for (let i = 1; i <= 6; i++) await mouse("mouseMoved", x0 + ((x1 - x0) * i) / 6, y);
      await mouse("mouseReleased", x1, y);
      await waitFor(`!${TL}.busy`);
      await sleep(200);
      const call = fake.calls.filter((c) => c.kind === "ops").pop();
      assert.ok(call, "chưa gửi thao tác");
      assert.strictEqual(call.body.by, "user");
      assert.strictEqual(call.body.ops.length, 1);
      const op = call.body.ops[0];
      assert.strictEqual(op.op, "caption.set");
      assert.strictEqual(op.captions.length, 4);
      assert.ok(Math.abs(op.captions[0].t1 - target) <= FRAME, `t1 ${op.captions[0].t1}`);
      assert.strictEqual(op.captions[0].t0, 0.1);
      assert.deepStrictEqual(op.captions.slice(1).map((c) => c.t1), [2.62, 4.9, 7.9]);
    });

    await check("sửa chữ chèn (bấm đúp, gõ, Enter) gửi text.update", async () => {
      const r = await rect('#paTlTracks .tc.txt[data-i="0"]');
      const cx = r.l + r.w / 2;
      const cy = r.t + r.h / 2;
      await mouse("mousePressed", cx, cy);
      await mouse("mouseReleased", cx, cy);
      await mouse("mousePressed", cx, cy, { clickCount: 2 });
      await mouse("mouseReleased", cx, cy, { clickCount: 2 });
      await waitFor(`document.querySelector('#paTlTracks .tl-edit')`);
      await ev(`const i=document.querySelector('#paTlTracks .tl-edit'); i.value='Ai dáng nhỏ coi nè'; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
      await waitFor(`!document.querySelector('#paTlTracks .tl-edit')`);
      await sleep(250);
      const call = fake.calls.filter((c) => c.kind === "ops").pop();
      assert.deepStrictEqual(call.body, { ops: [{ op: "text.update", index: 0, text: "Ai dáng nhỏ coi nè" }], by: "user" });
      assert.strictEqual(await ev(`return document.querySelector('#paTlTracks .tc.txt').textContent.trim()`), "Ai dáng nhỏ coi nè");
    });

    await check("xem trước tại một mốc có phụ đề hiện đúng chữ của mốc đó; đúng clip theo joins", async () => {
      const pps = await ev(`return ${TL}.pps`);
      const ruler = await rect("#paTlTracks .ruler");
      const at = async (t) => {
        await mouse("mousePressed", ruler.l + t * pps, ruler.t + 8);
        await mouse("mouseReleased", ruler.l + t * pps, ruler.t + 8);
        await sleep(150);
        return ev(`return {cap:document.querySelector('#paLiveCap').textContent.trim(), word:document.querySelector('#paLiveCap b')?.textContent||'', src:document.querySelector('#paLive').getAttribute('src'),
          texts:[...document.querySelectorAll('#paLiveTexts .pv-txt')].map(t=>t.textContent), t:${TL}.t}`);
      };
      const a = await at(2.0);
      assert.strictEqual(a.cap, "vải rủ mát lắm");
      assert.strictEqual(a.word, "mát", "K01 tô chữ đang nói");
      assert.strictEqual(a.src, clipUrl("Hook.mp4"));
      const b = await at(3.5);
      assert.strictEqual(b.cap, "che bụng luôn");
      assert.strictEqual(b.src, clipUrl("Thử màu.mp4"), "clip 1 dài 2,4 s sau cắt 0,6 s");
      const c = await at(1.48); // câu 1 vừa kéo tới 1,458 s, câu 2 từ 1,6 s; chữ chèn tới 1,5 s
      assert.deepStrictEqual([c.cap, c.texts], ["", ["Ai dáng nhỏ coi nè"]]);
      const d = await at(0.5);
      assert.strictEqual(d.cap, "Ai dáng nhỏ");
      await ev(`${TL}.speed=1`);
      await shot("08b-hau-ky-hien-chat.png");
    });

    await check("hoàn tác trên thanh timeline gửi undo; Delete xóa khối đang chọn", async () => {
      await ev(`document.querySelector('#btnTlUndo').click()`);
      await sleep(250);
      assert.deepStrictEqual(fake.calls.filter((c) => c.kind === "ops").pop().body, { ops: [{ op: "undo" }], by: "user" });
      const r = await rect('#paTlTracks .tc.fx[data-i="0"]');
      await mouse("mousePressed", r.l + r.w / 2, r.t + r.h / 2);
      await mouse("mouseReleased", r.l + r.w / 2, r.t + r.h / 2);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
      await sleep(250);
      assert.deepStrictEqual(fake.calls.filter((c) => c.kind === "ops").pop().body, { ops: [{ op: "fx.remove", index: 0 }], by: "user" });
    });

    await check("hai lần kéo mép phụ đề trong lúc agent đang diễn: gửi đúng thứ tự, lần sau giữ thay đổi của lần trước", async () => {
      await ev(`document.querySelector('#paTlSpeed [data-speed="1"]').click()`);
      const pps = await ev(`return ${TL}.pps`);
      const drag = async (i, from, to) => {
        const edge = await rect(`#paTlTracks .tc.cap[data-i="${i}"] .eg.r`);
        const x0 = edge.l + edge.w / 2;
        const y = edge.t + edge.h / 2;
        const x1 = x0 + (to - from) * pps;
        await mouse("mouseMoved", x0, y, { buttons: 0 });
        await mouse("mousePressed", x0, y);
        for (let k = 1; k <= 4; k++) await mouse("mouseMoved", x0 + ((x1 - x0) * k) / 4, y);
        await mouse("mouseReleased", x1, y);
      };
      const e10 = clone(fake.state.edit);
      e10.fx = [...(e10.fx || []), { t0: 7.0, t1: 7.8, block: "vet-sang", params: {} }];
      const before = fake.calls.filter((c) => c.kind === "ops").length;
      const rev = fake.state.rev + 1; // các rev trước đã là thao tác tay của chính mình
      fake.op(rev, { op: "fx.add", t0: 7.0, t1: 7.8, block: "vet-sang", params: {} }, e10);
      await waitFor(`${TL}.busy`, 3000);
      await drag(1, 2.62, 2.9); // câu 2: 2,62 → 2,9 s
      await drag(2, 4.9, 5.3); // câu 3: 4,9 → 5,3 s
      await waitFor(`${TL}.rev>=${rev} && !${TL}.busy`, 10000);
      await sleep(250);
      const sent = fake.calls.filter((c) => c.kind === "ops").slice(before).map((c) => c.body.ops[0]);
      assert.strictEqual(sent.length, 2, JSON.stringify(sent));
      const t1s = sent.map((o) => o.captions.map((c) => c.t1));
      assert.ok(Math.abs(t1s[0][1] - 2.9) <= FRAME && Math.abs(t1s[0][2] - 4.9) <= FRAME, `lần 1 gửi trước: ${JSON.stringify(t1s)}`);
      assert.ok(Math.abs(t1s[1][1] - 2.9) <= FRAME && Math.abs(t1s[1][2] - 5.3) <= FRAME, `lần 2 mất thay đổi của lần 1: ${JSON.stringify(t1s)}`);
    });

    await check("agent còn 3 op chờ diễn, người dùng sửa phụ đề: gửi ngay, không op nào bị ghi đè, thứ tự cuối khớp rev server", async () => {
      await waitFor(`!${TL}.busy`, 10000);
      const r = fake.state.rev;
      const eA = clone(fake.state.edit);
      eA.fx.push({ t0: 1.0, t1: 1.8, block: "vet-sang", params: {} });
      const eB = clone(eA);
      eB.captions[0].t1 = 1.0;
      const eC = clone(eB);
      eC.texts[0].text = "Hook mới";
      const eD = clone(eC);
      eD.captions[3].t0 = 6.3;
      fake.op(r + 1, { op: "fx.add", t0: 1.0, t1: 1.8, block: "vet-sang", params: {} }, eA);
      fake.op(r + 2, { op: "caption.set", captions: eB.captions }, eB);
      fake.op(r + 3, { op: "text.update", index: 0, text: "Hook mới" }, eC);
      fake.op(r + 4, { op: "caption.set", captions: eD.captions }, eD);
      await waitFor(`${TL}.busy && ${TL}.queue.length===3`, 3000);
      const from = eD.captions[1].t1;
      const target = from + 0.3;
      const pps = await ev(`return ${TL}.pps`);
      const edge = await rect('#paTlTracks .tc.cap[data-i="1"] .eg.r');
      const x0 = edge.l + edge.w / 2;
      const y = edge.t + edge.h / 2;
      const before = fake.calls.filter((c) => c.kind === "ops").length;
      await mouse("mouseMoved", x0, y, { buttons: 0 });
      await mouse("mousePressed", x0, y);
      for (let k = 1; k <= 4; k++) await mouse("mouseMoved", x0 + (0.3 * pps * k) / 4, y);
      await mouse("mouseReleased", x0 + 0.3 * pps, y);
      const t0 = Date.now();
      while (fake.calls.filter((c) => c.kind === "ops").length === before && Date.now() - t0 < 2000) await sleep(20);
      const pending = await ev(`return ${TL}.queue.length`);
      assert.ok(pending >= 1, "thao tác tay phải gửi ngay, không chờ agent diễn hết");
      await waitFor(`${TL}.rev===${r + 5} && !${TL}.busy`, 15000);
      await sleep(200);
      const sent = fake.calls.filter((c) => c.kind === "ops").slice(before).map((c) => c.body.ops[0]);
      assert.strictEqual(sent.length, 1, JSON.stringify(sent));
      assert.strictEqual(sent[0].op, "caption.set");
      assert.strictEqual(sent[0].captions[0].t1, 1.0, "giữ op agent rev+2 (câu 1 kết 1,0 s)");
      assert.strictEqual(sent[0].captions[3].t0, 6.3, "giữ op agent rev+4 (câu 4 từ 6,3 s)");
      assert.ok(Math.abs(sent[0].captions[1].t1 - target) <= FRAME, `câu 2 kết ${sent[0].captions[1].t1}, muốn ${target}`);
      const s = await ev(`const st=${TL}; return {applied:st.stats.applied.slice(-5), caps:st.edit.captions, texts:st.edit.texts.map(t=>t.text), fx:st.edit.fx.length, local:st.local.length,
        dom:[...document.querySelectorAll('#paTlTracks .tc.txt')].map(c=>c.textContent.trim())}`);
      assert.deepStrictEqual(s.applied, [r + 1, r + 2, r + 3, r + 4, r + 5]);
      assert.strictEqual(fake.state.rev, r + 5);
      assert.deepStrictEqual(s.caps, fake.state.edit.captions, "bản đang hiện khớp bản server");
      assert.deepStrictEqual(s.texts, ["Hook mới"]);
      assert.deepStrictEqual(s.dom, ["Hook mới"]);
      assert.strictEqual(s.fx, fake.state.edit.fx.length);
      assert.strictEqual(s.local, 0);
    });

    // QA v3: agent đã cắt clip 1 (op còn chờ diễn) làm clip 2 dời sớm 1 s trên bản server; người dùng kéo mép phải
    // clip 2 đang thấy vào 0,5 s → phải gửi clip.trim clip 2 bớt đúng 0,5 s, không tính theo vị trí clip trên bản server.
    await check("agent còn op cắt clip chờ diễn, người dùng kéo mép clip sau: cắt đúng đoạn đã kéo trên clip đã kéo", async () => {
      await waitFor(`!${TL}.busy`, 10000);
      const r = fake.state.rev;
      const out1 = fake.state.edit.clips[1].out;
      const eA = clone(fake.state.edit);
      eA.fx.push({ t0: 0.4, t1: 1.0, block: "vet-sang", params: {} });
      const eB = clone(eA);
      eB.clips[0].out = r3(eB.clips[0].out - 1);
      const eC = clone(eB);
      eC.fx.push({ t0: 7.2, t1: 7.8, block: "vet-sang", params: {} });
      fake.op(r + 1, { op: "fx.add", t0: 0.4, t1: 1.0, block: "vet-sang", params: {} }, eA);
      fake.op(r + 2, { op: "clip.trim", index: 0, out: eB.clips[0].out }, eB);
      fake.op(r + 3, { op: "fx.add", t0: 7.2, t1: 7.8, block: "vet-sang", params: {} }, eC);
      await waitFor(`${TL}.busy && ${TL}.queue.length===2`, 3000);
      const pps = await ev(`return ${TL}.pps`);
      const edge = await rect('#paTlTracks .tc[data-k="vid"][data-i="1"] .eg.r');
      const x0 = edge.l + edge.w / 2;
      const y = edge.t + edge.h / 2;
      const before = fake.calls.filter((c) => c.kind === "ops").length;
      await mouse("mouseMoved", x0, y, { buttons: 0 });
      await mouse("mousePressed", x0, y);
      for (let k = 1; k <= 4; k++) await mouse("mouseMoved", x0 - (0.5 * pps * k) / 4, y);
      await mouse("mouseReleased", x0 - 0.5 * pps, y);
      const t0 = Date.now();
      while (fake.calls.filter((c) => c.kind === "ops").length === before && Date.now() - t0 < 2000) await sleep(20);
      await waitFor(`!${TL}.busy`, 15000);
      const sent = fake.calls.filter((c) => c.kind === "ops").slice(before).map((c) => c.body.ops[0]);
      assert.strictEqual(sent.length, 1, JSON.stringify(sent));
      assert.strictEqual(sent[0].op, "clip.trim");
      assert.strictEqual(sent[0].index, 1, "đúng clip người dùng kéo");
      assert.ok(Math.abs(sent[0].out - (out1 - 0.5)) <= FRAME, `clip 2 out ${sent[0].out}, muốn ${r3(out1 - 0.5)} (kéo vào 0,5 s)`);
    });

    await check("không lỗi JS trên trang", async () => assert.deepStrictEqual(errors, []));

    if (OUT && frames.length) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e87-rec-"));
      const t0 = frames[0].t;
      const keep = frames.filter((f) => f.t - t0 <= 10);
      let list = "";
      keep.forEach((f, i) => {
        const file = path.join(dir, `f${String(i).padStart(5, "0")}.jpg`);
        fs.writeFileSync(file, Buffer.from(f.data, "base64"));
        const next = keep[i + 1] ? keep[i + 1].t : f.t + 1 / 30;
        list += `file '${file}'\nduration ${Math.max(0.001, next - f.t).toFixed(4)}\n`;
      });
      list += `file '${path.join(dir, `f${String(keep.length - 1).padStart(5, "0")}.jpg`)}'\n`;
      fs.writeFileSync(path.join(dir, "list.txt"), list);
      const mp4 = path.join(OUT, "con-tro-agent-10s.mp4");
      execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"), "-vf", "fps=30,scale=1520:-2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26", mp4]);
      execFileSync("ffmpeg", ["-y", "-v", "error", "-i", mp4, "-vf", "fps=15,crop=1300:300:220:600,scale=1040:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer", path.join(OUT, "con-tro-agent-10s.gif")]);
      console.log(`  quay ${keep.length} khung · ${(keep.at(-1).t - t0).toFixed(1)} s → ${mp4}`);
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
