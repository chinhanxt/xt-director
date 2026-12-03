// e2e #86: tab Hậu kỳ agent dựng trên app thật (server + Chrome headless, CDP) với API FlowFit giả.
// Chạy: node test/e2e/post-agent-ui.e2e.js [thư-mục-ảnh]
// API giả theo hợp đồng #76 / #81: POST /edits, /chat, /ops, /cancel, /render, GET /stream (SSE, Last-Event-ID), /jobs.
// Test đẩy sự kiện giả vào stream, ngắt stream giữa chừng; không gọi agent, Muse hay ffmpeg render thật.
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeClip(file, seconds, color) {
  execFileSync("ffmpeg", [
    "-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=180x320:r=24:d=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=220:sample_rate=48000:duration=${seconds}`,
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file,
  ]);
}

// FlowFit giả: ghi lại lời gọi; stream phát lại sự kiện từ Last-Event-ID (chồng 1 sự kiện để thử chống trùng).
function fakeFlowfit(resultFile) {
  const calls = [];
  const events = [];
  const streams = new Set();
  const lastIds = [];
  const jobs = [];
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
      if (process.env.E2E_DEBUG) console.log("  fake:", req.method, req.url, req.headers["last-event-id"] || "");
      const body = raw ? JSON.parse(raw) : null;
      if (url === "/api/post/options") return send(200, { music: [{ id: "music-cozy-acoustic", name: "Cozy Acoustic", duration: 62 }], voices: [] });
      if (url === "/api/post/jobs") return send(200, { jobs });
      if (url === "/api/post/edits" && req.method === "POST") {
        calls.push({ kind: "edits", body });
        return send(200, { id: EDIT, rev: 0, clips: body.clips, meta: body.meta });
      }
      const m = url.match(/^\/api\/post\/edits\/(\w+)\/(chat|ops|cancel|render|stream)$/);
      if (m && m[1] === EDIT) {
        const kind = m[2];
        if (kind === "stream") {
          const last = Number(req.headers["last-event-id"] || 0);
          lastIds.push(req.headers["last-event-id"] || null);
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
          for (const ev of events.filter((e) => e.id >= last)) res.write(frame(ev));
          streams.add(res);
          res.on("close", () => streams.delete(res));
          return;
        }
        calls.push({ kind, body });
        if (kind === "chat") return send(200, { queued: true, waiting: 0 });
        if (kind === "cancel") return send(200, { cancelled: 1, rev: 3 });
        if (kind === "render") return send(200, { id: "r9", status: "queued" });
        return send(200, { id: EDIT, rev: 4 });
      }
      if (url.startsWith("/files/")) {
        res.writeHead(200, { "Content-Type": "video/mp4" });
        return fs.createReadStream(resultFile).pipe(res);
      }
      send(404, { detail: "Not Found" });
    });
  });
  const push = (event, data, live = true) => {
    const ev = { id: events.length + 1, event, data };
    events.push(ev);
    if (live) for (const s of streams) s.write(frame(ev));
  };
  const drop = () => {
    for (const s of streams) s.destroy();
    streams.clear();
  };
  return new Promise((r) =>
    srv.listen(0, "127.0.0.1", () => r({ srv, calls, push, drop, lastIds, jobs, streams, port: srv.address().port }))
  );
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
        await new Promise((res, rej) => {
          ws.onopen = res;
          ws.onerror = rej;
        });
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e86-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e86-chrome-"));
  const store = new Store(dataDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  const names = ["Hook.mp4", "Thử màu.mp4", "CTA.mp4"];
  const colors = ["0xd8cfc0", "0xb9c0c4", "0xd9c2bd"];
  names.forEach((n, i) => makeClip(path.join(store.mediaDir, n), 3, colors[i]));
  const clipUrl = (n) => `/v1/media/${encodeURIComponent(n)}`;
  store.saveBatchRows([
    {
      id: "r1", prompt: "Đạo diễn AI · Thử đồ · Váy lụa xanh", productTitle: "Váy lụa xanh", status: "done",
      clips: names.map((n) => ({ url: clipUrl(n), filename: n })),
    },
  ]);
  store.saveSettings({ aiModel: "claude-sonnet-4-6-thinking" });

  const engine = {
    keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "",
    startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {},
  };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  const fake = await fakeFlowfit(path.join(store.mediaDir, names[0]));
  server.flowfit = { status: () => ({ running: true, port: fake.port }), start: async () => true, stop: async () => {} };
  const base = await server.start();

  const cdpPort = await freePort();
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank",
  ], { stdio: "ignore" });
  const { ws, send } = await cdpConnect(cdpPort);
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
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || "exception");
    });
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
        await sleep(100);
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
    const txt = (sel) => ev(`return document.querySelector(${JSON.stringify(sel)})?.textContent.trim()`);
    const stepChips = () => ev(`return [...document.querySelectorAll('#paJobSteps .st')].map(s=>s.textContent.trim())`);

    await waitFor(`document.readyState==='complete' && window.PostAgent && document.querySelector('.nav-item[data-view="post"]')`);
    await sleep(800);
    await ev(`window.PostAgent.state.retryMs = 150; window.PostAgent.state.revealMs = 5`);

    await check("#108: mở Hậu kỳ vào thẳng chế độ Hiện (không màn chọn mẫu / phụ đề); Nguồn có Luồng 1 với 3 clip", async () => {
      await ev(`document.querySelector('.nav-item[data-view="post"]').click()`);
      await waitFor(`document.querySelectorAll('#paLibBody .ctile').length===3`);
      const s = await ev(`return {mode:document.querySelector('#postAgent').dataset.mode, manual:document.querySelector('#postManual').classList.contains('hidden'),
        start:Boolean(document.querySelector('#paStart, #paTplGrid, #paCapGrid')), group:document.querySelector('#paLibBody .src-grp .hd').textContent.trim()}`);
      assert.strictEqual(s.mode, "hien");
      assert.strictEqual(s.manual, true);
      assert.strictEqual(s.start, false);
      assert.match(s.group, /^Luồng 1 · Váy lụa xanh/);
    });

    await check("Mở luồng: POST /edits (meta không mẫu / phụ đề), rồi chat gửi đúng payload; sang chế độ Nền", async () => {
      await ev(`document.querySelector('[data-open-row="r1"]').click()`);
      await waitFor(`window.PostAgent.state.job`);
      await shot("08e-hau-ky-nguon.png");
      await ev(`document.querySelector('#paInput').value='Dựng video thử váy này, hook mạnh, CTA giỏ hàng'; document.querySelector('#btnPaSend').click()`);
      await waitFor(`!document.querySelector('#btnPaCancel').classList.contains('hidden')`);
      await ev(`document.querySelector('[data-pa-mode="nen"]').click()`);
      await waitFor(`document.querySelector('#postAgent').dataset.mode==='nen'`);
      await sleep(300);
      const dir = server.store.mediaDir;
      assert.deepStrictEqual(fake.calls.map((c) => c.kind), ["edits", "chat"]);
      assert.deepStrictEqual(fake.calls[0].body, {
        clips: names.map((n) => ({ src: `${dir}/${n}` })),
        meta: { title: "Váy lụa xanh", source: "row:r1" },
      });
      assert.deepStrictEqual(fake.calls[1].body, { text: "Dựng video thử váy này, hook mạnh, CTA giỏ hàng", model: "claude-sonnet-4-6-thinking" });
    });

    await check("Nền: % và bước cập nhật theo sự kiện giả; hàng đợi từ /api/post/jobs", async () => {
      const t0 = Date.now();
      while (!fake.streams.size && Date.now() - t0 < 5000) await sleep(50);
      assert.ok(fake.streams.size, "client chưa mở stream");
      fake.jobs.push(
        { id: "r1", edit: EDIT, status: "running", quality: "draft", progress: 0.42, created: 2 },
        { id: "r0", edit: "f0f0f0f0f0", status: "done", quality: "final", progress: 1, file: "/files/post/f0/hau_ky.mp4", finished: 1761630000, created: 1 }
      );
      fake.push("step", { text: "Chép lời 2 clip" });
      fake.push("step", { text: "Lên kịch bản dựng (vòng 1/3)…" });
      fake.push("say", { text: "Kế hoạch: mẫu Thử đồ, phụ đề karaoke K01, hook chữ to 1,5 giây đầu, CTA giỏ hàng cuối." });
      fake.push("op", { rev: 1, op: { op: "clip.trim", index: 0, in: 0.6 } });
      fake.push("op", { rev: 2, op: { op: "caption.from_words", style: "K01" } });
      fake.push("op", { rev: 3, op: { op: "text.add", t0: 0, t1: 1.5, text: "Ai dáng nhỏ coi nè" } });
      fake.push("render", { job: "r1", progress: 0.42, stage: "Ghép clip" });
      await waitFor(`/Render 42%/.test(document.querySelector('#paJobStage').textContent)`);
      assert.deepStrictEqual(await stepChips(), ["Chép lời 2 clip", "Lên kịch bản dựng (vòng 1/3)…"]);
      assert.match(await txt("#paJobMeta"), /vòng 1\/3.*Đã áp 3 thao tác/);
      assert.strictEqual(await ev(`return document.querySelector('#paJobBar').style.width`), "42%");
      await waitFor(`document.querySelectorAll('#paQueue .q-item').length===2`);
      assert.match(await txt("#paTopInfo"), /1 đang chạy.*0 chờ.*1 xong/);
      await shot("08c-hau-ky-nen.png");
    });

    await check("ngắt stream giả rồi nối lại bằng Last-Event-ID: không mất bước, không trùng", async () => {
      fake.drop();
      fake.push("step", { text: "Tự kiểm bản nháp…" }, false);
      await waitFor(`[...document.querySelectorAll('#paJobSteps .st')].length===3`, 5000);
      assert.deepStrictEqual(fake.lastIds, [null, "7"]);
      assert.deepStrictEqual(await stepChips(), ["Chép lời 2 clip", "Lên kịch bản dựng (vòng 1/3)…", "Tự kiểm bản nháp…"]);
      assert.strictEqual(await ev(`return document.querySelectorAll('#paLog > div').length`), 3);
      assert.match(await txt("#paJobMeta"), /Đã áp 3 thao tác/);
      assert.strictEqual(await ev(`return window.PostAgent.state.job.items.filter(i=>i.kind==='say').length`), 1);
    });

    await check("sang tab Sản xuất: sidebar Hậu kỳ có vòng tiến độ + %, rê chuột hiện thẻ job", async () => {
      await ev(`document.querySelector('.nav-item[data-view="batch"]').click()`);
      fake.push("render", { job: "r1", progress: 0.6, stage: "Ghép clip" });
      await waitFor(`document.querySelector('.nav-item[data-view="post"] .nav-prog')?.textContent.trim()==='60%'`);
      assert.ok(await ev(`return Boolean(document.querySelector('.nav-item[data-view="post"] .nav-prog svg.ring'))`));
      await ev(`document.querySelector('.nav-item[data-view="post"]').dispatchEvent(new MouseEvent('mouseenter'))`);
      await waitFor(`!document.querySelector('#paPeek').classList.contains('hidden')`);
      assert.strictEqual(await txt("#paPeekStage"), "Render 60%");
      await ev(`document.documentElement.dataset.theme='dark'`);
      await shot("08d-tab-khac-tien-do.png");
    });

    await check("sự kiện done giả: toast có nút Mở, vòng tiến độ tắt; Mở về Hậu kỳ chế độ Hiện", async () => {
      await ev(`document.querySelector('.nav-item[data-view="post"]').dispatchEvent(new MouseEvent('mouseleave'))`);
      fake.push("done", { job: "r1", file: `/files/post/${EDIT}/render-r1/hau_ky.mp4` });
      fake.push("done", { agent: true, file: `/files/post/${EDIT}/render-r2/hau_ky.mp4`, url: clipUrl("Hook.mp4"), summary: "Xong", passed: true, rounds: 1 });
      await waitFor(`document.querySelector('.pa-toast [data-pa-toast-open]')`);
      assert.match(await txt(".pa-toast span"), /Đã dựng xong Váy lụa xanh/);
      await sleep(400);
      assert.strictEqual(await ev(`return document.querySelectorAll('.pa-toast').length`), 1, "#168: 1 lượt chỉ 1 toast");
      assert.strictEqual(await ev(`return document.querySelector('.nav-item[data-view="post"] .nav-prog')`), null);
      await shot("08d-tab-khac-toast.png");
      await ev(`document.documentElement.dataset.theme='light'; document.querySelector('.pa-toast [data-pa-toast-open]').click()`);
      await waitFor(`document.querySelector('#view-post').classList.contains('active') && document.querySelector('#postAgent').dataset.mode==='hien'`);
      const pv = await ev(`return {src:document.querySelector('#paLive').getAttribute('src'), edit:window.PostTimeline.hasEdit()}`);
      assert.ok(pv.edit ? /\/preview\/\?rev=\d+$/.test(pv.src) : pv.src === clipUrl("Hook.mp4"), JSON.stringify(pv)); // một khung xem trước (#107)
    });

    await check("khung chat: tin người dùng, câu agent, bước có thao tác có dấu xong; hoàn tác một bước gửi đúng 3 undo", async () => {
      await waitFor(`document.querySelector('#paMsgs .m-agent') && !document.querySelector('#paMsgs .caret')`);
      const s = await ev(`return {user:document.querySelector('#paMsgs .m-user').textContent, ops:[...document.querySelectorAll('#paMsgs .op')].map(o=>o.className+'|'+o.querySelector('.t').textContent), model:document.querySelector('#paModel').textContent.trim()}`);
      assert.match(s.user, /^Dựng video thử váy này/);
      // #109: bước xong mà không áp thao tác nào không thành dòng (không còn danh sách bước dài)
      assert.deepStrictEqual(s.ops, ["op done|Lên kịch bản dựng (vòng 1/3)…"]);
      assert.strictEqual(s.model, "Claude");
      assert.strictEqual(await ev(`return document.querySelectorAll('#paMsgs [data-pa-undo]').length`), 1);
      await ev(`document.querySelector('#paMsgs [data-pa-undo]').click()`);
      await waitFor(`document.querySelector('#paMsgs .op.undone')`);
      const call = fake.calls.find((c) => c.kind === "ops");
      assert.deepStrictEqual(call.body, { ops: [{ op: "undo" }, { op: "undo" }, { op: "undo" }], by: "user" });
    });

    await check("gõ lệnh gửi chat; Dừng agent (chỉ hiện khi agent chạy) gọi /cancel", async () => {
      await ev(`document.querySelector('#paInput').value='Chữ to hơn'; document.querySelector('#btnPaSend').click()`);
      await waitFor(`!document.querySelector('#btnPaCancel').disabled && document.querySelector('#btnPaCancel').offsetParent!==null`);
      await sleep(200);
      const chat = fake.calls.filter((c) => c.kind === "chat").pop();
      assert.deepStrictEqual(chat.body, { text: "Chữ to hơn", model: "claude-sonnet-4-6-thinking" });
      fake.push("step", { text: "Lên kịch bản dựng (vòng 1/3)…" });
      fake.push("say", { text: 'Câu "vải rủ mát lắm" đang tắt sớm 0,3 giây. Kéo dài tới hết chữ "lắm" rồi mới nhấn từ khoá.' });
      fake.push("op", { rev: 5, op: { op: "caption.style", style: { size: 64 } } });
      await waitFor(`document.querySelectorAll('#paMsgs .op').length===2 && !document.querySelector('#paMsgs .caret')`);
      await shot("08b-hau-ky-hien-chat.png");
      await ev(`document.querySelector('#btnPaCancel').click()`);
      await sleep(300);
      assert.ok(fake.calls.some((c) => c.kind === "cancel"), "chưa gọi /cancel");
      fake.push("error", { agent: true, cancelled: true, error: "Đã dừng theo yêu cầu" });
      await waitFor(`document.querySelector('#btnPaCancel').disabled && document.querySelector('#btnPaCancel').offsetParent===null`);
      await sleep(400);
      assert.strictEqual(await ev(`return document.querySelectorAll('.pa-toast').length`), 0, "#168: đang ở Hậu kỳ thì không toast 'agent dừng'");
    });

    await check("#141: câu say hiện dần từng ký tự có con trỏ mảnh, cuối cùng đủ chữ; giảm chuyển động thì hiện ngay", async () => {
      const text = "Đã chọn vệt sáng lướt ở 3,2 giây và chuyển cảnh lia nhanh / đẩy ngang hợp kiểu sale.";
      await ev(`window.PostAgent.state.revealMs = 30`);
      fake.push("say", { text });
      await waitFor(`document.querySelector('#paMsgs .m-agent.typing .caret')`);
      const mid = await ev(`return document.querySelector('#paMsgs .m-agent.typing .say').textContent`);
      assert.ok(mid.length > 0 && mid.length < text.length && text.startsWith(mid), mid);
      const caret = await ev(`const c=document.querySelector('#paMsgs .m-agent.typing .caret'); return c.getBoundingClientRect().width`);
      assert.ok(caret > 0 && caret <= 3, `con trỏ mảnh: ${caret}px`);
      await waitFor(`!document.querySelector('#paMsgs .caret')`, 8000);
      const says = await ev(`return [...document.querySelectorAll('#paMsgs .m-agent .say')].map(s=>s.textContent)`);
      assert.strictEqual(says.at(-1), text);
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      const t2 = "Giảm chuyển động: câu này hiện ngay cả câu, không gõ từng chữ.";
      fake.push("say", { text: t2 });
      await waitFor(`[...document.querySelectorAll('#paMsgs .m-agent .say')].some(s=>s.textContent.length>0 && ${JSON.stringify(t2)}.startsWith(s.textContent) && s.textContent.startsWith('Giảm'))`);
      const first = await ev(`return [...document.querySelectorAll('#paMsgs .m-agent .say')].at(-1).textContent`);
      assert.strictEqual(first, t2, "giảm chuyển động: lần vẽ đầu đã đủ câu");
      assert.strictEqual(await ev(`return document.querySelectorAll('#paMsgs .caret').length`), 0);
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
      await ev(`window.PostAgent.state.revealMs = 5`);
    });

    await check("Dựng tay mở giao diện cũ (post.js) như trước; Agent dựng quay lại", async () => {
      await ev(`document.querySelector('[data-pa-mode="nen"]').click()`);
      await ev(`document.querySelector('#btnPaNew').click()`);
      await waitFor(`document.querySelector('#postAgent').dataset.mode==='hien' && !window.PostAgent.state.job && document.querySelector('#btnPaManual')`);
      await waitFor(`document.querySelector('#paLive').style.visibility==='hidden' && !document.querySelector('#paLiveEmpty').classList.contains('hidden')`); // không còn khung clip cũ
      await ev(`document.querySelector('#btnPaManual').click()`);
      await waitFor(`!document.querySelector('#postManual').classList.contains('hidden') && document.querySelector('#postAgent').classList.contains('hidden')`);
      await waitFor(`document.querySelectorAll('#postClipRows .pk-item').length===3`);
      assert.ok(await ev(`return document.querySelector('#btnPostExport').offsetParent!==null`));
      await ev(`document.querySelector('#btnPostAgent').click()`);
      await waitFor(`document.querySelector('#postAgent').dataset.mode==='hien' && !document.querySelector('#postAgent').classList.contains('hidden')`);
    });

    await check("không lỗi JS trên trang", async () => {
      assert.deepStrictEqual(errors, []);
    });
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    fake.drop();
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
