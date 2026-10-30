// e2e #124: tab Tạo ảnh theo mockup 10–10f. #156: "Bạn muốn làm gì?" 3 nhóm, chọn xong thu 1 dòng; nơi tạo AGY / Muse / AIDancing; lỗi + Tạo lại. #134: chọn mẫu trước (ảnh mẫu thật), rồi chỉ hiện ô ảnh mẫu đó dùng. App thật (server + Chrome headless, CDP) với FlowFit giả theo hợp đồng
// flowfit/image_gen.py: /api/images/templates (đọc 15 mẫu thật), /prompt, /jobs + SSE /events, kho ảnh, /uploads, /kols.
// Không gọi agy, không Muse. Chạy: node test/e2e/image-gen-ui.e2e.js [thư-mục-ảnh]   (có thư mục: chụp 124-*.png)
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
const REF = path.join(ROOT, "docs/super-board/runs/ref-sheet-1029");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 15 mẫu thật từ flowfit/skills/image (front matter như image_gen._parse)
function templates() {
  const dir = path.join(ROOT, "flowfit/skills/image");
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md") && !f.startsWith("_") && f !== "README.md")
    .sort()
    .map((f) => {
      const head = fs.readFileSync(path.join(dir, f), "utf8").match(/^---\n([\s\S]*?)\n---/)[1];
      const meta = Object.fromEntries(head.split("\n").filter((l) => l.includes(":")).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
      // needs / optional "char:1, outfit:3" như image_gen._parse (#134)
      const max = {};
      const roles = (v) =>
        String(v || "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => {
          const [k, n] = x.split(":");
          max[k.trim()] = Number(n) || 1;
          return k.trim();
        });
      return { id: meta.id, name: meta.name, group: meta.group, aspect: meta.aspect, needs: roles(meta.needs), optional: roles(meta.optional), max, desc: meta.description || meta.desc, aidancing: meta.aidancing || null };
    });
}

const TAKE = { char: "giữ mặt, tóc, màu da, dáng người", outfit: "lấy đúng thiết kế, màu, chất liệu", "outfit.worn": "người khác mặc: chỉ lấy đồ, bỏ mặt và dáng người đó", prod: "giữ form, logo, màu; cầm rõ", acc: "đeo đủ", bg: "bối cảnh, ánh sáng" };

function fakeFlowfit(dir) {
  const TPL = templates();
  const opts = {}; // #152: slowWrite (ms) giữ dòng chờ AI viết prompt; failWrite: trả lỗi
  const calls = [];
  const files = new Map(); // /files/... → đường dẫn file thật
  const lib = [];
  const jobs = new Map(); // id → { events, streams, body }
  const cx = [
    ["acc1", "dorothy@x.test", "plus", "ready"], ["acc 6", "huy@x.test", "plus", "ready"], ["acc mua", "mua@x.test", "plus", "ready"],
    ["acc5", "ket@x.test", "plus", "resting"],
  ].map(([label, email, plan, status], i) => ({ id: `p${i + 1}`, label, path: `/home/u/.codex_profiles/${label}`, email, plan, status, enabled: true, uses: 0, error: status === "resting" ? "Hồ sơ Codex hết lượt." : "", rest_until: status === "resting" ? Date.now() / 1000 + 3600 : null }));
  // #211: quota giả (75% / 96%, 35%, 10%, 0%)
  const qw = (label, left, secs) => ({ label, left, resets_at: Date.now() / 1000 + secs });
  [[75, 96], [35, 60], [10, 40], [0, 50]].forEach(([a, b], i) => (cx[i].quota = { plan: "plus", primary: qw("Quota 5h", a, 4020), secondary: qw("Quota Tuần", b, 5 * 86400 + 11 * 3600 + 30) }));
  const cxSettings = { model: "" };
  const kols = [{ id: "k1", name: "Linh", image: "/files/uploads/kol_linh.jpg", created: 0 }];
  files.set("/files/uploads/kol_linh.jpg", path.join(REF, "model.jpg"));
  let seq = 0;
  const now = () => Date.now() / 1000;
  const addLib = (src, fields) => {
    const id = `img${String(++seq).padStart(7, "0")}`;
    files.set(`/files/images/${id}.png`, src);
    const entry = { id, file: `/files/images/${id}.png`, template: null, prompt: "", summary_vi: "", inputs: [], checks: [], aspect: null, size: [0, 0], created: now(), account: null, job: null, ...fields };
    lib.unshift(entry);
    return entry;
  };
  const frame = (ev) => `id: ${ev.id}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`;
  const push = (jid, event, data) => {
    const j = jobs.get(jid);
    const ev = { id: j.events.length + 1, event, data: { job: jid, ...data } };
    j.events.push(ev);
    for (const s of j.streams) s.write(frame(ev));
  };
  const roles = (inputs) =>
    inputs.map((x, i) => ({ n: i + 1, role: x.role, ...(x.mode ? { mode: x.mode } : {}), take: TAKE[x.role === "outfit" && x.mode === "worn" ? "outfit.worn" : x.role] }));
  const pickTpl = (body) => {
    if (body.template) return body.template;
    const r = new Set(body.inputs.map((x) => x.role));
    return r.size >= 2 && r.has("char") ? "combo" : r.has("char") ? "sheet" : "studio";
  };
  const writeOut = (body) => {
    const tpl = TPL.find((t) => t.id === pickTpl(body));
    const lines = body.inputs.map((x, i) => `Reference image ${i + 1} = ${x.role}${x.mode === "worn" ? " worn by another person (take only the clothes; ignore the wearer's face)" : ""}.`);
    return {
      template: tpl.id,
      summary_vi: tpl.id === "sheet" ? "Giữ mặt, tóc, dáng của ảnh 1. Ra 5 góc toàn thân, 3 góc mặt, 4 chi tiết đồ; nền xám trơn." : `Giữ mặt ảnh 1 · ${body.inputs.length} ảnh tham chiếu theo đúng vai trò.`,
      roles: roles(body.inputs),
      prompt: `${lines.join("\n")}\nCharacter design reference sheet of this same woman, photorealistic, plain light grey seamless background, soft even studio light.\nAspect ratio ${body.aspect || tpl.aspect}.`,
      aspect: body.aspect || tpl.aspect,
    };
  };
  // multipart tối giản: mỗi phần "file" → { filename, bytes }
  const parts = (raw, type) => {
    const boundary = "--" + type.match(/boundary=(.+)$/)[1];
    const out = [];
    let i = raw.indexOf(boundary);
    while (i !== -1) {
      const next = raw.indexOf(boundary, i + boundary.length);
      if (next === -1) break;
      const part = raw.subarray(i + boundary.length + 2, next - 2);
      const sep = part.indexOf("\r\n\r\n");
      const head = part.subarray(0, sep).toString();
      const name = (head.match(/filename="([^"]*)"/) || [])[1];
      if (name !== undefined) out.push({ filename: name, bytes: part.subarray(sep + 4) });
      i = next;
    }
    return out;
  };

  const srv = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const url = req.url.split("?")[0];
      const ctype = req.headers["content-type"] || "";
      const body = ctype.includes("json") && raw.length ? JSON.parse(raw.toString()) : null;
      if (url.startsWith("/files/")) {
        const f = files.get(decodeURIComponent(url));
        if (!f) return send(404, { detail: "Not Found" });
        res.writeHead(200, { "Content-Type": f.endsWith(".jpg") ? "image/jpeg" : "image/png" });
        return fs.createReadStream(f).pipe(res);
      }
      if (url === "/api/kols") return send(200, kols);
      if (url === "/api/uploads" && req.method === "POST") {
        const [p] = parts(raw, ctype);
        const name = `img_${++seq}${path.extname(p.filename) || ".png"}`;
        const dst = path.join(dir, name);
        fs.writeFileSync(dst, p.bytes);
        files.set(`/files/uploads/${name}`, dst);
        calls.push({ kind: "upload", filename: p.filename });
        return send(200, { image: `/files/uploads/${name}` });
      }
      if (url === "/api/images/templates") return send(200, TPL);
      // #205: hồ sơ Codex (FlowFit codex_image.py), không token
      if (url === "/api/images/codex/models") return send(200, { models: [{ id: "gpt-6.1-sol", name: "GPT-6.1-Sol", default: true }, { id: "gpt-6-luna", name: "GPT-6-Luna", default: false }], model: cxSettings.model });
      if (url === "/api/images/codex/settings" && req.method === "PUT") {
        calls.push({ kind: "codex-settings", body });
        cxSettings.model = body.model;
        return send(200, cxSettings);
      }
      if (url === "/api/images/codex/profiles" && req.method === "GET") {
        if (req.url.includes("refresh=1")) calls.push({ kind: "codex-refresh" });
        const ready = cx.filter((p) => p.status === "ready").length;
        return send(200, { profiles: cx, ready, total: cx.length });
      }
      const cxm = url.match(/^\/api\/images\/codex\/profiles\/(\w+)$/);
      if (cxm && req.method === "PATCH") {
        const p = cx.find((x) => x.id === cxm[1]);
        calls.push({ kind: "codex-patch", id: cxm[1], body });
        Object.assign(p, body, { status: body.enabled ? "ready" : "off" });
        return send(200, p);
      }
      if (url === "/api/images/codex/login" && req.method === "POST") {
        calls.push({ kind: "codex-login", body });
        return send(200, { id: "lg1", label: body.label, status: "waiting", url: "https://auth.openai.com/codex/device", code: "AB12-CD34E" });
      }
      if (url === "/api/images/codex/login/lg1" && req.method === "DELETE") {
        calls.push({ kind: "codex-login-cancel" });
        return send(200, { id: "lg1", status: "cancelled" });
      }
      if (url === "/api/images/codex/login/lg1") return send(200, { id: "lg1", label: "acc7", status: "waiting", url: "https://auth.openai.com/codex/device", code: "AB12-CD34E" });
      if (url === "/api/images/warm" && req.method === "POST") {
        calls.push({ kind: "warm" }); // #142: mở tab Tạo ảnh thì mở sẵn phiên agy viết prompt
        return send(200, { ok: true });
      }
      if (url === "/api/images" && req.method === "GET") return send(200, lib);
      if (url === "/api/images/prompt" && req.method === "POST") {
        calls.push({ kind: "prompt", body });
        return setTimeout(() => send(200, writeOut(body)), 120);
      }
      if (url === "/api/images/describe" && req.method === "POST") {
        calls.push({ kind: "describe", body }); // #152: thả ảnh là AI mô tả ở nền
        return send(200, body.inputs.map((_, k) => ({ n: k + 1, status: "pending" })));
      }
      if (url === "/api/images/prompt/stream" && req.method === "POST") {
        // #152: NDJSON tiến độ (xem ảnh → viết) rồi kết quả; opts.slowWrite giữ dòng chờ để chụp / bấm Dừng
        calls.push({ kind: "prompt", body });
        res.writeHead(200, { "Content-Type": "application/x-ndjson" });
        const n = body.inputs.length;
        res.write(JSON.stringify({ phase: "view", done: 0, total: n, text: `AI đang xem ảnh (0/${n})` }) + "\n");
        const t1 = setTimeout(() => res.write(JSON.stringify({ phase: "write", text: "AI đang viết prompt theo skill của mẫu" }) + "\n"), 60);
        const t2 = setTimeout(() => res.end(JSON.stringify(opts.failWrite ? { error: "agy lỗi khi viết prompt: phiên agy đóng giữa lượt" } : { result: writeOut(body) }) + "\n"), opts.slowWrite || 120);
        res.on("close", () => { if (!res.writableEnded) { clearTimeout(t1); clearTimeout(t2); calls.push({ kind: "prompt-abort" }); } });
        return;
      }
      if (url === "/api/images/jobs" && req.method === "POST") {
        calls.push({ kind: "job", body });
        const jid = `job${String(++seq).padStart(7, "0")}`.slice(0, 10);
        jobs.set(jid, { events: [], streams: new Set(), body, status: "running" });
        const tpl = pickTpl(body);
        setTimeout(() => {
          for (let i = 0; i < Math.min(3, body.count); i++) push(jid, "step", { i, text: `Đang tạo ảnh ${i + 1}/${body.count}` });
        }, 150);
        return send(200, { job: { id: jid, status: "running", template: tpl, count: body.count, aspect: body.aspect || TPL.find((t) => t.id === tpl).aspect, prompt: body.prompt || "", images: [] } });
      }
      const ev = url.match(/^\/api\/images\/jobs\/(\w+)\/events$/);
      if (ev) {
        const j = jobs.get(ev[1]);
        if (!j) return send(404, { detail: "Không có lượt tạo ảnh này" });
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
        const last = Number(req.headers["last-event-id"] || 0);
        for (const e of j.events.filter((e) => e.id > last)) res.write(frame(e));
        j.streams.add(res);
        res.on("close", () => j.streams.delete(res));
        return;
      }
      const cj = url.match(/^\/api\/images\/jobs\/(\w+)$/);
      if (cj && req.method === "DELETE") {
        const j = jobs.get(cj[1]);
        if (!j) return send(404, { detail: "Không có lượt tạo ảnh này" });
        calls.push({ kind: "cancel", id: cj[1] });
        j.status = "cancelled";
        push(cj[1], "cancelled", { images: [] });
        return send(200, { ok: true, status: "cancelled" });
      }
      const kol = url.match(/^\/api\/images\/(\w+)\/to-kol$/);
      if (kol && req.method === "POST") {
        calls.push({ kind: "to-kol", id: kol[1], body });
        const k = { id: `k${++seq}`, name: body?.name || "KOL", image: lib.find((x) => x.id === kol[1])?.file, created: now() };
        kols.unshift(k);
        return send(200, k);
      }
      const del = url.match(/^\/api\/images\/(\w+)$/);
      if (del && req.method === "DELETE") {
        calls.push({ kind: "delete", id: del[1] });
        const i = lib.findIndex((x) => x.id === del[1]);
        if (i < 0) return send(404, { detail: "Không có ảnh này trong kho" });
        lib.splice(i, 1);
        return send(200, { ok: true });
      }
      send(404, { detail: "Not Found" });
    });
  });
  // agy giả xong ảnh k của lượt jid: thêm vào kho + phát sự kiện image (checks đủ vai trò như _check.md)
  const finishImage = (jid, k, src, size, pass = true) => {
    const j = jobs.get(jid);
    const inputs = j.body.inputs.map((x, i) => ({ n: i + 1, role: x.role, ...(x.mode ? { mode: x.mode } : {}), path: x.path }));
    const checks = [{ n: 0, role: "chung", ok: pass, note: "khớp" }, ...inputs.map((x) => ({ n: x.n, role: x.role, ok: true, note: "khớp" }))];
    const entry = addLib(src, { template: pickTpl(j.body), prompt: j.body.prompt, summary_vi: pickTpl(j.body) === "combo" ? "Linh · áo len, túi, bông tai" : "Linh · bảng nhân vật", inputs, checks, pass, aspect: j.body.aspect || "16:9", size, job: jid, model: "gemini-3-pro-image", seconds: 58 + k * 7, attempts: 1 });
    push(jid, "step", { i: k, text: `Tự kiểm ảnh ${k + 1}`, seconds: 58 });
    push(jid, "image", { i: k, image: entry, checks, pass, retried: false });
    return entry;
  };
  // #156: công cụ từ chối ảnh k (không lùi bậc, không thử lại) rồi cả lượt failed
  const failImage = (jid, k, error, quote) => push(jid, "error", { i: k, error: `Ảnh ${k + 1}: ${error}`, kind: "refusal", quote });
  const failJob = (jid, error) => push(jid, "error", { error });
  const done = (jid) => push(jid, "done", { images: lib.filter((x) => x.job === jid).map((x) => x.id), failed: 0 });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, cx, calls, lib, jobs, addLib, finishImage, failImage, failJob, done, opts, port: srv.address().port })));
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e124-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e124-chrome-"));
  const imgDir = path.join(dataDir, "ff");
  fs.mkdirSync(imgDir);
  // ảnh kho có sẵn: cắt từ bảng nhân vật thật (docs/super-board/runs/ref-sheet-1029) như mockup
  const crop = (name, x, y, w, h) => {
    const f = path.join(imgDir, `${name}.png`);
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", path.join(REF, "sheet.png"), "-vf", `crop=${w}:${h}:${x}:${y}`, f]);
    return { f, size: [w, h] };
  };
  const sheetPng = path.join(REF, "sheet.png");
  const store = new Store(dataDir);
  store.saveBatchRows([
    { id: "r1", selected: true, mode: "video", stepOrder: 1, streamIndex: 1, streamId: "stream_vid_1_r1", streamLabel: "Luồng Video #1", prompt: "Video thử đồ", aspectRatio: "9:16", duration: "20s", quality: "4K", characterImage: null, productImage: null, referenceImage: null, accountId: "", status: "idle", error: "", mediaUrl: "", filename: "" },
  ]);
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  const fake = await fakeFlowfit(imgDir);
  const yesterday = Date.now() / 1000 - 86400;
  const seed = [
    ["Linh · dáng nghiêng", "look", crop("p1", 250, 100, 260, 390), "2:3"],
    ["Linh · cận mặt thẳng", "sheet", crop("p2", 1095, 20, 255, 170), "3:2"],
    ["Áo cúp hoa · chi tiết", "detail", crop("p3", 1095, 572, 255, 170), "3:2"],
    ["Linh · dáng sau", "look", crop("p4", 800, 100, 260, 390), "2:3"],
    ["Linh · nghiêng", "sheet", crop("p5", 1095, 390, 255, 170), "3:2"],
    ["Linh · dáng ba phần tư", "look", crop("p6", 520, 100, 280, 420), "2:3"],
    ["Linh · khung đầu clip", "frame", { f: path.join(REF, "model.jpg"), size: [720, 1280] }, "9:16"],
    ["Linh · cận mặt", "sheet", crop("p7", 1095, 205, 255, 170), "3:2"],
    ["Linh · bảng nhân vật", "sheet", { f: sheetPng, size: [1376, 768] }, "16:9"],
  ];
  seed.forEach(([summary_vi, template, { f, size }, aspect], i) =>
    fake.addLib(f, { summary_vi, template, size, aspect, created: (i < 3 ? yesterday : Date.now() / 1000) - (seed.length - i) * 60, prompt: "Reference image 1 = the character.", pass: true })
  );
  server.flowfit = { status: () => ({ running: true, port: fake.port }), start: async () => true, stop: async () => {} };
  const base = await server.start();

  const cdpPort = await freePort();
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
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
      await sleep(500);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    const rect = (sel) => ev(`const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height,x:r.left+r.width/2,y:r.top+r.height/2}`);
    const calls = (kind) => fake.calls.filter((c) => c.kind === kind);
    const open = async () => {
      await send("Page.navigate", { url: `${base}/` });
      await waitFor(`document.readyState==='complete' && window.ImageGen && window.EmBongUI`);
      await ev(`document.documentElement.dataset.theme='dark'`);
      await ev(`document.querySelector('.nav-item[data-view="image"]').click()`);
      await waitFor(`(document.querySelectorAll('#igTpl .tcard').length || document.querySelector('#igTpl .tpl-pick')) && document.querySelectorAll('#igLibGrid .gi').length`);
    };
    // thả file thật (DataTransfer) vào ô vai trò, như kéo từ máy
    const dropFile = (role, url, name) =>
      ev(`const b=await (await fetch(${JSON.stringify(url)})).blob(); const dt=new DataTransfer(); dt.items.add(new File([b], ${JSON.stringify(name)}, {type:b.type}));
        const z=document.querySelector('#igZones [data-zone="${role}"]'); z.dispatchEvent(new DragEvent('dragover',{dataTransfer:dt,bubbles:true,cancelable:true})); z.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))`);

    await ev(`localStorage.clear()`).catch(() => {});
    await send("Page.navigate", { url: `${base}/` });
    await waitFor(`document.readyState==='complete'`);
    await ev(`localStorage.clear()`);

    const zonesNow = () => ev(`return [...document.querySelectorAll('#igZones .zone')].map(z=>z.dataset.zone+':'+z.querySelector('.zc').textContent+(z.querySelector('.req')?':bắt buộc':''))`);
    const goState = () => ev(`const b=document.querySelector('#igGo'); return {disabled:b.disabled, title:b.title}`);
    const pickTpl = async (id) => {
      if (!(await ev(`return Boolean(document.querySelector('#igTpl [data-tpl="${id}"]'))`))) await ev(`document.querySelector('#igTpl [data-tpl-change]').click()`);
      await ev(`document.querySelector('#igTpl [data-tpl="${id}"]').click()`);
      await waitFor(`window.ImageGen.state.tpl==='${id}' && document.querySelector('#igTpl .tpl-pick')`);
    };
    const toasts = () => ev(`return [...document.querySelectorAll('#toastContainer .toast')].map(t=>t.textContent.trim())`);

    await check("sidebar: Tạo ảnh giữa Kịch bản AI và Hậu kỳ; #156 bước 1 «Bạn muốn làm gì?»: 15 mẫu 3 nhóm hiện một lần (không tab, không bảng Tất cả), bước 2–3 chưa hiện, nút Tạo ảnh mờ", async () => {
      await open();
      assert.ok(calls("warm").length >= 1, "mở tab Tạo ảnh phải gọi /api/images/warm");
      const s = await ev(`return {nav:[...document.querySelectorAll('.side-nav .nav-item')].slice(0,4).map(b=>b.querySelector('.nav-label').textContent),
        hd:document.querySelector('#igTpl .sec-hd').textContent.trim(), after:[...document.querySelectorAll('#igBody .sec.after-tpl')].map(x=>x.classList.contains('hidden')),
        groups:[...document.querySelectorAll('#igTpl .tgroup')].map(g=>g.querySelector('.tg-hd').textContent.trim()+': '+[...g.querySelectorAll('.tcard')].map(c=>c.querySelector('.nm').textContent+' ('+c.querySelector('.sub').textContent+')').join(', ')),
        tabs:document.querySelectorAll('#igTpl [data-tpl-tab], #igTpl [data-open-picker]').length,
        cards:[...document.querySelectorAll('#igTpl .tcard')].map(c=>c.dataset.tpl), imgs:[...document.querySelectorAll('#igTpl .tcard .pv.shot img')].map(i=>i.getAttribute('src')),
        gi:document.querySelectorAll('#igLibGrid .gi').length, total:document.querySelector('#igStTotal').textContent, active:document.querySelector('#view-image').classList.contains('active')}`);
      assert.deepStrictEqual(s.nav, ["Sản xuất", "Kịch bản AI", "Tạo ảnh", "Hậu kỳ"]);
      assert.strictEqual(s.hd, "1Bạn muốn làm gì?");
      assert.deepStrictEqual(s.after, [true, true]);
      assert.deepStrictEqual(s.groups, [
        "Người mẫu: Mặc thử (1 người + 1–3 đồ), Đổi đồ (1 người + 1 đồ), Sửa ảnh (1 người), Nhiều góc (1 người), Đổi nền (1 người + 1–2 nền)",
        "Sản phẩm: Studio (1–2 SP), Trải phẳng (1–3 đồ + 1–4 phụ kiện), Cận chi tiết (1–2 SP), Nhiều góc SP (1–2 SP)",
        "Video & quảng cáo: Ảnh bìa (1 người + 1–2 SP), Khung đầu (1 người), Poster (1–2 SP), Banner (1–2 SP), Thông tin SP (1 SP), Ghép ảnh (1 người)",
      ]);
      assert.strictEqual(s.tabs, 0);
      assert.deepStrictEqual(s.imgs, s.cards.map((id) => `/assets/thumbs/img-${id}.webp`));
      await waitFor(`[...document.querySelectorAll('#igTpl .tcard .pv.shot img')].every(i=>i.complete && i.naturalWidth>100)`);
      assert.deepStrictEqual(await goState(), { disabled: true, title: "Chọn mẫu ảnh ở bước 1" });
      assert.strictEqual(s.gi, 9);
      assert.strictEqual(s.total, "9");
      assert.ok(s.active);
      await shot("156-chon-mau-chua-chon.png");
    });

    await check("#156 cửa sổ 1440×900: 15 thẻ nhỏ, tên ngắn hiện đủ 1 dòng không bị cắt, cả bước 1 không cần cuộn; chọn Đổi đồ → thu 1 dòng «Mẫu: Đổi đồ», bước 2 chỉ ô Nhân vật + Trang phục (bắt buộc)", async () => {
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      try {
        await sleep(200);
        const g = await ev(`return [...document.querySelectorAll('#igTpl .tcard')].map(c=>{const r=c.getBoundingClientRect(), n=c.querySelector('.nm'); return {h:r.height, b:r.bottom, text:n.textContent, clip:Math.max(n.scrollWidth-n.clientWidth, n.scrollHeight-n.clientHeight), lines:Math.round(n.getBoundingClientRect().height/parseFloat(getComputedStyle(n).lineHeight))}})`);
        assert.strictEqual(g.length, 15);
        for (const c of g) {
          assert.ok(c.text.split(" ").length <= 3, c.text);
          assert.ok(c.clip <= 0 && c.lines === 1, `${c.text}: cắt ${c.clip}, ${c.lines} dòng`);
          assert.ok(c.h <= 60, `${c.text}: thẻ cao ${c.h}`);
          assert.ok(c.b <= 900, `${c.text}: phải cuộn mới thấy (đáy ${c.b})`);
        }
        await pickTpl("swap");
        const row = await ev(`return [...document.querySelector('#igTpl .tpl-pick').children].map(x=>x.textContent.trim()).filter(Boolean).join(' ')`);
        assert.strictEqual(row, "1 Mẫu: Đổi đồ 1 người + 1 đồ Đổi");
        assert.deepStrictEqual(await zonesNow(), ["char:0/1:bắt buộc", "outfit:0/1:bắt buộc"]);
        assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#igBody .sec.after-tpl')].map(x=>x.classList.contains('hidden'))`), [false, false]);
        const z = await rect("#igZones");
        assert.ok(z.b < 900, `ô ảnh ở ${z.b}`);
      } finally {
        await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
      }
      await shot("156-chon-mau-da-chon-doi-do.png");
    });

    await check("#156 nơi tạo AGY / Muse / AIDancing: có số tài khoản, AIDancing chỉ sáng ở Sửa ảnh / Đổi đồ, nhớ lựa chọn", async () => {
      const eng = () => ev(`return [...document.querySelectorAll('#igEngine [data-engine]')].map(b=>b.dataset.engine+(b.disabled?':mờ':'')+(b.classList.contains('is-active')?':chọn':''))`);
      assert.deepStrictEqual(await eng(), ["agy:chọn", "muse", "aidancing", "codex"]);
      assert.match(await ev(`return document.querySelector('#igEngine [data-engine="agy"]').textContent`), /^AGY\d+\/\d+$/);
      await ev(`document.querySelector('#igEngine [data-engine="aidancing"]').click()`);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_img_engine')`), "aidancing");
      // đang chọn AIDancing mà đổi sang mẫu khác: tự về nơi tạo trước đó (AGY), nút AIDancing xám và không bấm được
      await pickTpl("sheet");
      assert.deepStrictEqual(await eng(), ["agy:chọn", "muse", "aidancing:mờ", "codex"]);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_img_engine')`), "agy");
      assert.strictEqual(await ev(`return document.querySelector('#igEngine [data-engine="aidancing"]').title`), "Chỉ cho Đổi đồ / Sửa ảnh");
      const r = await rect('#igEngine [data-engine="aidancing"]');
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: r.x, y: r.y, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: r.x, y: r.y, button: "left", clickCount: 1 });
      await sleep(100);
      assert.deepStrictEqual(await eng(), ["agy:chọn", "muse", "aidancing:mờ", "codex"], "bấm nút xám không đổi nơi tạo");
      // trước đó là Muse thì về Muse
      await pickTpl("edit");
      await ev(`document.querySelector('#igEngine [data-engine="muse"]').click()`);
      await ev(`document.querySelector('#igEngine [data-engine="aidancing"]').click()`);
      await pickTpl("look");
      assert.deepStrictEqual(await eng(), ["agy", "muse:chọn", "aidancing:mờ", "codex"]);
      await ev(`document.querySelector('#igEngine [data-engine="agy"]').click()`);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_img_engine')`), "agy");
      await pickTpl("sheet");
    });

    await check("chọn Bảng nhân vật nhiều góc: chỉ có ô Nhân vật (bắt buộc, cần 1 ảnh); nút Tạo ảnh mờ tới khi có ảnh", async () => {
      await pickTpl("sheet");
      assert.deepStrictEqual(await zonesNow(), ["char:0/1:bắt buộc"]);
      assert.match(await ev(`return document.querySelector('#igZones [data-zone="char"] small').textContent`), /bắt buộc · cần 1 ảnh/);
      assert.deepStrictEqual(await goState(), { disabled: true, title: "Thêm ảnh đầu vào" });
      assert.ok(await ev(`return !document.querySelector('#igSrcBtns').classList.contains('hidden')`));
    });

    await check("KOL: chọn chân dung Linh vào ô Nhân vật → /prompt gửi 1 ảnh char mẫu Bảng nhân vật, bảng vai trò Ảnh 1 · Nhân vật (10)", async () => {
      await ev(`document.querySelector('.sec-hd [data-src="kol"]').click()`);
      await waitFor(`document.querySelector('#igOverlay [data-pick="k:k1"]')`);
      await ev(`document.querySelector('#igOverlay [data-pick="k:k1"]').click()`);
      await waitFor(`!document.querySelector('#igOverlay .pick-modal') && document.querySelectorAll('#igZones [data-zone="char"] .th').length===1`);
      await waitFor(`document.querySelectorAll('#igAipBody .mrow').length===1`);
      const [p] = calls("prompt").slice(-1);
      assert.deepStrictEqual(p.body, { template: "sheet", inputs: [{ role: "char", path: "/files/uploads/kol_linh.jpg" }], note: "", count: 1 });
      const s = await ev(`return {on:window.ImageGen.state.tpl, row:[...document.querySelector('#igAipBody .mrow').children].map(x=>x.textContent.trim()).join(' '),
        txt:document.querySelector('#igPromptTxt').value, ratio:document.querySelector('#igRatio .is-active').textContent}`);
      assert.strictEqual(s.on, "sheet");
      assert.match(s.row, /^Ảnh 1 Nhân vật giữ mặt/);
      assert.match(s.txt, /^Reference image 1 = char/);
      assert.strictEqual(s.ratio, "16:9");
      assert.strictEqual((await goState()).disabled, false);
      await ev(`document.querySelector('#igNum [data-count="4"]').click()`);
      await shot("124-app-10.png");
    });

    await check("#152: thả ảnh → /describe ở nền; AI viết prompt có tiến độ + Dừng, không nhắc prompt dựng sẵn; lỗi → Viết lại bằng AI; Bỏ tự kiểm nhớ lựa chọn", async () => {
      const d = calls("describe").at(-1);
      assert.deepStrictEqual(d.body, { inputs: [{ role: "char", path: "/files/uploads/kol_linh.jpg" }] });
      fake.opts.slowWrite = 30000;
      await ev(`document.querySelector('#igAipBody [data-rewrite]').click()`);
      await waitFor(`document.querySelector('#igAipBody [data-write-wait]') && document.querySelector('#igAipBody [data-write-wait]').textContent.includes('AI đang viết prompt')`);
      const wait = await ev(`return document.querySelector('#igAipBody [data-write-wait]').textContent`);
      assert.ok(!/dựng sẵn|20 giây/.test(wait), wait);
      assert.match(wait, /giây/);
      await shot("152-cho-ai-viet.png");
      await ev(`document.querySelector('#igAipBody [data-write-stop]').click()`);
      await waitFor(`document.querySelector('#igAipBody [data-write-stopped]') || document.querySelector('#igPromptTxt')`);
      const t0 = Date.now();
      while (Date.now() - t0 < 3000 && !calls("prompt-abort").length) await sleep(50);
      assert.strictEqual(calls("prompt-abort").length, 1, "Dừng ngắt kết nối tới FlowFit");
      fake.opts.slowWrite = 0;
      fake.opts.failWrite = true;
      await ev(`document.querySelector('#igAipBody [data-rewrite]').click()`);
      await waitFor(`document.querySelector('#igAipBody [data-write-err]')`);
      const err = await ev(`const e=document.querySelector('#igAipBody [data-write-err]'); return {t:e.textContent, b:e.querySelector('[data-rewrite]').textContent.trim()}`);
      assert.match(err.t, /agy lỗi khi viết prompt/);
      assert.strictEqual(err.b, "Viết lại bằng AI");
      await shot("152-loi-viet-lai.png");
      fake.opts.failWrite = false;
      await ev(`document.querySelector('#igAipBody [data-write-err] [data-rewrite]').click()`);
      await waitFor(`document.querySelectorAll('#igAipBody .mrow').length===1 && document.querySelector('#igPromptTxt')`);
      await ev(`document.querySelector('#igSkipCheck').click()`);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_img_skip_check')`), "1");
      await ev(`document.querySelector('#igSkipCheck').click()`);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_img_skip_check')`), "0");
    });

    await check("Tạo ảnh 4 bản: POST /jobs dùng prompt đã viết; 4 thẻ tiến độ (3 đang vẽ, 1 chờ), vòng tiến độ ở sidebar, nút Dừng (10b)", async () => {
      await ev(`document.querySelector('#igGo').click()`);
      await waitFor(`document.querySelectorAll('#igRunLib .pc').length===4 && document.querySelectorAll('#igRunLib .face.gen:not(.wait)').length===3`);
      const [j] = calls("job").slice(-1);
      assert.strictEqual(j.body.count, 4);
      assert.strictEqual(j.body.template, "sheet");
      assert.match(j.body.prompt, /^Reference image 1 = char/);
      assert.ok(!("skip_check" in j.body), "Bỏ tự kiểm tắt thì không gửi");
      const s = await ev(`return {nav:document.querySelector('.nav-item[data-view="image"] .nav-prog')?.textContent.trim(), ring:Boolean(document.querySelector('.nav-item[data-view="image"] .nav-prog svg.ring')),
        stop:!document.querySelector('#igStop').classList.contains('hidden'), go:document.querySelector('#igGo').textContent.trim(), wait:document.querySelectorAll('#igRunLib .face.wait').length}`);
      assert.deepStrictEqual(s, { nav: "0/4", ring: true, stop: true, go: "Đang tạo 0/4", wait: 1 });
      const jid = [...fake.jobs.keys()].at(-1);
      fake.finishImage(jid, 0, sheetPng, [1376, 768]);
      await waitFor(`document.querySelector('.nav-item[data-view="image"] .nav-prog')?.textContent.trim()==='1/4'`);
      await shot("124-app-10b.png");
      for (let k = 1; k < 4; k++) fake.finishImage(jid, k, sheetPng, [1376, 768]);
      fake.done(jid);
      await waitFor(`/Vừa tạo/.test(document.querySelector('#igRunLib .run-hd')?.textContent||'') && !document.querySelector('.nav-item[data-view="image"] .nav-prog')`);
      const d = await ev(`return {cards:document.querySelectorAll('#igRunLib .pc .face img').length, badges:[...document.querySelectorAll('#igRunLib .badge')].map(b=>b.textContent.trim()),
        kept:document.querySelector('#igRunLib .kept').textContent.trim(), gi:document.querySelectorAll('#igLibGrid .gi').length, fresh:document.querySelectorAll('#igLibGrid .gi.new').length,
        use:document.querySelector('#igRunLib [data-use-run]').textContent.trim(), stop:document.querySelector('#igStop').classList.contains('hidden')}`);
      assert.deepStrictEqual(d, { cards: 4, badges: ["Bản 1", "Bản 2", "Bản 3", "Bản 4"], kept: "Nhân vật 1", gi: 13, fresh: 4, use: "Dùng cả 4 cho Sản xuất", stop: true });
      // rê chuột lên ảnh khung đầu: hiện Xem, Lưu vào KOL, Tạo lại tương tự, Tải về, Xóa, Dùng cho Sản xuất (10c)
      const sel = `#igLibGrid .gi[data-gi="${fake.lib.find((x) => x.template === "frame").id}"] .face`;
      await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'center'})`);
      const r = await rect(sel);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: r.x, y: r.y });
      await sleep(200);
      const hov = await ev(`return [...document.querySelector(${JSON.stringify(sel)}).querySelectorAll('.hov [title]')].filter(b=>b.offsetParent).map(b=>b.title)`);
      assert.deepStrictEqual(hov, ["Xem", "Lưu vào KOL", "Tạo lại tương tự", "Tải về", "Xóa", "Dùng làm ảnh tham chiếu cho dòng Sản xuất"]);
      await ev(`document.querySelector('#igLibGrid').closest('.lib-body').scrollTop=0`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: r.x, y: await ev(`return document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().top+40`) });
      await shot("124-app-10c.png");
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
    });

    await check("ngăn chi tiết (10d)", async () => {
      const id = fake.lib[0].id;
      await ev(`document.querySelector('#igLibGrid .gi[data-gi="${id}"] [data-act="view"]').click()`);
      await waitFor(`document.querySelector('#igOverlay .drawer-r')`);
      const s = await ev(`const d=document.querySelector('#igOverlay .drawer-r'); return {acts:[...d.querySelectorAll('.dacts [title]')].map(b=>b.title), kv:[...d.querySelectorAll('.kv dt')].map(x=>x.textContent), pre:Boolean(d.querySelector('pre'))}`);
      assert.deepStrictEqual(s.acts, ["Dùng làm ảnh tham chiếu cho dòng Sản xuất", "Lưu vào thư viện KOL", "Mở lại bảng tạo với cùng đầu vào và prompt", "Tải PNG về máy", "Xóa khỏi Kho ảnh"]);
      assert.deepStrictEqual(s.kv, ["Mẫu", "Ảnh đầu vào", "Tạo lúc", "Model", "Kích thước", "Tự kiểm"]);
      assert.ok(s.pre);
      await shot("124-app-10d.png");
      await ev(`document.querySelector('#igOverlay [data-close-drawer]').click()`);
    });

    await check("chọn Kết hợp nhiều ảnh: đủ 5 ô; thả 4 ảnh → /prompt gửi inputs đúng vai trò + thứ tự; bảng vai trò đúng (10f)", async () => {
      await ev(`document.querySelector('#igZones [data-rm="char"]').click()`);
      await ev(`document.querySelector('#igNum [data-count="2"]').click()`);
      await pickTpl("combo");
      assert.deepStrictEqual(await zonesNow(), ["char:0/1:bắt buộc", "outfit:0/3", "prod:0/2", "acc:0/4", "bg:0/2"]);
      assert.deepStrictEqual(await goState(), { disabled: true, title: "Thêm ảnh đầu vào" });
      await shot("134-tao-anh-buoc-2-o-dau-vao.png");
      const n0 = calls("upload").length;
      await dropFile("acc", "/flowfit/files/images/" + fake.lib.find((x) => x.summary_vi === "Áo cúp hoa · chi tiết").id + ".png", "bong-tai.png");
      await dropFile("prod", "/flowfit/files/images/" + fake.lib.find((x) => x.summary_vi === "Linh · cận mặt").id + ".png", "tui.png");
      await dropFile("outfit", "/flowfit/files/images/" + fake.lib.find((x) => x.summary_vi === "Linh · dáng sau").id + ".png", "quan.png");
      await dropFile("char", "/flowfit/files/uploads/kol_linh.jpg", "linh.jpg");
      await waitFor(`document.querySelectorAll('#igZones .th').length===4`);
      assert.strictEqual(calls("upload").length - n0, 4);
      await ev(`document.querySelector('#igZones [data-omode="worn"]').click()`);
      await waitFor(`document.querySelectorAll('#igAipBody .mrow').length===4`);
      const [p] = calls("prompt").slice(-1);
      assert.strictEqual(p.body.template, "combo");
      assert.deepStrictEqual(p.body.inputs.map((x) => [x.role, x.mode || ""]), [["char", ""], ["outfit", "worn"], ["prod", ""], ["acc", ""]]);
      assert.deepStrictEqual(p.body.inputs.map((x) => x.path.startsWith("/files/uploads/")), [true, true, true, true]);
      assert.strictEqual(p.body.count, 2);
      const s = await ev(`return {nums:[...document.querySelectorAll('#igZones .th .no')].map(x=>x.textContent).join(','), rows:[...document.querySelectorAll('#igAipBody .mrow')].map(r=>r.querySelector('.mn').textContent+' '+r.querySelector('.role').textContent),
        worn:document.querySelectorAll('#igAipBody .mrow')[1].querySelector('.mw').textContent, hint:document.querySelector('#igHint').textContent, ratio:document.querySelector('#igRatio .is-active').textContent}`);
      assert.strictEqual(s.nums, "1,2,3,4");
      assert.deepStrictEqual(s.rows, ["Ảnh 1 Nhân vật", "Ảnh 2 Trang phục", "Ảnh 3 Sản phẩm", "Ảnh 4 Phụ kiện"]);
      assert.match(s.worn, /chỉ lấy đồ/);
      assert.strictEqual(s.hint.trim(), "Đủ ảnh");
      assert.strictEqual(s.ratio, "9:16");
    });

    await check("Tạo ảnh 2 bản → 2 thẻ tiến độ → 2 ảnh vào kho, mỗi ảnh có dấu kiểm từng vai trò", async () => {
      await ev(`document.querySelector('#igRunLib [data-run-hide]')?.click(); document.querySelector('#igGo').click()`);
      await waitFor(`document.querySelectorAll('#igRunLib .pc').length===2 && document.querySelectorAll('#igRunLib .face.gen').length===2`);
      const [j] = calls("job").slice(-1);
      assert.strictEqual(j.body.count, 2);
      assert.strictEqual(j.body.inputs.length, 4);
      const jid = [...fake.jobs.keys()].at(-1);
      const before = fake.lib.length;
      fake.finishImage(jid, 0, path.join(REF, "model.jpg"), [720, 1280]);
      fake.finishImage(jid, 1, path.join(REF, "model.jpg"), [720, 1280]);
      fake.done(jid);
      await waitFor(`/Vừa tạo/.test(document.querySelector('#igRunLib .run-hd')?.textContent||'')`);
      assert.strictEqual(fake.lib.length, before + 2);
      const s = await ev(`return {cards:document.querySelectorAll('#igRunLib .combo-row .pc .face img').length, ins:document.querySelectorAll('#igRunLib .cins .ci').length,
        kept:[...document.querySelectorAll('#igRunLib .pc')].map(c=>[...c.querySelectorAll('.kept .role')].map(x=>x.textContent.trim()).join(' | ')),
        checks:document.querySelectorAll('#igRunLib .kept .role svg.lucide-check').length, gi:document.querySelectorAll('#igLibGrid .gi').length}`);
      assert.strictEqual(s.cards, 2);
      assert.strictEqual(s.ins, 4);
      assert.deepStrictEqual(s.kept, ["Nhân vật 1 | Trang phục 2 | Sản phẩm 3 | Phụ kiện 4", "Nhân vật 1 | Trang phục 2 | Sản phẩm 3 | Phụ kiện 4"]);
      assert.strictEqual(s.checks, 8);
      assert.strictEqual(s.gi, 15);
      await ev(`document.querySelector('#igBody').scrollTop=0`);
      await shot("124-app-10f.png");
    });

    await check("đổi mẫu giữ ảnh ô trùng vai trò, báo ảnh bị bỏ; mẫu thiếu ô bắt buộc thì nút Tạo ảnh mờ; không tự đổi mẫu", async () => {
      await ev(`document.querySelector('#toastContainer').innerHTML=''`);
      const charPath = await ev(`return window.ImageGen.state.zones.char[0].path`);
      await pickTpl("sheet");
      assert.deepStrictEqual(await zonesNow(), ["char:1/1:bắt buộc"]);
      assert.strictEqual(await ev(`return window.ImageGen.state.zones.char[0].path`), charPath);
      assert.ok((await toasts()).includes("Mẫu này không dùng ảnh trang phục, sản phẩm, phụ kiện, đã bỏ ra"), JSON.stringify(await toasts()));
      assert.strictEqual((await goState()).disabled, false);
      await waitFor(`document.querySelectorAll('#igAipBody .mrow').length===1`);
      assert.strictEqual(calls("prompt").at(-1).body.template, "sheet");
      assert.deepStrictEqual(calls("prompt").at(-1).body.inputs.map((x) => x.role), ["char"]);
      await pickTpl("look");
      assert.deepStrictEqual(await zonesNow(), ["char:1/1:bắt buộc", "outfit:0/3:bắt buộc", "acc:0/4", "bg:0/1"]);
      assert.deepStrictEqual(await goState(), { disabled: true, title: "Mẫu Mặc thử cần ảnh Trang phục" });
      // thêm ảnh không đổi mẫu (bỏ autoTemplate)
      await dropFile("acc", "/flowfit/files/uploads/kol_linh.jpg", "kinh.jpg");
      await waitFor(`document.querySelectorAll('#igZones [data-zone="acc"] .th').length===1`);
      assert.strictEqual(await ev(`return window.ImageGen.state.tpl`), "look");
      assert.strictEqual((await goState()).disabled, true);
      await pickTpl("sheet");
      assert.deepStrictEqual(await zonesNow(), ["char:1/1:bắt buộc"]);
    });

    await check("#156 không lùi bậc / không tự tạo lại: Muse gửi engine; ảnh bị từ chối hiện lý do + trích câu + Tạo lại; tự kiểm trượt hiện nhận xét + Tạo lại; Tạo lại = lượt mới 1 ảnh", async () => {
      await ev(`document.querySelector('#igRunLib [data-run-hide]')?.click(); document.querySelector('#igEngine [data-engine="muse"]').click()`);
      await waitFor(`!window.ImageGen.state.writing && window.ImageGen.state.promptText && !document.querySelector('#igGo').disabled`);
      await ev(`document.querySelector('#igGo').click()`);
      await waitFor(`document.querySelectorAll('#igRunLib .pc').length===2`);
      const j1 = calls("job").at(-1);
      const nJobs = calls("job").length;
      assert.strictEqual(j1.body.engine, "muse");
      assert.match(j1.body.prompt, /^Reference image 1 = char/);
      assert.strictEqual(j1.body.count, 2);
      const jid = [...fake.jobs.keys()].at(-1);
      const quote = "I can't create this image: it goes against the safety policy.";
      fake.failImage(jid, 0, `Công cụ ảnh từ chối tạo ảnh này (bộ lọc nội dung). agy trả: «${quote}»`, quote);
      fake.finishImage(jid, 1, path.join(REF, "model.jpg"), [720, 1280], false);
      fake.done(jid);
      await waitFor(`/Vừa tạo/.test(document.querySelector('#igRunLib .run-hd')?.textContent||'') && document.querySelector('#igRunLib .pc.err [data-redo]')`);
      const s = await ev(`return {err:document.querySelector('#igRunLib .pc.err .mid').textContent, redo:[...document.querySelectorAll('#igRunLib [data-redo]')].map(b=>b.textContent.trim()+':'+b.dataset.redo),
        note:document.querySelector('#igRunLib [data-fail-note]')?.textContent.trim(), meta:[...document.querySelectorAll('#igRunLib .pc .meta b')].map(b=>b.textContent)}`);
      assert.match(s.err, /Công cụ ảnh từ chối/);
      assert.ok(s.err.includes(`«${quote}»`), s.err);
      assert.deepStrictEqual(s.redo, ["Tạo lại:1", "Tạo lại:1", "Tạo lại:1"]); // dải kết quả, thẻ lỗi, thẻ tự kiểm trượt
      assert.match(s.note, /khớp/);
      assert.ok(!s.meta.some((t) => /Lùi bậc|Tạo lại 1 lần/.test(t)), JSON.stringify(s.meta));
      assert.strictEqual(calls("job").length, nJobs, "không tự tạo thêm lượt");
      await shot("156-loi-tao-lai.png");
      await waitFor(`!window.ImageGen.state.writing && window.ImageGen.state.promptText`); // lượt AI viết lại (đổi mẫu ở bước trước) xong thì Tạo lại gửi kèm prompt
      await ev(`document.querySelector('#igRunLib .pc.err [data-redo]').click()`);
      await waitFor(`document.querySelectorAll('#igRunLib .pc').length===1`);
      const j2 = calls("job").at(-1);
      assert.strictEqual(j2.body.count, 1);
      assert.strictEqual(j2.body.engine, "muse");
      assert.strictEqual(j2.body.prompt, j1.body.prompt, "Tạo lại không đổi prompt");
      fake.failJob([...fake.jobs.keys()].at(-1), `Không tạo được ảnh nào: Muse lỗi, chưa có ảnh. Muse trả: «Chưa có tài khoản Muse nào đang LIVE»`);
      await waitFor(`/Lỗi/.test(document.querySelector('#igRunLib .run-hd')?.textContent||'')`);
      const f = await ev(`const h=document.querySelector('#igRunLib .run-hd'); return {t:h.textContent, b:h.querySelector('[data-redo]')?.textContent.trim()}`);
      assert.match(f.t, /Muse trả: «Chưa có tài khoản Muse nào đang LIVE»/);
      assert.strictEqual(f.b, "Tạo lại");
      await ev(`document.querySelector('#igEngine [data-engine="agy"]').click()`);
      await ev(`document.querySelector('#igNum [data-count="2"]').click()`);
    });

    await check("#205 nút Codex: số hồ sơ sẵn sàng / tổng, nhớ lựa chọn, job gửi engine codex", async () => {
      assert.match(await ev(`return document.querySelector('#igEngine [data-engine="codex"]').textContent`), /^Codex3\/4$/);
      await ev(`document.querySelector('#igRunLib [data-run-hide]')?.click(); document.querySelector('#igEngine [data-engine="codex"]').click()`);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_img_engine')`), "codex");
      await waitFor(`!window.ImageGen.state.writing && window.ImageGen.state.promptText && !document.querySelector('#igGo').disabled`);
      await ev(`document.querySelector('#igGo').click()`);
      await waitFor(`document.querySelectorAll('#igRunLib .pc').length>=1`);
      assert.strictEqual(calls("job").at(-1).body.engine, "codex");
      const jid = [...fake.jobs.keys()].at(-1);
      for (let k = 0; k < calls("job").at(-1).body.count; k++) fake.finishImage(jid, k, path.join(REF, "model.jpg"), [720, 1280], true);
      fake.done(jid);
      await waitFor(`/Vừa tạo/.test(document.querySelector('#igRunLib .run-hd')?.textContent||'')`);
      await ev(`document.querySelector('#igEngine [data-engine="agy"]').click()`);
    });

    await check("#205 tab Tài khoản: mục Codex hiện hồ sơ (email / gói / trạng thái), tắt / bật, đăng nhập hiện link + mã, Huỷ", async () => {
      await ev(`document.querySelector('.nav-item[data-view="accounts"]').click()`);
      await waitFor(`!document.querySelector('#cxBlock').classList.contains('hidden') && document.querySelectorAll('#cxBody tr[data-cx-id]').length===4`);
      await ev(`document.querySelector('#cxBlock').open=true`);
      const rows = await ev(`return [...document.querySelectorAll('#cxBody tr[data-cx-id]')].map(r=>[0,1,2,4].map(k=>r.cells[k].textContent.trim()).join('|'))`);
      assert.strictEqual(rows[0], "acc1|dorothy@x.test|Plus|Sẵn sàng");
      assert.match(rows[3], /^acc5\|ket@x\.test\|Plus\|Hết lượt đến /);
      assert.strictEqual(await ev(`return document.querySelector('#cxSumReady').textContent`), "3/4");
      assert.ok(!(await ev(`return document.querySelector('#cxBlock').textContent`)).match(/token|eyJ/i));
      await ev(`document.querySelector('#cxBody [data-cx-action="toggle"][data-id="p2"]').click()`);
      await waitFor(`/Tắt/.test(document.querySelector('#cxBody tr[data-cx-id="p2"]').cells[4].textContent)`);
      assert.deepStrictEqual(calls("codex-patch").at(-1).body, { enabled: false });
      await ev(`document.querySelector('#cxBody [data-cx-action="toggle"][data-id="p2"]').click()`);
      await waitFor(`/Sẵn sàng/.test(document.querySelector('#cxBody tr[data-cx-id="p2"]').cells[4].textContent)`);
      assert.deepStrictEqual(calls("codex-patch").at(-1).body, { enabled: true });
      await ev(`document.querySelector('#btnCxLogin').click()`);
      await waitFor(`document.querySelector('#cxLabel')`);
      await ev(`document.querySelector('#cxLabel').value='acc7'; document.querySelector('#cxLoginForm').requestSubmit()`);
      await waitFor(`document.querySelector('#cxLoginCode')?.textContent==='AB12-CD34E'`);
      assert.deepStrictEqual(calls("codex-login").at(-1).body, { label: "acc7" });
      assert.strictEqual(await ev(`return document.querySelector('#cxLoginUrl').href`), "https://auth.openai.com/codex/device");
      await shot("205-tai-khoan-codex.png");
      await ev(`document.querySelector('#cxLoginCancel').click()`);
      await waitFor(`document.querySelector('#cxForm').classList.contains('hidden')`);
      assert.strictEqual(calls("codex-login-cancel").length, 1);
      await ev(`document.querySelector('.nav-item[data-view="image"]').click()`);
      await waitFor(`document.querySelector('#view-image').classList.contains('active')`);
    });

    await check("#211 Codex: thanh quota 5h / tuần theo màu, làm mới, chọn Model Codex ở API & Cài đặt", async () => {
      await ev(`document.querySelector('.nav-item[data-view="accounts"]').click()`);
      await waitFor(`document.querySelectorAll('#cxBody [data-cx-quota]').length===8`);
      await ev(`document.querySelector('#cxBlock').open=true`);
      const bars = await ev(`return [...document.querySelectorAll('#cxBody tr[data-cx-id]')].map(r=>[...r.querySelectorAll('.cxq')].map(q=>q.className.replace('cxq ','')+':'+q.textContent.replace(/\\s+/g,' ').trim()))`);
      assert.match(bars[0][0], /^hi:Quota 5h 75% làm mới sau 1h [0-7]m$/);
      assert.match(bars[0][1], /^hi:Quota Tuần 96% làm mới sau 5d 1[01]h$/);
      assert.match(bars[1][0], /^mid:Quota 5h 35%/);
      assert.match(bars[2][0], /^low:Quota 5h 10%/);
      assert.match(bars[3][0], /^low:Quota 5h 0%/);
      await shot("211-codex-quota.png");
      await ev(`document.querySelector('#btnCxRefresh').click()`);
      const t = Date.now();
      while (!calls("codex-refresh").length && Date.now() - t < 5000) await sleep(50);
      assert.strictEqual(calls("codex-refresh").length, 1);
      await ev(`document.querySelector('.nav-item[data-view="api"]').click()`);
      await ev(`window.CodexProfiles.loadModels()`);
      await waitFor(`document.querySelector('#setCodexModel').options.length===3`);
      assert.deepStrictEqual(await ev(`return [...document.querySelector('#setCodexModel').options].map(o=>o.value+'='+o.textContent)`), ["=Mặc định của Codex", "gpt-6.1-sol=GPT-6.1-Sol (mặc định)", "gpt-6-luna=GPT-6-Luna"]);
      await ev(`const s=document.querySelector('#setCodexModel'); s.value='gpt-6-luna'; s.dispatchEvent(new Event('change')); document.querySelector('#btnSaveSettings').click()`);
      const t2 = Date.now();
      while (!calls("codex-settings").length && Date.now() - t2 < 5000) await sleep(50);
      assert.deepStrictEqual(calls("codex-settings").at(-1).body, { model: "gpt-6-luna" });
      await shot("211-cai-dat-model-codex.png");
      await ev(`document.querySelector('.nav-item[data-view="image"]').click()`);
      await waitFor(`document.querySelector('#view-image').classList.contains('active')`);
    });

    await check("Lưu vào KOL và Xóa gọi đúng API; Dừng gọi DELETE /jobs/{id}", async () => {
      const [a, b] = fake.lib;
      await ev(`document.querySelector('#igLibGrid .gi[data-gi="${a.id}"] [data-act="kol"]').click()`);
      const t = Date.now();
      while (!calls("to-kol").length && Date.now() - t < 5000) await sleep(50);
      assert.deepStrictEqual(calls("to-kol").map((c) => c.id), [a.id]);
      assert.ok(calls("to-kol")[0].body.name);
      await ev(`document.querySelector('#igLibGrid .gi[data-gi="${b.id}"] [data-act="del"]').click()`);
      await waitFor(`!document.querySelector('#igLibGrid .gi[data-gi="${b.id}"]')`);
      assert.deepStrictEqual(calls("delete").map((c) => c.id), [b.id]);
      assert.ok(!fake.lib.some((x) => x.id === b.id));
      await ev(`document.querySelector('#igRunLib [data-run-hide]')?.click(); document.querySelector('#igGo').click()`);
      await waitFor(`!document.querySelector('#igStop').classList.contains('hidden')`);
      await ev(`document.querySelector('#igStop').click()`);
      await waitFor(`/Đã dừng/.test(document.querySelector('#igRunLib .run-hd')?.textContent||'') && document.querySelector('#igStop').classList.contains('hidden')`);
      assert.strictEqual(calls("cancel").length, 1);
      assert.strictEqual(calls("cancel")[0].id, [...fake.jobs.keys()].at(-1));
    });

    await check("Kho ảnh thu gọn: phần tạo ảnh rộng ra, nhớ sau khi tải lại; mở lại từ dải bên cạnh", async () => {
      const w0 = (await rect("#igTa > .mk-card")).w;
      await ev(`document.querySelector('#igLibClose').click()`);
      await waitFor(`document.querySelector('#igTa').classList.contains('lib-closed')`);
      const w1 = (await rect("#igTa > .mk-card")).w;
      assert.ok(w1 > w0 + 500, `rộng ra: ${w0} → ${w1}`);
      assert.strictEqual(await ev(`return getComputedStyle(document.querySelector('#igTa > .lib-card')).display`), "none");
      assert.strictEqual(await ev(`return document.querySelector('#igLibToggle').textContent.trim()`), "Mở Kho ảnh");
      await open();
      assert.ok(await ev(`return document.querySelector('#igTa').classList.contains('lib-closed') && document.querySelector('#igRail').offsetParent!==null`), "thu gọn sau khi tải lại");
      assert.strictEqual(await ev(`return document.querySelector('#igRailCount').textContent`), String(fake.lib.length));
      await shot("124-app-kho-thu-gon.png");
      await ev(`document.querySelector('#igRail').click()`);
      await waitFor(`!document.querySelector('#igTa').classList.contains('lib-closed')`);
      await open();
      assert.ok(await ev(`return !document.querySelector('#igTa').classList.contains('lib-closed')`), "mở sau khi tải lại");
      assert.ok(Math.abs((await rect("#igTa > .mk-card")).w - w0) < 2);
    });

    await check(`"Dùng cho Sản xuất" chuyển sang tab Sản xuất với ảnh đã gắn vào luồng đang chọn`, async () => {
      const e = fake.lib.find((x) => x.template === "sheet");
      await ev(`document.querySelector('#igLibGrid .gi[data-gi="${e.id}"] [data-act="use"]').click()`);
      await waitFor(`document.querySelector('#view-batch').classList.contains('active')`);
      const r = await ev(`const rows=window.EmBongUI.getRows(); return rows.map(r=>({id:r.id, ch:r.characterImage?.name||'', b64:(r.characterImage?.b64||'').length>1000, thumb:Boolean(document.querySelector('#batchTableBody img.ref-thumb[data-row-action="preview-character"][data-id="'+r.id+'"]'))}))`);
      assert.deepStrictEqual(r, [{ id: "r1", ch: `kho-anh-${e.id}.png`, b64: true, thumb: true }]);
      const t = Date.now();
      while (Date.now() - t < 5000 && store.getBatchRows()[0]?.characterImage?.name !== `kho-anh-${e.id}.png`) await sleep(100);
      const saved = JSON.parse(fs.readFileSync(store.batchRowsFile, "utf8"));
      assert.strictEqual(saved[0].characterImage.name, `kho-anh-${e.id}.png`, "đã lưu bảng luồng");
      await shot("124-app-san-xuat.png");
    });

    await check("theme sáng dùng token của app", async () => {
      await ev(`document.documentElement.dataset.theme='light'; document.querySelector('.nav-item[data-view="image"]').click()`);
      await waitFor(`document.querySelector('#view-image').classList.contains('active')`);
      assert.strictEqual(await ev(`return getComputedStyle(document.querySelector('#igTa > .lib-card')).backgroundColor`), "rgb(255, 255, 255)");
      await shot("124-app-sang.png");
    });

    await check("không lỗi JS trên trang", async () => {
      assert.deepStrictEqual(errors, []);
    });
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    for (const j of fake.jobs.values()) for (const s of j.streams) s.destroy();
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
