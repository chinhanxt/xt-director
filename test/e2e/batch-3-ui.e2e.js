// e2e #197: Sản xuất · chạy 1 lô 3 luồng cùng lúc bằng Muse giả, kiểm icon / trạng thái / nút từng hàng sau khi icon
// hàng đổi sang background-image. #200: ảnh Nhân vật + Sản phẩm của 3 luồng chọn từ Kho ảnh (FlowFit giả), Muse giả
// phải nhận đúng các ảnh đó. Chạy: node test/e2e/batch-3-ui.e2e.js [thư-mục-ảnh]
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

// Kho ảnh giả (#200): 1 chân dung + 3 ảnh SP, PNG thật
function khoFixture() {
  return [["k0a0b0c0d0", "0xd8c3a5"], ["k1a0b0c0d0", "0x9c2f3a"], ["k2a0b0c0d0", "0x2f6f9c"], ["k3a0b0c0d0", "0x6f9c2f"]].map(([id, color], i) => {
    const f = path.join(os.tmpdir(), `qa200-${id}.png`);
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=96x128`, "-frames:v", "1", f]);
    const buf = fs.readFileSync(f);
    fs.rmSync(f);
    return { id, file: `/files/images/${id}.png`, template: i ? "product-shot" : "kol-portrait", summary_vi: `Ảnh kho ${i}`, created: 1761800000 + i, buf };
  });
}

function fakeFlowfit(kho = []) {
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
      if (req.url.split("?")[0] === "/api/images") return send(200, kho.map(({ buf, ...x }) => x));
      if (req.url === "/api/images/templates") return send(200, []);
      const hit = kho.find((x) => x.file === req.url);
      if (hit) {
        res.writeHead(200, { "Content-Type": "image/png" });
        return res.end(hit.buf);
      }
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa197-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "qa197-chrome-"));
  const store = new Store(dataDir);
  const media = store.mediaDir;
  const kho = khoFixture();
  // #200: luồng chưa có ảnh; ảnh Nhân vật + Sản phẩm chọn từ Kho ảnh trên giao diện
  const base = { selected: true, mode: "video", aspectRatio: "9:16", duration: "10s", quality: "4K", productImage: null, characterImage: null, status: "idle" };
  store.saveBatchRows([
    { ...base, id: "a1", streamLabel: "SP A", prompt: "Người mẫu cầm túi da đi dạo" },
    { ...base, id: "a2", streamLabel: "SP B", prompt: "Người mẫu mặc váy lụa xoay người" },
    { ...base, id: "a3", streamLabel: "SP C", prompt: "Người mẫu đeo đồng hồ giơ tay" },
  ]);
  // Muse giả: mỗi luồng chạy ~4 s rồi trả 1 clip riêng; không gửi gì ra ngoài.
  const museCalls = [];
  let n = 0;
  const engine = {
    keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "",
    startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {},
    async generateVideo(args) {
      museCalls.push(args);
      const k = ++n;
      const v = mp4(media, `lo3_${k}.mp4`, ["0xd8c3a5", "0x9fa8ad", "0xb3928c"][(k - 1) % 3]);
      await sleep(4000);
      return { taskId: `t${k}`, accountName: `Muse 0${k}`, threadUrl: `https://www.muse.ai/chat/t${k}`, video: v, clips: [v] };
    },
    async redoClip() { throw new Error("không dùng"); },
  };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  const fake = await fakeFlowfit(kho);
  server.flowfit = { status: () => ({ running: true, port: fake.port }), start: async () => true, stop: async () => {} };
  const baseUrl = await server.start();
  const cdpPort = await freePort();
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
  const { ws, send } = await cdpConnect(cdpPort);
  const errors = [], results = [], failed = [];
  const serverErrors = [];
  const origErr = console.error;
  console.error = (...a) => { if (String(a[0]).includes("Request error")) serverErrors.push(String(a[1] && a[1].message || a[1])); origErr(...a); };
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
    const shot = async (name) => {
      if (!OUT) return;
      fs.mkdirSync(OUT, { recursive: true });
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    const row = (id) => `document.querySelector('#batchTableBody tr[data-row-id="${id}"]')`;
    // icon hàng (#197 là <i class="lucide"> vẽ bằng background-image): mỗi icon nhìn thấy phải có ảnh nền
    const iconsOk = (id) => `[...${row(id)}.querySelectorAll('.lucide')].filter(i=>i.offsetParent).every(i=>i.tagName==='svg'||getComputedStyle(i).backgroundImage.startsWith('url('))`;
    await waitFor(`document.readyState==='complete' && document.querySelectorAll('#batchTableBody tr[data-row-id]').length===3`);
    await sleep(400);

    await check("3 luồng chưa chạy: icon mọi hàng vẽ được (có ảnh nền)", async () => {
      for (const id of ["a1", "a2", "a3"]) assert.ok(await ev(`return ${iconsOk(id)}`), `icon hàng ${id}`);
    });

    await check("ảnh từ Kho: Nhân vật cố định (Thiết lập) + Sản phẩm từng hàng chọn qua menu Kho ảnh", async () => {
      const pick = async (btn, id) => {
        await ev(`document.querySelector(${JSON.stringify(btn)}).click()`);
        await waitFor(`document.querySelector('.src-pop.open')`);
        await ev(`[...document.querySelectorAll('.src-pop.open .menu-item')].find(b=>b.textContent.trim()==='Kho ảnh').click()`);
        await waitFor(`document.querySelector('.kol-pick [data-kp-id="${id}"]')`);
        await ev(`document.querySelector('.kol-pick [data-kp-id="${id}"]').click()`);
        await waitFor(`!document.querySelector('.kol-pick')`);
      };
      await pick("#btnUploadBulkCharacter", kho[0].id);
      for (const [i, id] of ["a1", "a2", "a3"].entries()) {
        await pick(`#batchTableBody [data-row-action="upload-product"][data-id="${id}"]`, kho[i + 1].id);
        await waitFor(`document.querySelector('#batchTableBody [data-row-action="preview-product"][data-id="${id}"]')`);
      }
      await waitFor(`['a1','a2','a3'].every(id=>document.querySelector('#batchTableBody [data-row-action="preview-character"][data-id="'+id+'"]'))`);
      await sleep(400);
    });

    await check("bấm Chạy: cả 3 hàng cùng sang đang chạy (nhãn trạng thái + thanh tiến độ), icon vẽ được", async () => {
      await ev(`document.querySelector('#btnRunSelectedBatch').click()`);
      await waitFor(`['a1','a2','a3'].every(id=>document.querySelector('[data-row-status-id="'+id+'"] .badge-running'))`, 8000);
      await shot("lo3-dang-chay.png");
      const bars = await ev(`return ['a1','a2','a3'].map(id=>Boolean(document.querySelector('[data-row-status-id="'+id+'"] .mini-progress-fill')))`);
      assert.deepStrictEqual(bars, [true, true, true]);
      for (const id of ["a1", "a2", "a3"]) assert.ok(await ev(`return ${iconsOk(id)}`), `icon hàng ${id} lúc chạy`);
    });

    await check("trong lúc chạy, hỏi tiến độ job không lỗi server", async () => {
      assert.deepStrictEqual(serverErrors, []);
    });

    await check("cả 3 luồng chạy xong: mỗi hàng ra đúng video của nó, icon xong vẽ được", async () => {
      const t = Date.now();
      let st = [];
      while (Date.now() - t < 40000) {
        st = await (await fetch(`${baseUrl}/admin/batch-rows`)).json().then((d) => (d.rows || d).map((r) => ({ id: r.id, status: r.status, file: r.filename || (r.mediaUrl || "").split("/").pop() }))).catch(() => []);
        if (st.length === 3 && st.every((r) => r.status === "done")) break;
        await sleep(500);
      }
      assert.deepStrictEqual(st.map((r) => r.status), ["done", "done", "done"], JSON.stringify(st));
      assert.strictEqual(new Set(st.map((r) => r.file)).size, 3, `mỗi hàng 1 video riêng: ${JSON.stringify(st)}`);
      assert.strictEqual(museCalls.length, 3);
      // Muse giả nhận đúng ảnh Kho: mỗi luồng chân dung kho[0] + SP riêng của hàng (thứ tự gọi không cố định)
      const b64 = (k) => kho[k].buf.toString("base64");
      const got = museCalls.map((c) => {
        const refs = c.referenceImages || [];
        const by = (role) => refs.filter((x) => x.role === role).map((x) => ({ b64: x.b64, mime: x.mime, name: x.name }));
        return { character: by("character"), product: by("product") };
      });
      for (const g of got) assert.deepStrictEqual(g.character, [{ b64: b64(0), mime: "image/png", name: `kho-anh-${kho[0].id}.png` }]);
      assert.deepStrictEqual(got.map((g) => g.product[0]?.b64).sort(), [b64(1), b64(2), b64(3)].sort());
      await sleep(800);
      await shot("lo3-xong.png");
      for (const id of ["a1", "a2", "a3"]) assert.ok(await ev(`return ${iconsOk(id)}`), `icon hàng ${id} khi xong`);
    });

    await check("nút trên từng hàng bấm đúng hàng: mở rộng / thu lại hàng a2", async () => {
      const has = await ev(`return Boolean(document.querySelector('[data-xp="a2"]'))`);
      if (has) {
        await ev(`document.querySelector('[data-xp="a2"]').click()`);
        await waitFor(`document.querySelector('tr[data-xp-row="a2"]')`);
        assert.strictEqual(await ev(`return document.querySelectorAll('tr.xp-row').length`), 1);
      } else {
        const v = await ev(`return Boolean(document.querySelector('#batchTableBody tr[data-row-id="a2"] video, #batchTableBody tr[data-row-id="a2"] .result-thumb'))`);
        assert.ok(v, "hàng a2 có kết quả video");
      }
    });

    await check("không lỗi JS trên trang", async () => { assert.deepStrictEqual(errors, []); });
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

main().catch((err) => { console.error(`not ok - ${err.stack || err.message}`); process.exit(1); });
