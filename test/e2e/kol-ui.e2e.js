// e2e #157: tab KOL + chọn KOL ở Sản xuất. App thật (MuseServer, cổng ngẫu nhiên, dữ liệu tạm) + FlowFit thật (uvicorn,
// dữ liệu tạm) với agy giả (không gọi tạo ảnh thật, không Muse). Ảnh KOL thử: flowfit/tools/thumb-src (ảnh trung tính).
// Chạy: node test/e2e/kol-ui.e2e.js [thư-mục-ảnh]   (có thư mục: chụp 157-*.png)
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const puppeteer = require(path.join(ROOT, "flowfit/hf/node_modules/puppeteer-core"));
const outArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const OUT = outArg ? path.resolve(outArg) : null;
const SRC = path.join(ROOT, "flowfit/tools/thumb-src");
const PEOPLE = ["nguoi-blazer", "nguoi-len", "nguoi-midi", "nguoi-somi"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// agy giả: lệnh vẽ ảnh (IMAGE PROMPT:) chép một ảnh trung tính thành result.png, ghi lại prompt
const FAKE_AGY = `#!/usr/bin/env python3
import json, os, shutil, sys
p = sys.argv[sys.argv.index("-p") + 1]
open(os.environ["FAKE_AGY_LOG"], "a").write(json.dumps({"prompt": p}) + "\\n")
if "IMAGE PROMPT:" in p:
    shutil.copy(os.environ["FAKE_IMG"], "result.png")
print(json.dumps({"status": "SUCCESS", "response": "done"}))
`;

const freePort = () =>
  new Promise((r) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => r(p));
    });
  });

const req = (port, method, url, body, headers = {}) =>
  new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, method, path: url, headers }, (res) => {
      const c = [];
      res.on("data", (d) => c.push(d));
      res.on("end", () => resolve({ status: res.statusCode, json: () => JSON.parse(Buffer.concat(c).toString() || "null") }));
    });
    r.on("error", reject);
    if (body) r.write(body);
    r.end();
  });

function multipart(name, file) {
  const b = "----kol" + Date.now();
  const head = `--${b}\r\nContent-Disposition: form-data; name="name"\r\n\r\n${name}\r\n--${b}\r\nContent-Disposition: form-data; name="file"; filename="${path.basename(file)}"\r\nContent-Type: image/jpeg\r\n\r\n`;
  return { body: Buffer.concat([Buffer.from(head), fs.readFileSync(file), Buffer.from(`\r\n--${b}--\r\n`)]), type: `multipart/form-data; boundary=${b}` };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e2e157-"));
  const ffData = path.join(tmp, "ff");
  const agy = path.join(tmp, "agy");
  fs.writeFileSync(agy, FAKE_AGY, { mode: 0o755 });
  const ffPort = await freePort();
  const ff = spawn(path.join(ROOT, "flowfit/.venv/bin/python"), ["-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", String(ffPort)], {
    cwd: path.join(ROOT, "flowfit"),
    env: { ...process.env, HOME: tmp, KOL_DATA_DIR: ffData, AGY_BIN: agy, FAKE_AGY_LOG: path.join(tmp, "agy.jsonl"), FAKE_IMG: path.join(SRC, "nguoi-somi.jpg"), CLOUD_CODE_URL: "http://127.0.0.1:9", PYTEST_CURRENT_TEST: "e2e157", FLOWFIT_AGY_SESSION: "0" },
    stdio: ["ignore", "ignore", "pipe"],
    detached: true,
  });
  let ffErr = "";
  ff.stderr.on("data", (c) => (ffErr = (ffErr + c).slice(-3000)));
  for (let i = 0; i < 120; i++) {
    if ((await req(ffPort, "GET", "/api/kols").catch(() => ({ status: 0 }))).status === 200) break;
    await sleep(250);
  }

  // 50 KOL như thư viện thật: đo tab hiện < 300 ms, 0 ảnh trống, ảnh nhỏ < 40 KB
  for (let i = 0; i < 50; i++) {
    // mỗi KOL một ảnh khác (chấm màu theo i) — KOL có chống trùng ảnh nên ảnh lặp sẽ không thành KOL mới
    const uniq = path.join(tmp, `kol-${i}.jpg`);
    require("child_process").execFileSync("ffmpeg", ["-y", "-v", "error", "-i", path.join(SRC, `${PEOPLE[i % PEOPLE.length]}.jpg`),
      "-vf", `drawbox=x=${4 + i * 3}:y=4:w=3:h=3:color=0x${((0x102030 + i * 0x050403) & 0xffffff).toString(16).padStart(6, "0")}:t=fill`, uniq]);
    const { body, type } = multipart(`KOL ${i + 1}`, uniq);
    const r = await req(ffPort, "POST", "/api/kols", body, { "Content-Type": type, "Content-Length": body.length });
    assert.equal(r.status, 200);
  }

  const dataDir = path.join(tmp, "app");
  const store = new Store(dataDir);
  const row = (id, n, selected) => ({ id, selected, mode: "video", stepOrder: 1, streamIndex: n, streamId: `stream_${id}`, streamLabel: `Luồng Video #${n}`, prompt: "Video thử", aspectRatio: "9:16", duration: "10s", quality: "720p", characterImage: null, productImage: null, referenceImage: null, accountId: "", status: "idle", error: "", mediaUrl: "", filename: "" });
  store.saveBatchRows([row("r1", 1, true), row("r2", 2, false)]);
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  server.flowfit = { status: () => ({ running: true, port: ffPort }), start: async () => true, stop: async () => {} };
  const base = await server.start();

  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--disable-gpu", "--window-size=1600,1000"], defaultViewport: { width: 1600, height: 1000 }, protocolTimeout: 60000 });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => d.accept());
  const results = [];
  const check = async (name, fn) => {
    await fn();
    results.push(name);
    console.log("ok -", name);
  };
  const shot = (name) => OUT && page.screenshot({ path: path.join(OUT, `157-${name}.png`) });
  const rows = () => page.evaluate(() => window.EmBongUI.getRows().map((r) => ({ id: r.id, char: r.characterImage && r.characterImage.name, b64: !!(r.characterImage && r.characterImage.b64) })));

  try {
    await page.goto(base.replace(/\/?$/, "/"), { waitUntil: "networkidle2" });

    await check("tab KOL: 50 thẻ hiện < 300 ms, 0 ảnh trống, ảnh nhỏ < 40 KB", async () => {
      // đo trong trang: từ lúc bấm mục KOL tới khi lưới đủ 50 thẻ (không tính độ trễ điều khiển Chrome)
      const ms = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const t = performance.now();
            const done = () => document.querySelectorAll("#kolGrid .kol-card").length === 50 && (obs.disconnect(), resolve(Math.round(performance.now() - t)));
            const obs = new MutationObserver(done);
            obs.observe(document.querySelector("#kolGrid"), { childList: true });
            document.querySelector('.nav-item[data-view="kol"]').click();
            done();
          })
      );
      // ảnh lazy: ảnh trong màn phải đã hiện; mọi ảnh (cả ngoài màn) phải giải mã được
      await page.waitForFunction(() => [...document.querySelectorAll("#kolGrid img")].filter((i) => i.getBoundingClientRect().top < innerHeight).every((i) => i.complete && i.naturalWidth), { timeout: 5000 });
      const info = await page.evaluate(async () => {
        const imgs = [...document.querySelectorAll("#kolGrid img")];
        const probe = await Promise.all(imgs.map(async (i) => {
          const b = await fetch(i.src).then((r) => r.blob());
          const ok = await createImageBitmap(b).then((bm) => bm.width > 0).catch(() => false);
          return { size: b.size, ok };
        }));
        return { n: imgs.length, blank: probe.filter((x) => !x.ok).length, max: Math.max(...probe.map((x) => x.size)), thumb: imgs.every((i) => /_thumb\.jpg$/.test(i.src)), total: document.querySelector("#kolStatTotal").textContent };
      });
      console.log(`   hiện ${ms} ms · ${info.n} ảnh · trống ${info.blank} · ảnh nhỏ lớn nhất ${info.max} B`);
      assert.ok(ms < 300, `tab KOL ${ms} ms`);
      assert.equal(info.n, 50);
      assert.equal(info.blank, 0);
      assert.ok(info.thumb && info.max < 40000, JSON.stringify(info));
      assert.equal(info.total, "50");
      await shot("tab-kol");
    });

    await check("sửa tên KOL tại thẻ (PATCH)", async () => {
      await page.click("#kolGrid .kol-card [data-kol-edit]");
      await page.waitForSelector("[data-kol-name]");
      await page.evaluate(() => (document.querySelector("[data-kol-name]").value = ""));
      await page.type("[data-kol-name]", "Linh Chi");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelector("#kolGrid .kol-card .media-name").textContent === "Linh Chi");
      const list = (await req(ffPort, "GET", "/api/kols")).json();
      assert.equal(list[0].name, "Linh Chi");
    });

    await check("nút Dùng ở tab KOL: ảnh vào ô Nhân vật của luồng đang chọn", async () => {
      await page.click("#kolGrid .kol-card [data-kol-use]");
      await page.waitForSelector("#view-batch.active");
      await page.waitForFunction(() => window.EmBongUI.getRows()[0].characterImage);
      const r = await rows();
      assert.deepEqual(r, [{ id: "r1", char: "KOL Linh Chi.jpg", b64: true }, { id: "r2", char: null, b64: false }]);
      await page.waitForSelector('[data-row-action="preview-character"][data-id="r1"]');
      await shot("dung-vao-luong");
    });

    await check("Sản xuất: nút KOL cạnh ô Nhân vật mở cửa sổ chọn, chọn KOL thì ảnh vào ô Nhân vật", async () => {
      await page.click("#btnPickBulkKol");
      await page.waitForSelector(".kol-pick .kp");
      await sleep(400); // hết hiệu ứng mở cửa sổ
      await shot("chon-kol-san-xuat");
      const n = await page.$$eval(".kol-pick .kp", (b) => b.length);
      assert.equal(n, 50);
      await page.click('.kol-pick .kp[title="KOL 49"]');
      await page.waitForFunction(() => !document.querySelector(".kol-pick") && document.querySelector("#bulkCharacterPreviewBox").style.display !== "none");
      const r = await rows();
      assert.deepEqual(r.map((x) => x.char), ["KOL KOL 49.jpg", "KOL KOL 49.jpg"]);
      assert.equal(await page.$eval("#bulkCharacterName", (e) => e.textContent), "KOL 49");
      await shot("san-xuat-sau-chon");
    });

    await check("Tạo KOL bằng AI (agy giả): thẻ đang tạo rồi có ảnh", async () => {
      await page.click('.nav-item[data-view="kol"]');
      await page.waitForSelector("#kolGrid .kol-card");
      await page.click("#btnKolAdd");
      await page.click('.menu-item[data-kol-add="ai"]');
      await page.waitForSelector("#kolAiDesc");
      await sleep(300);
      await page.type("#kolAiName", "Mai");
      await page.type("#kolAiDesc", "cô gái 25 tuổi, tóc ngang vai, áo sơ mi trắng");
      await shot("tao-bang-ai");
      await page.click("#kolAiGo");
      await page.waitForSelector("#kolGrid .kol-card:first-child");
      await page.waitForFunction(() => {
        const c = document.querySelector("#kolGrid .kol-card");
        return c && !c.classList.contains("is-creating") && c.querySelector("img")?.naturalWidth && c.querySelector(".media-name").textContent === "Mai";
      }, { timeout: 20000 });
      const log = fs.readFileSync(path.join(tmp, "agy.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).prompt).join("\n");
      assert.ok(log.includes("cô gái 25 tuổi") && log.includes("IMAGE PROMPT:"));
      assert.equal(await page.$eval("#kolStatTotal", (e) => e.textContent), "51");
    });

    await check("Xóa KOL: thẻ mất, file ảnh bị xóa", async () => {
      const first = (await req(ffPort, "GET", "/api/kols")).json()[0];
      await page.click(`[data-kol-del="${first.id}"]`);
      await page.waitForFunction((id) => !document.querySelector(`[data-kol="${id}"]`), {}, first.id);
      assert.ok(!fs.existsSync(path.join(ffData, first.image.replace("/files/", ""))));
      assert.ok(!fs.existsSync(path.join(ffData, first.thumb.replace("/files/", ""))));
    });

    await check("danh sách trống hiện hướng dẫn", async () => {
      for (const k of (await req(ffPort, "GET", "/api/kols?all=1")).json()) await req(ffPort, "DELETE", `/api/kols/${k.id}`);
      await page.click("#btnKolRefresh");
      await page.waitForFunction(() => document.querySelector("#kolGrid .empty")?.textContent.includes("Chưa có KOL nào"));
      await shot("trong");
    });
    assert.deepEqual(errors, []);
    console.log(`\n${results.length} kiểm tra đạt`);
  } finally {
    await browser.close();
    await server.stop();
    try {
      process.kill(-ff.pid, "SIGTERM");
    } catch {}
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  }
);
