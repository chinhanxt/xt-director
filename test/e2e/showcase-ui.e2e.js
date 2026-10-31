// e2e #215, #227: Sản xuất · chế độ "Khoe đồ nhanh" (docs/PLAN-khoe-do-nhanh.md §2, §3, §5.1).
// #227: thanh 4 bước, Lịch sử bật ra, cột Thiết lập gọn, "Việc tiếp theo" một nút chính theo trạng thái job.
// Chạy: flock /tmp/embong-heavy.lock node test/e2e/showcase-ui.e2e.js [thư-mục-ảnh]   (vd /tmp/sc227/shots)
// Server riêng cổng ngẫu nhiên + dữ liệu tạm, Chrome headless CDP. FlowFit GIẢ trong test phục vụ các route /api/showcase
// đúng hợp đồng của flowfit/showcase.py (#233: route trả {job}; SSE `job` = {type, job} khi nối và khi đổi, `assemble` =
// {type, patch} tiến độ ghép; GET /jobs trả tóm tắt) và đẩy trạng thái job qua SSE. Không gọi Muse / agy / Google.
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
const H = 1000;
const CHROME = process.env.CHROME_BIN || "google-chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- FlowFit giả: /api/showcase theo hợp đồng §5.1 ----------
function fakeFlowfit(dir) {
  const png = path.join(dir, "anh.png");
  const mp4 = path.join(dir, "clip.mp4");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=0xd8c3a5:s=180x320", "-frames:v", "1", png]);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=0x9c2f3a:s=180x320:d=1", "-pix_fmt", "yuv420p", "-c:v", "libx264", mp4]);
  const kho = [{ id: "a1b2c3d4e5", file: "/files/images/a1b2c3d4e5.png", template: "kol-portrait", summary_vi: "Nữ áo len kem toàn thân", created: 1761800000 }];
  const calls = [];
  const jobs = new Map();
  const streams = new Map(); // id → [res]
  let seq = 0;
  let uploads = 0;
  let optionsHits = 0;
  const ctl = { failMotion: false }; // #227: lượt Phân tích chuyển động lỗi (UI phải hiện nút)
  const OPTIONS = {
    templates: [{ id: "cam-may", name: "Cầm máy che mặt" }, { id: "tao-dang", name: "Tạo dáng từng góc" }],
    props: [{ id: "phone", name: "Điện thoại" }, { id: "camera", name: "Máy ảnh" }],
    backgrounds: [
      { id: "keep", name: "Giữ bối cảnh của ảnh" },
      { id: "phong-ngu", name: "Phòng ngủ: rèm trắng, đèn vàng ấm", prompt: "bedroom" },
      { id: "tuong-kem", name: "Tường trơn màu kem", prompt: "cream wall" },
      { id: "ref", name: "Ảnh nền tham chiếu…" },
    ],
    // #229: Ngẫu nhiên (nhanh) mặc định, Ngẫu nhiên (nâng cao) có gợi ý, rồi các kiểu cố định
    joins: [
      { id: "random", name: "Ngẫu nhiên (nhanh)", dur: 0.3 },
      { id: "random-hf", name: "Ngẫu nhiên (nâng cao)", dur: 0.3, hint: "Đẹp hơn nhưng ghép lâu hơn, ~10 phút (cần HyperFrames)" },
      ...["fade", "dissolve", "fadeblack", "slideleft", "smoothleft", "circleopen", "fade-through", "blur", "flash", "light-leak", "cut"].map((id) => ({ id, name: { fade: "Hòa tan", dissolve: "Tan điểm", fadeblack: "Mờ qua đen", slideleft: "Trượt ngang", smoothleft: "Lướt mượt", circleopen: "Mở vòng", "fade-through": "Tối dần", blur: "Nhòe", flash: "Lóe sáng", "light-leak": "Vệt sáng", cut: "Cắt thẳng" }[id] })),
    ],
    engines: [{ id: "agy", name: "AGY" }, { id: "muse", name: "Muse" }, { id: "aidancing", name: "AIDancing" }, { id: "codex", name: "Codex" }],
    limits: { clip_min: 5, clip_max: 10, clip_default: 6, clips_min: 2, clips_max: 8, total_min: 10, total_max: 40, total_default: 18 },
    extra_field_ui_must_ignore: { x: 1 },
  };
  // trạng thái gộp như showcase.job_status: done | error | running | draft
  const status = (j) => {
    const a = j.assemble?.status;
    const cs = j.clips || [];
    if (["editing", "waiting", "rendering"].includes(a) || cs.some((c) => ["queued", "running"].includes(c.status))) return "running";
    if (a === "done") return "done";
    if (a === "error" || cs.some((c) => c.status === "error")) return "error";
    return "draft";
  };
  const wrap = (j) => ((j.status = status(j)), { job: j });
  const sse = (res, kind, data) => res.write(`event: ${kind}\ndata: ${JSON.stringify(data)}\n\n`);
  const push = (job) => {
    job.rev = (job.rev || 0) + 1;
    for (const res of streams.get(job.id) || []) sse(res, "job", { type: "job", ...wrap(job) });
  };
  const tick = (job) => { // tiến độ ghép: chỉ phần đổi
    for (const res of streams.get(job.id) || []) sse(res, "assemble", { type: "assemble", patch: { status: job.assemble.status, progress: job.assemble.progress } });
  };
  const summary = (j) => ({ id: j.id, created: j.created, updated: j.created, template: j.template, status: status(j), cleaned: Boolean(j.cleaned),
    master: { path: j.master?.path || null, status: j.master?.status }, inputs: { dressed: j.inputs?.dressed || null, person: j.inputs?.person || null },
    assemble: { status: j.assemble?.status, file: j.assemble?.file || null }, prompted: (j.clips || []).some((c) => c.prompt) });
  const n = (j) => Math.min(8, Math.max(2, Math.ceil(j.total / j.clip_sec)));
  const apply = (j, b) => {
    for (const k of ["template", "prop", "background", "total", "clip_sec", "join", "engine"]) if (b[k] !== undefined) j[k] = b[k];
    if (b.note !== undefined) j.master_note = b.note;
    if (b.inputs) j.inputs = { ...j.inputs, ...b.inputs };
  };
  const doCheck = (j) => {
    const bg = j.background?.id || "keep";
    if (j.inputs.person) j.check = { ok: false, reason: "Ghép trang phục, cần tạo ảnh gốc" };
    else if (bg !== "keep") j.check = { ok: false, reason: "Đổi bối cảnh, cần tạo ảnh gốc" };
    else if (j.template === "tao-dang") j.check = { ok: true, reason: "Ảnh đã khớp mẫu, dùng luôn" };
    else j.check = { ok: false, reason: j.prop === "camera" ? "Ảnh chưa cầm máy ảnh che mặt, cần tạo ảnh gốc" : "Ảnh chưa cầm điện thoại che mặt, cần tạo ảnh gốc" };
    if (j.master.status !== "done") j.master = j.check.ok ? { ...j.master, status: "skipped", path: j.inputs.dressed } : { ...j.master, status: "idle", path: "" };
  };
  const later = (ms, fn) => setTimeout(fn, ms);
  const runClips = (j, k) => {
    const todo = j.clips.filter((c) => (k ? c.k === k : c.status !== "done"));
    todo.forEach((c) => Object.assign(c, { status: "queued", error: "", tries: (c.tries || 0) + 1 }));
    push(j);
    todo.forEach((c, i) => {
      later(500 + i * 250, () => (Object.assign(c, { status: "running", started: Date.now() / 1000 }), push(j)));
      later(900 + i * 250, () => { // tiến độ clip: chỉ phần đổi (#233)
        for (const res of streams.get(j.id) || []) sse(res, "clip", { type: "clip", k: c.k, patch: { progress: 50, progress_text: "Đang tạo", status: "running" } });
      });
      later(2600 + i * 400, () => {
        Object.assign(c, { status: "done", file: `/files/showcase/${j.id}/clip-${c.k}.mp4` });
        push(j);
        if (j.clips.every((x) => x.status === "done")) {
          j.assemble = { status: "waiting" };
          push(j);
          later(500, () => ((j.assemble = { status: "rendering", edit_id: "ed1", progress: 0.2 }), push(j)));
          later(900, () => ((j.assemble.progress = 0.4), tick(j)));
          later(1300, () => ((j.assemble = { status: "done", edit_id: "ed1", file: "khoe-do-20261031.mp4" }), push(j)));
        }
      });
    });
  };
  const srv = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    let raw = [];
    req.on("data", (d) => raw.push(d));
    req.on("end", () => {
      raw = Buffer.concat(raw);
      let body = {};
      if ((req.headers["content-type"] || "").includes("json")) try { body = JSON.parse(raw.toString() || "{}"); } catch {}
      const send = (code, b) => (res.writeHead(code, { "Content-Type": "application/json" }), res.end(JSON.stringify(b)));
      if (url.startsWith("/api/showcase")) calls.push({ method: req.method, url, body });
      if (url === "/api/images") return send(200, kho);
      if (url === "/api/images/templates") return send(200, [{ id: "kol-portrait", name: "Chân dung KOL" }]);
      if (url === "/api/uploads" && req.method === "POST") return send(200, { image: `/files/uploads/u${++uploads}.png` });
      if (url.startsWith("/files/") && url.endsWith(".png")) return res.writeHead(200, { "Content-Type": "image/png" }), res.end(fs.readFileSync(png));
      if (url.startsWith("/files/") && url.endsWith(".mp4")) return res.writeHead(200, { "Content-Type": "video/mp4" }), res.end(fs.readFileSync(mp4));
      // lần đầu lỗi như FlowFit đang bật cùng app: UI phải tự tải lại, đủ danh sách bối cảnh
      if (url === "/api/showcase/options") return ++optionsHits === 1 ? send(503, { error: { message: "Dịch vụ FlowFit chưa chạy" } }) : send(200, OPTIONS);
      if (url === "/api/showcase/jobs" && req.method === "GET") return send(200, { jobs: [...jobs.values()].reverse().map(summary) });
      if (url === "/api/showcase/jobs" && req.method === "POST") {
        const id = `sc${++seq}`;
        const j = { id, created: Date.now() / 1000, template: "cam-may", prop: "phone", inputs: {}, background: { id: "keep" }, total: 18, clip_sec: 6, join: "random",
          check: null, master: { status: "idle" }, clips: [], assemble: { status: "idle" }, log: [], unknown_future_field: [1, 2] };
        apply(j, body);
        jobs.set(id, j);
        return send(200, wrap(j));
      }
      const m = url.match(/^\/api\/showcase\/jobs\/([^/]+)(\/.*)?$/);
      if (!m) return send(404, { detail: "Not Found" });
      const j = jobs.get(m[1]);
      if (!j) return send(404, { detail: "job không có" });
      const tail = m[2] || "";
      if (tail === "/stream") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
        sse(res, "job", { type: "job", ...wrap(j) });
        streams.set(j.id, [...(streams.get(j.id) || []), res]);
        res.on("close", () => streams.set(j.id, (streams.get(j.id) || []).filter((x) => x !== res)));
        return;
      }
      if (tail === "" && req.method === "GET") return send(200, wrap(j));
      if (tail === "/check") return apply(j, body), doCheck(j), send(200, wrap(j));
      if (tail === "/master/prompt") {
        // như FlowFit thật: viết ngầm (status writing → idle + prompt qua SSE), trả job
        apply(j, body);
        j.master = { ...j.master, status: "writing", prompt: "" };
        const prompt = j.inputs.person
          ? `OUTFIT SWAP. ref-1 person, ref-2 outfit. ${j.master_note ? `User note: ${j.master_note}. ` : ""}9:16.`
          : `KEEP the person and outfit. Full body, standing, ${j.prop === "camera" ? "camera" : "smartphone"} covering the face. 9:16.`;
        later(400, () => ((j.master = { ...j.master, status: "idle", prompt }), push(j)));
        return send(200, wrap(j));
      }
      if (tail === "/master" && req.method === "POST") {
        j.master = { ...j.master, status: "drawing", engine: body.engine, prompt: body.prompt };
        later(900, () => ((j.master = { ...j.master, status: "done", path: `/files/showcase/${j.id}/master.png` }), push(j)));
        return send(200, wrap(j));
      }
      if (tail === "/master" && req.method === "PUT") return (j.master = { ...j.master, status: "done", path: body.path }), send(200, wrap(j));
      if (tail === "/motion") {
        if (ctl.failMotion) return send(500, { detail: "agy lỗi giả khi phân tích chuyển động" });
        apply(j, body);
        // như FlowFit thật: viết ngầm (motion.status writing → done qua SSE), trả job
        j.motion = { status: "writing", k: body.k || null };
        const titles = ["Bước tới máy", "Khoe tay áo", "Vuốt thân áo", "Chống hông xoay", "Vuốt tóc", "Chữ V", "Kéo vạt", "Kết"];
        later(50, () => {
          if (body.k) j.clips.find((c) => c.k === body.k).prompt = `REWRITE ${body.k}`;
          else j.clips = Array.from({ length: n(j) }, (_, i) => ({ k: i + 1, title: titles[i], prompt: `[0:00–0:02] Starting Pose clip ${i + 1}. Camera Behavior: Static, locked-off. Ending Pose: back to start.`, status: "idle", tries: 0 }));
          j.motion = { status: "done", k: body.k || null };
          push(j);
        });
        return send(200, wrap(j));
      }
      const ck = tail.match(/^\/clips\/(\d+)$/);
      if (ck && req.method === "PUT") return (j.clips.find((c) => c.k === Number(ck[1])).prompt = body.prompt), send(200, wrap(j));
      if (tail === "/clips" && req.method === "POST") return runClips(j, body.k), send(200, wrap(j));
      if (tail === "/assemble") return send(200, wrap(j));
      if (tail === "/cleanup" && req.method === "POST") {
        // #229 như FlowFit thật: bỏ file clip, bản dựng; giữ video cuối + ảnh gốc + prompt
        j.clips.forEach((c) => Object.assign(c, { file: null, url: null, cleaned: true }));
        Object.assign(j.assemble, { edit_id: null, history: [] });
        Object.assign(j, { cleaned: true, cleaned_at: Date.now() / 1000 });
        push(j);
        return send(200, { ...wrap(j), deleted: ["a.mp4"], missing: [] });
      }
      send(404, { detail: "Not Found" });
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, port: srv.address().port, calls, jobs, streams, push, ctl })));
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
        ws.onmessage = (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
          }
        };
        const send = (method, params = {}) =>
          new Promise((resolve, reject) => {
            const n = ++id;
            pending.set(n, { resolve, reject });
            ws.send(JSON.stringify({ id: n, method, params }));
          });
        return { ws, send };
      }
    } catch {}
    await sleep(250);
  }
  throw new Error("không nối được Chrome CDP");
}

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e215-"));
  const fixDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e215-fx-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e215-chrome-"));
  const store = new Store(dataDir);
  store.saveBatchRows([]);
  const engine = {
    keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "",
    startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {},
    async generateVideo() { throw new Error("không chạy Muse trong e2e này"); },
    async redoClip() { throw new Error("không dùng"); },
  };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  const fake = await fakeFlowfit(fixDir);
  fs.copyFileSync(path.join(fixDir, "clip.mp4"), path.join(store.mediaDir, "khoe-do-20261031.mp4")); // video cuối có thật trong Thư viện (#229: file mất thì UI báo)
  server.flowfit = { status: () => ({ running: true, port: fake.port }), start: async () => true, stop: async () => {} };
  const baseUrl = await server.start();
  const cdpPort = await freePort();
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required",
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
  const { ws, send } = await cdpConnect(cdpPort);
  const errors = [], results = [], failed = [];
  const check = async (name, fn) => {
    try { await fn(); results.push(name); console.log(`ok - ${name}`); }
    catch (err) { failed.push(name); console.log(`not ok - ${name}\n  ${String(err.message).split("\n").join("\n  ")}`); }
  };
  try {
    await send("Runtime.enable");
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || "exception");
    });
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.navigate", { url: `${baseUrl}/` });
    const ev = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const waitFor = async (expr, ms = 15000) => {
      const t = Date.now();
      while (Date.now() - t < ms) { if (await ev(`return Boolean(${expr})`).catch(() => false)) return; await sleep(150); }
      throw new Error(`hết giờ chờ: ${expr}`);
    };
    const shot = async (name, full) => {
      if (!OUT) return;
      fs.mkdirSync(OUT, { recursive: true });
      const p = { format: "png" };
      if (full) {
        const h = await ev(`return document.querySelector('#view-batch').scrollHeight`);
        p.captureBeyondViewport = true;
        p.clip = { x: 0, y: 0, width: W, height: Math.max(H, h), scale: 1 };
        await ev(`document.querySelector('#view-batch').style.overflow='visible';document.querySelector('#view-batch').style.height='auto';document.querySelector('.workspace').style.overflow='visible'`);
      }
      const { data } = await send("Page.captureScreenshot", p);
      if (full) await ev(`document.querySelector('#view-batch').style.overflow='';document.querySelector('#view-batch').style.height='';document.querySelector('.workspace').style.overflow=''`);
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
    const visible = (sel) => ev(`const e=document.querySelector(${JSON.stringify(sel)}); return Boolean(e && e.offsetParent!==null && getComputedStyle(e).display!=='none')`);
    const text = (sel) => ev(`return (document.querySelector(${JSON.stringify(sel)})?.textContent||'').trim()`);
    const select = (sel, v) => ev(`const s=document.querySelector(${JSON.stringify(sel)});s.value=${JSON.stringify(v)};s.dispatchEvent(new Event('change',{bubbles:true}))`);
    const last = (re, method) => [...fake.calls].reverse().find((c) => re.test(c.url) && (!method || c.method === method));
    const waitCall = async (re, method, ms = 5000) => {
      const t = Date.now();
      while (Date.now() - t < ms) { const c = last(re, method); if (c) return c; await sleep(100); }
      throw new Error(`không thấy ${method || ""} ${re}`);
    };
    await waitFor(`document.readyState==='complete' && window.EmBongUI && window.ShowcaseView && document.querySelector('[data-dir-mode="showcase"]')`);
    await ev(`document.querySelector('#bulkSetupDrawer')?.classList.remove('collapsed')`);
    await sleep(400);

    const primary = () => text("#scPrimary");
    const why = () => text("#scNextWhy");
    const steps = () => ev(`return Object.fromEntries([...document.querySelectorAll('#scStepper [data-step]')].map(li=>[li.dataset.step, li.querySelector('[data-s]').textContent + (li.classList.contains('is-current') ? '*' : '')]))`);
    // lệnh mới sau mốc n0 (số lệnh khớp trước khi bấm)
    const waitNew = async (re, method, n0, ms = 6000) => {
      const t = Date.now();
      while (Date.now() - t < ms) { const l = calls(re, method); if (l.length > n0) return l[l.length - 1]; await sleep(100); }
      throw new Error(`không thấy lệnh mới ${method || ""} ${re}`);
    };
    const histShown = () => ev(`const p=document.querySelector('.sc-hist-pop'); return getComputedStyle(p).visibility==='visible' && Number(getComputedStyle(p).opacity)>0.5`);
    const calls = (re, method) => fake.calls.filter((c) => re.test(c.url) && (!method || c.method === method));
    const pickKho = async (wrapSel) => {
      await click(`${wrapSel} [data-menu-trigger]`);
      await waitFor(`document.querySelector(${JSON.stringify(wrapSel)}).closest('.menu-wrap.open') || document.querySelector(${JSON.stringify(wrapSel + " .menu-wrap.open")})`);
      await click(`${wrapSel} [data-sc-src="kho"]`);
      await waitFor(`document.querySelector('.kol-pick [data-kp-id="a1b2c3d4e5"]')`);
      await click('.kol-pick [data-kp-id="a1b2c3d4e5"]');
    };
    const noPageHScroll = () => ev(`const v=document.querySelector('#view-batch'); return [document.documentElement.scrollWidth <= innerWidth, v.scrollWidth <= v.clientWidth + 1, document.querySelector('.showcase-body').getBoundingClientRect().right <= innerWidth + 1]`);

    await check("2 chế độ cũ hiện như trước, nút thứ 3 Khoe đồ nhanh có trong Chế độ", async () => {
      const labels = await ev(`return [...document.querySelectorAll('#bulkSetupDrawer [data-dir-mode]')].map(b=>b.textContent.trim())`);
      assert.deepStrictEqual(labels, ["Prompt cố định", "Đạo diễn AI", "Khoe đồ nhanh"]);
      await click('#bulkSetupDrawer [data-dir-mode="prompt"]');
      assert.ok(await visible("#bulkVideoPromptsInput"), "Prompt cố định: ô prompt hiện");
      assert.ok(await visible("#batchTable"), "Prompt cố định: bảng luồng hiện");
      assert.ok(await visible("#btnLoadAndRunBulk"));
      assert.strictEqual(await visible("#showcaseView"), false);
      await shot("01-prompt-co-dinh.png");
      await click('#bulkSetupDrawer [data-dir-mode="director"]');
      assert.ok(await visible("#dirRequestInput"), "Đạo diễn AI: ô Yêu cầu hiện");
      assert.ok(await visible("#dirStoryboard"), "Đạo diễn AI: storyboard hiện");
      assert.ok(await visible("#batchTable"));
      assert.strictEqual(await visible("#bulkVideoPromptsInput"), false);
      assert.strictEqual(await visible("#showcaseView"), false);
      await shot("02-dao-dien-ai.png");
    });

    await check("Khoe đồ nhanh: bố cục mới (thanh bước, Thiết lập gọn, Việc tiếp theo), tùy chọn từ /options", async () => {
      await click('#bulkSetupDrawer [data-dir-mode="showcase"]');
      await waitFor(`document.querySelector('#scBg option[value="phong-ngu"]')`);
      assert.ok(await visible("#showcaseView"));
      for (const sel of ["#batchTable", "#bulkSetupDrawer", "#dirStoryboard", "#btnRunSelectedBatch"]) assert.strictEqual(await visible(sel), false, `${sel} phải ẩn`);
      assert.deepStrictEqual(await steps(), { setup: "chưa*", master: "chưa", motion: "chưa", video: "chưa" });
      assert.strictEqual(await primary(), "Thêm ảnh để bắt đầu");
      assert.ok((await why()).includes("Thêm ảnh đã mặc đồ"));
      assert.strictEqual(await visible("#scEngineWrap"), false, "chưa cần tạo ảnh: không có ô công cụ");
      assert.strictEqual(await histShown(), false, "Lịch sử không còn là thẻ cố định");
      assert.strictEqual(await visible("#scSwapOpts"), false);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('[data-sc-tpl]')].map(b=>[b.dataset.scTpl, b.querySelector('b').textContent, b.querySelector('small').textContent, b.classList.contains('is-active')])`), [
        ["cam-may", "Cầm máy che mặt", "Điện thoại / máy ảnh che mặt, khoe đồ", true],
        ["tao-dang", "Tạo dáng từng góc", "Lộ mặt, xoay khoe đồ", false],
      ]);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scPropChips .sc-chip')].map(b=>b.textContent + (b.classList.contains('is-active')?'*':''))`), ["Điện thoại*", "Máy ảnh"]);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scTotalChips .sc-chip')].map(b=>b.textContent + (b.classList.contains('is-active')?'*':''))`), ["15s", "18s*", "20s", "30s"]);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scSecChips .sc-chip')].map(b=>b.textContent + (b.classList.contains('is-active')?'*':''))`), ["5s", "6s*", "8s"]);
      assert.strictEqual(await text("#scClipN"), "→ 3 clip");
      assert.strictEqual(await ev(`return document.querySelector('#scBg').value`), "keep");
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scJoin option')].map(o=>o.textContent)`), ["Ngẫu nhiên (nhanh)", "Ngẫu nhiên (nâng cao)", "Hòa tan", "Tan điểm", "Mờ qua đen", "Trượt ngang", "Lướt mượt", "Mở vòng", "Tối dần", "Nhòe", "Lóe sáng", "Vệt sáng", "Cắt thẳng"]);
      assert.strictEqual(await ev(`return document.querySelector('#scJoin').value`), "random", "#229: mặc định Ngẫu nhiên (nhanh)");
      assert.strictEqual(await visible("#scJoinHint"), false, "nhanh: không gợi ý");
      // #229: chọn Ngẫu nhiên (nâng cao) thì hiện gợi ý ghép lâu hơn, rồi về nhanh
      await ev(`const s=document.querySelector('#scJoin'); s.value='random-hf'; s.dispatchEvent(new Event('change',{bubbles:true}))`);
      assert.ok(await visible("#scJoinHint"));
      assert.ok((await text("#scJoinHint")).includes("đẹp hơn nhưng ghép lâu hơn, ~10 phút".replace(/^./, "Đ")));
      await shot("03b-chuyen-canh-nang-cao.png");
      await ev(`const s=document.querySelector('#scJoin'); s.value='random'; s.dispatchEvent(new Event('change',{bubbles:true}))`);
      assert.strictEqual(await visible("#scJoinHint"), false);
      assert.strictEqual(await ev(`return document.querySelectorAll('#scClips .showcase-clip').length`), 3);
      // chip thời lượng: 30s / 8s → 4 clip, rồi về 18s / 6s
      await click('[data-sc-total="30"]');
      await click('[data-sc-sec="8"]');
      assert.strictEqual(await text("#scClipN"), "→ 4 clip");
      await click('[data-sc-total="18"]');
      await click('[data-sc-sec="6"]');
      assert.strictEqual(await text("#scClipN"), "→ 3 clip");
      await shot("03-khoe-do-trong.png");
    });

    await check("Chạy các luồng ở chế độ Khoe đồ nhanh: không tạo / chạy luồng cũ", async () => {
      await click("#btnLoadAndRunBulk");
      await sleep(400);
      assert.strictEqual(await ev(`return window.EmBongUI.getRows().length`), 0);
    });

    await check("Ghép trang phục bật: Nhân vật + Trang phục, ngay dưới là Công cụ ghép (mặc định AGY) + Ghi chú ghép", async () => {
      await ev(`const c=document.querySelector('#scSwap');c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}))`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scInputs .showcase-add > span, #scInputs .showcase-slot-label')].map(s=>s.textContent)`), ["Nhân vật", "Trang phục 1"]);
      assert.ok(await visible("#scSwapOpts"));
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scSwapEngine option')].map(o=>o.textContent)`), ["AGY", "Muse", "AIDancing", "Codex"]);
      assert.strictEqual(await ev(`return document.querySelector('#scSwapEngine').value`), "agy");
      assert.strictEqual(await ev(`return document.querySelector('#scNote').placeholder`), "vd giữ túi xách, đổi giày thành sneaker trắng");
      assert.ok(await ev(`const a=document.querySelector('#scInputs').getBoundingClientRect(), b=document.querySelector('#scSwapOpts').getBoundingClientRect(); return b.top >= a.bottom - 1 && b.top - a.bottom < 20`), "ngay dưới các ô ảnh");
      assert.ok((await why()).includes("Thêm ảnh nhân vật"));
      await shot("04-ghep-trang-phuc.png");
      await ev(`const c=document.querySelector('#scSwap');c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}))`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scInputs .showcase-add > span, #scInputs .showcase-slot-label')].map(s=>s.textContent)`), ["Ảnh đã mặc đồ"]);
      assert.strictEqual(await visible("#scSwapOpts"), false);
    });

    let jobId;
    await check("nút chính Thêm ảnh để bắt đầu mở menu nguồn; Kho ảnh → POST /jobs + /check, lý do + Tạo ảnh gốc + ô công cụ (1 ảnh)", async () => {
      await click("#scPrimary");
      await waitFor(`document.querySelector('#scPrimaryWrap.open')`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scPrimaryWrap .menu-item')].map(b=>b.textContent.trim())`), ["Từ máy", "Kho ảnh", "Thư viện", "KOL"]);
      await shot("05-menu-nguon.png");
      await click('#scPrimaryWrap [data-sc-src="kho"]');
      await waitFor(`document.querySelector('.kol-pick [data-kp-id="a1b2c3d4e5"]')`);
      await click('.kol-pick [data-kp-id="a1b2c3d4e5"]');
      await waitFor(`document.querySelector('#scInputs .showcase-slot.is-filled img')`);
      await waitFor(`document.querySelector('#scNextWhy').textContent.includes('Ảnh chưa cầm điện thoại che mặt, cần tạo ảnh gốc')`);
      const create = last(/^\/api\/showcase\/jobs$/, "POST");
      assert.ok(create, "có POST /jobs");
      assert.strictEqual(create.body.inputs.dressed, "/files/uploads/u1.png");
      assert.strictEqual(create.body.template, "cam-may");
      assert.strictEqual(create.body.prop, "phone");
      assert.deepStrictEqual(create.body.background, { id: "keep" });
      assert.strictEqual(create.body.clip_sec, 6);
      assert.strictEqual(create.body.total, 18);
      assert.strictEqual(create.body.join, "random");
      assert.strictEqual(create.body.engine, "agy");
      assert.strictEqual(create.body.note, "", "1 ảnh: không có ghi chú ghép");
      jobId = await ev(`return window.ShowcaseView.state.job.id`);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_showcase_job')`), jobId);
      assert.strictEqual(await primary(), "Tạo ảnh gốc");
      assert.ok(await visible("#scEngineWrap"), "phải tạo ảnh: ô Công cụ ảnh cạnh lý do");
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scEngine option')].map(o=>o.textContent)`), ["AGY", "Muse", "AIDancing", "Codex"]);
      assert.deepStrictEqual(await steps(), { setup: "xong", master: "chưa*", motion: "chưa", video: "chưa" });
      assert.ok(await visible("#scMasterFold"), "có ô gấp Xem / sửa prompt ảnh gốc");
      assert.strictEqual(await ev(`return document.querySelector('#scMasterFold').open`), false, "gấp sẵn");
      await shot("06-can-tao-anh-goc.png");
    });

    await check("đổi đạo cụ / bối cảnh: lý do ở Việc tiếp theo cập nhật theo /check", async () => {
      await click('[data-sc-prop="camera"]');
      await waitFor(`document.querySelector('#scNextWhy').textContent.includes('Ảnh chưa cầm máy ảnh che mặt')`);
      assert.strictEqual(last(/\/check$/).body.prop, "camera");
      await click('[data-sc-prop="phone"]');
      await select("#scBg", "phong-ngu");
      await waitFor(`document.querySelector('#scNextWhy').textContent.includes('Đổi bối cảnh, cần tạo ảnh gốc')`);
      assert.deepStrictEqual(last(/\/check$/).body.background, { id: "phong-ngu" });
      await select("#scBg", "ref");
      await waitFor(`!document.querySelector('#scBgRef').classList.contains('hidden') && document.querySelector('#scBgRef .showcase-slot')`);
      await select("#scBg", "keep");
      await waitFor(`document.querySelector('#scNextWhy').textContent.includes('Ảnh chưa cầm điện thoại che mặt')`);
      assert.strictEqual(await primary(), "Tạo ảnh gốc");
    });

    await check("Tạo ảnh gốc một lần bấm (Codex): AI viết prompt rồi tạo luôn, xong thì TỰ phân tích chuyển động, nút thành Tạo video (3 clip)", async () => {
      await select("#scEngine", "codex");
      assert.strictEqual(await ev(`return document.querySelector('#scMasterPrompt').value`), "");
      const motionsBefore = calls(/\/motion$/).length;
      await click("#scPrimary");
      const mp = await waitCall(/\/master\/prompt$/, "POST");
      assert.strictEqual(mp.body.engine, "codex");
      const m = await waitCall(/\/master$/, "POST");
      assert.strictEqual(m.body.engine, "codex");
      assert.ok(m.body.prompt.includes("smartphone covering the face"), "tạo bằng prompt AI vừa viết");
      await waitFor(`document.querySelector('#scPrimary').textContent.includes('Đang tạo ảnh gốc') && document.querySelector('#scPrimary').disabled`, 3000);
      assert.deepStrictEqual((await steps()).master, "đang*");
      await waitFor(`document.querySelector('#scMasterBox img')?.getAttribute('src').includes('/master.png')`);
      // không bấm gì: tự gọi /motion một lần
      await waitFor(`document.querySelector('#scPrimary').textContent === 'Tạo video (3 clip)'`, 8000);
      assert.strictEqual(calls(/\/motion$/).length - motionsBefore, 1, "tự Phân tích chuyển động đúng 1 lần");
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scClips [data-lbl]')].map(b=>b.textContent)`), ["Clip 01 · 6s", "Clip 02 · 6s", "Clip 03 · 6s"]);
      assert.strictEqual(await ev(`return [...document.querySelectorAll('#scClips textarea')].filter(t=>t.value.includes('Ending Pose')).length`), 3);
      assert.deepStrictEqual(await steps(), { setup: "xong", master: "xong", motion: "xong", video: "chưa*" });
      assert.strictEqual(await visible("#scEngineWrap"), false, "đã có ảnh gốc: ẩn ô công cụ");
      assert.ok(await visible("#scMotion"), "nút phụ Phân tích lại");
      assert.ok(await visible("#scMasterOther"), "nút phụ Dùng ảnh khác làm ảnh gốc");
      assert.ok((await why()).includes("tốn 3 lượt"));
      // không tự chạy Muse: chưa có POST /clips
      await sleep(600);
      assert.strictEqual(calls(/\/clips$/, "POST").length, 0, "Tạo video là bước duyệt của chinhan");
      await shot("07-da-co-prompt.png", true);
    });

    await check("ô gấp prompt ảnh gốc: Viết lại prompt / sửa tay + Tạo lại; không tự phân tích lại", async () => {
      await ev(`document.querySelector('#scMasterFold').open = true`);
      assert.strictEqual(await text("#scMasterWrite"), "Viết lại prompt");
      assert.strictEqual(await text("#scMasterGo"), "Tạo lại");
      const motions = calls(/\/motion$/).length;
      await ev(`const t=document.querySelector('#scMasterPrompt');t.value+=' Clean background.';t.dispatchEvent(new Event('input',{bubbles:true}))`);
      await click("#scMasterGo");
      const m = last(/\/master$/, "POST");
      assert.ok(m.body.prompt.endsWith("Clean background."), "gửi đúng prompt đã sửa");
      await waitFor(`window.ShowcaseView.state.job.master.status==='done' && document.querySelector('#scPrimary').textContent === 'Tạo video (3 clip)'`, 5000);
      await sleep(300);
      assert.strictEqual(calls(/\/motion$/).length, motions);
      await ev(`document.querySelector('#scMasterFold').open = false`);
    });

    await check("sửa prompt clip 02 (Sửa prompt gấp trong thẻ): lưu khi rời ô (PUT /clips/2)", async () => {
      await ev(`document.querySelector('#scClips .showcase-clip[data-k="2"] [data-fold]').open = true`);
      await ev(`const t=document.querySelector('#scClips textarea[data-k="2"]');t.focus();t.value='Clip 2 sửa tay. Ending Pose: back to start.';t.dispatchEvent(new Event('input',{bubbles:true}));t.blur()`);
      const put = await waitCall(/\/clips\/2$/, "PUT");
      assert.strictEqual(put.body.prompt, "Clip 2 sửa tay. Ending Pose: back to start.");
      assert.strictEqual(fake.jobs.get(jobId).clips[1].prompt, put.body.prompt);
      await shot("08-sua-prompt-clip.png", true);
      await ev(`document.querySelector('#scClips .showcase-clip[data-k="2"] [data-fold]').open = false`);
    });

    await check("Viết lại clip 03: POST /motion {k:3}", async () => {
      await click('#scClips [data-sc-rewrite="3"]');
      await waitFor(`document.querySelector('#scClips textarea[data-k="3"]').value==='REWRITE 3'`);
      assert.strictEqual(last(/\/motion$/).body.k, 3);
    });

    await check("Tạo video (3 clip): tiến độ x/3 clip xong · đang tạo…, rồi tự ghép, nút thành Xem video + Mở trong Hậu kỳ + Job mới", async () => {
      await click("#scPrimary");
      assert.deepStrictEqual((await waitCall(/\/clips$/, "POST")).body, {});
      await waitFor(`/^\\d\\/3 clip xong · đang tạo…$/.test(document.querySelector('#scPrimary').textContent)`);
      assert.ok(await ev(`return document.querySelector('#scPrimary').disabled`));
      assert.strictEqual((await steps()).video, "đang*");
      await waitFor(`[...document.querySelectorAll('#scClips [data-st]')].some(s=>/Đang tạo \\d+s/.test(s.textContent))`);
      await shot("09-dang-tao-clip.png", true);
      await waitFor(`document.querySelectorAll('#scClips .showcase-clip[data-status="done"] video').length===3`, 20000);
      const srcs = await ev(`return [...document.querySelectorAll('#scClips video')].map(v=>[v.getAttribute('src'),v.muted,v.loop,v.autoplay])`);
      assert.deepStrictEqual(srcs[0], [`/flowfit/files/showcase/${jobId}/clip-1.mp4`, true, true, true]);
      await waitFor(`/Đang (chờ lượt ghép|ghép video)/.test(document.querySelector('#scPrimary').textContent)`, 8000);
      // #233: sự kiện `assemble` chỉ kèm phần đổi (progress 0,4) vẫn cập nhật nút chính + thẻ Video
      await waitFor(`document.querySelector('#scPrimary').textContent.includes('40%') && document.querySelector('#scFinalStatus').textContent.includes('40%')`, 8000);
      await waitFor(`document.querySelector('#scPrimary').textContent === 'Xem video'`, 8000);
      assert.strictEqual(await ev(`return document.querySelector('#scFinalBox video').getAttribute('src')`), "/v1/media/khoe-do-20261031.mp4");
      assert.ok(await visible("#scNextPost"));
      assert.strictEqual(await ev(`return document.querySelector('#scNextPost').disabled`), false);
      assert.ok(await visible("#scNextNew"));
      assert.ok(await visible("#scNextClean"), "#229: Dọn clip, chỉ giữ video");
      assert.ok(await visible("#scReassemble"), "nút phụ Ghép lại");
      assert.ok((await text("#scFinalStatus")).includes("Đã lưu vào Thư viện"));
      assert.deepStrictEqual(await steps(), { setup: "xong", master: "xong", motion: "xong", video: "xong*" });
      await sleep(500);
      await shot("10-video-hoan-chinh.png", true);
      await ev(`document.documentElement.setAttribute('data-theme','dark')`);
      await sleep(300);
      await shot("11-video-hoan-chinh-toi.png", true);
      await ev(`document.documentElement.removeAttribute('data-theme')`);
    });

    await check("1280×800: không cuộn ngang cả trang, nút chính trong màn hình", async () => {
      await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      await sleep(400);
      assert.deepStrictEqual(await noPageHScroll(), [true, true, true]);
      assert.ok(await ev(`const r=document.querySelector('#scPrimary').getBoundingClientRect(); return r.right <= innerWidth && r.width > 60`));
      assert.ok(await ev(`const r=document.querySelector('.showcase-final').getBoundingClientRect(); return r.right <= innerWidth`), "3 clip: cả hàng vừa màn 1280");
      if (OUT) {
        fs.mkdirSync(OUT, { recursive: true });
        const { data } = await send("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(path.join(OUT, "12-1280x800.png"), Buffer.from(data, "base64"));
      }
      await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
      await sleep(200);
    });

    await check("mở lại tab: job khôi phục; Lịch sử là nút bật ra danh sách, bấm job thì mở lại", async () => {
      await send("Page.reload");
      await waitFor(`document.readyState==='complete' && window.ShowcaseView && window.ShowcaseView.state.job`);
      assert.strictEqual(await ev(`return window.ShowcaseView.state.job.id`), jobId);
      assert.ok(await visible("#showcaseView"), "chế độ giữ nguyên sau khi tải lại");
      await waitFor(`document.querySelector('#scPrimary').textContent === 'Xem video'`);
      assert.strictEqual(await histShown(), false);
      await click("#scHistBtn");
      await waitFor(`document.querySelector('#scHistWrap.open') && document.querySelectorAll('#scHistory [data-sc-job]').length===1`);
      await sleep(250);
      assert.ok(await histShown());
      assert.ok((await text("#scHistory")).includes("Đã xong"));
      await shot("13-lich-su.png");
      await click("#scNew");
      assert.strictEqual(await ev(`return window.ShowcaseView.state.job`), null);
      assert.strictEqual(await primary(), "Thêm ảnh để bắt đầu");
      await click("#scHistBtn");
      await waitFor(`document.querySelector('#scHistWrap.open')`);
      await click(`#scHistory [data-sc-job="${jobId}"]`);
      await waitFor(`window.ShowcaseView.state.job?.id===${JSON.stringify(jobId)} && document.querySelectorAll('#scClips video').length===3`);
      assert.strictEqual(await ev(`return document.querySelector('#scHistWrap').classList.contains('open')`), false, "chọn job thì đóng ô Lịch sử");
    });

    await check("#229: Dọn clip, chỉ giữ video: hỏi lại, rồi thẻ clip Đã dọn, video giữ nguyên, Thử lại / Ghép lại / Hậu kỳ tắt", async () => {
      const id = "sc-clean";
      const files = [1, 2, 3].map((k) => `/files/showcase/${id}/clip-${k}.mp4`);
      fake.jobs.set(id, { id, created: Date.now() / 1000, template: "cam-may", prop: "phone", inputs: { dressed: "/files/uploads/u1.png" }, background: { id: "keep" }, total: 18, clip_sec: 6, join: "random",
        check: { ok: true, reason: "ok" }, master: { status: "done", path: "/files/uploads/u1.png" }, log: [],
        clips: files.map((f, i) => ({ k: i + 1, title: `Clip ${i + 1}`, prompt: `prompt ${i + 1}`, status: "done", file: f, tries: 1 })),
        assemble: { status: "done", edit_id: "ed9", file: "khoe-do-20261031.mp4", history: [] } });
      await ev(`window.ShowcaseView.openJob('${id}')`);
      await waitFor(`document.querySelector('#scPrimary').textContent === 'Xem video' && document.querySelectorAll('#scClips video').length===3`);
      assert.ok(await visible("#scNextClean"));
      await ev(`window.__conf = []; window.confirm = (m) => (window.__conf.push(m), window.__confOk)`);
      const before = fake.calls.length;
      await ev(`window.__confOk = false`);
      await click("#scNextClean");
      await sleep(300);
      assert.ok(!fake.calls.slice(before).some((c) => /\/cleanup$/.test(c.url)), "bấm Hủy: không dọn");
      const msg = await ev(`return window.__conf[0]`);
      assert.ok(msg.includes("Xóa 3 clip") && msg.includes("khoe-do-20261031.mp4") && msg.includes("Không hoàn tác"), msg);
      await ev(`window.__confOk = true`);
      await click("#scNextClean");
      await waitCall(/\/jobs\/sc-clean\/cleanup$/, "POST");
      await waitFor(`window.ShowcaseView.state.job.cleaned === true && document.querySelectorAll('#scClips video').length===0`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scClips [data-st]')].map(s=>s.textContent)`), ["Đã dọn", "Đã dọn", "Đã dọn"]);
      assert.strictEqual(await ev(`return document.querySelector('#scFinalBox video').getAttribute('src')`), "/v1/media/khoe-do-20261031.mp4");
      assert.strictEqual(await visible("#scNextClean"), false);
      assert.strictEqual(await visible("#scNextPost"), false, "bản dựng đã xoá: ẩn Mở trong Hậu kỳ");
      assert.strictEqual(await visible("#scOpenPost"), false);
      assert.strictEqual(await visible("#scReassemble"), false);
      assert.ok(await ev(`return [...document.querySelectorAll('#scClips [data-sc-clip]')].every(b=>b.disabled && b.title.includes('Đã dọn clip'))`));
      assert.ok((await why()).includes("Đã dọn clip"));
      await shot("12b-da-don-clip.png", true);
      // job cũ chinhan dọn tay (file clip không còn trong Thư viện): thẻ báo Không còn file, không khung phát hỏng
      const id2 = "sc-gone";
      fake.jobs.set(id2, { ...fake.jobs.get(id), id: id2, cleaned: false,
        clips: [1, 2, 3].map((k) => ({ k, title: `Clip ${k}`, prompt: `prompt ${k}`, status: "done", file: `khoe-do-gone-c${k}-t1.mp4`, tries: 1 })),
        assemble: { status: "done", edit_id: "ed8", file: "khoe-do-20261031.mp4", history: [] } });
      await ev(`window.ShowcaseView.openJob('${id2}')`);
      await waitFor(`[...document.querySelectorAll('#scClips .showcase-frame')].filter(f=>f.textContent.includes('Không còn file video')).length===3`, 8000);
      assert.strictEqual(await ev(`return document.querySelectorAll('#scClips video').length`), 0);
      assert.ok(await visible("#scNextClean"), "vẫn dọn được job đã mất file");
      await ev(`window.ShowcaseView.openJob('${jobId}')`);
      await waitFor(`window.ShowcaseView.state.job?.id===${JSON.stringify(jobId)} && document.querySelectorAll('#scClips video').length===3`);
    });

    await check("#222: Muse từ chối (đỏ) / giới hạn lượt (vàng) / lỗi tải hiện nguyên văn; nút chính tạo lại clip chưa xong", async () => {
      const j = fake.jobs.get(jobId);
      Object.assign(j.clips[0], { status: "error", file: "", error_kind: "refused", error: 'Muse từ chối: "Mình chưa làm được video này". Chỉnh ảnh gốc (vd đổi trang phục kín hơn) rồi bấm Thử lại' });
      Object.assign(j.clips[1], { status: "error", file: "", error_kind: "limit", error: 'Muse báo giới hạn lượt, thử lại sau: "已达到上限". Muse đang giới hạn lượt, thử lại sau ít phút' });
      Object.assign(j.clips[2], { status: "error", file: "", error_kind: null, error: "Muse tạo xong nhưng tải về lỗi, bấm Thử lại" });
      fake.push(j);
      const st = (k) => `document.querySelector('#scClips .showcase-clip[data-k="${k}"] [data-st]')`;
      await waitFor(`${st(1)}.classList.contains('refused') && ${st(2)}.classList.contains('limit')`);
      assert.strictEqual(await ev(`return ${st(1)}.textContent`), 'Muse từ chối: "Mình chưa làm được video này". Chỉnh ảnh gốc (vd đổi trang phục kín hơn) rồi bấm Thử lại');
      assert.strictEqual(await ev(`return ${st(2)}.textContent`), 'Muse báo giới hạn lượt, thử lại sau: "已达到上限". Muse đang giới hạn lượt, thử lại sau ít phút');
      assert.strictEqual(await ev(`return ${st(3)}.textContent`), "Lỗi: Muse tạo xong nhưng tải về lỗi, bấm Thử lại");
      assert.ok(await ev(`return ${st(1)}.classList.contains('bad') && !!${st(1)}.querySelector('svg, i')`), "từ chối: đỏ + icon");
      assert.ok(await ev(`return getComputedStyle(${st(2)}).backgroundColor !== getComputedStyle(${st(1)}).backgroundColor`), "giới hạn lượt khác màu từ chối");
      assert.strictEqual(await ev(`return document.querySelectorAll('#scClips [data-sc-clip]').length`), 3, "mỗi thẻ lỗi có Thử lại");
      await waitFor(`document.querySelector('#scPrimary').textContent === 'Tạo video (3 clip)'`);
      assert.ok((await why()).includes("3 clip lỗi"));
      assert.strictEqual((await steps()).video, "lỗi*");
      await shot("14-muse-tu-choi.png", true);
    });

    await check("Ghép trang phục: Công cụ ghép + Ghi chú ghép gửi lên FlowFit, Tạo ảnh gốc chờ AI viết ngầm rồi tạo", async () => {
      await click("#scNew");
      await ev(`const c=document.querySelector('#scSwap');c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}))`);
      await select("#scSwapEngine", "aidancing");
      await ev(`const n=document.querySelector('#scNote');n.value='giữ túi xách, đổi giày thành sneaker trắng';n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}))`);
      await pickKho('#scInputs .showcase-slot[data-slot-name="person"]');
      await waitFor(`document.querySelector('#scInputs .showcase-slot[data-slot-name="person"].is-filled')`);
      await pickKho('#scInputs .showcase-slot.is-empty[data-slot-name="outfit"]');
      await waitFor(`window.ShowcaseView.state.job && window.ShowcaseView.state.job.id !== ${JSON.stringify(jobId)} && document.querySelector('#scNextWhy').textContent.includes('Ghép trang phục, cần tạo ảnh gốc')`);
      const create = last(/^\/api\/showcase\/jobs$/, "POST");
      assert.ok(create.body.inputs.person && create.body.inputs.outfits.length === 1, JSON.stringify(create.body));
      assert.strictEqual(create.body.note, "giữ túi xách, đổi giày thành sneaker trắng");
      assert.strictEqual(create.body.engine, "aidancing", "create");
      const jid = await ev(`return window.ShowcaseView.state.job.id`);
      assert.notStrictEqual(jid, jobId);
      assert.strictEqual(fake.jobs.get(jid).master_note, "giữ túi xách, đổi giày thành sneaker trắng");
      assert.strictEqual(await visible("#scEngineWrap"), false, "ghép: công cụ chọn ở Thiết lập, không lặp ở Việc tiếp theo");
      assert.strictEqual(await primary(), "Tạo ảnh gốc");
      await shot("15-ghep-can-tao.png");
      // đổi ghi chú: lưu vào job (gửi kèm /check)
      await ev(`const n=document.querySelector('#scNote');n.value='giữ túi xách';n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}))`);
      const t0 = Date.now();
      while (fake.jobs.get(jid).master_note !== "giữ túi xách" && Date.now() - t0 < 3000) await sleep(100);
      assert.strictEqual(fake.jobs.get(jid).master_note, "giữ túi xách");
      const nP = calls(/\/master\/prompt$/, "POST").length, nM = calls(/\/master$/, "POST").length;
      await click("#scPrimary");
      const mp = await waitNew(/\/master\/prompt$/, "POST", nP);
      assert.ok(mp.url.includes(jid));
      assert.strictEqual(mp.body.note, "giữ túi xách");
      await waitFor(`document.querySelector('#scPrimary').textContent.includes('AI đang viết prompt ảnh gốc')`, 3000);
      const m = await waitNew(/\/master$/, "POST", nM);
      assert.ok(m.url.includes(jid));
      assert.strictEqual(m.body.engine, "aidancing", "draw " + JSON.stringify(fake.jobs.get(jid).master));
      assert.ok(m.body.prompt.includes("User note: giữ túi xách"), "prompt AI viết (có ghi chú) được dùng để tạo");
      await waitFor(`document.querySelector('#scMasterBox img')?.getAttribute('src').includes('/master.png')`);
      await waitFor(`document.querySelector('#scPrimary').textContent === 'Tạo video (3 clip)'`, 8000);
    });

    await check("mẫu Tạo dáng: ảnh khớp → bỏ qua ảnh gốc, tự phân tích; phân tích lỗi thì hiện nút Phân tích chuyển động", async () => {
      await click("#scNew");
      await ev(`const c=document.querySelector('#scSwap');c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}))`);
      await click('[data-sc-tpl="tao-dang"]');
      assert.strictEqual(await visible("#scPropField"), false, "mẫu B không có Đạo cụ");
      fake.ctl.failMotion = true;
      const before = calls(/\/motion$/).length;
      await pickKho("#scInputs");
      await waitFor(`document.querySelector('#scMasterBox img')`); // ảnh vào thành ảnh gốc (skipped)
      await waitFor(`document.querySelector('#scPrimary').textContent === 'Phân tích chuyển động'`, 6000);
      assert.strictEqual(calls(/\/motion$/).length - before, 1, "tự gọi một lần, lỗi thì không gọi lại");
      await sleep(500);
      assert.strictEqual(calls(/\/motion$/).length - before, 1);
      assert.strictEqual(await visible("#scEngineWrap"), false, "ảnh đã khớp: không có ô công cụ");
      assert.strictEqual(await visible("#scMasterFold"), false);
      const s = await steps();
      assert.strictEqual(s.master, "bỏ qua");
      assert.strictEqual(await text("#scMasterBadge"), "Ảnh vào");
      await shot("16-phan-tich-loi.png");
      fake.ctl.failMotion = false;
      await click("#scPrimary");
      await waitFor(`document.querySelector('#scPrimary').textContent === 'Tạo video (3 clip)'`, 6000);
      assert.strictEqual((await steps()).motion, "xong");
    });

    await check("Job mới: bối cảnh về Giữ bối cảnh của ảnh, ô ảnh trống, ghi chú trống", async () => {
      await select("#scBg", "phong-ngu");
      await click("#scNew");
      await waitFor(`document.querySelector('#scBg').value === 'keep'`);
      assert.strictEqual(await primary(), "Thêm ảnh để bắt đầu");
      assert.strictEqual(await ev(`return document.querySelector('#scNote').value`), "");
      assert.deepStrictEqual(await steps(), { setup: "chưa*", master: "chưa", motion: "chưa", video: "chưa" });
    });

    await check("về Prompt cố định: bảng luồng cũ hiện lại, Khoe đồ nhanh ẩn", async () => {
      await click('#showcaseView [data-dir-mode="prompt"]');
      assert.ok(await visible("#batchTable"));
      assert.ok(await visible("#bulkVideoPromptsInput"));
      assert.strictEqual(await visible("#showcaseView"), false);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_dir_mode')`), "prompt");
      await click('#bulkSetupDrawer [data-dir-mode="director"]');
      assert.ok(await visible("#dirStoryboard"));
      assert.strictEqual(await visible("#showcaseView"), false);
      await click('#bulkSetupDrawer [data-dir-mode="prompt"]');
    });

    await check("không lỗi JS trên trang", async () => { assert.deepStrictEqual(errors, []); });
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    for (const list of fake.streams.values()) list.forEach((r) => r.end());
    await server.stop();
    fake.srv.close();
    await sleep(300);
    for (const d of [dataDir, fixDir, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log(`# pass ${results.length} · fail ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => { console.error(`not ok - ${err.stack || err.message}`); process.exit(1); });
