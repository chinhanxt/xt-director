// QA e2e #28: Kịch bản AI trên app thật (server + Chrome headless, CDP): Tùy chọn gập, agy, Mẫu, tab Trợ lý.
// Chạy: node test/e2e/script-ui.e2e.js [thư-mục-ảnh]
// Mỗi lần một Chrome headless; FlowFit giả, agy giả (AGY_BIN), không gọi Muse.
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
  const f = path.join(os.tmpdir(), `qa28-${color}.jpg`);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=96x128`, "-frames:v", "1", f]);
  const b64 = fs.readFileSync(f).toString("base64");
  fs.rmSync(f);
  return b64;
}

const SCRIPT = ["Cận mặt KOL cầm son mở nắp, câu hook về môi khô.", "Tô son một lần, mím môi, khoe chất lì.", "Cầm son cạnh má, chỉ giỏ hàng."];

// agy giả: ghi argv + CLOUD_CODE_URL, trả JSON như agy -p --output-format json.
function fakeAgy(dir) {
  const bin = path.join(dir, "agy");
  fs.writeFileSync(bin, `#!${process.execPath}
require("fs").writeFileSync(${JSON.stringify(path.join(dir, "call.json"))}, JSON.stringify({ argv: process.argv.slice(2), cloud: process.env.CLOUD_CODE_URL }));
process.stdout.write(JSON.stringify({ status: "SUCCESS", response: ${JSON.stringify(SCRIPT.join("\n"))} }));
`);
  fs.chmodSync(bin, 0o755);
  return bin;
}

// FlowFit giả: skills, scripts (mẫu), uploads + /files, agent sessions, storyboard.
function fakeFlowfit(images) {
  const calls = { uploads: 0, agent: [], files: [], storyboard: [] };
  const templates = [
    { id: "a1b2c3d4e5f6", title: "Son lì · văn phòng", content: SCRIPT.join("\n"), skill_id: "koc-review", created: Date.parse("2026-10-26T09:00:00Z") / 1000 },
    { id: "b1b2c3d4e5f6", title: "Unbox tai nghe", content: "Mở hộp tai nghe, cận cảnh hộp sạc, đeo thử và cười.", skill_id: "unbox", created: Date.parse("2026-10-24T09:00:00Z") / 1000 },
  ];
  const session = { id: "s0000000000a", status: "collecting", assets: { products: [], model_image: null, context_images: [] }, messages: [], brief: {}, plan: null };
  const srv = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const json = () => JSON.parse(raw.toString() || "{}");
      if (req.url === "/api/skills") {
        return send(200, [
          { id: "koc-review", name: "KOC review có thoại", category: "Review", desc: "KOC nói thẳng vào camera", default_scenes: 3, allow_match_cut: false },
          { id: "unbox", name: "Unbox", category: "Review", desc: "Mở hộp", default_scenes: 3, allow_match_cut: false },
        ]);
      }
      if (req.url === "/api/scripts" && req.method === "GET") return send(200, templates);
      if (req.url === "/api/scripts" && req.method === "POST") {
        const t = { ...json(), id: "c1b2c3d4e5f6", created: Date.now() / 1000 };
        templates.unshift(t);
        return send(200, t);
      }
      const del = req.url.match(/^\/api\/scripts\/(\w+)$/);
      if (del && req.method === "DELETE") {
        templates.splice(templates.findIndex((t) => t.id === del[1]), 1);
        return send(200, { ok: true });
      }
      if (req.url === "/api/uploads" && req.method === "POST") {
        calls.uploads += 1;
        const name = raw.toString("latin1").match(/filename="([^"]+)"/)[1];
        return send(200, { image: `/files/uploads/${name}` });
      }
      const file = req.url.match(/^\/files\/uploads\/([\w.-]+)$/);
      if (file && images[file[1]]) {
        calls.files.push(file[1]);
        res.writeHead(200, { "Content-Type": "image/jpeg" });
        return res.end(Buffer.from(images[file[1]], "base64"));
      }
      if (req.url === "/api/storyboard" && req.method === "POST") {
        calls.storyboard.push(json());
        return setTimeout(() => send(200, {
          title: "Velvet 05 · môi khô",
          caption: "Son lì không khô môi",
          kol_bible: "Linh, 25 tuổi, tóc ngang vai",
          product_bible: "Son kem lì Velvet 05, vỏ đỏ đô",
          scenes: SCRIPT.map((t, i) => ({ purpose: ["Hook", "Demo", "CTA"][i], video_prompt: t, dialogue: `Câu ${i + 1}`, end_state: "giữ son" })),
        }), 200);
      }
      if (req.url === `/api/agent/sessions/${session.id}/start` && req.method === "POST") {
        calls.agent.push(["start"]);
        session.flowed = true;
        return send(200, session);
      }
      if (req.url === "/api/agent/sessions" && req.method === "POST") {
        session.assets = { ...session.assets, ...json() };
        calls.agent.push(["create", json()]);
        return send(200, session);
      }
      if (req.url === `/api/agent/sessions/${session.id}` && req.method === "GET") return send(200, session);
      if (req.url === `/api/agent/sessions/${session.id}/messages` && req.method === "POST") {
        const { text } = json();
        calls.agent.push(["message", text]);
        session.messages.push({ role: "user", text });
        if (session.messages.length === 1) {
          session.messages.push({ role: "assistant", text: "Có thoại không? Gửi mình ảnh sản phẩm nhé." });
        } else {
          session.brief = { goal: "Review son kem lì Velvet 05", skill_id: "koc-review", total_seconds: 30, aspect: "9:16", dialogue: "vi" };
          session.plan = { ready: true, settings: { scenes: 3, duration: 10, actual_seconds: 30 } };
          session.status = "ready";
          session.messages.push({ role: "assistant", text: "Brief đã đủ. Bấm Tạo luồng để chạy trên Muse." });
        }
        return setTimeout(() => send(200, session), 200);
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa28-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "qa28-chrome-"));
  const agyDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa28-agy-"));
  process.env.AGY_BIN = fakeAgy(agyDir);
  const son = jpg("0x9c2f3a");
  const kol = jpg("0xe8c4a8");
  const store = new Store(dataDir);
  store.saveSettings({ aiModel: "gemini-3.8-flash-high" });
  const engine = {
    keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "",
    startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {},
  };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  server.aiAccounts.listModels = async () => ["gemini-3.8-flash-high", "gemini-3.8-flash-medium", "gemini-3.8-flash-low", "claude-sonnet-4-6"];
  const fake = await fakeFlowfit({ "son-05.jpg": son, "kol-linh.jpg": kol });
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
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__gen=[];const f=window.fetch;window.fetch=(u,o)=>{if(String(u)==="/admin/ai/generate-script")window.__gen.push(JSON.parse(o.body));return f(u,o)};window.confirm=()=>true;`,
    });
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
      await ev(`document.querySelectorAll('.toast').forEach((t) => t.remove())`);
      await sleep(900);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    const shown = (sel) => `document.querySelector('${sel}').offsetParent!==null`;

    await waitFor(`document.readyState==='complete' && window.EmBongUI && document.querySelectorAll('#scriptSkillSelect option').length===3`);
    await ev(`document.querySelector('.nav-item[data-view="chat"]').click()`);
    await sleep(300);

    await check("mặc định như cũ: tab Muse chat, Gemini, Tùy chọn gập có dòng tóm tắt, nút cũ còn đủ", async () => {
      const s = await ev(`return {
        tab: document.querySelector('#chatBox').dataset.tab,
        muse: ${shown("#chatMessagesBox")}, model: ${shown("#chatModelSelect")}, agent: ${shown("#agentMessagesBox")},
        provider: document.querySelector('#scriptProviderSelect').value,
        open: document.querySelector('#scriptOptions').open,
        sub: document.querySelector('#scriptOptionsSub').textContent,
        old: ['#scriptTopicInput','#btnUploadScriptCharacter','#btnUploadScriptProduct','#btnGenerateScriptPrompts','#scriptResultOutput','#btnPushScriptToBatch','#btnPushAndRunScriptBatch','#btnSendChat','#btnClearChat'].filter(s=>document.querySelector(s).offsetParent===null),
      }`);
      assert.deepStrictEqual(s, { tab: "muse", muse: true, model: true, agent: false, provider: "gemini", open: false, sub: "Gemini · 3 cảnh · 20s", old: [] });
    });

    await check("Tùy chọn: chọn agy hiện Model agy (mặc định Cài đặt), ẩn Gemini key; Skill từ FlowFit; tóm tắt đổi theo", async () => {
      await ev(`document.querySelector('#scriptOptions summary').click();
        const set=(s,v)=>{const e=document.querySelector(s);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))};
        set('#scriptProviderSelect','agy');set('#scriptSkillSelect','koc-review');set('#scriptDurationSelect','30s')`);
      await waitFor(`document.querySelectorAll('#scriptAgyModelSelect option').length===5`);
      const s = await ev(`return {
        agyModel: ${shown("#scriptAgyModelSelect")}, geminiModel: ${shown("#scriptGeminiModelSelect")}, key: ${shown("#geminiKeyConfigBox")},
        models: [...document.querySelectorAll('#scriptAgyModelSelect option')].map(o=>o.textContent),
        skills: [...document.querySelectorAll('#scriptSkillSelect option')].map(o=>o.textContent),
        sub: document.querySelector('#scriptOptionsSub').textContent }`);
      assert.deepStrictEqual(s, {
        agyModel: true, geminiModel: false, key: false,
        models: ["Mặc định · Cài đặt", "gemini-3.8-flash-high", "gemini-3.8-flash-medium", "gemini-3.8-flash-low", "claude-sonnet-4-6"],
        skills: ["Không dùng", "KOC review có thoại", "Unbox"],
        sub: "Antigravity · KOC review có thoại · 3 cảnh · 30s",
      });
    });

    await check("Viết kịch bản bằng agy: body có provider/model/skill, server chạy agy -p qua proxy, kết quả vào ô", async () => {
      await ev(`window.__gen=[];document.querySelector('#scriptTopicInput').value='Review son kem lì cho dân văn phòng';
        const m=document.querySelector('#scriptAgyModelSelect');m.value='gemini-3.8-flash-high';m.dispatchEvent(new Event('change',{bubbles:true}));
        document.querySelector('#btnGenerateScriptPrompts').click()`);
      await waitFor(`document.querySelector('#scriptResultOutput').value.length>20`);
      const g = await ev(`return window.__gen[0]`);
      assert.deepStrictEqual([g.provider, g.model, g.skillId, g.duration], ["agy", "gemini-3.8-flash-high", "koc-review", "30s"]);
      assert.strictEqual(await ev(`return document.querySelector('#scriptResultOutput').value`), SCRIPT.join("\n"));
      const call = JSON.parse(fs.readFileSync(path.join(agyDir, "call.json"), "utf8"));
      assert.strictEqual(call.cloud, `http://127.0.0.1:${server.aiProxy.port}`);
      assert.strictEqual(call.argv[call.argv.indexOf("--model") + 1], "gemini-3.8-flash-high");
    });

    await check("đổi về Gemini: Model Gemini + ô key hiện lại như cũ", async () => {
      await ev(`const e=document.querySelector('#scriptProviderSelect');e.value='gemini';e.dispatchEvent(new Event('change',{bubbles:true}))`);
      const s = await ev(`return [${shown("#scriptGeminiModelSelect")}, ${shown("#geminiKeyConfigBox")}, ${shown("#scriptAgyModelSelect")}]`);
      assert.deepStrictEqual(s, [true, true, false]);
      await ev(`const e=document.querySelector('#scriptProviderSelect');e.value='agy';e.dispatchEvent(new Event('change',{bubbles:true}))`);
    });

    await check("tab Trợ lý: gửi 2 tin, tải ảnh SP + KOL lên FlowFit, chưa đủ brief thì không có Tạo luồng, đủ thì thẻ tóm tắt + Tạo luồng", async () => {
      await ev(`document.querySelector('[data-chat-tab="agent"]').click()`);
      const tabs = await ev(`return [${shown("#agentMessagesBox")}, ${shown("#chatMessagesBox")}, ${shown("#chatModelSelect")}]`);
      assert.deepStrictEqual(tabs, [true, false, false]);
      // ảnh SP của khung viết kịch bản
      await ev(`const st=window.EmBongUI.getScriptImages();st.products.push({id:'p1',name:'son-05.jpg',mime:'image/jpeg',b64:'${son}',dataUrl:'data:image/jpeg;base64,${son}'});
        document.querySelector('#btnUploadScriptCharacter').click();
        const bytes=Uint8Array.from(atob('${kol}'),(c)=>c.charCodeAt(0));const dt=new DataTransfer();
        dt.items.add(new File([bytes],'kol-linh.jpg',{type:'image/jpeg'}));
        const inp=document.querySelector('#hiddenCharacterImageInput');inp.files=dt.files;inp.dispatchEvent(new Event('change',{bubbles:true}))`);
      await waitFor(`window.EmBongUI.getScriptImages().character`);
      const say = async (t, n) => {
        await ev(`const i=document.querySelector('#chatPromptInput');i.value=${JSON.stringify(t)};document.querySelector('#btnSendChat').click()`);
        await waitFor(`document.querySelectorAll('#agentMessagesBox .chat-msg').length>=${n} && !/đang đọc/.test(document.querySelector('#agentMessagesBox').textContent)`);
      };
      await say("3 video 30s review son kem lì Velvet 05, KOL Linh", 3);
      assert.strictEqual(await ev(`return document.querySelectorAll('#agentMessagesBox .brief-card, [data-brief-flow]').length`), 0);
      await say("Có thoại. Ảnh đây", 5);
      await waitFor(`document.querySelector('#agentMessagesBox .brief-card')`);
      assert.strictEqual(fake.calls.uploads, 2);
      assert.deepStrictEqual(fake.calls.agent[0], ["create", { products: [{ name: "son-05", images: ["/files/uploads/son-05.jpg"] }], model_image: "/files/uploads/kol-linh.jpg" }]);
      const s = await ev(`return {
        msgs: [...document.querySelectorAll('#agentMessagesBox .chat-msg')].map(m=>m.textContent),
        kv: [...document.querySelectorAll('#agentMessagesBox .brief-card .kv span')].map(e=>e.textContent),
        museUntouched: document.querySelectorAll('#chatMessagesBox .chat-msg').length }`);
      assert.deepStrictEqual(s.msgs, ["Bạn muốn làm video gì?", "3 video 30s review son kem lì Velvet 05, KOL Linh", "Có thoại không? Gửi mình ảnh sản phẩm nhé.", "Có thoại. Ảnh đây", "Brief đã đủ. Bấm Tạo luồng để chạy trên Muse."]);
      assert.deepStrictEqual(s.kv, ["Mục tiêu", "Review son kem lì Velvet 05", "Sản phẩm", "son-05", "Skill", "KOC review có thoại", "Video", "30s · 9:16", "Thoại", "Có thoại"]);
      assert.strictEqual(s.museUntouched, 1);
      await ev(`document.querySelector('#scriptOptions').open=false`);
      await shot("06-kich-ban-ai.png");
      await shot("06c-tro-ly-tom-tat.png");
    });

    await check("menu Mẫu: liệt kê mẫu FlowFit, Lưu thành mẫu, Quản lý mẫu", async () => {
      await ev(`document.querySelector('#scriptOptions').open=true;document.querySelector('.tpl-menu [data-menu-trigger]').click()`);
      await waitFor(`document.querySelectorAll('#scriptTplList [data-tpl-use]').length===2`);
      const s = await ev(`return [...document.querySelectorAll('.tpl-menu .menu-item')].map(e=>e.textContent.trim())`);
      assert.deepStrictEqual(s, ["Son lì · văn phòng26/10", "Unbox tai nghe24/10", "Lưu thành mẫu", "Quản lý mẫu"]);
      await shot("06b-kich-ban-ai-mo.png");
      await ev(`document.querySelector('#btnScriptTplSave').click()`);
      await waitFor(`document.querySelectorAll('#scriptTplList [data-tpl-use]').length===3`);
      assert.strictEqual(await ev(`return document.querySelector('#scriptTplList [data-tpl-use] span').textContent`), "Review son kem lì cho dân văn phòng");
      await ev(`document.querySelector('.tpl-menu [data-menu-trigger]').click()`);
      await ev(`document.querySelector('#btnScriptTplManage').click()`);
      await waitFor(`document.querySelector('.tpl-menu').classList.contains('open') && document.querySelectorAll('#scriptTplList [data-tpl-del]').length===3`);
      await ev(`document.querySelector('#scriptTplList [data-tpl-del]').click()`);
      await waitFor(`document.querySelectorAll('#scriptTplList [data-tpl-del]').length===2`);
    });

    await check("dùng lại mẫu: nạp chủ đề, kết quả và skill", async () => {
      await ev(`document.querySelector('#btnScriptTplManage').click()`);
      await waitFor(`document.querySelectorAll('#scriptTplList [data-tpl-use]').length===2`);
      await ev(`document.querySelector('#scriptTplList [data-tpl-use]:last-child').click()`);
      await waitFor(`document.querySelector('#scriptSkillSelect').value==='unbox'`);
      const s = await ev(`return [document.querySelector('#scriptTopicInput').value, document.querySelector('#scriptResultOutput').value, document.querySelector('#scriptOptionsSub').textContent]`);
      assert.deepStrictEqual(s, ["Unbox tai nghe", "Mở hộp tai nghe, cận cảnh hộp sạc, đeo thử và cười.", "Antigravity · Unbox · 3 cảnh · 30s"]);
    });

    await check("Tạo luồng: sang Đạo diễn AI, điền brief, chuyển ảnh SP + KOL của phiên, tự viết storyboard 1 lần", async () => {
      await ev(`document.querySelector('.nav-item[data-view="chat"]').click();document.querySelector('[data-brief-flow]').click()`);
      await waitFor(`document.querySelector('#view-batch').classList.contains('is-director') && document.querySelector('#dirSkillSelect').value==='koc-review'`);
      await waitFor(`document.querySelectorAll("#dirSbBody .clip-card").length===3 && document.querySelector("#dirStoryboard").open`);
      const s = await ev(`return [document.querySelector('#view-batch').classList.contains('active'), document.querySelector('#dirRequestInput').value,
        document.querySelector('#bulkDurationSelect').value, document.querySelector('#bulkAspectSelect').value, document.querySelector('#bulkAudioSelect').value]`);
      assert.deepStrictEqual(s, [true, "Review son kem lì Velvet 05\n3 video 30s review son kem lì Velvet 05, KOL Linh\nCó thoại. Ảnh đây", "30s", "9:16", "on"]);
      const imgs = await ev(`const b=window.EmBongUI.getBulkImages();return {kol:b.character&&[b.character.name,b.character.b64.length],
        sp:b.products.map(p=>[p.name,p.b64.length]), kolShown:${shown("#bulkCharacterPreviewBox")},
        chips:document.querySelectorAll('#bulkProductListBox .product-chip').length,
        title:document.querySelector('#dirSbTitle').textContent}`);
      assert.deepStrictEqual(imgs, {
        kol: ["kol-linh.jpg", kol.length], sp: [["son-05", son.length]], kolShown: true, chips: 1, title: "Velvet 05 · môi khô",
      });
      assert.deepStrictEqual(fake.calls.files.sort(), ["kol-linh.jpg", "son-05.jpg"]);
      assert.strictEqual(fake.calls.storyboard.length, 1);
      const sb = fake.calls.storyboard[0];
      assert.deepStrictEqual([sb.skill_id, sb.clips, sb.duration, sb.aspect, Boolean(sb.kol_image), sb.product_images.length], ["koc-review", 3, 10, "9:16", true, 1]);
      assert.deepStrictEqual(fake.calls.agent.at(-1), ["start"]);
      await shot("04c-dao-dien-ai-tu-tro-ly.png");
    });

    await check("tải lại trang: nhớ tab Trợ lý và hội thoại; xóa hội thoại về lời chào", async () => {
      await send("Page.reload");
      await waitFor(`document.readyState==='complete' && document.querySelector('#agentMessagesBox .brief-card')`);
      assert.strictEqual(await ev(`return document.querySelector('#chatBox').dataset.tab`), "agent");
      await ev(`document.querySelector('#btnClearChat').click()`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#agentMessagesBox .chat-msg')].map(m=>m.textContent)`), ["Bạn muốn làm video gì?"]);
      assert.strictEqual(await ev(`return localStorage.getItem('embong_agent_sid')`), null);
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
    for (const d of [dataDir, profile, agyDir]) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log(`# pass ${results.length} · fail ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(`not ok - ${err.stack || err.message}`);
  process.exit(1);
});
