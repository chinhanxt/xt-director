// e2e #215: Sản xuất · chế độ "Khoe đồ nhanh" (docs/PLAN-khoe-do-nhanh.md §2, §3, §5.1).
// Chạy: flock /tmp/embong-heavy.lock node test/e2e/showcase-ui.e2e.js [thư-mục-ảnh]
// Server riêng cổng ngẫu nhiên + dữ liệu tạm, Chrome headless CDP. FlowFit GIẢ trong test phục vụ các route /api/showcase
// và đẩy trạng thái job qua SSE. Không gọi Muse / agy / Google.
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
  const OPTIONS = {
    templates: [{ id: "cam-may", name: "Cầm máy che mặt" }, { id: "tao-dang", name: "Tạo dáng từng góc" }],
    props: [{ id: "phone", name: "Điện thoại" }, { id: "camera", name: "Máy ảnh" }],
    backgrounds: [
      { id: "keep", name: "Giữ bối cảnh của ảnh" },
      { id: "phong-ngu", name: "Phòng ngủ: rèm trắng, đèn vàng ấm", prompt: "bedroom" },
      { id: "tuong-kem", name: "Tường trơn màu kem", prompt: "cream wall" },
      { id: "ref", name: "Ảnh nền tham chiếu…" },
    ],
    joins: ["random", "fade", "fade-through", "blur", "flash", "light-leak", "cut"].map((id) => ({ id, name: { random: "Ngẫu nhiên", fade: "Hòa tan", "fade-through": "Tối dần", blur: "Nhòe", flash: "Lóe sáng", "light-leak": "Vệt sáng", cut: "Cắt thẳng" }[id] })),
    limits: { clip_min: 5, clip_max: 10, clips_min: 2, clips_max: 8 },
    extra_field_ui_must_ignore: { x: 1 },
  };
  const push = (job) => {
    job.rev = (job.rev || 0) + 1;
    for (const res of streams.get(job.id) || []) res.write(`event: job\ndata: ${JSON.stringify(job)}\n\n`);
  };
  const n = (j) => Math.min(8, Math.max(2, Math.ceil(j.total / j.clip_sec)));
  const apply = (j, b) => {
    for (const k of ["template", "prop", "background", "total", "clip_sec", "join"]) if (b[k] !== undefined) j[k] = b[k];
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
      later(2600 + i * 400, () => {
        Object.assign(c, { status: "done", file: `/files/showcase/${j.id}/clip-${c.k}.mp4` });
        push(j);
        if (j.clips.every((x) => x.status === "done")) {
          j.assemble = { status: "waiting" };
          push(j);
          later(500, () => ((j.assemble = { status: "rendering", edit_id: "ed1", progress: 0.4 }), push(j)));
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
      if (url === "/api/showcase/jobs" && req.method === "GET") return send(200, { jobs: [...jobs.values()].reverse() });
      if (url === "/api/showcase/jobs" && req.method === "POST") {
        const id = `sc${++seq}`;
        const j = { id, created: Date.now() / 1000, template: "cam-may", prop: "phone", inputs: {}, background: { id: "keep" }, total: 18, clip_sec: 6, join: "random",
          check: null, master: { status: "idle" }, clips: [], assemble: { status: "idle" }, log: [], unknown_future_field: [1, 2] };
        apply(j, body);
        jobs.set(id, j);
        return send(200, j);
      }
      const m = url.match(/^\/api\/showcase\/jobs\/([^/]+)(\/.*)?$/);
      if (!m) return send(404, { detail: "Not Found" });
      const j = jobs.get(m[1]);
      if (!j) return send(404, { detail: "job không có" });
      const tail = m[2] || "";
      if (tail === "/stream") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
        res.write(`event: job\ndata: ${JSON.stringify(j)}\n\n`);
        streams.set(j.id, [...(streams.get(j.id) || []), res]);
        res.on("close", () => streams.set(j.id, (streams.get(j.id) || []).filter((x) => x !== res)));
        return;
      }
      if (tail === "" && req.method === "GET") return send(200, j);
      if (tail === "/check") return apply(j, body), doCheck(j), send(200, j);
      if (tail === "/master/prompt") {
        apply(j, body);
        j.master = { ...j.master, prompt: `KEEP the person and outfit. Full body, standing, ${j.prop === "camera" ? "camera" : "smartphone"} covering the face. 9:16.` };
        return send(200, { prompt: j.master.prompt }); // trả {prompt} (không phải job): UI phải chịu được
      }
      if (tail === "/master" && req.method === "POST") {
        j.master = { ...j.master, status: "drawing", engine: body.engine, prompt: body.prompt };
        later(900, () => ((j.master = { ...j.master, status: "done", path: `/files/showcase/${j.id}/master.png` }), push(j)));
        return send(200, j);
      }
      if (tail === "/master" && req.method === "PUT") return (j.master = { ...j.master, status: "done", path: body.path }), send(200, j);
      if (tail === "/motion") {
        apply(j, body);
        const titles = ["Bước tới máy", "Khoe tay áo", "Vuốt thân áo", "Chống hông xoay", "Vuốt tóc", "Chữ V", "Kéo vạt", "Kết"];
        if (body.k) j.clips.find((c) => c.k === body.k).prompt = `REWRITE ${body.k}`;
        else j.clips = Array.from({ length: n(j) }, (_, i) => ({ k: i + 1, title: titles[i], prompt: `[0:00–0:02] Starting Pose clip ${i + 1}. Camera Behavior: Static, locked-off. Ending Pose: back to start.`, status: "idle", tries: 0 }));
        later(50, () => push(j));
        return send(200, { ok: true }); // trả không phải job: UI lấy lại qua SSE / GET
      }
      const ck = tail.match(/^\/clips\/(\d+)$/);
      if (ck && req.method === "PUT") return (j.clips.find((c) => c.k === Number(ck[1])).prompt = body.prompt), send(200, j);
      if (tail === "/clips" && req.method === "POST") return runClips(j, body.k), send(200, j);
      if (tail === "/assemble") return send(200, j);
      send(404, { detail: "Not Found" });
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, port: srv.address().port, calls, jobs, streams, push })));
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

    await check("chọn Khoe đồ nhanh: ẩn bảng luồng cũ, hiện #showcaseView, tùy chọn từ /options", async () => {
      await click('#bulkSetupDrawer [data-dir-mode="showcase"]');
      await waitFor(`document.querySelector('#scBg option[value="phong-ngu"]')`);
      assert.ok(await visible("#showcaseView"));
      for (const sel of ["#batchTable", "#bulkSetupDrawer", "#dirStoryboard", "#btnRunSelectedBatch"]) assert.strictEqual(await visible(sel), false, `${sel} phải ẩn`);
      assert.strictEqual(await ev(`return document.querySelector('#scBg').value`), "keep");
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scJoin option')].map(o=>o.textContent)`), ["Ngẫu nhiên", "Hòa tan", "Tối dần", "Nhòe", "Lóe sáng", "Vệt sáng", "Cắt thẳng"]);
      assert.strictEqual(await ev(`return document.querySelector('#scJoin').value`), "random", "#221: mặc định Ngẫu nhiên");
      assert.strictEqual(await ev(`return document.querySelector('#scTotal').value`), "18");
      assert.strictEqual(await ev(`return document.querySelector('#scTotal').max`), "40");
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scEngine option')].map(o=>o.textContent)`), ["AGY", "Muse", "AIDancing", "Codex"]);
      assert.strictEqual(await ev(`return document.querySelector('#scClipSec').value`), "6");
      assert.strictEqual(await text("#scClipN"), "→ 3 clip");
      assert.strictEqual(await ev(`return document.querySelectorAll('#scClips .showcase-clip').length`), 3);
      assert.ok(await visible("#scPropField"), "Đạo cụ hiện ở mẫu Cầm máy che mặt");
      assert.ok(await ev(`return document.querySelector('#scRunAll').disabled`));
      assert.ok((await text("#scRunWhy")).includes("Cần ảnh gốc"));
      await shot("03-khoe-do-trong.png");
    });

    await check("Chạy các luồng ở chế độ Khoe đồ nhanh: không tạo / chạy luồng cũ", async () => {
      await click("#btnLoadAndRunBulk");
      await sleep(400);
      assert.strictEqual(await ev(`return window.EmBongUI.getRows().length`), 0);
    });

    await check("Ghép trang phục: ô Nhân vật + Trang phục; tắt thì về 1 ô Ảnh đã mặc đồ", async () => {
      await ev(`const c=document.querySelector('#scSwap');c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}))`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scInputs .showcase-add > span, #scInputs .showcase-slot-label')].map(s=>s.textContent)`), ["Nhân vật", "Trang phục 1"]);
      await ev(`const c=document.querySelector('#scSwap');c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}))`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scInputs .showcase-add > span, #scInputs .showcase-slot-label')].map(s=>s.textContent)`), ["Ảnh đã mặc đồ"]);
    });

    let jobId;
    await check("thêm ảnh từ Kho ảnh: POST /jobs + /check, lý do hiện ở bước 5", async () => {
      await click('#scInputs [data-menu-trigger]');
      await waitFor(`document.querySelector('#scInputs .menu-wrap.open')`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scInputs .menu-wrap.open .menu-item')].map(b=>b.textContent.trim())`), ["Từ máy", "Kho ảnh", "Thư viện", "KOL"]);
      await shot("04-menu-nguon.png");
      await click('#scInputs [data-sc-src="kho"]');
      await waitFor(`document.querySelector('.kol-pick [data-kp-id="a1b2c3d4e5"]')`);
      await click('.kol-pick [data-kp-id="a1b2c3d4e5"]');
      await waitFor(`document.querySelector('#scInputs .showcase-slot.is-filled img')`);
      await waitFor(`document.querySelector('#scCheck').textContent.includes('Ảnh chưa cầm điện thoại che mặt, cần tạo ảnh gốc')`);
      const create = last(/^\/api\/showcase\/jobs$/, "POST");
      assert.ok(create, "có POST /jobs");
      assert.strictEqual(create.body.inputs.dressed, "/files/uploads/u1.png");
      assert.strictEqual(create.body.template, "cam-may");
      assert.strictEqual(create.body.prop, "phone");
      assert.deepStrictEqual(create.body.background, { id: "keep" });
      assert.strictEqual(create.body.clip_sec, 6);
      assert.strictEqual(create.body.total, 18);
      assert.strictEqual(create.body.join, "random");
      jobId = await ev(`return window.ShowcaseView.state.job.id`);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_showcase_job')`), jobId);
      await shot("05-anh-vao-chua-khop.png");
    });

    await check("đổi mẫu / đạo cụ / bối cảnh: lý do cập nhật theo /check", async () => {
      await click('[data-sc-tpl="tao-dang"]');
      await waitFor(`document.querySelector('#scCheck').textContent.includes('Ảnh đã khớp mẫu, dùng luôn')`);
      assert.strictEqual(await visible("#scPropField"), false, "mẫu B không có Đạo cụ");
      await waitFor(`document.querySelector('#scMasterBox img')`); // ảnh vào thành ảnh gốc (skipped)
      assert.strictEqual(last(/\/check$/).body.template, "tao-dang");
      await shot("06-mau-b-khop.png");
      await click('[data-sc-tpl="cam-may"]');
      await select("#scProp", "camera");
      await waitFor(`document.querySelector('#scCheck').textContent.includes('Ảnh chưa cầm máy ảnh che mặt')`);
      await select("#scProp", "phone");
      await select("#scBg", "phong-ngu");
      await waitFor(`document.querySelector('#scCheck').textContent.includes('Đổi bối cảnh, cần tạo ảnh gốc')`);
      assert.deepStrictEqual(last(/\/check$/).body.background, { id: "phong-ngu" });
      await select("#scBg", "ref");
      await waitFor(`!document.querySelector('#scBgRef').classList.contains('hidden') && document.querySelector('#scBgRef .showcase-slot')`);
      await select("#scBg", "keep");
      await waitFor(`document.querySelector('#scCheck').textContent.includes('Ảnh chưa cầm điện thoại che mặt')`);
      assert.ok(await ev(`return document.querySelector('#scMotion').disabled`), "chưa có ảnh gốc: Phân tích khóa");
      assert.ok((await text("#scMotionWhy")).includes("Cần ảnh gốc"));
    });

    await check("Viết prompt + Tạo ảnh gốc (Codex): ảnh gốc hiện bên phải qua SSE", async () => {
      await select("#scEngine", "codex");
      await click("#scMasterWrite");
      await waitFor(`document.querySelector('#scMasterPrompt').value.includes('smartphone covering the face')`);
      await ev(`const t=document.querySelector('#scMasterPrompt');t.value+=' Clean background.';t.dispatchEvent(new Event('input',{bubbles:true}))`);
      await click("#scMasterGo");
      const m = last(/\/master$/, "POST");
      assert.strictEqual(m.body.engine, "codex");
      assert.ok(m.body.prompt.endsWith("Clean background."), "gửi đúng prompt đã sửa");
      await waitFor(`document.querySelector('#scMasterBox img')?.getAttribute('src').includes('/master.png')`);
      assert.ok((await text("#scMasterGo")).includes("Tạo lại"));
      assert.strictEqual(await ev(`return document.querySelector('#scMotion').disabled`), false);
    });

    await check("Phân tích chuyển động: 3 prompt vào 3 thẻ clip, Tạo tất cả mở khóa", async () => {
      await click("#scMotion");
      await waitFor(`[...document.querySelectorAll('#scClips textarea')].filter(t=>t.value.includes('Ending Pose')).length===3`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#scClips [data-lbl]')].map(b=>b.textContent)`), ["Clip 01 · 6s", "Clip 02 · 6s", "Clip 03 · 6s"]);
      await waitFor(`!document.querySelector('#scRunAll').disabled`);
      await shot("07-da-phan-tich.png", true);
    });

    await check("sửa prompt clip 02: lưu khi rời ô (PUT /clips/2)", async () => {
      await ev(`const t=document.querySelector('#scClips textarea[data-k="2"]');t.focus();t.value='Clip 2 sửa tay. Ending Pose: back to start.';t.dispatchEvent(new Event('input',{bubbles:true}));t.blur()`);
      const put = await waitCall(/\/clips\/2$/, "PUT");
      assert.strictEqual(put.body.prompt, "Clip 2 sửa tay. Ending Pose: back to start.");
      assert.strictEqual(fake.jobs.get(jobId).clips[1].prompt, put.body.prompt);
    });

    await check("Viết lại clip 03: POST /motion {k:3}", async () => {
      await click('#scClips [data-sc-rewrite="3"]');
      await waitFor(`document.querySelector('#scClips textarea[data-k="3"]').value==='REWRITE 3'`);
      assert.strictEqual(last(/\/motion$/).body.k, 3);
    });

    await check("Tạo tất cả: thẻ clip đổi trạng thái chờ / đang tạo / xong, rồi tự ghép và video hoàn chỉnh hiện", async () => {
      await click("#scRunAll");
      assert.deepStrictEqual((await waitCall(/\/clips$/, "POST")).body, {});
      await waitFor(`document.querySelector('#scClips .showcase-clip[data-status="queued"], #scClips .showcase-clip[data-status="running"]')`);
      await waitFor(`[...document.querySelectorAll('#scClips [data-st]')].some(s=>/Đang tạo \\d+s/.test(s.textContent))`);
      await shot("08-dang-tao-clip.png", true);
      await waitFor(`document.querySelectorAll('#scClips .showcase-clip[data-status="done"] video').length===3`, 20000);
      const srcs = await ev(`return [...document.querySelectorAll('#scClips video')].map(v=>[v.getAttribute('src'),v.muted,v.loop,v.autoplay])`);
      assert.deepStrictEqual(srcs[0], [`/flowfit/files/showcase/${jobId}/clip-1.mp4`, true, true, true]);
      await waitFor(`document.querySelector('#scFinalStatus').textContent.includes('Đang chờ lượt ghép') || document.querySelector('#scFinalStatus').textContent.includes('Đang ghép')`, 8000);
      await waitFor(`document.querySelector('#scFinalStatus').textContent.includes('Đã lưu vào Thư viện')`, 8000);
      assert.strictEqual(await ev(`return document.querySelector('#scFinalBox video').getAttribute('src')`), "/v1/media/khoe-do-20261031.mp4");
      assert.strictEqual(await ev(`return document.querySelector('#scOpenPost').disabled`), false);
      assert.ok((await text("#scRunWhy")).includes("Mọi clip đã xong"));
      await sleep(500);
      await shot("09-video-hoan-chinh.png", true);
    });

    await check("mở lại tab (tải lại trang): job khôi phục từ localStorage, Lịch sử có job", async () => {
      await send("Page.reload");
      await waitFor(`document.readyState==='complete' && window.ShowcaseView && window.ShowcaseView.state.job`);
      assert.strictEqual(await ev(`return window.ShowcaseView.state.job.id`), jobId);
      assert.ok(await visible("#showcaseView"), "chế độ giữ nguyên sau khi tải lại");
      await waitFor(`document.querySelector('#scFinalStatus').textContent.includes('Đã lưu vào Thư viện')`);
      await waitFor(`document.querySelectorAll('#scHistory [data-sc-job]').length===1`);
      assert.ok((await text("#scHistory")).includes("Đã xong"));
      await click("#scNew");
      assert.strictEqual(await ev(`return window.ShowcaseView.state.job`), null);
      await click(`#scHistory [data-sc-job="${jobId}"]`);
      await waitFor(`window.ShowcaseView.state.job?.id===${JSON.stringify(jobId)} && document.querySelectorAll('#scClips video').length===3`);
    });

    await check("#222: Muse từ chối / giới hạn lượt hiện nguyên văn + cách xử lý, không có chữ Lỗi:", async () => {
      const j = fake.jobs.get(jobId);
      Object.assign(j.clips[0], { status: "error", file: "", error_kind: "refused", error: 'Muse từ chối: "Mình chưa làm được video này". Chỉnh ảnh gốc (vd đổi trang phục kín hơn) rồi bấm Thử lại' });
      Object.assign(j.clips[1], { status: "error", file: "", error_kind: "limit", error: 'Muse báo giới hạn lượt, thử lại sau: "已达到上限". Muse đang giới hạn lượt, thử lại sau ít phút' });
      Object.assign(j.clips[2], { status: "error", file: "", error_kind: null, error: "Muse lỗi: hết giờ" });
      fake.push(j);
      const st = (k) => `document.querySelector('#scClips .showcase-clip[data-k="${k}"] [data-st]')`;
      await waitFor(`${st(1)}.classList.contains('refused') && ${st(2)}.classList.contains('limit')`);
      assert.strictEqual(await ev(`return ${st(1)}.textContent`), 'Muse từ chối: "Mình chưa làm được video này". Chỉnh ảnh gốc (vd đổi trang phục kín hơn) rồi bấm Thử lại');
      assert.strictEqual(await ev(`return ${st(2)}.textContent`), 'Muse báo giới hạn lượt, thử lại sau: "已达到上限". Muse đang giới hạn lượt, thử lại sau ít phút');
      assert.strictEqual(await ev(`return ${st(3)}.textContent`), "Lỗi: Muse lỗi: hết giờ");
      assert.ok(await ev(`return ${st(1)}.classList.contains('bad') && !!${st(1)}.querySelector('svg, i')`), "từ chối: đỏ + icon");
      await shot("10-muse-tu-choi.png", true);
    });

    await check("Job mới: bối cảnh về Giữ bối cảnh của ảnh, ô ảnh trống", async () => {
      await ev(`const s = document.querySelector('#scBg'); s.value = 'phong-ngu'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1`);
      await click("#scNew");
      await waitFor(`document.querySelector('#scBg').value === 'keep'`);
      assert.ok((await text("#scCheck")).includes("Thêm ảnh"));
    });

    await check("về Prompt cố định: bảng luồng cũ hiện lại, Khoe đồ nhanh ẩn", async () => {
      await click('#showcaseView [data-dir-mode="prompt"]');
      assert.ok(await visible("#batchTable"));
      assert.ok(await visible("#bulkVideoPromptsInput"));
      assert.strictEqual(await visible("#showcaseView"), false);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_dir_mode')`), "prompt");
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
