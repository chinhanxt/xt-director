// e2e #27: Sản xuất · dòng luồng mở rộng trên app thật (server + Chrome headless, CDP), FlowFit giả + Muse giả.
// Chạy: node test/e2e/clips-ui.e2e.js [thư-mục-ảnh]
// Mỗi lần một Chrome headless; không gọi Muse, không gọi agy.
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function jpg(color) {
  const f = path.join(os.tmpdir(), `qa27-${color}.jpg`);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=96x128`, "-frames:v", "1", f]);
  const b64 = fs.readFileSync(f).toString("base64");
  fs.rmSync(f);
  return { b64, mime: "image/jpeg", dataUrl: `data:image/jpeg;base64,${b64}` };
}

function mp4(dir, name, color) {
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=90x160:d=1`, "-pix_fmt", "yuv420p", path.join(dir, name)]);
  return { url: `/v1/media/${name}`, filename: name };
}

// QC giả theo tên file: clip 2 cũ hỏng tay, các clip khác đạt.
const QC = {
  "son_clip1.mp4": { pass: true, score: 8, issues: "", fix: "" },
  "son_clip2.mp4": { pass: false, score: 5, issues: "Tay méo, ngón trái dính nhau giây 4–6", fix: "Bàn tay khép tự nhiên, cầm son bằng 3 ngón" },
  "son_clip3.mp4": { pass: true, score: 9, issues: "", fix: "" },
};

function fakeFlowfit() {
  const calls = { uploads: 0, qc: [] };
  const srv = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      if (req.url === "/api/uploads" && req.method === "POST") {
        calls.uploads += 1;
        const name = raw.toString("latin1").match(/filename="([^"]+)"/)[1];
        return send(200, { image: `/files/uploads/${name}` });
      }
      if (req.url === "/api/qc" && req.method === "POST") {
        const body = JSON.parse(raw.toString());
        calls.qc.push(body);
        const qc = QC[path.basename(body.clip)] || { pass: true, score: 8, issues: "", fix: "" };
        return setTimeout(() => send(200, { ...qc, sheet: "/files/qc/x.jpg" }), 150);
      }
      send(404, { detail: "Not Found" });
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, calls, port: srv.address().port })));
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa27-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "qa27-chrome-"));
  const store = new Store(dataDir);
  const media = store.mediaDir;
  const clips = [mp4(media, "son_clip1.mp4", "0xd8c3a5"), mp4(media, "son_clip2.mp4", "0x9fa8ad"), mp4(media, "son_clip3.mp4", "0xb3928c")];
  const redoClip2 = mp4(media, "son_redo2.mp4", "0xa3a58e");
  const stitched = mp4(media, "tai_nghe.mp4", "0xc7b49b");
  const product = { ...jpg("0x9c2f3a"), name: "son-05.jpg" };
  const kol = { ...jpg("0xd8c3a5"), name: "Linh.jpg" };
  const THREAD = "https://www.muse.ai/chat/thread-son";
  const PLAN = [
    { prompt: "Close-up, she opens the velvet lipstick", dialogue: "Ai môi khô xem nè!" },
    { prompt: "Continuing: she applies the lipstick in one stroke", dialogue: "Lướt một lần là lên màu." },
    { prompt: "Medium shot, lipstick next to her cheek", dialogue: "Bấm giỏ hàng nha!" },
  ];
  const base = { selected: true, mode: "video", aspectRatio: "9:16", duration: "30s", quality: "4K", productImage: product, characterImage: kol };
  store.saveBatchRows([
    { ...base, id: "r1", streamLabel: "SP (son-05.jpg)", prompt: "Đạo diễn AI · KOC review · Son kem lì Velvet 05", status: "done", accountName: "Muse 01",
      mediaUrl: clips[0].url, filename: clips[0].filename, clips, threadUrl: THREAD, clipPlan: PLAN },
    { ...base, id: "r2", streamLabel: "SP (tai-nghe)", prompt: "Người mẫu cầm tai nghe, giới thiệu ngắn gọn", status: "done", accountName: "Muse 03",
      mediaUrl: stitched.url, filename: stitched.filename, clips: [] },
    { ...base, id: "r3", streamLabel: "SP (dam-maxi)", prompt: "Người mẫu mặc đầm maxi đi dạo", status: "idle" },
  ]);

  // Muse giả: chạy lần đầu trả 3 clip; làm lại clip k thay đúng clip k bằng son_redo<k>.mp4.
  const museCalls = [];
  const redoCalls = [];
  const engine = {
    keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "",
    startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {},
    async generateVideo(args) {
      museCalls.push(args);
      await sleep(200);
      return { taskId: `t${museCalls.length}`, accountName: "Muse 01", threadUrl: THREAD, video: clips[0], clips };
    },
    async redoClip(args) {
      redoCalls.push(args);
      await sleep(300);
      const list = args.clips.map((c) => ({ url: c.url, filename: c.filename }));
      list[args.clipIndex - 1] = args.clipIndex === 2 ? redoClip2 : mp4(media, `son_redo${args.clipIndex}.mp4`, "0x777777");
      return { taskId: "redo", accountName: "Muse 01", threadUrl: THREAD, video: list[0], clips: list };
    },
  };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  const fake = await fakeFlowfit();
  server.flowfit = { status: () => ({ running: true, port: fake.port }), start: async () => true, stop: async () => {} };
  const baseUrl = await server.start();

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
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__gen=[];const f=window.fetch;window.fetch=(u,o)=>{if(String(u)==="/admin/generate")window.__gen.push(JSON.parse(o.body));return f(u,o)};`,
    });
    await send("Page.navigate", { url: `${baseUrl}/` });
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
      await ev(`document.querySelectorAll('.toast').forEach((t) => t.remove())`);
      await sleep(900);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    const clipRows = `document.querySelectorAll('tr[data-xp-row="r1"] .xp-clip')`;
    const chips = `return [...${clipRows}].map(c=>c.querySelector('.badge').textContent.trim())`;

    await waitFor(`document.readyState==='complete' && window.ClipsView && document.querySelectorAll('#batchTableBody tr[data-row-id]').length===3`);
    await sleep(400);
    // Như mockup 05: ẩn khối thiết lập để thấy bảng luồng.
    await ev(`document.querySelector('#btnToggleBulkDrawer').click()`);

    await check("mặc định mọi dòng đóng; chỉ dòng nhiều clip có nút mở; dòng ghép / chưa có clip giữ hiển thị cũ", async () => {
      const s = await ev(`const td=(id)=>document.querySelector('tr[data-row-id="'+id+'"]');return {
        panels: document.querySelectorAll('tr.xp-row').length,
        toggles: [...document.querySelectorAll('[data-xp]')].map(b=>b.dataset.xp),
        chips: [...td('r1').querySelectorAll('.clip-chip')].map(b=>b.textContent),
        r2thumb: Boolean(td('r2').querySelector('video.result-thumb')),
        r2first: td('r2').children[0].innerHTML.trim(),
        r3result: td('r3').children[9].textContent.trim(),
        cols: td('r1').children.length,
        head: document.querySelectorAll('#batchTable thead th').length,
      }`);
      assert.deepStrictEqual(s, { panels: 0, toggles: ["r1"], chips: ["1", "2", "3"], r2thumb: true, r2first: "", r3result: "—", cols: 11, head: 11 });
    });

    await check("bấm nút mở: 3 dòng clip (thumbnail, chip QC, Làm lại, ⋯) + dòng cuối Storyboard · Làm lại tất cả · Hậu kỳ", async () => {
      await ev(`document.querySelector('[data-xp="r1"]').click()`);
      await waitFor(`${clipRows}.length===3`);
      const s = await ev(`const p=document.querySelector('tr[data-xp-row="r1"]');return {
        open: document.querySelector('tr[data-row-id="r1"]').classList.contains('is-open'),
        names: [...p.querySelectorAll('.xp-name')].map(e=>e.textContent),
        thumbs: [...p.querySelectorAll('video.xp-thumb')].map(v=>v.getAttribute('src')),
        redo: [...p.querySelectorAll('[data-xp-act="redo"]')].map(b=>b.textContent.trim()),
        menus: p.querySelectorAll('.xp-clip .menu-wrap').length,
        foot: [...p.querySelectorAll('.xp-foot .btn')].map(b=>b.textContent.trim()),
        emoji: /\\p{Extended_Pictographic}/u.test(p.textContent),
      }`);
      assert.deepStrictEqual(s, {
        open: true,
        names: ["Clip 1", "Clip 2", "Clip 3"],
        thumbs: clips.map((c) => `${c.url}#t=0.1`),
        redo: ["Làm lại", "Làm lại", "Làm lại"],
        menus: 3,
        foot: ["Storyboard", "Làm lại tất cả", "Hậu kỳ"],
        emoji: false,
      });
    });

    await check("chấm QC từng clip qua /flowfit/api/qc: đường dẫn clip, ảnh KOL + SP, prompt clip; chip điểm / đạt, ghi chú trong tooltip", async () => {
      for (let k = 0; k < 3; k++) {
        await ev(`document.querySelector('tr[data-xp-row="r1"] [data-xp-act="qc"][data-k="${k}"]').click()`);
        await waitFor(`!window.ClipsView.state.busy.size && window.EmBongUI.getRows()[0].clips[${k}].qc`);
      }
      assert.deepStrictEqual(await ev(chips), ["8/10", "5/10 · Tay méo", "9/10"]);
      assert.strictEqual(fake.calls.qc.length, 3);
      assert.deepStrictEqual(fake.calls.qc[1], {
        clip: path.join(media, "son_clip2.mp4"),
        kol_image: "/files/uploads/Linh.jpg",
        product_images: ["/files/uploads/son-05.jpg"],
        prompt: PLAN[1].prompt,
        dialogue: PLAN[1].dialogue,
        audio_mode: "on",
        model: fake.calls.qc[1].model,
      });
      assert.strictEqual(fake.calls.uploads, 2, "ảnh KOL / SP chỉ tải lên FlowFit một lần");
      const s = await ev(`const b=[...${clipRows}].map(c=>c.querySelector('.badge'));return {cls:b.map(x=>x.classList.contains('badge-ok')?'ok':'fail'),title:b[1].title}`);
      assert.deepStrictEqual(s, { cls: ["ok", "fail", "ok"], title: `QC: ${QC["son_clip2.mp4"].issues}\nCâu sửa: ${QC["son_clip2.mp4"].fix}` });
      await shot("05-luong-mo-rong.png");
    });

    await check("menu ⋯ của clip 2: Góp ý… · Xem clip · Tải clip", async () => {
      await ev(`document.querySelectorAll('tr[data-xp-row="r1"] .xp-clip')[1].querySelector('[data-menu-trigger]').click()`);
      await waitFor(`document.querySelector('tr[data-xp-row="r1"] .menu-wrap.open')`);
      const s = await ev(`const m=document.querySelector('tr[data-xp-row="r1"] .menu-wrap.open');return {
        items:[...m.querySelectorAll('.menu-item')].map(i=>i.textContent.trim()),
        dl:m.querySelector('a.menu-item').getAttribute('href'),
        dlName:m.querySelector('a.menu-item').getAttribute('download')}`);
      assert.deepStrictEqual(s, { items: ["Góp ý…", "Xem clip", "Tải clip"], dl: clips[1].url, dlName: clips[1].filename });
      await shot("05b-luong-menu-clip.png");
      await ev(`[...document.querySelectorAll('tr[data-xp-row="r1"] .menu-wrap.open .menu-item')][1].click()`);
      await waitFor(`!document.querySelector('#mediaPreviewModal').classList.contains('hidden')`);
      const src = await ev(`return document.querySelector('#mediaPreviewModal video')?.getAttribute('src')||''`);
      assert.ok(src.includes(clips[1].url), src);
      await ev(`document.getElementById('modalCloseBtn').click()`);
    });

    await check("Góp ý mở ô nhập dưới clip 2 + Làm lại theo góp ý; gửi redo clip 2 kèm note", async () => {
      await ev(`document.querySelectorAll('tr[data-xp-row="r1"] .xp-clip')[1].querySelector('[data-menu-trigger]').click()`);
      await ev(`document.querySelector('tr[data-xp-row="r1"] .menu-wrap.open [data-xp-act="fb"]').click()`);
      await waitFor(`document.querySelector('tr[data-xp-row="r1"] .xp-fb input')`);
      const pos = await ev(`const x=document.querySelector('tr[data-xp-row="r1"] .xp-fb');return x.previousElementSibling.querySelector('.xp-name').textContent`);
      assert.strictEqual(pos, "Clip 2");
      await ev(`const i=document.querySelector('tr[data-xp-row="r1"] .xp-fb input');i.value='Tay trái bị méo lúc cầm son';i.dispatchEvent(new Event('input',{bubbles:true}))`);
      await shot("05c-luong-gop-y.png");
      await ev(`document.querySelector('tr[data-xp-row="r1"] [data-xp-act="redo-note"]').click()`);
      await waitFor(`window.__gen.length===1`);
      const gen = await ev(`return window.__gen[0]`);
      assert.deepStrictEqual(gen.redo, {
        clipIndex: 2,
        threadUrl: THREAD,
        prompt: PLAN[1].prompt,
        note: "Tay trái bị méo lúc cầm son",
        clips: clips.map((c) => ({ url: c.url, filename: c.filename })),
      });
      assert.strictEqual(gen.rowId, "r1");
      await waitFor(`!window.ClipsView.state.busy.size && window.EmBongUI.getRows()[0].clips[1].filename==='son_redo2.mp4'`);
      assert.strictEqual(redoCalls[0].clipIndex, 2);
      assert.strictEqual(redoCalls[0].note, "Tay trái bị méo lúc cầm son");
      const s = await ev(`return {fb:document.querySelectorAll('tr[data-xp-row="r1"] .xp-fb').length, thumb:document.querySelectorAll('tr[data-xp-row="r1"] video.xp-thumb')[1].getAttribute('src')}`);
      assert.deepStrictEqual(s, { fb: 0, thumb: `${redoClip2.url}#t=0.1` });
      assert.deepStrictEqual(await ev(chips), ["8/10", "QC", "9/10"], "clip mới chưa chấm, clip khác giữ điểm");
    });

    await check("bấm Làm lại clip 2 gửi redo.clipIndex=2 (engine đếm từ 1) + threadUrl, note trống", async () => {
      await ev(`document.querySelector('tr[data-xp-row="r1"] [data-xp-act="redo"][data-k="1"]').click()`);
      await waitFor(`window.__gen.length===2`);
      const gen = await ev(`return window.__gen[1]`);
      assert.strictEqual(gen.redo.clipIndex, 2);
      assert.strictEqual(gen.redo.threadUrl, THREAD);
      assert.strictEqual(gen.redo.note, "");
      assert.strictEqual(gen.redo.clips[1].filename, "son_redo2.mp4");
      await waitFor(`!window.ClipsView.state.busy.size`);
      assert.strictEqual(redoCalls.length, 2);
    });

    await check("lưu bảng: clip mới, điểm QC và threadUrl còn sau khi tải lại", async () => {
      await sleep(300);
      const r1 = store.getBatchRows().find((r) => r.id === "r1");
      assert.strictEqual(r1.threadUrl, THREAD);
      assert.deepStrictEqual(r1.clips.map((c) => [c.filename, c.qc?.score ?? null]), [["son_clip1.mp4", 8], ["son_redo2.mp4", null], ["son_clip3.mp4", 9]]);
    });

    await check("Tự làm lại clip lỗi (Nâng cao): Làm lại tất cả chạy lại luồng, chấm 3 clip, clip 2 dưới 7 thì làm lại theo câu sửa, chấm lại", async () => {
      await ev(`const c=document.querySelector('#bulkAutoRedoCheck');c.checked=true;c.dispatchEvent(new Event('change'))`);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_auto_redo')`), "1");
      const qcBefore = fake.calls.qc.length;
      await ev(`document.querySelector('tr[data-xp-row="r1"] [data-row-action="run"]').click()`);
      await waitFor(`window.__gen.length===4 && !window.ClipsView.state.busy.size && window.EmBongUI.getRows()[0].clips[1].qc`, 20000);
      const gens = await ev(`return window.__gen.slice(2)`);
      assert.strictEqual("redo" in gens[0], false, "Làm lại tất cả = chạy lại cả luồng");
      assert.strictEqual(museCalls.length, 1);
      assert.deepStrictEqual(gens[1].redo.clipIndex, 2);
      assert.strictEqual(gens[1].redo.note, QC["son_clip2.mp4"].fix);
      assert.deepStrictEqual(fake.calls.qc.slice(qcBefore).map((b) => path.basename(b.clip)), ["son_clip1.mp4", "son_clip2.mp4", "son_redo2.mp4", "son_clip3.mp4"]);
      assert.deepStrictEqual(await ev(chips), ["8/10", "8/10", "9/10"]);
      await ev(`const c=document.querySelector('#bulkAutoRedoCheck');c.checked=false;c.dispatchEvent(new Event('change'))`);
    });

    await check("Hậu kỳ mở tab Hậu kỳ với luồng này; nút đóng thu dòng lại", async () => {
      await ev(`document.querySelector('tr[data-xp-row="r1"] [data-row-action="post"]').click()`);
      await waitFor(`document.querySelector('#view-post').classList.contains('active') && document.querySelectorAll('#postClipRows .pk-clip').length===3`);
      await ev(`document.querySelector('.nav-item[data-view="batch"]').click()`);
      await ev(`document.querySelector('[data-xp="r1"]').click()`);
      await waitFor(`!document.querySelector('tr.xp-row')`);
    });

    await check("không lỗi JS trên trang", async () => {
      assert.deepStrictEqual(errors, []);
    });
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    await server.stop();
    fake.srv.close();
    await sleep(300);
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
  console.log(`# pass ${results.length} · fail ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(`not ok - ${err.stack || err.message}`);
  process.exit(1);
});
