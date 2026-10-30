// QA e2e #26: Sản xuất · Đạo diễn AI trên app thật (server + Chrome headless, CDP), FlowFit giả + Muse giả.
// Chạy: node test/e2e/director-ui.e2e.js [thư-mục-ảnh]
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
  const f = path.join(os.tmpdir(), `qa26-${color}.jpg`);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=96x128`, "-frames:v", "1", f]);
  const b64 = fs.readFileSync(f).toString("base64");
  fs.rmSync(f);
  return { b64, mime: "image/jpeg", dataUrl: `data:image/jpeg;base64,${b64}` };
}

const STORYBOARD = {
  kol_bible: "Vietnamese woman, 24, shoulder-length brown hair, cream knit sweater",
  product_bible: "Velvet matte lipstick, deep red velvet case, gold cap",
  product_name_vi: "son kem lì đỏ đô",
  setting: "bright office desk by a window",
  title: "Son kem lì Velvet 05 – môi mịn cả ngày",
  caption: "Son lì mà không khô môi? Thử ngay màu 05 #sonkemli #review",
  scenes: [
    { purpose: "Hook", transition: "start", video_prompt: "Close-up of a young Vietnamese woman holding a velvet red lipstick toward camera, soft window light, she smiles and opens the cap, vertical 9:16.", dialogue: "Ai môi khô mà vẫn mê son lì thì xem nè!", end_state: "Cầm son mở nắp ngang cằm" },
    { purpose: "Thử màu", transition: "continue", video_prompt: "Continuing: she applies the lipstick in one smooth stroke, close-up on lips, presses lips together, brick red matte finish.", dialogue: "Lướt một lần là lên màu, mịn lắm luôn.", end_state: "Môi đã tô, son dưới cằm" },
    { purpose: "CTA", transition: "continue", video_prompt: "Medium shot, she holds the lipstick next to her cheek, points at the product with a warm smile, ends looking at camera.", dialogue: "Màu năm tôn da cực, bấm giỏ hàng nha!", end_state: "Son cạnh má, mỉm cười" },
  ],
};

// FlowFit giả: skills, uploads (multipart), storyboard. Ghi lại body storyboard.
function fakeFlowfit() {
  const calls = { uploads: 0, storyboard: [] };
  const srv = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      if (req.url === "/api/skills") {
        return send(200, [
          { id: "koc_review", name: "KOC review", category: "review", desc: "KOC review có thoại", default_scenes: 3, allow_match_cut: false },
          { id: "unbox", name: "Unbox", category: "review", desc: "Mở hộp", default_scenes: 3, allow_match_cut: false },
        ]);
      }
      if (req.url === "/api/uploads" && req.method === "POST") {
        assert.match(String(req.headers["content-type"]), /^multipart\/form-data; boundary=/);
        assert.ok(raw.includes(Buffer.from('name="file"')));
        calls.uploads += 1;
        const name = raw.toString("latin1").match(/filename="([^"]+)"/)[1];
        return send(200, { image: `/files/uploads/${name}` });
      }
      if (req.url === "/api/storyboard" && req.method === "POST") {
        calls.storyboard.push(JSON.parse(raw.toString()));
        return setTimeout(() => send(200, JSON.parse(JSON.stringify(STORYBOARD))), 300);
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa26-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "qa26-chrome-"));
  const store = new Store(dataDir);
  store.saveBatchRows([
    {
      id: "r1", selected: true, mode: "video", prompt: "Prompt cũ", aspectRatio: "9:16", duration: "20s", quality: "4K", status: "idle",
      productImage: { ...jpg("0x9c2f3a"), name: "son-05.jpg" },
      characterImage: { ...jpg("0xd8c3a5"), name: "Linh.jpg" },
    },
  ]);

  // Muse giả: ghi lại tham số engine nhận từ /admin/generate, trả 1 video.
  const museCalls = [];
  const engine = {
    keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "",
    startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {},
    async generateVideo(args) {
      museCalls.push(args);
      await sleep(200);
      return { taskId: `t${museCalls.length}`, accountName: "Muse giả", video: { url: "/v1/media/x.mp4", filename: "x.mp4" }, clips: [] };
    },
  };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  const fake = await fakeFlowfit();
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
    // Ghi lại đúng body gửi /admin/generate từ trang.
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__gen=[];const f=window.fetch;window.fetch=(u,o)=>{if(String(u)==="/admin/generate")window.__gen.push(JSON.parse(o.body));return f(u,o)};`,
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
    // ô trong Nâng cao đang gập: xét display của label (ẩn theo chế độ), không xét offsetParent.
    const shown = (sel) => `getComputedStyle(document.querySelector('${sel}').closest('label')).display!=='none'`;
    const visible = (sel) => `(()=>{const e=document.querySelector('${sel}');return Boolean(e && e.offsetParent!==null)})()`;

    await waitFor(`document.readyState==='complete' && window.DirectorView && document.querySelectorAll('#bulkProductListBox .product-chip').length===1`);
    await sleep(500);

    await check("mặc định Prompt cố định: màn cũ hiện đủ, phần Đạo diễn AI ẩn, Nâng cao gập", async () => {
      const s = await ev(`return {
        director: document.querySelector('#view-batch').classList.contains('is-director'),
        active: document.querySelector('[data-dir-mode].is-active').dataset.dirMode,
        old: ['#bulkVideoPromptsInput','#btnCreateStreamsFromPrompt','#btnAddOneStream','#btnPromptUploadProducts','#promptStreamCountInput','#btnResetDefaultPrompts','#btnLoadAndRunBulk'].filter(s=>document.querySelector(s).offsetParent===null),
        newHidden: ['#dirRequestInput','#btnDirWrite','#dirSkillSelect','#dirStoryboard'].every(s=>document.querySelector(s).offsetParent===null),
        adv: document.querySelector('#bulkAdvanced').open,
        stitchEnabled: !document.querySelector('#bulkMuseStitchCheck').disabled,
      }`);
      assert.deepStrictEqual(s, { director: false, active: "prompt", old: [], newHidden: true, adv: false, stitchEnabled: true });
    });

    await check("Đạo diễn AI: card 1 Yêu cầu + nút 2 Viết storyboard, Skill từ FlowFit, Lời thoại theo storyboard", async () => {
      await ev(`document.querySelector('[data-dir-mode="director"]').click()`);
      await waitFor(`document.querySelectorAll('#dirSkillSelect option').length===2`);
      const s = await ev(`return {
        director: document.querySelector('#view-batch').classList.contains('is-director'),
        skills: [...document.querySelectorAll('#dirSkillSelect option')].map(o=>o.textContent),
        req: document.querySelector('#dirRequestInput').offsetParent!==null,
        fixedHidden: document.querySelector('#bulkVideoPromptsInput').offsetParent===null,
        write: [...document.querySelectorAll('#btnDirWrite span')].map(e=>e.textContent),
        stitch: [${shown("#dirMuseStitchCheck")}, document.querySelector('#dirMuseStitchCheck').checked, ${shown("#bulkMuseStitchCheck")}],
        sb: document.querySelector('#dirSbTitle').textContent,
        runDisabled: document.querySelector('#btnDirRun').disabled,
      }`);
      assert.deepStrictEqual(s, { director: true, skills: ["KOC review", "Unbox"], req: true, fixedHidden: true, write: ["2", "Viết storyboard"], stitch: [true, false, false], sb: "Chưa có · bấm Viết storyboard", runDisabled: true });
    });

    await check("Viết storyboard: tải ảnh KOL + SP lên FlowFit, body đúng skill / yêu cầu / 3 clip × 10 giây", async () => {
      await ev(`const t=document.querySelector('#dirRequestInput');t.value='Review son kem lì cho dân văn phòng, giọng thân thiện, nhấn mạnh không khô môi.';t.dispatchEvent(new Event('input'));
        const d=document.querySelector('#bulkDurationSelect');d.value='30s';d.dispatchEvent(new Event('change'));
        document.querySelector('#btnDirWrite').click()`);
      await waitFor(`document.querySelectorAll('#dirSbChips .chip').length===3`);
      assert.strictEqual(fake.calls.uploads, 2);
      assert.deepStrictEqual(fake.calls.storyboard, [
        {
          skill_id: "koc_review",
          prompt: "Review son kem lì cho dân văn phòng, giọng thân thiện, nhấn mạnh không khô môi.",
          kol_image: "/files/uploads/Linh.jpg",
          product_images: ["/files/uploads/son-05.jpg"],
          clips: 3,
          duration: 10,
          aspect: "9:16",
          model: null,
        },
      ]);
      const s = await ev(`return {title:document.querySelector('#dirSbTitle').textContent,chips:[...document.querySelectorAll('#dirSbChips .chip')].map(c=>c.textContent),open:document.querySelector('#dirStoryboard').open,run:document.querySelector('#btnDirRun').disabled}`);
      assert.deepStrictEqual(s, { title: STORYBOARD.title, chips: ["3 clip", "30s", "KOC review"], open: false, run: false });
      await shot("04-dao-dien-ai.png");
    });

    await check("Xem / Sửa: 3 thẻ clip (mục đích, khung giờ, thoại), Prompt EN và trạng thái cuối gập", async () => {
      await ev(`document.querySelector('#dirStoryboard summary').click()`);
      await waitFor(`document.querySelector('#dirStoryboard').open`);
      const s = await ev(`return [...document.querySelectorAll('#dirSbBody .clip-card')].map(c=>({
        head:[...c.querySelector('.clip-head').children].map(e=>e.textContent).join(' '),
        line:c.querySelector('[data-sb-key="dialogue"]').value,
        promptOpen:c.querySelector('details').open,
      }))`);
      assert.deepStrictEqual(s, [
        { head: "Clip 1 Hook 0–10s", line: STORYBOARD.scenes[0].dialogue, promptOpen: false },
        { head: "Clip 2 Thử màu 10–20s", line: STORYBOARD.scenes[1].dialogue, promptOpen: false },
        { head: "Clip 3 CTA 20–30s", line: STORYBOARD.scenes[2].dialogue, promptOpen: false },
      ]);
      await ev(`document.querySelector('#dirSbBody .clip-card details summary').click()`);
      const end = await ev(`return document.querySelector('#dirSbBody .clip-card .end-state').textContent.trim()`);
      assert.strictEqual(end, "Cầm son mở nắp ngang cằm");
      await shot("04b-dao-dien-ai-mo.png");
    });

    await check("sửa thoại clip 2 và prompt clip 3 trong thẻ clip", async () => {
      await ev(`const a=document.querySelector('[data-sb-clip="1"][data-sb-key="dialogue"]');a.value='Lướt một lần là lên màu chuẩn luôn.';a.dispatchEvent(new Event('input',{bubbles:true}));
        const b=document.querySelector('[data-sb-clip="2"][data-sb-key="video_prompt"]');b.value='Medium shot, she taps the gold cap and smiles at camera, product in focus.';b.dispatchEvent(new Event('input',{bubbles:true}));`);
      const saved = await ev(`return JSON.parse(localStorage.getItem('embong_storyboard')).scenes.map(s=>[s.dialogue,s.video_prompt.slice(0,20)])`);
      assert.deepStrictEqual(saved[1][0], "Lướt một lần là lên màu chuẩn luôn.");
      assert.deepStrictEqual(saved[2][1], "Medium shot, she tap");
    });

    await check("Nâng cao mở: Âm thanh, Lời thoại theo storyboard, Muse ghép clip (tắt), Tự làm lại clip lỗi", async () => {
      await ev(`document.querySelector('#dirStoryboard summary').click();document.querySelector('#bulkAdvanced summary').click()`);
      await waitFor(`document.querySelector('#bulkAdvanced').open && !document.querySelector('#dirStoryboard').open`);
      const s = await ev(`return {sub:document.querySelector('#bulkAdvancedSub').textContent,
        audio:${visible("#bulkAudioSelect")}, dirLine:document.querySelector('#bulkDialogueField .director-only').offsetParent!==null,
        oldLineHidden:document.querySelector('#bulkDialogueInput').offsetParent===null,
        redo:document.querySelector('#bulkAutoRedoCheck').closest('label').textContent.trim()}`);
      assert.deepStrictEqual(s, { sub: "Có thoại · Từng clip", audio: true, dirLine: true, oldLineHidden: true, redo: "Tự làm lại clip lỗi" });
      await shot("04c-dao-dien-nang-cao.png");
      await ev(`document.querySelector('#bulkAdvanced summary').click()`);
    });

    await check("4 Chạy: 1 luồng mang clipPlan, payload /admin/generate có đúng 3 clips (đã sửa), không ghép", async () => {
      // đổi Thời lượng sau khi viết: luồng vẫn theo thời lượng của storyboard
      await ev(`const d=document.querySelector('#bulkDurationSelect');d.value='15s';d.dispatchEvent(new Event('change'));
        document.querySelector('#btnDirRun').click()`);
      await waitFor(`window.__gen.length===1`);
      const gen = await ev(`return window.__gen[0]`);
      assert.deepStrictEqual(gen.clips, [
        { prompt: STORYBOARD.scenes[0].video_prompt, dialogue: STORYBOARD.scenes[0].dialogue },
        { prompt: STORYBOARD.scenes[1].video_prompt, dialogue: "Lướt một lần là lên màu chuẩn luôn." },
        { prompt: "Medium shot, she taps the gold cap and smiles at camera, product in focus.", dialogue: STORYBOARD.scenes[2].dialogue },
      ]);
      assert.strictEqual(gen.museStitch, false);
      assert.strictEqual(gen.dialogue, "");
      assert.strictEqual(gen.duration, "30s");
      assert.strictEqual(gen.prompt, `Đạo diễn AI · KOC review · ${STORYBOARD.title}`);
      assert.strictEqual(gen.rowId, "r1");
      assert.ok(gen.productImage?.b64 && gen.characterImage?.b64);
      await waitFor(`!document.querySelector('#dirStoryboard').open && window.EmBongUI.getRows()[0].status==='done'`);
      assert.strictEqual(museCalls.length, 1);
      assert.deepStrictEqual(museCalls[0].clips, gen.clips);
      assert.strictEqual(museCalls[0].museStitch, false);
      const rows = await ev(`return window.EmBongUI.getRows().map(r=>({id:r.id,plan:(r.clipPlan||[]).length}))`);
      assert.deepStrictEqual(rows, [{ id: "r1", plan: 3 }]);
    });

    await check("Đạo diễn AI tích Muse ghép clip: payload có museStitch true + 3 clips; bỏ tích lại false", async () => {
      await ev(`const c=document.querySelector('#dirMuseStitchCheck');c.click()`);
      assert.strictEqual(await ev(`return document.querySelector('#bulkAdvancedSub').textContent`), "Có thoại · Muse ghép clip");
      // chạy lại đúng luồng r1 (luồng xong thì Chạy sẽ tạo luồng mới)
      await ev(`window.EmBongUI.getRows()[0].status='error';document.querySelector('#btnDirRun').click()`);
      await waitFor(`window.__gen.length===2`);
      const gen = await ev(`return window.__gen[1]`);
      assert.strictEqual(gen.museStitch, true);
      assert.strictEqual(gen.clips.length, 3);
      await waitFor(`window.EmBongUI.getRows()[0].status==='done'`);
      assert.strictEqual(museCalls[1].museStitch, true);
      assert.deepStrictEqual(museCalls[1].clips, gen.clips);
      await ev(`document.querySelector('#dirMuseStitchCheck').click()`);
      assert.strictEqual(await ev(`return document.querySelector('#bulkAdvancedSub').textContent`), "Có thoại · Từng clip");
    });

    await check("Đạo diễn AI: nút Chạy các luồng (Thiết lập) chạy storyboard, không gửi Prompt cố định", async () => {
      await ev(`window.EmBongUI.getRows()[0].status='error';document.querySelector('#btnLoadAndRunBulk').click()`);
      await waitFor(`window.__gen.length===3`);
      const gen = await ev(`return window.__gen[2]`);
      assert.strictEqual(gen.prompt, `Đạo diễn AI · KOC review · ${STORYBOARD.title}`);
      assert.strictEqual(gen.clips.length, 3);
      await waitFor(`window.EmBongUI.getRows()[0].status==='done'`);
      // trả bộ đếm về như cũ cho các bước sau
      await ev(`window.__gen.pop()`);
      museCalls.pop();
    });

    await check("Prompt cố định y như cũ: Tạo luồng + chạy gửi prompt cố định, Muse ghép theo ô, không có clips", async () => {
      await ev(`document.querySelector('[data-dir-mode="prompt"]').click()`);
      const s = await ev(`return {fixed:document.querySelector('#bulkVideoPromptsInput').offsetParent!==null,stitch:!document.querySelector('#bulkMuseStitchCheck').disabled,sub:document.querySelector('#bulkAdvancedSub').textContent}`);
      assert.deepStrictEqual(s, { fixed: true, stitch: true, sub: "Có thoại · Muse ghép clip" });
      await ev(`document.querySelector('#promptStreamCountInput').value='2';document.querySelector('#btnCreateStreamsFromPrompt').click()`);
      await waitFor(`window.EmBongUI.getRows().length===2`);
      const fixed = await ev(`return document.querySelector('#bulkVideoPromptsInput').value.trim()`);
      const row2 = await ev(`return window.EmBongUI.getRows()[1]`);
      assert.strictEqual(row2.prompt, fixed);
      assert.strictEqual(row2.clipPlan, undefined);
      await ev(`document.querySelector('[data-row-action="run"][data-id="${row2.id}"]').click()`);
      await waitFor(`window.__gen.length===3`);
      const gen = await ev(`return window.__gen[2]`);
      assert.strictEqual(gen.prompt, fixed);
      assert.strictEqual(gen.museStitch, true);
      assert.strictEqual("clips" in gen, false);
      await waitFor(`window.EmBongUI.getRows()[1].status==='done'`);
    });

    await check("luồng đã chạy Đạo diễn AI lỗi, về Prompt cố định: Tạo luồng bỏ storyboard cũ, chạy không có clips", async () => {
      // Muse lỗi giữa chừng: luồng r1 còn clipPlan 3 clip
      await ev(`const r=window.EmBongUI.getRows()[0];r.status='error'`);
      assert.strictEqual(await ev(`return window.EmBongUI.getRows()[0].clipPlan.length`), 3);
      await ev(`document.querySelector('#btnCreateStreamsFromPrompt').click()`);
      await waitFor(`window.EmBongUI.getRows()[0].clipPlan===undefined`);
      const fixed = await ev(`return document.querySelector('#bulkVideoPromptsInput').value.trim()`);
      assert.strictEqual(await ev(`return window.EmBongUI.getRows()[0].prompt`), fixed);
      await ev(`document.querySelector('[data-row-action="run"][data-id="r1"]').click()`);
      await waitFor(`window.__gen.length===4`);
      const gen = await ev(`return window.__gen[3]`);
      assert.strictEqual(gen.rowId, "r1");
      assert.strictEqual(gen.prompt, fixed);
      assert.strictEqual(gen.museStitch, true);
      assert.strictEqual("clips" in gen, false);
      await waitFor(`window.EmBongUI.getRows()[0].status==='done'`);
    });

    await check("sửa prompt trong bảng bỏ storyboard cũ của luồng", async () => {
      await ev(`const r=window.EmBongUI.getRows()[0];r.status='error';r.clipPlan=[{prompt:'a',dialogue:''}]`);
      await ev(`document.querySelector('.nav-item[data-view="batch"]')?.click()`);
      await waitFor(`document.querySelector('.row-prompt-input[data-id="r1"]')`);
      await ev(`const el=document.querySelector('.row-prompt-input[data-id="r1"]');el.value='Prompt sửa tay';el.dispatchEvent(new Event('input',{bubbles:true}))`);
      const r = await ev(`const r=window.EmBongUI.getRows()[0];return {prompt:r.prompt,plan:r.clipPlan===undefined}`);
      assert.deepStrictEqual(r, { prompt: "Prompt sửa tay", plan: true });
    });

    await check("gõ Prompt cố định bỏ storyboard cũ của luồng chưa chạy xong", async () => {
      await ev(`const r=window.EmBongUI.getRows()[0];r.status='error';r.clipPlan=[{prompt:'a',dialogue:''}]`);
      await ev(`const el=document.querySelector('#bulkVideoPromptsInput');el.value=el.value.trim()+' ';el.dispatchEvent(new Event('input',{bubbles:true}))`);
      const fixed = await ev(`return document.querySelector('#bulkVideoPromptsInput').value.trim()`);
      const r = await ev(`const r=window.EmBongUI.getRows()[0];return {prompt:r.prompt,plan:r.clipPlan===undefined}`);
      assert.deepStrictEqual(r, { prompt: fixed, plan: true });
    });

    await check("đổi Thiết lập (Tỉ lệ) bỏ storyboard cũ của luồng chưa chạy xong", async () => {
      await ev(`const r=window.EmBongUI.getRows()[0];r.status='error';r.clipPlan=[{prompt:'a',dialogue:''}];r.prompt='cũ'`);
      await ev(`const s=document.querySelector('#bulkAspectSelect');s.value=[...s.options].map(o=>o.value).find(v=>v!==s.value);s.dispatchEvent(new Event('change'))`);
      const fixed = await ev(`return document.querySelector('#bulkVideoPromptsInput').value.trim()`);
      const r = await ev(`const r=window.EmBongUI.getRows()[0];return {prompt:r.prompt,plan:r.clipPlan===undefined}`);
      assert.deepStrictEqual(r, { prompt: fixed, plan: true });
    });

    await check("#122 Chế độ nhạy cảm (18+): chỉ hiện ở Đạo diễn AI, mặc định tắt, tích thì body có sensitive true, lưu sau tải lại", async () => {
      assert.strictEqual(await ev(`return ${shown("#dirSensitiveCheck")}`), false, "Prompt cố định không hiện ô 18+");
      await ev(`document.querySelector('[data-dir-mode="director"]').click()`);
      const before = await ev(`return {shown:${shown("#dirSensitiveCheck")},checked:document.querySelector('#dirSensitiveCheck').checked,sub:document.querySelector('#bulkAdvancedSub').textContent}`);
      assert.deepStrictEqual(before, { shown: true, checked: false, sub: "Có thoại · Từng clip" });
      await ev(`document.querySelector('#dirSensitiveCheck').click()`);
      assert.strictEqual(await ev(`return document.querySelector('#bulkAdvancedSub').textContent`), "Có thoại · Từng clip · 18+");
      const n = fake.calls.storyboard.length;
      await ev(`document.querySelector('#btnDirWrite').click()`);
      for (let t = 0; fake.calls.storyboard.length === n && t < 100; t++) await sleep(100);
      assert.strictEqual(fake.calls.storyboard[n].sensitive, true);
      await waitFor(`JSON.parse(localStorage.getItem('embong_storyboard')||'{}').meta?.sensitive===true`);
      await ev(`window.EmBongUI.getRows()[0].status='error';document.querySelector('#btnDirRun').click()`);
      await waitFor(`window.EmBongUI.getRows()[0].status==='done'`);
      assert.strictEqual(await ev(`return window.EmBongUI.getRows()[0].sensitive`), true);
      await shot("122-nhay-cam.png");
      await send("Page.navigate", { url: `${base}/` });
      await sleep(300);
      await waitFor(`document.readyState==='complete' && window.DirectorView && document.querySelector('#dirSensitiveCheck')`);
      const after = await ev(`return {checked:document.querySelector('#dirSensitiveCheck').checked,sub:document.querySelector('#bulkAdvancedSub').textContent}`);
      assert.deepStrictEqual(after, { checked: true, sub: "Có thoại · Từng clip · 18+" });
      await waitFor(`window.EmBongUI.getRows().length>0`);
      assert.strictEqual(await ev(`return window.EmBongUI.getRows().find(r=>r.id==='r1').sensitive`), true, "cờ lưu theo luồng");
      await ev(`document.querySelector('#dirSensitiveCheck').click();document.querySelector('[data-dir-mode="prompt"]').click()`);
      assert.strictEqual(await ev(`return document.querySelector('#bulkAdvancedSub').textContent`), "Có thoại · Muse ghép clip");
    });

    await check("Cài đặt: dòng FlowFit đang chạy · cổng", async () => {
      await ev(`document.querySelector('.nav-item[data-view="api"]').click()`);
      await waitFor(`/Đang chạy/.test(document.querySelector('#setFlowfitLine').textContent)`);
      assert.deepStrictEqual(await ev(`return [...document.querySelectorAll('#setFlowfitLine strong, #setFlowfitLine .mono')].map(e=>e.textContent)`), ["Đang chạy", `:${fake.port}`]);
      await shot("03-cai-dat.png");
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
  // Server giữ job /admin/generate thêm vài phút bằng setTimeout: thoát thẳng khi xong.
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(`not ok - ${err.stack || err.message}`);
  process.exit(1);
});
