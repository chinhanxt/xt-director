// QA e2e #29: tab Hậu kỳ trên app thật (server + Chrome headless, CDP).
// Chạy: node test/e2e/post-ui.e2e.js [thư-mục-ảnh]          → API FlowFit giả, kiểm payload /api/post/render
//       node test/e2e/post-ui.e2e.js --real [thư-mục-ảnh]   → FlowFit thật (flowfit/.venv), ghép 2 clip ffmpeg ra MP4 trong Thư viện
// Mỗi lần một Chrome headless; clip mẫu do ffmpeg sinh, không gọi Muse.
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const REAL = process.argv.includes("--real");
const outArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const OUT = outArg ? path.resolve(outArg) : null;
const W = 1520;
const H = 930;
const CHROME = process.env.CHROME_BIN || "google-chrome";
process.env.POST_AUTO_ANALYZE ??= "0"; // #140: --real không chạy Whisper ngầm cùng lúc Chrome headless
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeClip(file, seconds, color) {
  execFileSync("ffmpeg", [
    "-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=180x320:r=24:d=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=220:sample_rate=48000:duration=${seconds}`,
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file,
  ]);
}

const probe = (file) =>
  Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());

// API FlowFit giả: ghi lại payload, job đi queued → running → done, trả file MP4 thật.
function fakeFlowfit(resultFile) {
  const calls = [];
  const jobs = {};
  const srv = http.createServer((req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.url === "/api/post/options") {
        return send(200, {
          music: [
            { id: "music-funky-house", name: "Funky House", duration: 45 },
            { id: "music-cozy-acoustic", name: "Cozy Acoustic", duration: 62 },
          ],
          voices: ["Chị gái", "Anh trai trầm"],
        });
      }
      if (req.url === "/api/post/render" && req.method === "POST") {
        const body = JSON.parse(raw);
        calls.push(body);
        const id = `job${calls.length}`;
        jobs[id] = { n: 0 };
        return send(200, { id, status: "queued" });
      }
      const m = req.url.match(/^\/api\/post\/render\/(\w+)$/);
      if (m && jobs[m[1]]) {
        const j = jobs[m[1]];
        j.n += 1;
        if (j.n < 2) return send(200, { id: m[1], status: "running", stage: "Ghép clip", progress: 0.5, file: null });
        return send(200, { id: m[1], status: "done", stage: "Xong", progress: 1, file: `/files/post/${m[1]}/hau_ky.mp4` });
      }
      if (req.url.startsWith("/files/post/")) {
        res.writeHead(200, { "Content-Type": "video/mp4" });
        return fs.createReadStream(resultFile).pipe(res);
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa29-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "qa29-chrome-"));
  const store = new Store(dataDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  const names = ["Hook.mp4", "Thử màu.mp4", "CTA.mp4"];
  const secs = [9.6, 9.4, 9.2];
  const colors = ["0xd8cfc0", "0xb9c0c4", "0xd9c2bd"];
  names.forEach((n, i) => makeClip(path.join(store.mediaDir, n), REAL ? 2 : secs[i], colors[i]));
  const clipUrl = (n) => `/v1/media/${encodeURIComponent(n)}`;
  store.saveBatchRows([
    {
      id: "r1", prompt: "Đạo diễn AI · KOC review · Son kem lì Velvet 05", productTitle: "Son Velvet 05", status: "done",
      clips: names.map((n) => ({ url: clipUrl(n), filename: n })),
    },
  ]);

  const engine = {
    keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "",
    startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {},
  };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store, ...(REAL ? { flowfit: {} } : {}) });
  let fake = null;
  if (!REAL) {
    fake = await fakeFlowfit(path.join(store.mediaDir, names[0]));
    server.flowfit = { status: () => ({ running: true, port: fake.port }), start: async () => true, stop: async () => {} };
  }
  const base = await server.start();
  if (REAL) assert.ok(await server.flowfitReady, "FlowFit thật không chạy (cần flowfit/.venv)");

  const cdpPort = await freePort();
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required",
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
      await sleep(400);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    const names3 = () => ev(`return [...document.querySelectorAll('#postClipRows .pk-name')].map(e=>e.textContent.trim())`);

    await waitFor(`document.readyState==='complete' && window.PostView && document.querySelector('.nav-item[data-view="post"]')`);
    await sleep(800);
    await ev(`window.PostView.state.pollMs = 200`);

    if (REAL) {
      await check("FlowFit thật: ghép 2 clip ffmpeg qua app ra MP4 trong Thư viện", async () => {
        await ev(`document.querySelector('.nav-item[data-view="media"]').click()`);
        await waitFor(`document.querySelectorAll('#mediaGalleryGrid .media-item').length===3`);
        await ev(`document.querySelector('[data-post-url="${clipUrl("CTA.mp4")}"]').click()`);
        await waitFor(`document.querySelector('#view-post').classList.contains('active') && document.querySelectorAll('#postClipRows .pk-item').length===1`);
        await ev(`const s=document.querySelector('#postSrcSelect');s.value='${clipUrl("Hook.mp4")}';s.dispatchEvent(new Event('change'))`);
        await waitFor(`window.PostView.state.clips.length===2 && window.PostView.state.clips.every(c=>c.duration)`);
        await waitFor(`document.querySelectorAll('#postMusic option').length>1`);
        await ev(`document.querySelector('#postDuck').checked=false;document.querySelector('#postChime').checked=false;document.querySelector('[data-join="1"][data-kind="fade"]').click()`);
        await ev(`document.querySelector('#btnPostExport').click()`);
        await waitFor(`/Đã lưu vào Thư viện|lỗi|Lỗi|Không/.test(document.querySelector('#postJobText').textContent)`, 240000);
        const text = await ev(`return document.querySelector('#postJobText').textContent`);
        assert.match(text, /Đã lưu vào Thư viện: hau-ky-.*\.mp4/);
        const file = text.split(": ").pop();
        const dur = probe(path.join(store.mediaDir, file));
        assert.ok(Math.abs(dur - (2 + 2 - 0.25)) <= 0.15, `thời lượng ${dur}`);
        const media = await fetch(`${base}/admin/media`).then((r) => r.json());
        assert.ok(media.media.some((m) => m.name === file && m.type === "video"));
        await shot("real-hau-ky-xuat.png");
        console.log(`  file: ${file} · ${dur.toFixed(2)}s`);
      });
    } else {
      await check("mở Hậu kỳ: tự chọn Luồng 1 · Son Velvet 05, 3 clip, đọc được thời lượng", async () => {
        await ev(`document.querySelector('.nav-item[data-view="post"]').click()`);
        await ev(`document.querySelector('#btnPaManual').click()`); // #86: màn mặc định là agent dựng, nút Dựng tay mở giao diện này
        await waitFor(`!document.querySelector('#postManual').classList.contains('hidden')`);
        await waitFor(`document.querySelectorAll('#postClipRows .pk-item').length===3`);
        await waitFor(`window.PostView.state.clips.every(c=>c.duration)`);
        await waitFor(`document.querySelectorAll('#postMusic option').length===2`);
        const s = await ev(`const o=document.querySelector('#postSrcSelect');return {src:o.options[o.selectedIndex].textContent,n:document.querySelector('#postStatClips').textContent,t:document.querySelector('#postStatTime').textContent,dur:[...document.querySelectorAll('.pk-dur')].map(e=>e.textContent),joints:document.querySelectorAll('#postClipRows .joint').length,open:document.querySelector('#postAudio').open}`);
        assert.deepStrictEqual(s, { src: "Luồng 1 · Son Velvet 05", n: "3", t: "0:28", dur: ["9,6s", "9,4s", "9,2s"], joints: 2, open: false });
        assert.deepStrictEqual(await names3(), ["Clip 1 · Hook", "Clip 2 · Thử màu", "Clip 3 · CTA"]);
      });

      await check("kéo tay nắm đổi thứ tự: CTA lên đầu", async () => {
        await ev(`const box=document.querySelector('#postClipRows');const dt=new DataTransfer();
          box.querySelector('[data-grip="2"]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));
          const target=box.querySelector('.pk-item[data-idx="0"]');
          target.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));
          target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));`);
        assert.deepStrictEqual(await names3(), ["Clip 1 · CTA", "Clip 2 · Hook", "Clip 3 · Thử màu"]);
      });

      await check("cắt đầu / đuôi: thanh hiện khi bấm kéo, số giây cập nhật", async () => {
        await ev(`document.querySelector('[data-trim-toggle="2"]').click()`);
        assert.strictEqual(await ev(`return document.querySelector('[data-trim-box="2"]').classList.contains('hidden')`), false);
        assert.strictEqual(await ev(`return document.querySelector('[data-trim-box="0"]').classList.contains('hidden')`), true);
        await ev(`const a=document.querySelector('[data-trim-start="2"]');a.value='0.3';a.dispatchEvent(new Event('input',{bubbles:true}));
          const b=document.querySelector('[data-trim-end="2"]');b.value=String(9.4-0.3);b.dispatchEvent(new Event('input',{bubbles:true}));
          const c=document.querySelector('[data-trim-toggle="1"]');c.click();
          const d=document.querySelector('[data-trim-end="1"]');d.value=String(9.6-0.4);d.dispatchEvent(new Event('input',{bubbles:true}));
          document.querySelector('[data-trim-toggle="1"]').click();`);
        const s = await ev(`const box=document.querySelector('[data-trim-box="2"]');return {nums:[...box.querySelectorAll('.trim-nums b')].map(b=>b.textContent),dur:document.querySelectorAll('.pk-dur')[2].textContent}`);
        assert.deepStrictEqual(s, { nums: ["0,3s", "0,3s"], dur: "8,8s" });
      });

      await check("mối nối: 3 icon Liền / Cắt / Hòa, bấm đổi kiểu", async () => {
        await ev(`document.querySelector('[data-join="1"][data-kind="fade"]').click()`);
        await ev(`document.querySelector('[data-join="2"][data-kind="trim"]').click()`);
        const s = await ev(`return [...document.querySelectorAll('#postClipRows .joint')].map(j=>[...j.querySelectorAll('.seg-btn')].map(b=>b.classList.contains('is-active')?1:0).join(''))`);
        assert.deepStrictEqual(s, ["001", "100"]);
        await ev(`document.querySelector('#view-post').scrollTop=0`);
        await shot("07-hau-ky.png");
      });

      await check("khối Âm thanh gập: mở ra có nhạc + âm lượng + tự hạ, Whoosh, Chime, Khóa giọng", async () => {
        await ev(`document.querySelector('#postAudio summary').click()`);
        await ev(`const v=document.querySelector('#postVolume');v.value='35';v.dispatchEvent(new Event('input',{bubbles:true}));
          const s=document.querySelector('#postMusic');s.value='music-cozy-acoustic';s.dispatchEvent(new Event('change',{bubbles:true}));
          const c=document.querySelector('#postChime');c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}));
          const l=document.querySelector('#postVoiceLock');l.checked=true;l.dispatchEvent(new Event('change',{bubbles:true}));
          const vo=document.querySelector('#postVoice');vo.value='Chị gái';vo.dispatchEvent(new Event('change',{bubbles:true}));
          document.querySelector('[data-trim-toggle="1"]').click();`);
        const s = await ev(`return {open:document.querySelector('#postAudio').open,vol:document.querySelector('#postVolumeText').textContent,chips:[...document.querySelectorAll('#postAudioChips .chip')].map(c=>c.textContent.trim())}`);
        assert.deepStrictEqual(s, { open: true, vol: "35%", chips: ["Cozy Acoustic", "SFX", "Chị gái", "−14 LUFS"] });
        await shot("07b-hau-ky-mo.png");
      });

      await check("Xuất MP4: payload /api/post/render đúng thứ tự / cắt / nối / âm thanh; tiến độ và file vào Thư viện", async () => {
        await ev(`document.querySelector('#btnPostExport').click()`);
        await waitFor(`/Ghép clip · 50%/.test(document.querySelector('#postJobText').textContent)`);
        assert.strictEqual(await ev(`return document.querySelector('#btnPostExport').disabled`), true);
        await waitFor(`/Đã lưu vào Thư viện/.test(document.querySelector('#postJobText').textContent)`);
        const dir = server.store.mediaDir;
        assert.deepStrictEqual(fake.calls, [
          {
            clips: [
              { path: `${dir}/CTA.mp4`, trim_start: 0, trim_end: 0, join: "cut" },
              { path: `${dir}/Hook.mp4`, trim_start: 0, trim_end: 0.4, join: "fade" },
              { path: `${dir}/Thử màu.mp4`, trim_start: 0.3, trim_end: 0.3, join: "trim" },
            ],
            audio: { music: "music-cozy-acoustic", volume_db: -6, duck: true, whoosh: true, chime: false, voice_lock: true, voice: "Chị gái" },
          },
        ]);
        const text = await ev(`return document.querySelector('#postJobText').textContent`);
        const file = text.split(": ").pop();
        assert.match(file, /^hau-ky-\d{8}-\d{6}\.mp4$/);
        assert.ok(fs.existsSync(path.join(dir, file)));
        assert.strictEqual(await ev(`return document.querySelector('#postPlayer').getAttribute('src')`), "/flowfit/files/post/job1/hau_ky.mp4");
        await shot("07c-hau-ky-xuat.png");
      });

      await check("Xem thử: dựng nhưng không lưu vào Thư viện", async () => {
        const before = fs.readdirSync(server.store.mediaDir).length;
        await ev(`document.querySelector('#btnPostPreview').click()`);
        await waitFor(`/Bản xem thử xong/.test(document.querySelector('#postJobText').textContent)`);
        assert.strictEqual(fake.calls.length, 2);
        assert.strictEqual(fs.readdirSync(server.store.mediaDir).length, before);
      });

      await check("Thư viện: gửi đi → Hậu kỳ mở nguồn Thư viện, thêm đúng video", async () => {
        await ev(`document.querySelector('.nav-item[data-view="media"]').click()`);
        await waitFor(`document.querySelector('[data-post-url="${clipUrl("Hook.mp4")}"]')`);
        await ev(`document.querySelector('[data-post-url="${clipUrl("Hook.mp4")}"]').click()`);
        await waitFor(`document.querySelector('#view-post').classList.contains('active') && document.querySelectorAll('#postClipRows .pk-item').length===4`);
        const s = await ev(`return {seg:document.querySelector('#postSrcSeg .is-active').dataset.postSrc,last:[...document.querySelectorAll('#postClipRows .pk-name')].pop().textContent.trim()}`);
        assert.deepStrictEqual(s, { seg: "media", last: "Clip 4 · Hook" });
      });

      await check("dòng luồng: nút Hậu kỳ mở sẵn clip của luồng đó", async () => {
        await ev(`document.querySelector('.nav-item[data-view="batch"]').click()`);
        await waitFor(`document.querySelector('[data-row-action="post"][data-id="r1"]')`);
        await ev(`document.querySelector('[data-row-action="post"][data-id="r1"]').click()`);
        await waitFor(`document.querySelector('#view-post').classList.contains('active') && document.querySelectorAll('#postClipRows .pk-item').length===3`);
        assert.deepStrictEqual(await names3(), ["Clip 1 · Hook", "Clip 2 · Thử màu", "Clip 3 · CTA"]);
        assert.strictEqual(await ev(`return document.querySelector('#postSrcSeg .is-active').dataset.postSrc`), "row");
      });

      await check("màn cũ: Sản xuất vẫn có nút Tải clip, Thư viện vẫn có Xem / Tải / Xóa", async () => {
        await ev(`document.querySelector('.nav-item[data-view="batch"]').click()`);
        assert.ok(await ev(`return Boolean(document.querySelector('[data-row-action="download-clips"][data-id="r1"]'))`));
        await ev(`document.querySelector('.nav-item[data-view="media"]').click()`);
        await waitFor(`document.querySelector('#mediaGalleryGrid [data-media-delete]')`);
        assert.ok(await ev(`return Boolean(document.querySelector('#mediaGalleryGrid a[download]') && document.querySelector('#mediaGalleryGrid [data-goto-view="publish"]'))`));
      });
    }

    await check("không lỗi JS trên trang", async () => {
      assert.deepStrictEqual(errors, []);
    });
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    await server.stop();
    if (fake) fake.srv.close();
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
