// e2e #161: trang Quản lý skill. App thật (server + Chrome headless, CDP) với FlowFit THẬT chỉ phần skill
// (flowfit/skill_select.py create_router qua uvicorn, bộ chọn + lint thật) trên bản chép tạm của flowfit/skills
// (FLOWFIT_SKILLS_DIR) và dữ liệu tạm (KOL_DATA_DIR): sửa / bật tắt không đụng repo hay data/ của app đang chạy.
// Chạy: flock /tmp/embong-heavy.lock node test/e2e/skills-ui.e2e.js [thư-mục-ảnh]   (có thư mục: chụp 161-*.png)
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const FLOWFIT = path.join(ROOT, "flowfit");
const outArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const OUT = outArg ? path.resolve(outArg) : null;
const W = 1600;
const H = 1000;
const CHROME = process.env.CHROME_BIN || "google-chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const get = (port, p) =>
  new Promise((r) => http.get({ host: "127.0.0.1", port, path: p }, (res) => (res.resume(), r(res.statusCode))).on("error", () => r(0)));

async function startSkillApi(skillsDir, dataDir) {
  const port = await freePort();
  const code = `import uvicorn\nfrom fastapi import FastAPI\nimport skill_select\napp = FastAPI()\napp.include_router(skill_select.create_router())\nuvicorn.run(app, host='127.0.0.1', port=${port}, log_level='warning')`;
  const proc = spawn(path.join(FLOWFIT, ".venv/bin/python"), ["-c", code], {
    cwd: FLOWFIT,
    env: { ...process.env, FLOWFIT_SKILLS_DIR: skillsDir, KOL_DATA_DIR: dataDir },
    stdio: ["ignore", "inherit", "inherit"],
  });
  for (let i = 0; i < 120 && (await get(port, "/api/skills/catalog")) !== 200; i++) await sleep(250);
  return { proc, port };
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e161-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e161-chrome-"));
  const skillsDir = path.join(dataDir, "skills");
  fs.cpSync(path.join(FLOWFIT, "skills"), skillsDir, { recursive: true });
  const ffData = path.join(dataDir, "ff");
  fs.mkdirSync(ffData);
  // vài lượt chọn cũ để cột "số lần được chọn" có số
  const now = Date.now() / 1000;
  fs.writeFileSync(
    path.join(ffData, "router-stats.jsonl"),
    [3600, 600, 60].map((ago) => JSON.stringify({ at: now - ago, agent: "hau-ky", area: "hau-ky", text: "chữ hook to hơn chút", tier: "a", picks: [{ key: "post/recipes/R-hook-text", score: 1, tier: "a" }], ms: { a: 0.4 } })).join("\n") + "\n",
  );
  const api = await startSkillApi(skillsDir, ffData);
  const store = new Store(dataDir);
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  server.flowfit = { status: () => ({ running: true, port: api.port }), start: async () => true, stop: async () => {} };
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
  const swimFile = path.join(skillsDir, "nhom-sp/swimwear.md");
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
    const waitFor = async (expr, ms = 15000) => {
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
    const type = (sel, text) =>
      ev(`const el=document.querySelector(${JSON.stringify(sel)}); el.value=${JSON.stringify(text)}; el.dispatchEvent(new Event('input',{bubbles:true}))`);
    const openSkill = async (key) => {
      await ev(`document.querySelector('#skList [data-key="${key}"]').click()`);
      await waitFor(`document.querySelector('#skText').value.includes('id: ${key.split("/").pop()}')`);
    };

    await send("Page.navigate", { url: `${base}/` });
    await waitFor(`document.readyState==='complete' && window.SkillsView && window.EmBongUI`);

    await check("mục Quản lý skill dưới Hệ thống mở danh sách theo khu, có số lần được chọn", async () => {
      await ev(`document.querySelector('.nav-item[data-view="skills"]').click()`);
      await waitFor(`document.querySelectorAll('#skList .sk-row').length > 100`);
      const groups = await ev(`return [...document.querySelectorAll('#skList .sk-group-head')].map(e=>e.firstChild.textContent)`);
      assert.deepStrictEqual(groups, ["Đạo diễn", "Hậu kỳ", "Tạo ảnh"]);
      const hook = await ev(`return document.querySelector('#skList [data-key="post/recipes/R-hook-text"] .sk-row-foot').innerText`);
      assert.match(hook, /3 lần · 1 phút trước/);
      await shot("161-danh-sach.png");
      // #183 thẻ skill theo khu: ảnh sáng / tối (đang mở 1 skill để thấy đường dẫn file)
      if (OUT) {
        await openSkill("post/recipes/R-hook-text");
        await shot("183-skill-sang.png");
        await ev(`document.documentElement.setAttribute('data-theme','dark')`);
        await shot("183-skill-toi.png");
        await ev(`document.documentElement.setAttribute('data-theme','light')`);
      }
    });

    await check("tìm không dấu + lọc khu", async () => {
      await type("#skSearch", "do boi");
      await waitFor(`document.querySelector('#skList [data-key="nhom-sp/swimwear"]')`);
      await ev(`document.querySelector('#skAreas [data-area="hau-ky"]').click()`);
      await waitFor(`!document.querySelector('#skList [data-key="nhom-sp/swimwear"]')`);
      await ev(`document.querySelector('#skAreas [data-area=""]').click()`);
      await waitFor(`document.querySelector('#skList [data-key="nhom-sp/swimwear"]')`);
    });

    await check("xem + sửa skill: đúng chuẩn thì lưu ra file", async () => {
      await openSkill("nhom-sp/swimwear");
      const text = await ev(`return document.querySelector('#skText').value`);
      await type("#skText", text.replace("monokini", "monokini, đồ đi biển"));
      await ev(`document.querySelector('#skSave').click()`);
      await waitFor(`document.querySelector('#skLint .sk-ok')`);
      assert.ok(fs.readFileSync(swimFile, "utf8").includes("đồ đi biển"));
      await shot("161-sua-luu.png");
    });

    await check("sửa skill sai chuẩn: báo lint, không lưu", async () => {
      const text = await ev(`return document.querySelector('#skText').value`);
      await type("#skText", text.replace(/^area: dao-dien\n/m, "").replace(/^description: .*$/m, "description: hay"));
      await ev(`document.querySelector('#skSave').click()`);
      await waitFor(`document.querySelectorAll('#skLint .sk-issue.err').length >= 2`);
      const msgs = await ev(`return document.querySelector('#skLint').innerText`);
      assert.match(msgs, /thiếu trường `area`/);
      assert.match(msgs, /mô tả mơ hồ/);
      assert.ok(fs.readFileSync(swimFile, "utf8").includes("area: dao-dien"));
      await shot("161-lint-loi.png");
      await type("#skText", text);
    });

    await check("tắt skill: danh sách hiện Đã tắt, Thử câu bỏ qua; bật lại thì được chọn", async () => {
      await ev(`const c=document.querySelector('#skOn'); c.checked=false; c.dispatchEvent(new Event('change',{bubbles:true}))`);
      await waitFor(`document.querySelector('#skList [data-key="nhom-sp/swimwear"]').classList.contains('off')`);
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(ffData, "skills-off.json"), "utf8")), ["nhom-sp/swimwear"]);
      await type("#skTryText", "đồ bơi");
      await ev(`document.querySelector('#skTryArea').value='dao-dien'; document.querySelector('#skTryBtn').click()`);
      await waitFor(`document.querySelector('#skTryOut table, #skTryOut .sk-empty:not(:first-child)') && !/Đang chọn/.test(document.querySelector('#skTryOut').innerText)`);
      assert.ok(!(await ev(`return Boolean(document.querySelector('#skTryOut [data-key="nhom-sp/swimwear"]'))`)));
      await ev(`const c=document.querySelector('#skOn'); c.checked=true; c.dispatchEvent(new Event('change',{bubbles:true}))`);
      await waitFor(`!document.querySelector('#skList [data-key="nhom-sp/swimwear"]').classList.contains('off')`);
    });

    await check("Thử câu: hiện skill được chọn, điểm và tầng", async () => {
      await ev(`document.querySelector('#skTryBtn').click()`);
      await waitFor(`document.querySelector('#skTryOut tbody tr [data-key="nhom-sp/swimwear"]')`);
      const first = await ev(`return document.querySelector('#skTryOut tbody tr').innerText`);
      assert.match(first, /Đồ bơi/);
      assert.match(first, /luật/);
      await type("#skTryText", "mấy clip màu lệch nhau quá cho cùng tông giùm");
      await ev(`document.querySelector('#skTryArea').value='hau-ky'; document.querySelector('#skTryBtn').click()`);
      await waitFor(`document.querySelector('#skTryOut [data-key="post/recipes/R-color-match-clips"]')`, 60000);
      assert.match(await ev(`return document.querySelector('#skTryOut .sk-ms').innerText`), /nhúng/);
      await shot("161-thu-cau.png");
    });

    await check("không lỗi JS trên trang", async () => {
      assert.deepStrictEqual(errors, []);
    });
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    api.proc.kill("SIGTERM");
    await server.stop();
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
