// e2e #200: Sản xuất · chọn ảnh từ Kho ảnh cho ô Nhân vật / Sản phẩm (Thiết lập) và Tham chiếu (hàng 2).
// Dữ liệu ảnh trong hàng phải giống hệt khi tải cùng file từ máy. Chạy: node test/e2e/kho-pick-ui.e2e.js [thư-mục-ảnh]
// Một Chrome headless; FlowFit giả (Kho ảnh 3 ảnh), không gọi Muse / agy.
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

// Kho ảnh giả: 3 ảnh PNG (mẫu khác nhau), file nằm ở thư mục tạm để tải "từ máy" đúng các byte đó
function khoFixture(dir) {
  const list = [
    ["a1b2c3d4e5", "0xd8c3a5", "kol-portrait", "Chân dung nữ áo dài"],
    ["b1b2c3d4e5", "0x9c2f3a", "product-shot", "Son môi đỏ nền trắng"],
    ["c1b2c3d4e5", "0x2f6f9c", "product-shot", "Túi da nâu"],
  ];
  return list.map(([id, color, template, summary], i) => {
    const file = path.join(dir, `kho-anh-${id}.png`);
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=96x128`, "-frames:v", "1", file]);
    return { id, file: `/files/images/${id}.png`, template, summary_vi: summary, created: 1761800000 + i, disk: file };
  });
}

function fakeFlowfit(kho) {
  const srv = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const url = req.url.split("?")[0];
    if (url === "/api/images") return send(200, kho.map(({ disk, ...x }) => x));
    if (url === "/api/images/templates") return send(200, [{ id: "kol-portrait", name: "Chân dung KOL" }, { id: "product-shot", name: "Ảnh sản phẩm" }]);
    const hit = kho.find((x) => x.file === url);
    if (hit) {
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(fs.readFileSync(hit.disk));
    }
    send(404, { detail: "Not Found" });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, port: srv.address().port })));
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

// phần dữ liệu ảnh gửi Muse của một ô (bỏ id ngẫu nhiên của SP)
const img = (x) => (x ? { name: x.name, mime: x.mime, dataUrl: x.dataUrl, b64: x.b64, role: x.role } : null);
const slots = (r) => ({ characterImage: img(r.characterImage), productImage: img(r.productImage), referenceImage: img(r.referenceImage) });

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa200-"));
  const khoDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa200-kho-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "qa200-chrome-"));
  const store = new Store(dataDir);
  store.saveBatchRows([]);
  const kho = khoFixture(khoDir);
  const engine = {
    keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "",
    startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {},
    async generateVideo() { throw new Error("không chạy Muse trong e2e này"); },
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
    await send("DOM.enable");
    await send("Page.setInterceptFileChooserDialog", { enabled: true }); // "Từ máy" không mở hộp thoại thật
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
    const rows = async () => (await (await fetch(`${baseUrl}/admin/batch-rows`)).json()).rows;
    const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
    // bấm nút ô ảnh → menu nguồn → mục `label`
    const menu = async (sel, label, shotName) => {
      await click(sel);
      await waitFor(`document.querySelector('.src-pop.open')`);
      if (shotName) await sleep(200), await shot(shotName);
      const items = await ev(`return [...document.querySelectorAll('.src-pop.open .menu-item')].map(b=>b.textContent.trim())`);
      await ev(`[...document.querySelectorAll('.src-pop.open .menu-item')].find(b=>b.textContent.trim()===${JSON.stringify(label)}).click()`);
      return items;
    };
    const tile = async (id) => {
      await waitFor(`document.querySelector('.kol-pick [data-kp-id="${id}"]')`);
      await click(`.kol-pick [data-kp-id="${id}"]`);
    };
    const setFiles = async (sel, files) => {
      const { root } = await send("DOM.getDocument", { depth: 0 });
      const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: sel });
      await send("DOM.setFileInputFiles", { nodeId, files });
    };
    const row2 = async () => (await rows())[1].id;
    await waitFor(`document.readyState==='complete' && window.KolPicker && document.querySelector('#btnUploadBulkCharacter')`);
    await ev(`document.querySelector('#bulkSetupDrawer')?.classList.remove('collapsed')`);
    await sleep(400);

    await check("menu nguồn: Nhân vật có Từ máy / Kho ảnh / KOL / Thư viện; Sản phẩm không có KOL", async () => {
      const a = await menu("#btnUploadBulkCharacter", "Kho ảnh");
      assert.deepStrictEqual(a, ["Từ máy", "Kho ảnh", "KOL", "Thư viện"]);
      await waitFor(`document.querySelectorAll('.kol-pick [data-kp-id]').length===3`);
      await shot("kho-pick-nhan-vat.png");
      // lọc theo mẫu (list-kit)
      const kinds = await ev(`return [...document.querySelectorAll('[data-lk="img-pick"] [data-lk-kind] option')].map(o=>o.textContent)`);
      assert.deepStrictEqual(kinds, ["Mọi mẫu", "Chân dung KOL", "Ảnh sản phẩm"]);
      await ev(`const s=document.querySelector('[data-lk="img-pick"] [data-lk-kind]');s.value='product-shot';s.dispatchEvent(new Event('change',{bubbles:true}))`);
      await waitFor(`document.querySelectorAll('.kol-pick [data-kp-id]').length===2`);
      await ev(`const s=document.querySelector('[data-lk="img-pick"] [data-lk-kind]');s.value='all';s.dispatchEvent(new Event('change',{bubbles:true}))`);
      await tile("a1b2c3d4e5");
      await waitFor(`!document.querySelector('.kol-pick') && document.querySelector('#bulkCharacterPreviewBox').style.display!=='none'`);
    });

    await check("Sản phẩm Thiết lập: chọn 2 ảnh Kho → SP#1, SP#2 (2 luồng, cùng Nhân vật)", async () => {
      const a = await menu("#btnUploadBulkProduct", "Kho ảnh");
      assert.deepStrictEqual(a, ["Từ máy", "Kho ảnh", "Thư viện"]);
      await tile("b1b2c3d4e5");
      await tile("c1b2c3d4e5");
      assert.strictEqual(await ev(`return document.querySelectorAll('.kol-pick .kp.on').length`), 2);
      await shot("kho-pick-san-pham.png");
      await click(".kol-pick [data-kp-add]");
      await waitFor(`document.querySelectorAll('#batchTableBody tr[data-row-id]').length===2`);
      const chips = await ev(`return [...document.querySelectorAll('#bulkProductListBox .product-chip span')].map(s=>s.textContent)`);
      assert.deepStrictEqual(chips, ["SP#1", "SP#2"]);
    });

    await check("Tham chiếu hàng 2: chọn 1 ảnh Kho", async () => {
      const id = await row2();
      const a = await menu(`#batchTableBody [data-row-action="upload-ref"][data-id="${id}"]`, "Kho ảnh", "kho-pick-menu-hang.png");
      assert.deepStrictEqual(a, ["Từ máy", "Kho ảnh", "Thư viện"]);
      await tile("a1b2c3d4e5");
      await waitFor(`document.querySelector('#batchTableBody [data-row-action="preview-ref"][data-id="${id}"]')`);
      await sleep(400);
      await shot("kho-pick-hang.png");
    });

    let fromKho;
    await check("dữ liệu hàng từ Kho đúng ảnh Kho (b64 = byte file Kho, tên kho-anh-<id>.png)", async () => {
      fromKho = (await rows()).map(slots);
      assert.strictEqual(fromKho.length, 2);
      const b64 = (id) => fs.readFileSync(kho.find((x) => x.id === id).disk).toString("base64");
      assert.strictEqual(fromKho[0].characterImage.b64, b64("a1b2c3d4e5"));
      assert.strictEqual(fromKho[1].characterImage.b64, b64("a1b2c3d4e5"));
      assert.strictEqual(fromKho[0].productImage.b64, b64("b1b2c3d4e5"));
      assert.strictEqual(fromKho[1].productImage.b64, b64("c1b2c3d4e5"));
      assert.strictEqual(fromKho[1].referenceImage.b64, b64("a1b2c3d4e5"));
      assert.strictEqual(fromKho[0].referenceImage, null);
      assert.strictEqual(fromKho[1].productImage.name, "kho-anh-c1b2c3d4e5.png");
      assert.strictEqual(fromKho[1].productImage.mime, "image/png");
    });

    await check("làm lại y hệt bằng Từ máy với cùng file: dữ liệu ảnh trong hàng giống hệt", async () => {
      await click("#btnClearBulkProduct");
      await click("#btnClearBulkCharacter");
      await waitFor(`document.querySelectorAll('#batchTableBody tr[data-row-id]').length===0`);
      await menu("#btnUploadBulkCharacter", "Từ máy");
      await setFiles("#hiddenCharacterImageInput", [kho[0].disk]);
      await waitFor(`document.querySelector('#bulkCharacterPreviewBox').style.display!=='none'`);
      await menu("#btnUploadBulkProduct", "Từ máy");
      await setFiles("#hiddenProductImageInput", [kho[1].disk, kho[2].disk]);
      await waitFor(`document.querySelectorAll('#batchTableBody tr[data-row-id]').length===2`);
      const id = await row2();
      await menu(`#batchTableBody [data-row-action="upload-ref"][data-id="${id}"]`, "Từ máy");
      await setFiles("#hiddenRowImageInput", [kho[0].disk]);
      await waitFor(`document.querySelector('#batchTableBody [data-row-action="preview-ref"][data-id="${id}"]')`);
      await sleep(300);
      assert.deepStrictEqual((await rows()).map(slots), fromKho);
    });

    await check("ô Sản phẩm của hàng: Kho ảnh chọn 1 ảnh, thay ảnh của hàng đó", async () => {
      const id = (await rows())[0].id;
      await click(`#batchTableBody [data-row-action="clear-product"][data-id="${id}"]`);
      await waitFor(`document.querySelector('#batchTableBody [data-row-action="upload-product"][data-id="${id}"]')`);
      await menu(`#batchTableBody [data-row-action="upload-product"][data-id="${id}"]`, "Kho ảnh");
      assert.strictEqual(await ev(`return Boolean(document.querySelector('.kol-pick [data-kp-add]'))`), false, "ô của hàng chọn 1 ảnh");
      await tile("c1b2c3d4e5");
      await waitFor(`document.querySelector('#batchTableBody [data-row-action="preview-product"][data-id="${id}"]')`);
      await sleep(300);
      const r = (await rows()).find((x) => x.id === id);
      assert.strictEqual(r.productImage.name, "kho-anh-c1b2c3d4e5.png");
    });

    await check("Thư viện: ảnh trong Thư viện gắn vào ô Tham chiếu hàng 1 (tên file Thư viện)", async () => {
      fs.copyFileSync(kho[2].disk, path.join(store.mediaDir, "anh-thu-vien.png"));
      const id = (await rows())[0].id;
      await menu(`#batchTableBody [data-row-action="upload-ref"][data-id="${id}"]`, "Thư viện");
      await tile("anh-thu-vien.png");
      await waitFor(`document.querySelector('#batchTableBody [data-row-action="preview-ref"][data-id="${id}"]')`);
      await sleep(300);
      const r = (await rows()).find((x) => x.id === id);
      assert.deepStrictEqual(img(r.referenceImage), { name: "anh-thu-vien.png", mime: "image/png", dataUrl: `data:image/png;base64,${fs.readFileSync(kho[2].disk).toString("base64")}`, b64: fs.readFileSync(kho[2].disk).toString("base64"), role: undefined });
    });

    await check("không lỗi JS trên trang", async () => { assert.deepStrictEqual(errors, []); });
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    await server.stop();
    fake.srv.close();
    await sleep(300);
    for (const d of [dataDir, khoDir, profile]) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log(`# pass ${results.length} · fail ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => { console.error(`not ok - ${err.stack || err.message}`); process.exit(1); });
