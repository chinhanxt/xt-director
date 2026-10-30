// e2e #159: tab Video mẫu. App thật (server + Chrome headless, CDP) + FlowFit Python thật (dữ liệu tạm, cổng tự chọn).
// Nhập video mẫu tự dựng (flowfit/tools/make_ref_sample.py: 6 shot, 2 kiểu chữ, 1 flash, 120 BPM) → thẻ có ảnh bìa < 2 s
// → 4 bước → kết quả 7 mục → "Dùng trong Hậu kỳ" mở tab Phong cách có phong cách vừa học → Áp kiểu lên bản dựng 2 clip.
// AI học: agy giả (AGY_BIN) ghi analysis-result.json theo hợp đồng; --real-ai dùng agy thật (tốn 1 lượt).
// Chạy (việc nặng, Whisper + Chrome): flock /tmp/embong-heavy.lock node test/e2e/ref-view.e2e.js [thư-mục-ảnh] [--real-ai]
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
const REAL = process.argv.includes("--real-ai");
const W = 1600;
const H = 1000;
const CHROME = process.env.CHROME_BIN || "google-chrome";
const PY = path.join(ROOT, "flowfit/.venv/bin/python");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// agy giả (#173 học nhanh): nhận 2 ảnh grid.jpg + timeline.png trong cwd, trả JSON trong câu trả lời (không ghi file)
const FAKE_AGY = `#!${PY}
import json, pathlib
w = pathlib.Path.cwd()
assert (w / 'grid.jpg').is_file() and (w / 'timeline.png').is_file()
reply = {
  'style': {'hook': 'Chữ vàng viền đen to ở trên ngay giây đầu', 'pacing': '6 shot, cắt theo phách',
            'camera': 'Máy đứng, đổi cảnh bằng cắt cứng; một chớp trắng giữa video', 'type': 'Hook vàng viền đen, nhãn trắng nền tối',
            'sound': 'Nhịp gõ đều, không lời'},
  'observations': [{'frame': '000', 'finding': 'Hook vàng ở trên'}], 'unknowns': [],
  'skill': {'name': 'Nhịp gõ chữ vàng', 'description': 'Cắt nhanh đúng phách, hook chữ vàng viền đen, nhãn trắng nền tối ở dưới, một chớp sáng.',
            'hook': 'Hook chữ to vàng ở trên trong 2 s đầu.', 'middle': 'Cắt cứng mỗi 1-2 phách; nhãn hộp tối ở dưới.',
            'cta': 'Nhãn theo dõi ở dưới 2 s cuối.', 'text_looks': [
              {'role': 'hook', 'pos': 'top', 'size': 'to', 'color': 'vàng viền đen', 'font': 'Be Vietnam Pro Bold', 'anim': 'hiện ngay'},
              {'role': 'nhãn', 'pos': 'bottom', 'size': 'nhỏ', 'color': 'trắng nền đen mờ', 'font': 'Be Vietnam Pro Bold', 'anim': 'hiện ngay'}],
            'pick_caption': 'phu-de-k08', 'pick_hook': 'chu-hook-dap', 'hook_text': '', 'pick_label': 'chu-chu-thich',
            'pick_cta': 'chu-cta-follow', 'cta_text': 'Theo dõi nha', 'pick_joins': ['noi-whip', 'noi-cut'],
            'pick_fx': ['fx-editorial-flash-overlay'], 'pick_music': 'nhac-funky-house', 'pick_sfx': []}}
print(json.dumps({'status': 'SUCCESS', 'response': '\`\`\`json\\n' + json.dumps(reply, ensure_ascii=False) + '\\n\`\`\`'}))
`;

function makeClip(file, seconds, c0, c1, freq) {
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `gradients=s=360x640:c0=${c0}:c1=${c1}:d=${seconds}:r=24`,
    "-f", "lavfi", "-i", `sine=frequency=${freq}:sample_rate=48000:duration=${seconds}`, "-shortest",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file]);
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e159-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e159-chrome-"));
  process.env.FLOWFIT_STYLES_DIR = path.join(dataDir, "styles");
  process.env.POST_AUTO_ANALYZE = "0";
  if (!REAL) {
    const bin = path.join(dataDir, "fake-agy");
    fs.writeFileSync(bin, FAKE_AGY, { mode: 0o755 });
    process.env.AGY_BIN = bin;
    process.env.FLOWFIT_AGY_SESSION = "0"; // agy giả chỉ chạy kiểu -p; agy thật (--real-ai) dùng phiên giữ sẵn
  }
  const sample = path.join(dataDir, "video-mau.mp4");
  execFileSync(PY, [path.join(ROOT, "flowfit/tools/make_ref_sample.py"), sample]);
  // #183 bản cũ (học trước #159 / #173): có analysis + khung, không measure / style_name / poster.jpg
  const OLD = "0123456789ab";
  const oldDir = path.join(dataDir, "flowfit", "references", OLD);
  fs.mkdirSync(path.join(oldDir, "frames"), { recursive: true });
  fs.copyFileSync(sample, path.join(oldDir, "source.mp4"));
  execFileSync("ffmpeg", ["-y", "-v", "error", "-ss", "0.3", "-i", sample, "-frames:v", "1", path.join(oldDir, "frames/000.jpg")]);
  fs.writeFileSync(path.join(oldDir, "job.json"), JSON.stringify({
    id: OLD, status: "done", created: 1, error: "", start: 0, end: 10.5, focus: "", source_url: null,
    preview: `/files/references/${OLD}/source.mp4`, model: "cu",
    analysis: { frames: [{ time: 0.3, file: "frames/000.jpg", reason: "hook" }], observations: [], unknowns: [], transcript: { segments: [] },
      style: { hook: "Mở bằng cận cảnh sản phẩm (0.0s, không chữ), ngay sau đó cắt sang toàn thân, kèm nhãn 'Áo thun trơn' ở góc trên. Tiếng bắt đầu khoảng 0.8s.",
        pacing: "Cảnh ngắn, gần như một cú quay liền. Nhịp đều.", camera: "Khung dọc, cố định.",
        type: "Hai lớp chữ. (1) Nhãn sản phẩm 'Áo thun trơn' ở góc trên trái, chữ trắng trên hộp đen. (2) Phụ đề dưới.", sound: "Có lời thuyết minh." } },
  }));
  const store = new Store(dataDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  const names = ["Clip 1.mp4", "Clip 2.mp4"];
  makeClip(path.join(store.mediaDir, names[0]), 8, "0xe3dccf", "0xb9ad99", 220);
  makeClip(path.join(store.mediaDir, names[1]), 8, "0xd8dde0", "0x9fa8ad", 330);
  store.saveBatchRows([{ id: "r1", prompt: "Đạo diễn AI · Thử đồ", productTitle: "Váy lụa", status: "done",
    clips: names.map((n) => ({ url: `/v1/media/${encodeURIComponent(n)}`, filename: n })) }]);
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store, flowfit: { flowfitDir: path.join(ROOT, "flowfit") } });
  const base = await server.start();
  assert.ok(await server.flowfitReady, "FlowFit Python không bật được");
  const api = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${JSON.stringify(data)}`);
    return data;
  };

  const cdpPort = await freePort();
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
  const { ws, send, on } = await cdpConnect(cdpPort);
  const errors = [];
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
    await send("Runtime.enable");
    await send("DOM.enable");
    on((m) => m.method === "Runtime.exceptionThrown" && errors.push(m.params.exceptionDetails.exception?.description || "exception"));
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
        if (await ev(`return Boolean(${expr})`).catch(() => false)) return Date.now() - t;
        await sleep(50);
      }
      throw new Error(`hết giờ chờ: ${expr}`);
    };
    const shot = async (name) => {
      if (!OUT) return;
      await sleep(300);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    await waitFor(`document.readyState==='complete' && window.RefView && window.PostLibrary && window.PostTimeline`);

    await check("mở Hậu kỳ, mở luồng 2 clip (bản dựng thật của FlowFit)", async () => {
      await ev(`document.querySelector('.nav-item[data-view="post"]').click()`);
      await waitFor(`document.querySelector('[data-open-row="r1"]')`, 15000);
      await ev(`document.querySelector('[data-open-row="r1"]').click()`);
      await waitFor(`(window.PostTimeline.state.edit?.clips||[]).length===2`, 20000);
    });

    let id = "";
    const NEW = `.rf-card:not([data-ref="${OLD}"])`;
    await check("Video mẫu: tải file lên → thẻ có ảnh bìa < 2 s, có 4 bước Tải · Cắt khung · Nghe lời · AI học", async () => {
      await ev(`document.querySelector('.nav-item[data-view="ref"]').click()`);
      await waitFor(`document.querySelector('#view-ref.active .rf-card[data-ref="${OLD}"]')`);
      const { result } = await send("Runtime.evaluate", { expression: "document.querySelector('#rfFile')" });
      const t0 = Date.now();
      await send("DOM.setFileInputFiles", { objectId: result.objectId, files: [sample] });
      const ms = await waitFor(`document.querySelector('${NEW} .rf-poster img')?.naturalWidth > 0`, 5000).catch(async (e) => {
        console.log("# debug busy:", await ev(`return window.RefView.state.busy`), JSON.stringify(await api("GET", "/flowfit/api/references")).slice(0, 300));
        await sleep(5000);
        console.log("# debug busy2:", await ev(`return window.RefView.state.busy`), JSON.stringify(await api("GET", "/flowfit/api/references")).slice(0, 300));
        console.log("# debug:", await ev(`return document.querySelector('#rfGrid').innerHTML.slice(0,600) + ' | files: ' + document.querySelector('#rfFile').files.length + ' | toast: ' + (document.querySelector('#toastContainer')?.textContent||'')`));
        throw e;
      });
      notes.push(`ảnh bìa hiện sau ${Date.now() - t0} ms`);
      assert.ok(Date.now() - t0 < 2000, `ảnh bìa ${Date.now() - t0} ms`);
      const lbl = await ev(`return [...document.querySelectorAll('${NEW} .rf-steplbl span')].map(s=>s.textContent)`);
      assert.deepStrictEqual(lbl, ["Tải", "Cắt khung", "Nghe lời", "AI học"]);
      id = await ev(`return document.querySelector('${NEW}').dataset.ref`);
      await shot("159-1-dang-hoc.png");
      void ms;
    });

    await check("tiến trình qua đủ bước rồi Đã học (AI học xong, có skill)", async () => {
      const seen = new Set();
      const t = Date.now();
      while (Date.now() - t < (REAL ? 420000 : 180000)) {
        const j = await api("GET", `/flowfit/api/references/${id}`);
        seen.add(j.status);
        if (j.status === "analyzing" && !seen.has("shot")) (seen.add("shot"), await shot("159-2-ai-hoc.png"));
        if (j.status === "done" || j.status === "failed") break;
        await sleep(300);
      }
      const j = await api("GET", `/flowfit/api/references/${id}`);
      assert.strictEqual(j.status, "done", j.error);
      notes.push(`trạng thái đã thấy: ${[...seen].filter((s) => s !== "shot").join(" → ")}`);
      notes.push(`đo: ${j.measure.shot_count} shot, ${j.measure.music.bpm} BPM, ${j.measure.flashes.length} flash, chữ ${j.measure.text.map((x) => x.pos).join("/")}`);
      notes.push(`OCR: ${j.measure.ocr.map((x) => `"${x.text}" ${x.pos} ${x.color}`).join(" · ")}`);
      notes.push(`thời gian học: AI ${j.learn_seconds} s, cả lượt ${j.total_seconds} s (model ${j.model})`);
      const moments = Object.values(j.measure.moments);
      assert.ok(moments.every((t) => j.analysis.frames.some((f) => f.time === t)), "khung bằng chứng đúng mốc từng mục");
      assert.ok(j.measure.ocr.some((x) => x.text === "Chất vải mát lạnh" && x.pos === "bottom"), "OCR đọc nhãn tiếng Việt");
      assert.ok(Math.abs(j.measure.shot_count - 6) <= 1 && Math.abs(j.measure.music.bpm - 120) <= 5 && j.measure.flashes.length === 1);
      await waitFor(`document.querySelector('${NEW} .rf-badge.done')`, 5000);
    });

    await check("trang kết quả: 7 mục có khung hình bằng chứng + dải timeline; Xem skill", async () => {
      await ev(`document.querySelector('${NEW}').click()`);
      await waitFor(`document.querySelectorAll('#rfDetail .rf-sec').length===7`, 5000);
      await waitFor(`[...document.querySelectorAll('#rfDetail img')].every(i=>i.complete && i.naturalWidth>0)`, 5000);
      const heads = await ev(`return [...document.querySelectorAll('#rfDetail .rf-sec h3')].map(h=>h.textContent.trim())`);
      assert.deepStrictEqual(heads, ["Hook 3 s đầu", "Nhịp cắt", "Chữ trên hình", "Chuyển cảnh", "Hiệu ứng", "Màu / tông", "Nhạc · SFX"]);
      await shot("159-3-ket-qua.png");
      await ev(`document.querySelector('[data-skill]').click()`);
      await waitFor(`document.querySelector('#rfModal:not(.hidden) pre')?.textContent.includes('# Phong cách:')`, 5000);
      await shot("159-4-skill.png");
      await ev(`document.querySelector('[data-close-modal]').click()`);
    });

    let styleId = "";
    await check("Dùng trong Hậu kỳ: mở Hậu kỳ, tab Phong cách có phong cách vừa học (ảnh bìa từ video mẫu)", async () => {
      await ev(`document.querySelector('[data-use]').click()`);
      await waitFor(`document.querySelector('#view-post.active') && document.querySelector('#paLibBody .tpl-row.rf-hl')`, 8000);
      styleId = await ev(`return document.querySelector('#paLibBody .tpl-row.rf-hl').dataset.item`);
      assert.strictEqual(styleId, `mau-${id}`);
      const img = await ev(`return document.querySelector('#paLibBody .tpl-row.rf-hl img')?.getAttribute('src')`);
      assert.match(img, /\/flowfit\/files\/references\/.+\/poster\.jpg$/);
      await shot("159-5-hau-ky-phong-cach.png");
    });

    await check("Áp kiểu lên bản dựng 2 clip: nối / chữ / phụ đề / hiệu ứng / nhạc theo skill, đo thời gian áp", async () => {
      const t = Date.now();
      await ev(`document.querySelector('#paLibBody .tpl-row.rf-hl [data-run]').click()`);
      await waitFor(`(()=>{const e=window.PostTimeline.state.edit; return e.joins[0]?.type==='whip' && e.texts.length>=2 && e.fx.length>=1 && e.audio?.music})()`, 60000);
      notes.push(`áp phong cách tới khi timeline đủ: ${Date.now() - t} ms (gồm chép lời Whisper 2 clip)`);
      const e = await ev(`const e=window.PostTimeline.state.edit; return {joins:e.joins.map(j=>j.type), texts:e.texts.map(x=>x.style.role), words:e.texts.map(x=>x.text), colors:e.texts.map(x=>x.style.color||""), fx:e.fx.map(f=>f.block), music:e.audio.music, cap:e.caption_style?.style, clips:e.clips.map(c=>+(c.out-c.in).toFixed(2))}`);
      notes.push(`bản dựng sau áp: ${JSON.stringify(e)}`);
      assert.deepStrictEqual(e.joins, ["whip"]);
      assert.ok(e.texts.includes("hook") && e.texts.includes("cta"));
      assert.deepStrictEqual(e.fx, ["editorial-flash-overlay"]);
      assert.strictEqual(e.music, "music-funky-house");
      assert.strictEqual(e.cap, "K08");
      assert.ok(e.clips.every((d) => d < 8), "cắt theo nhịp video mẫu");
      assert.ok(!e.words.some((w) => ["XINH QUÁ", "Vải cotton 100%", "Theo dõi xem phần sau"].includes(w)), "không còn chữ mặc định thư viện");
      assert.ok(e.words.includes("COI NÈ MỌI NGƯỜI") || e.words.some((w) => /COI N[ÈE]/.test(w)), "hook = chữ đọc được trên mẫu");
      assert.match(e.colors[e.texts.indexOf("hook")], /^#[EF][0-9A-F][CDE]/i, "màu hook vàng như mẫu");
      await sleep(800);
      await shot("159-6-ap-kieu.png");
    });

    await check("#183 bản cũ: thẻ có ảnh bìa + tên từ AI, nhãn Bản cũ; kết quả không có '?' / '0 s'; panel không tràn ngang", async () => {
      await ev(`document.querySelector('.nav-item[data-view="ref"]').click()`);
      const card = `.rf-card[data-ref="${OLD}"]`;
      await waitFor(`document.querySelector('${card} .rf-poster img')?.naturalWidth > 0`, 8000);
      assert.strictEqual(await ev(`return document.querySelector('${card} .rf-meta b').textContent`), "Áo thun trơn");
      assert.match(await ev(`return document.querySelector('${card} .rf-meta').innerText`), /Bản cũ/);
      await ev(`document.querySelector('${card}').click()`);
      await waitFor(`document.querySelectorAll('#rfDetail .rf-sec').length===7 && document.querySelector('#rfDetail [data-relearn]')`, 5000);
      const txt = await ev(`return document.querySelector('#rfDetail').innerText`);
      assert.ok(!/\?\s*shot|\b0 s\b|0 lần cắt/.test(txt), txt);
      assert.ok(await ev(`return document.querySelectorAll('#rfDetail .rf-sum').length >= 4`));
      for (const w of [1440, 1600]) {
        await send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
        await sleep(300);
        const o = await ev(`const d=document.querySelector('#rfDetail'), v=document.querySelector('#view-ref'), r=d.getBoundingClientRect();
          return {d: d.scrollWidth - d.clientWidth, v: v.scrollWidth - v.clientWidth, right: r.right, vw: innerWidth}`);
        assert.ok(o.d <= 0 && o.v <= 0 && o.right <= o.vw, `${w}px tràn ngang: ${JSON.stringify(o)}`);
        notes.push(`panel ${w}px: scrollWidth-clientWidth ${o.d}, mép phải ${Math.round(o.right)}/${o.vw}`);
        await shot(`183-ban-cu-${w}.png`);
      }
      await ev(`document.querySelector('#rfDetail .rf-more summary')?.click()`);
      await shot("183-ban-cu-xem-them.png");
    });

    await check("#183 Học lại bản cũ (agy giả): dùng lại video, xong có số đo + skill, hết nhãn Bản cũ", async () => {
      const t = Date.now();
      await ev(`document.querySelector('#rfDetail [data-relearn]').click()`);
      await waitFor(`document.querySelector('.rf-card[data-ref="${OLD}"] .rf-steps')`, 5000);
      await shot("183-hoc-lai-dang-chay.png");
      while (Date.now() - t < 180000 && !["done", "failed"].includes((await api("GET", `/flowfit/api/references/${OLD}`)).status)) await sleep(400);
      const j = await api("GET", `/flowfit/api/references/${OLD}`);
      assert.strictEqual(j.status, "done", j.error);
      assert.ok(!j.legacy && j.measure.shot_count && j.style_id && j.name !== "Video mẫu");
      notes.push(`Học lại bản cũ: ${Date.now() - t} ms, ${j.measure.shot_count} shot, tên "${j.name}"`);
      await waitFor(`!document.querySelector('.rf-card[data-ref="${OLD}"] .rf-old') && document.querySelector('#rfDetail [data-use]')`, 8000);
      await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
      await shot("183-hoc-lai-xong.png");
    });

    await check("Xóa video mẫu: thẻ và phong cách biến mất", async () => {
      await api("DELETE", `/flowfit/api/references/${id}`);
      const lib = await api("GET", "/flowfit/api/post/library");
      assert.ok(!lib.items.some((it) => it.id === styleId));
    });

    await check("không lỗi JS", async () => assert.deepStrictEqual(errors, []));
  } finally {
    try { ws.close(); } catch {}
    chrome.kill("SIGTERM");
    await server.stop();
    await sleep(300);
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
  for (const n of notes) console.log(`# ${n}`);
  console.log(`# pass ${results.length} · fail ${failed.length}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`not ok - ${err.stack || err.message}`);
  process.exit(1);
});
