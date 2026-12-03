// QA e2e #25: khối Tài khoản AI + Model mặc định trên app thật (server + Chrome headless, CDP).
// Chạy: node test/e2e/ai-accounts-ui.e2e.js [thư-mục-ảnh]
// Dữ liệu giả: 8 tài khoản đủ trạng thái, Gemini null; proxy và agy giả, không gọi Google.
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : null;
const W = 1520;
const H = 930;
const CHROME = process.env.CHROME_BIN || "google-chrome";

const q = (g5, gw, c5, cw, reset) => ({
  gemini: g5 == null && gw == null ? null : { "5h": { remaining: g5, reset: null }, weekly: { remaining: gw, reset: null } },
  claude: c5 == null && cw == null ? null : { "5h": { remaining: c5, reset }, weekly: { remaining: cw, reset: null } },
  checkedAt: Date.now() - 120000,
});

// Gemini đọc từ danh sách model (#59, #61): nhóm 5h (tuần null, Google không trả) + quota.models.
const qModels = (gemini, resetAt, c5, cw, reset) => ({
  ...q(null, null, c5, cw, reset),
  gemini: { "5h": { remaining: gemini, reset: resetAt }, weekly: { remaining: null, reset: null }, source: "models" },
  models: { "gemini-3-flash": gemini, "gemini-2.5-pro": 90, "claude-opus-5-5-high": 70 },
});

function fakeAccounts() {
  const later = (min) => new Date(Date.now() + min * 60000).toISOString();
  const reset = later(180 + 1);
  const accounts = [
    { id: "a1", email: "nhan.live1@gmail.com", status: "LIVE", uses: 12, quota: q(80, 64, 72, 55) },
    { id: "a2", email: "nhan.live2@gmail.com", status: "LIVE", uses: 3, quota: q(null, null, 90, 88) },
    { id: "a3", email: "nhan.nghi@gmail.com", status: "LIVE", uses: 40, quota: qModels(0, reset, 0, 30, reset) },
    { id: "a4", email: "nhan.thap@gmail.com", status: "LIVE", uses: 7, quota: qModels(15, reset, 12, 60) },
    // #65: dữ liệu giả của AC — Claude 5h 100, tuần 50.7 làm mới sau 1 ngày 17h; Gemini 5h 96 sau 3h, tuần null.
    { id: "a5", email: "nhan.pause@gmail.com", status: "PAUSED", uses: 1, quota: {
      claude: { "5h": { remaining: 100, reset: later(300) }, weekly: { remaining: 50.7, reset: later(41 * 60 + 5) } },
      gemini: { "5h": { remaining: 96, reset: later(180 + 1) }, weekly: null },
      checkedAt: Date.now() - 120000,
    } },
    { id: "a6", email: "nhan.die@gmail.com", status: "DIE", uses: 0, quota: null, lastError: "invalid_grant" },
    { id: "a7", email: "nhan.nolic@gmail.com", status: "NO_LICENSE", uses: 0, quota: null, lastError: "Tài khoản không có license Antigravity" },
    { id: "a8", email: "nhan.moi@gmail.com", status: "LIVE", uses: 0, quota: null },
  ];
  const calls = [];
  return {
    calls,
    accounts,
    list: () => accounts.map((a) => ({ ...a })),
    listModels: async () => ["gemini-3-pro", "claude-sonnet-4-6", "gpt-oss-120b"],
    startLogin: () => {
      calls.push("login/start");
      return { url: "about:blank#oauth" };
    },
    finishLogin: async ({ callback }) => {
      calls.push(`login/finish ${callback}`);
      const acc = { id: "a9", email: "nhan.them@gmail.com", status: "LIVE", uses: 0, quota: null };
      accounts.push(acc);
      return acc;
    },
    checkQuota: async (id) => {
      calls.push(`quota ${id}`);
      return { ...accounts.find((a) => a.id === id) };
    },
    toggle: (id) => {
      calls.push(`toggle ${id}`);
      const a = accounts.find((x) => x.id === id);
      a.status = a.status === "PAUSED" ? "LIVE" : "PAUSED";
      return { ...a };
    },
    remove: (id) => calls.push(`delete ${id}`),
  };
}

function fakeProxy() {
  const calls = [];
  let on = false;
  return {
    calls,
    status: () => ({ on, port: 18639, upstream: "x", ready: { gemini: 3, claude: 4 } }),
    start: async () => {
      calls.push("start");
      on = true;
    },
    stop: async () => {
      calls.push("stop");
      on = false;
    },
  };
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
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("không nối được Chrome CDP");
}

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa25-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "qa25-chrome-"));
  const ai = fakeAccounts();
  const proxy = fakeProxy();
  // Engine giả: không mở Chrome / Muse thật.
  const engine = {
    keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "",
    startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false,
  };
  const server = new MuseServer({
    rootDir: ROOT, dataDir, port: 0, engine, store: new Store(dataDir), aiAccounts: ai, aiProxy: proxy,
  });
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
    const waitFor = async (expr, ms = 8000) => {
      const t = Date.now();
      while (Date.now() - t < ms) {
        if (await ev(`return Boolean(${expr})`).catch(() => false)) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`hết giờ chờ: ${expr}`);
    };
    const shot = async (name) => {
      if (!OUT) return;
      await new Promise((r) => setTimeout(r, 300));
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });

    await waitFor(`document.readyState==='complete' && document.querySelector('.nav-item[data-view="accounts"]')`);
    await new Promise((r) => setTimeout(r, 800)); // chờ init() gắn sự kiện
    await ev(`document.querySelector('.nav-item[data-view="accounts"]').click()`);
    await waitFor(`!document.querySelector('#aiAccBlock').classList.contains('hidden')`);

    await check("khối gọn: một dòng, gập mặc định, Proxy tắt, Gemini 3/8, Claude 4/8", async () => {
      const s = await ev(`const b=document.querySelector('#aiAccBlock');const r=b.querySelector('summary').getBoundingClientRect();return {open:b.open,h:r.height,proxy:document.querySelector('#proxyState').textContent,g:document.querySelector('#aiSumGemini').textContent,c:document.querySelector('#aiSumClaude').textContent,chk:document.querySelector('#proxySwitch').checked}`);
      assert.strictEqual(s.open, false);
      assert.ok(s.h < 60, `summary cao ${s.h}px`);
      assert.deepStrictEqual([s.proxy, s.g, s.c, s.chk], ["Proxy tắt", "3/8", "4/8", false]);
      await ev(`document.querySelector('#aiAccBlock').scrollIntoView({block:'end'})`);
      await shot("02-tai-khoan.png");
    });

    await check("mở khối: 8 dòng, Gemini null hiện — với tooltip, không 0%; NO_LICENSE nhãn đỏ Hết license", async () => {
      await ev(`document.querySelector('#aiAccBlock').open=true`);
      const rows = await ev(`return [...document.querySelectorAll('#aiAccBody tr.ai-row')].map(r=>{const t=r.querySelectorAll('td');return {email:t[1].textContent.trim(),badge:t[2].textContent.trim(),badgeCls:t[2].querySelector('.badge').className,g:t[3].textContent.trim(),gTitle:t[3].querySelector('.qb').title,c:t[4].textContent.trim()}})`);
      assert.strictEqual(rows.length, 8);
      const by = Object.fromEntries(rows.map((r) => [r.email.split("@")[0], r]));
      assert.strictEqual(by["nhan.live2"].g, "—");
      assert.match(by["nhan.live2"].gTitle, /không giới hạn \/ chưa rõ/);
      assert.strictEqual(by["nhan.moi"].g, "—");
      assert.strictEqual(by["nhan.moi"].c, "—");
      for (const r of rows) if (r.gTitle.includes("chưa rõ")) assert.notStrictEqual(r.g, "0%");
      assert.strictEqual(by["nhan.nolic"].badge, "Hết license");
      assert.match(by["nhan.nolic"].badgeCls, /badge-fail/);
      const red = await ev(`const b=[...document.querySelectorAll('#aiAccBody .badge')].find(x=>x.textContent==='Hết license');const c=getComputedStyle(b).color.match(/\\d+/g).map(Number);return c[0]>c[1]+40&&c[0]>c[2]+40`);
      assert.ok(red, "nhãn Hết license không đỏ");
      assert.strictEqual(by["nhan.nghi"].badge, "Nghỉ Claude");
      assert.strictEqual(by["nhan.nghi"].c, "0%");
      assert.strictEqual(by["nhan.live1"].g, "64%", "mức thấp hơn của 5h / tuần");
      assert.strictEqual(by["nhan.thap"].g, "15%", "Gemini từ danh sách model có thanh + %");
      assert.match(by["nhan.thap"].gTitle, /gemini-3-flash 15% · gemini-2\.5-pro 90%/);
      assert.ok(!by["nhan.thap"].gTitle.includes("claude"), "tooltip Gemini chỉ liệt kê model gemini-*");
      assert.strictEqual(by["nhan.pause"].badge, "Tạm dừng");
      assert.strictEqual(by["nhan.die"].badge, "DIE");
      await ev(`document.querySelector('#aiAccBody tr.ai-row[data-ai-id="a3"] td:nth-child(2)').click()`);
      const detail = await ev(`const d=document.querySelector('tr[data-ai-detail="a3"]');return {hidden:d.classList.contains('hidden'),text:d.textContent.replace(/\\s+/g,' ')}`);
      assert.strictEqual(detail.hidden, false);
      assert.match(detail.text, /Claude & GPT5h0%Làm mới sau 3h 0pTuần30%Gemini/, "Claude 5h hết: giờ làm mới riêng ô 5h");
      assert.match(detail.text, /Gemini5h0%Làm mới sau 3h 0pTuần—/);
      await ev(`document.querySelector('#aiAccBody tr.ai-row[data-ai-id="a4"] td:nth-child(2)').click()`);
      const d4 = await ev(`return document.querySelector('tr[data-ai-detail="a4"]').textContent.replace(/\\s+/g,' ')`);
      assert.match(d4, /Claude & GPT5h12%Tuần60%Gemini/);
      assert.match(d4, /Gemini5h15%Làm mới sau 3h 0pTuần—/);
      assert.match(d4, /7 lượt/);
      const wTitle = await ev(`return [...document.querySelectorAll('tr[data-ai-detail="a4"] .aq-cell.off')].map(x=>x.title).join('|')`);
      assert.strictEqual(wTitle, "Google chưa trả hạn mức này");
      const tip = await ev(`return document.querySelector('tr[data-ai-detail="a4"] .aq-row:last-child .aq-cell').title`);
      assert.match(tip, /^Làm mới lúc \d{2}:\d{2} ngày \d{1,2}\/\d{1,2}\/\d{4}$/);
      await ev(`document.querySelector('#aiAccBlock').scrollIntoView({block:'start'})`);
      await shot("02b-tai-khoan-mo.png");
    });

    await check("#65 dòng mở 4 ô: Claude 5h Khả dụng, tuần 51% sau 1 ngày 17h; Gemini 5h 96% sau 3h, tuần —; sáng + tối", async () => {
      await ev(`document.querySelector('#aiAccBody tr.ai-row[data-ai-id="a3"] td:nth-child(2)').click()`);
      await ev(`document.querySelector('#aiAccBody tr.ai-row[data-ai-id="a5"] td:nth-child(2)').click()`);
      const cells = await ev(`return [...document.querySelectorAll('tr[data-ai-detail="a5"] .aq-cell')].map(c=>c.textContent.replace(/\\s+/g,' ').trim())`);
      assert.deepStrictEqual(cells, ["5h100%Khả dụng", "Tuần51%Làm mới sau 1 ngày 17h", "5h96%Làm mới sau 3h 0p", "Tuần—"]);
      const names = await ev(`return [...document.querySelectorAll('tr[data-ai-detail="a5"] .aq-name')].map(c=>c.textContent)`);
      assert.deepStrictEqual(names, ["Claude & GPT", "Gemini"]);
      await ev(`document.querySelector('tr[data-ai-detail="a4"]').scrollIntoView({block:'center'})`);
      await shot("65-dong-mo-sang.png");
      await ev(`document.documentElement.setAttribute('data-theme','dark')`);
      await shot("65-dong-mo-toi.png");
      await ev(`document.documentElement.setAttribute('data-theme','light')`);
    });

    const mouseClick = async (sel) => {
      const { x, y } = await ev(`const r=document.querySelector('${sel}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}`);
      for (const type of ["mousePressed", "mouseReleased"]) {
        await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      }
    };
    const waitProxyCalls = async (n) => {
      for (let i = 0; i < 30 && proxy.calls.length < n; i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 400));
    };

    await check("bấm chữ cạnh công tắc Proxy gọi POST /admin/ai/proxy {on:true}, bấm lại {on:false}", async () => {
      await ev(`document.querySelector('#aiAccBlock').scrollIntoView({block:'start'})`);
      await mouseClick("#proxyState");
      await waitProxyCalls(1);
      assert.deepStrictEqual(proxy.calls, ["start"]);
      assert.strictEqual(await ev(`return document.querySelector('#proxyState').textContent`), "Proxy bật");
      assert.strictEqual(await ev(`return document.querySelector('#aiAccBlock').open`), true, "bấm công tắc không được gập khối");
      await mouseClick("#proxyState");
      await waitProxyCalls(2);
      assert.deepStrictEqual(proxy.calls, ["start", "stop"]);
    });

    await check("bấm chính núm công tắc Proxy (input) khi đang tắt thì bật proxy", async () => {
      proxy.calls.length = 0;
      await mouseClick("#proxySwitch");
      await waitProxyCalls(1);
      const state = await ev(`return {text:document.querySelector('#proxyState').textContent,checked:document.querySelector('#proxySwitch').checked}`);
      await shot("ac2-bam-nut-cong-tac.png");
      assert.deepStrictEqual(proxy.calls, ["start"], `bấm núm gửi ${JSON.stringify(proxy.calls)}, màn hiện ${JSON.stringify(state)}`);
      await mouseClick("#proxySwitch");
      await waitProxyCalls(2);
      assert.deepStrictEqual(proxy.calls, ["start", "stop"], `bấm núm lần 2 gửi ${JSON.stringify(proxy.calls)}`);
    });

    await check("menu ⋯: Kiểm tra quota / Tạm dừng gọi đúng API", async () => {
      await ev(`document.querySelector('#aiAccBody tr[data-ai-id="a1"] [data-menu-trigger]').click()`);
      assert.ok(await ev(`return document.querySelector('#aiAccBody tr[data-ai-id="a1"] .menu-wrap').classList.contains('open')`));
      await ev(`document.querySelector('#aiAccBody [data-ai-action="quota"][data-id="a1"]').click()`);
      await waitFor(`true`);
      await new Promise((r) => setTimeout(r, 300));
      await ev(`document.querySelector('#aiAccBody [data-ai-action="toggle"][data-id="a1"]').click()`);
      await waitFor(`document.querySelector('#aiAccBody tr[data-ai-id="a1"] .badge').textContent==='Tạm dừng'`);
      assert.ok(ai.calls.includes("quota a1") && ai.calls.includes("toggle a1"), ai.calls.join(","));
    });

    await check("nút Thêm mở hộp 2 bước; Lưu gọi login/finish với URL dán", async () => {
      await ev(`document.querySelector('#btnAiAdd').click()`);
      await waitFor(`!document.querySelector('#aiAddModal').classList.contains('hidden')`);
      assert.strictEqual(await ev(`return document.querySelector('#aiAccBlock').open`), true);
      assert.strictEqual(await ev(`return document.querySelectorAll('#aiAddModal .step').length`), 2);
      await shot("02c-them-tai-khoan-ai.png");
      await ev(`document.querySelector('#aiCallbackInput').value='https://antigravity.google/oauth-callback?code=abc&state=s';document.querySelector('#btnAiLoginSave').click()`);
      await waitFor(`document.querySelector('#aiAddModal').classList.contains('hidden')`);
      await waitFor(`document.querySelectorAll('#aiAccBody tr.ai-row').length===9`);
      assert.ok(ai.calls.some((c) => c.startsWith("login/finish https://antigravity.google/oauth-callback?code=abc")));
    });

    await check("Cài đặt: Model mặc định lấy từ /admin/ai/models, Lưu ghi settings.aiModel", async () => {
      await ev(`document.querySelector('.nav-item[data-view="api"]').click()`);
      await waitFor(`document.querySelectorAll('#setAiModel option').length===4`);
      const opts = await ev(`return [...document.querySelectorAll('#setAiModel option')].map(o=>o.value)`);
      assert.deepStrictEqual(opts, ["", "gemini-3-pro", "claude-sonnet-4-6", "gpt-oss-120b"]);
      await ev(`const s=document.querySelector('#setAiModel');s.value='claude-sonnet-4-6';s.dispatchEvent(new Event('change'));document.querySelector('#btnSaveSettings').click()`);
      for (let i = 0; i < 40 && server.store.settings.aiModel !== "claude-sonnet-4-6"; i++) await new Promise((r) => setTimeout(r, 100));
      const got = await fetch(`${base}/admin/settings`).then((r) => r.json());
      assert.strictEqual(got.settings.aiModel, "claude-sonnet-4-6");
      await ev(`const c=document.querySelector('#setAiModel').closest('.card');c.scrollIntoView({block:'center'})`);
      await shot("03-cai-dat.png");
    });

    await check("không lỗi JS trên trang", async () => {
      assert.deepStrictEqual(errors, []);
    });
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    await server.stop();
    await new Promise((r) => setTimeout(r, 300));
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
