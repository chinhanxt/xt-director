// e2e #153: chọn video ở Hậu kỳ → loading "Đang chép lời…" (player chưa có src) → chép xong mới hiện video; video đã
// chép hiện ngay; nút Bỏ qua; lưới Nguồn có ảnh poster; avatar thanh trên là poster clip đầu; trong lúc chép /flowfit/files
// và poster trả < 300 ms; sau khi hiện video, chat / phụ đề không chép lời lần 2.
// App thật + FlowFit Python thật + Whisper thật (GPU nếu có) trên clip tự dựng (hình màu + giọng TTS mẫu của test Python).
// Chỉ chặn POST /chat (không gọi AI). Việc nặng: chạy trong flock /tmp/embong-heavy.lock.
// Chạy: node test/e2e/post-asr-gate.e2e.js [thư-mục-ảnh]
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const outArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const OUT = outArg ? path.resolve(outArg) : null;
const W = 1920;
const H = 1200;
const CHROME = process.env.CHROME_BIN || "google-chrome";
const SPEECH = path.join(ROOT, "flowfit/tests/fixtures/vi_speech.ogg");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.POST_AUTO_ANALYZE = "1"; // #140/#153: mở clip là chép lời ngầm

function makeClip(file, color, voice) {
  const audio = voice ? ["-i", SPEECH] : ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"];
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=360x640:r=24:d=4.8`, ...audio,
    "-t", "4.8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file]);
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
  for (let i = 0; i < 80; i++) {
    try {
      const page = (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).find((t) => t.type === "page");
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e153-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e153-chrome-"));
  const store = new Store(dataDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  makeClip(path.join(store.mediaDir, "noi-1.mp4"), "0x2e4a63", true);
  makeClip(path.join(store.mediaDir, "noi-2.mp4"), "0x5a3a3a", true);
  const fills = ["0x3b5d3b", "0x6b5a2e", "0x4a3a6b", "0x2e6b6b", "0x6b2e4a", "0x555555"];
  fills.forEach((c, i) => makeClip(path.join(store.mediaDir, `nen-${i + 1}.mp4`), c, false));
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store, flowfit: { flowfitDir: path.join(ROOT, "flowfit") } });
  const base = await server.start();
  assert.ok(await server.flowfitReady, "FlowFit Python không bật được");
  fs.mkdirSync(path.join(dataDir, "flowfit"), { recursive: true });
  fs.writeFileSync(path.join(dataDir, "flowfit", "probe.json"), "{}");
  const postDir = path.join(dataDir, "flowfit", "post");
  const analysisDone = (id) => {
    const f = path.join(postDir, id, "events.jsonl");
    return fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter((l) => /"analysis": ?true/.test(l) && /"event": ?"done"/.test(l)).length : 0;
  };
  // tiến trình Whisper thật đã chạy mấy lần (đếm PID khác nhau)
  const whisperPids = new Set();
  let sampling = true;
  (async () => {
    while (sampling) {
      try {
        execFileSync("pgrep", ["-f", "whisper_asr.py"], { encoding: "utf8" }).trim().split("\n").filter(Boolean).forEach((p) => whisperPids.add(p));
      } catch {}
      await sleep(100);
    }
  })();

  let chrome = null;
  const results = [];
  const failed = [];
  const notes = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push(name);
      console.log(`ok - ${name}`);
    } catch (err) {
      failed.push(name);
      console.log(`not ok - ${name}\n  ${String(err.stack || err.message).split("\n").slice(0, 4).join("\n  ")}`);
    }
  };
  try {
    const cdpPort = await freePort();
    chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required",
      `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
    const { ws, send, on } = await cdpConnect(cdpPort);
    const errors = [];
    const requests = [];
    on((m) => m.method === "Runtime.exceptionThrown" && errors.push(m.params.exceptionDetails.exception?.description || "exception"));
    on((m) => m.method === "Network.requestWillBeSent" && requests.push({ url: m.params.request.url, method: m.params.request.method }));
    on((m) => {
      if (m.method !== "Fetch.requestPaused") return;
      send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from("{}").toString("base64") }).catch(() => {});
    });
    await send("Runtime.enable");
    await send("Network.enable");
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/chat" }] });
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.navigate", { url: `${base}/` });
    const ev = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const waitFor = async (expr, ms = 15000) => {
      const t = Date.now();
      while (Date.now() - t < ms) {
        if (await ev(`return Boolean(${expr})`).catch(() => false)) return Date.now() - t;
        await sleep(25);
      }
      throw new Error(`hết giờ chờ: ${expr}`);
    };
    const shot = async (name) => {
      if (!OUT) return;
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    const P = `document.querySelector('#paLive')`;
    const SRC = `(${P}.getAttribute('src')||'')`;
    const ASR = `!document.querySelector('#paAsr').classList.contains('hidden')`;
    const tile = (name) => `document.querySelector('#paLibBody .ctile[data-name="${name}"]')`;
    const plus = (name) => ev(`${tile(name)}.querySelector('[data-add]').click()`);
    // cờ: loading có lúc nào hiện không (MutationObserver, không sót khoảnh khắc ngắn)
    const watchAsr = () => ev(`window.__asrSeen=false; window.__asrObs?.disconnect(); const n=document.querySelector('#paAsr');
      window.__asrObs=new MutationObserver(()=>{ if(!n.classList.contains('hidden')) window.__asrSeen=true; }); window.__asrObs.observe(n,{attributes:true});`);

    await waitFor(`document.readyState==='complete' && window.PostAgent && window.PostTimeline && window.PostLibrary`);
    await ev(`document.documentElement.dataset.theme='dark'`);
    await sleep(400);

    await check("lưới Nguồn · Thư viện: mỗi ô là <img> poster đã nạp (naturalWidth > 0), không <video> từng ô", async () => {
      await ev(`document.querySelector('.nav-item[data-view="post"]').click()`);
      await waitFor(`document.querySelector('#paSrcSeg')`);
      const t0 = Date.now();
      await ev(`document.querySelector('#paSrcSeg [data-src="media"]').click()`);
      await waitFor(`document.querySelectorAll('#paLibBody .ctile').length===8`);
      await waitFor(`[...document.querySelectorAll('#paLibBody .ctile')].every(n=>{const i=n.querySelector('img.pst'); return i && i.complete && i.naturalWidth>0 && i.classList.contains('on')})`, 20000);
      notes.push(`lưới 8 ô đủ ảnh poster sau ${Date.now() - t0} ms`);
      const s = await ev(`return {videos:document.querySelectorAll('#paLibBody .ctile video').length, lazy:[...document.querySelectorAll('#paLibBody img.pst')].every(i=>i.loading==='lazy')}`);
      assert.deepStrictEqual(s, { videos: 0, lazy: true });
      await shot("153-luoi-nguon.png");
    });

    let id1 = "";
    await check("chọn video chưa chép: loading 'Đang chép lời…' ở khung xem trước + khối clip mờ, player chưa có src", async () => {
      await watchAsr();
      await plus("noi-1.mp4");
      await waitFor(`window.PostAgent.state.job`);
      id1 = await ev(`return window.PostAgent.state.job.id`);
      await waitFor(ASR, 5000);
      const s = await ev(`return {text:document.querySelector('#paAsr').innerText, src:${SRC}, block:document.querySelectorAll('#paTlTracks .tc.v.asr .asr-spin').length,
        skip:Boolean(document.querySelector('#btnPaAsrSkip').offsetParent), empty:!document.querySelector('#paLiveEmpty').classList.contains('hidden')}`);
      assert.match(s.text, /Đang chép lời/);
      assert.match(s.text, /Bước 1\/2 · (còn khoảng \d+ giây|sắp xong)/);
      assert.match(s.text, /noi-1/);
      assert.deepStrictEqual({ src: s.src, block: s.block, skip: s.skip, empty: s.empty }, { src: "", block: 1, skip: true, empty: false });
      await shot("153-dang-chep-loi.png");
    });

    await check("trong lúc chép: /flowfit/files và poster trả < 300 ms (Whisper không chặn sidecar)", async () => {
      const mediaPoster = `/flowfit/api/post/poster?src=${encodeURIComponent(path.join(store.mediaDir, "nen-1.mp4"))}`;
      const lat = await ev(`const t=async(u)=>{const a=performance.now(); const r=await fetch(u,{cache:'no-store'}); await r.arrayBuffer(); return {ok:r.ok, ms:Math.round(performance.now()-a)}};
        const out=[]; for(let i=0;i<5;i++){ out.push({f:await t('/flowfit/files/probe.json'), p:await t(${JSON.stringify(mediaPoster)}), busy:${ASR}}); } return out;`);
      notes.push(`trong lúc chép: ${JSON.stringify(lat.map((x) => [x.f.ms, x.p.ms]))} ms (files, poster)`);
      assert.ok(lat.some((x) => x.busy), "đo khi đã chép xong — không còn đang chép");
      lat.forEach((x) => assert.ok(x.f.ok && x.p.ok && x.f.ms < 300 && x.p.ms < 300, JSON.stringify(x)));
    });

    await check("chép xong mới hiện video: loading tắt, player có src; avatar thanh trên là poster clip đầu", async () => {
      const ms = await waitFor(`!(${ASR}) && ${SRC}.includes('/preview/')`, 180000);
      notes.push(`chờ chép lời noi-1 thêm ${ms} ms sau các bước đo`);
      const s = await ev(`const a=document.querySelector('#paClipName img.ph'); return {asr:${ASR}, blocks:document.querySelectorAll('#paTlTracks .tc.v.asr').length,
        avatar:Boolean(a), src:a?.getAttribute('src')||''}`);
      assert.deepStrictEqual({ asr: s.asr, blocks: s.blocks, avatar: s.avatar }, { asr: false, blocks: 0, avatar: true });
      assert.match(decodeURIComponent(s.src), /noi-1\.mp4$/);
      await waitFor(`document.querySelector('#paClipName img.ph').complete && document.querySelector('#paClipName img.ph').naturalWidth>0`);
      assert.strictEqual(analysisDone(id1), 1);
      // làm sẵn trong lúc loading: dải khung hình + sóng âm thật của khối clip, bản trộn tiếng xem trước
      await waitFor(`document.querySelectorAll('#paTlTracks .tc.v .strip i').length>3 && document.querySelector('#paTlTracks .tc.v svg.wave.real')`, 3000);
      const pv = await (await fetch(`${base}/flowfit/api/post/edits/${id1}/analysis/state`)).json();
      assert.deepStrictEqual(pv, { done: true, running: false, preview: true });
      // bấm phát: chạy ngay (đo tới khi currentTime chạy)
      await waitFor(`${P}.ready`, 15000);
      const t = Date.now();
      await ev(`document.querySelector('#btnLivePlay').click()`);
      await waitFor(`${P}.currentTime>0.15`, 10000);
      notes.push(`bấm phát sau khi hiện video: ${Date.now() - t} ms`);
      await ev(`document.querySelector('#btnLivePlay').click()`);
      await sleep(600);
      await shot("153-chep-xong.png");
    });

    await check("sau khi hiện video: phụ đề / chat dùng lời đã chép, không chép lần 2", async () => {
      const pids = whisperPids.size;
      const before = requests.length;
      await ev(`await window.PostAgent.ensureAnalysis()`); // đường của "Tạo phụ đề tự động"
      const posts = requests.slice(before).filter((r) => r.method === "POST" && r.url.endsWith("/analyze"));
      assert.strictEqual(posts.length, 0, "đã có lời mà vẫn POST /analyze");
      const t = Date.now();
      const r = await fetch(`${base}/flowfit/api/post/edits/${id1}/ops`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: [{ op: "caption.from_words" }], by: "user" }) });
      assert.ok(r.ok, await r.text());
      notes.push(`caption.from_words ngay sau khi hiện video: ${Date.now() - t} ms`);
      await ev(`await window.PostAgent.sendChat('Tạo phụ đề')`); // /chat bị chặn (không gọi AI): kiểm phía app không chép lại
      await sleep(1500);
      const st = await (await fetch(`${base}/flowfit/api/post/edits/${id1}/analysis/state`)).json();
      assert.deepStrictEqual({ done: st.done, running: st.running }, { done: true, running: false });
      assert.strictEqual(analysisDone(id1), 1, "chạy phân tích lần 2");
      assert.strictEqual(whisperPids.size, pids, "Whisper chạy lại");
      assert.strictEqual(await ev(`return ${ASR}`), false);
    });

    await check("video đã chép (cache): bản dựng mới hiện ngay, không lúc nào hiện loading", async () => {
      const pids = whisperPids.size;
      await ev(`window.PostAgent.blank()`);
      await waitFor(`!window.PostAgent.state.job`);
      await watchAsr();
      const t = Date.now();
      await plus("noi-1.mp4");
      await waitFor(`window.PostAgent.state.job && ${SRC}.includes('/preview/')`, 5000);
      notes.push(`bấm + video đã chép tới player có src: ${Date.now() - t} ms`);
      await sleep(800);
      assert.strictEqual(await ev(`return window.__asrSeen || ${ASR}`), false, "hiện loading với video đã chép");
      assert.strictEqual(whisperPids.size, pids, "Whisper chạy lại cho video đã chép");
    });

    await check("Bỏ qua: video chưa chép vẫn xem ngay, chép lời chạy tiếp ở nền", async () => {
      await ev(`window.PostAgent.blank()`);
      await waitFor(`!window.PostAgent.state.job`);
      await plus("noi-2.mp4");
      await waitFor(ASR, 5000);
      const id2 = await ev(`return window.PostAgent.state.job.id`);
      await ev(`document.querySelector('#btnPaAsrSkip').click()`);
      await waitFor(`!(${ASR}) && ${SRC}.includes('/preview/')`, 2000);
      const st = await (await fetch(`${base}/flowfit/api/post/edits/${id2}/analysis/state`)).json();
      assert.strictEqual(st.done, false, "chép xong quá nhanh, không kiểm được Bỏ qua");
      const t = Date.now();
      while (Date.now() - t < 180000 && analysisDone(id2) < 1) await sleep(300);
      assert.strictEqual(analysisDone(id2), 1);
      await sleep(300);
      assert.strictEqual(await ev(`return ${ASR}`), false, "Bỏ qua rồi mà loading hiện lại");
    });

    await check("không lỗi JS trên trang", async () => assert.deepStrictEqual(errors, []));
    ws.close();
  } finally {
    sampling = false;
    notes.push(`số lần chạy Whisper: ${whisperPids.size}`);
    notes.forEach((n) => console.log(`  # ${n}`));
    if (chrome) chrome.kill("SIGKILL");
    await server.stop().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(`\n${results.length} ok, ${failed.length} lỗi`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
