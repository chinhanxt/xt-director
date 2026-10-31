// QA e2e #191: kiểm tương phản icon / chữ trên mọi tab, theme tối + sáng (WCAG 2.x).
// Chạy: flock /tmp/embong-heavy.lock node test/e2e/contrast-audit.e2e.js [thư-mục-ảnh] [--json=báo-cáo.json] [--no-fail]
// App thật (MuseServer + FlowFit thật) ở cổng riêng, dữ liệu tạm, Chrome headless CDP. Không đăng / không gọi Muse thật.
// Ngưỡng: icon ≥ 3:1, chữ chính ≥ 4,5:1, chữ lớn (≥ 24px hoặc ≥ 18,66px đậm) và chữ phụ (màu --muted / --faint, placeholder) ≥ 3:1.
// Nền đo = màu nền thật của các lớp tổ tiên trộn alpha; chữ / icon nằm trên ảnh, video, gradient → ngoại lệ "nền ảnh" (không tính).
// Điều khiển đang tắt (:disabled) được WCAG miễn → bỏ qua. Ô gốc (date / time / select / file …) phải có color-scheme khớp theme.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const FF = path.join(ROOT, "flowfit");
const PY = path.join(FF, ".venv", "bin", "python");
const args = process.argv.slice(2);
const outArg = args.find((a) => !a.startsWith("--"));
const OUT = outArg ? path.resolve(outArg) : null;
const JSON_OUT = (args.find((a) => a.startsWith("--json=")) || "").slice(7);
const NO_FAIL = args.includes("--no-fail");
const W = 1520;
const H = 980;
const CHROME = process.env.CHROME_BIN || "google-chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const YT = "UC" + "x".repeat(22);
const TABS = ["batch", "chat", "image", "post", "media", "kol", "ref", "publish", "accounts", "tasks", "api", "skills"];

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

// Dữ liệu tạm: 1 luồng Sản xuất có 3 clip (Hậu kỳ có timeline), 1 bản Xuất + hàng đợi Đăng bài, 1 tài khoản Muse giả.
function seed(appDir) {
  const store = new Store(appDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  const names = ["Hook.mp4", "Thử màu.mp4", "CTA.mp4"];
  ["0xd8cfc0", "0xb9c0c4", "0xd9c2bd"].forEach((c, i) =>
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${c}:s=180x320:r=24:d=3`, "-f", "lavfi", "-i", "sine=frequency=220:duration=3",
      "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", path.join(store.mediaDir, names[i])]));
  store.saveBatchRows([{ id: "r1", prompt: "Đạo diễn AI · Thử đồ · Váy lụa xanh", productTitle: "Váy lụa xanh", status: "done",
    clips: names.map((n) => ({ url: `/v1/media/${encodeURIComponent(n)}`, filename: n })) }]);
  try { store.addAccount("Tài khoản thử", "hatch_sess=gia-lap; other=1", "thu@example.com"); } catch {}
  const ffData = path.join(appDir, "flowfit");
  const folder = path.join(ffData, "post", "e191", "render-j191");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(ffData, "post", "e191", "edit.json"), JSON.stringify({ id: "e191", meta: { title: "Váy hoa nhí đi biển" } }));
  const mp4 = path.join(folder, "hau_ky.mp4");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=360x640:r=24:d=3", "-f", "lavfi", "-i", "sine=frequency=330:duration=3",
    "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", mp4]);
  const script = `
import sys, time
sys.path.insert(0, ${JSON.stringify(FF)})
from pathlib import Path
import export_receipt
from publish_store import Store
export_receipt.record({'id': 'j191', 'edit': 'e191'}, Path(${JSON.stringify(mp4)}))
store = Store(Path(${JSON.stringify(appDir)}) / '.publishing-runtime')
yt = store.add_account('youtube', 'Kênh thử', ${JSON.stringify(YT)}); store.account_status(yt['id'], 'ready')
store.add_account('tiktok', 'TikTok thử', 'shop.thu')
(store.root / 'settings.json').write_text('{"enabled": true}')  # #190: đo tab Đăng bài khi đã bật (nút, ô cookie không bị khóa)
now = time.time()
for i, (state, cap, dt, err) in enumerate([('scheduled', 'Chờ lịch: váy hoa', 86400, ''), ('failed', 'Lỗi: giày', -7200, 'Chưa kết nối được nền tảng')]):
    jid = f'{i:012x}'
    payload = {'platform': 'youtube', 'source': '/files/post/e191/render-j191/hau_ky.mp4', 'caption': cap, 'video_sha256': 'a' * 64,
               'qa_sha256': 'b' * 64, 'timezone': 'Asia/Ho_Chi_Minh', 'made_for_kids': False, 'account_id': yt['id'], 'request': {}}
    store.insert(jid, f'seed_{i:04d}', payload, f'd{i}', now + dt)
    with store.connect() as db: db.execute('UPDATE jobs SET state=?, error=? WHERE id=?', (state, err, jid))
`;
  execFileSync(PY, ["-c", script], { cwd: os.tmpdir() });
  return { store, ffData };
}

async function startFlowfit(ffData) {
  const port = await freePort();
  const child = spawn(PY, ["-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", String(port)], {
    cwd: FF, stdio: ["ignore", "ignore", "pipe"], detached: true,
    env: { ...process.env, KOL_DATA_DIR: ffData, FLOWFIT_AGY_SESSION: "0", POST_AUTO_ANALYZE: "0", PYTEST_CURRENT_TEST: "e2e-191", FLOWFIT_PUBLISH_ENABLED: "1" },
  });
  let log = "";
  child.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/status`)).ok) return { port, child };
    } catch {}
    await sleep(250);
  }
  throw new Error(`FlowFit không lên:\n${log.slice(-1500)}`);
}

// Chạy trong trang: trả danh sách vi phạm + số đã đo trong phần tử `root`.
function pageAudit(rootSel) {
  const root = document.querySelector(rootSel) || document.body;
  const parse = (c) => {
    const m = String(c).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (top, under) => { const a = top[3]; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1); };
  const hex = (c) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const rs = getComputedStyle(document.documentElement);
  const tokenColor = (name) => { const d = document.createElement("i"); d.style.color = `var(${name})`; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };
  const secondary = new Set([tokenColor("--muted"), tokenColor("--faint")]);
  const pageBg = parse(getComputedStyle(document.body).backgroundColor) || [255, 255, 255, 1];
  const MEDIA = "img,video,canvas,iframe,hyperframes-player";
  // nền thật: trộn các lớp nền từ phần tử lên tổ tiên; gặp ảnh / gradient / media → null (ngoại lệ nền ảnh)
  const bgOf = (el) => {
    const layers = [];
    let opacity = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      opacity *= Number(cs.opacity);
      if (cs.backgroundImage !== "none" && !/^url\("data:image\/svg/.test(cs.backgroundImage)) return { img: true, opacity };
      if (e !== el && e.querySelector(`:scope > :is(${MEDIA})`) && cs.position !== "static") {
        // phần tử nằm đè lên ảnh / video cùng khung
        const r = el.getBoundingClientRect();
        const m = [...e.querySelectorAll(`:scope > :is(${MEDIA})`)].some((v) => { const b = v.getBoundingClientRect(); return b.width && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top; });
        if (m && !layers.some((l) => l[3] >= 0.85)) return { img: true, opacity };
      }
      const c = parse(cs.backgroundColor);
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    let bg = pageBg;
    for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
    return { bg, opacity };
  };
  const name = (el) => {
    const one = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + [...e.classList].slice(0, 2).map((c) => "." + c).join("");
    const parts = [];
    for (let e = el, i = 0; e && e !== root && i < 3; e = e.parentElement, i++) { parts.unshift(one(e)); if (e.id) break; }
    return parts.join(" > ");
  };
  const visible = (el) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const exempt = (el) => el.closest(":disabled, [aria-disabled='true'], [inert], .sr-only, [aria-hidden='true']:not(svg)");
  const out = { checked: 0, imageBg: 0, violations: [] };
  const judge = (el, kind, fgRaw, need, sample) => {
    const fg = parse(fgRaw);
    if (!fg || fg[3] === 0) return;
    const b = bgOf(el);
    if (b.img) { out.imageBg++; return; }
    const eff = [fg[0], fg[1], fg[2], fg[3] * b.opacity];
    const r = ratio(over(eff, b.bg), b.bg);
    out.checked++;
    if (r + 1e-6 < need) out.violations.push({ kind, el: name(el), text: sample.slice(0, 40), fg: hex(eff) + (eff[3] < 1 ? `@${eff[3].toFixed(2)}` : ""), bg: hex(b.bg), ratio: Math.round(r * 100) / 100, need });
  };
  for (const el of root.querySelectorAll("*")) {
    if (el.closest(`svg:not(:is(${MEDIA}) *)`) && el.tagName.toLowerCase() !== "svg") continue;
    if (el.closest(MEDIA) || !visible(el) || exempt(el)) continue;
    const cs = getComputedStyle(el);
    const tag = el.tagName.toLowerCase();
    if (tag === "svg") {
      if (el.closest("button, a, [role='button'], .icon, label, span, div") && (el.classList.contains("lucide") || el.getAttribute("stroke") === "currentColor")) {
        judge(el, "icon", cs.stroke !== "none" ? cs.stroke : cs.fill, 3, el.getAttribute("data-lucide") || [...el.classList].find((c) => c.startsWith("lucide-")) || "svg");
      }
      continue;
    }
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
    const isField = /^(input|textarea|select)$/.test(tag);
    if (own || (isField && (el.value || "").trim() && !/^(checkbox|radio|range|color|file|hidden)$/.test(el.type))) {
      const size = parseFloat(cs.fontSize);
      const big = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
      const sec = secondary.has(cs.color);
      judge(el, sec ? "chữ phụ" : "chữ", cs.color, big || sec ? 3 : 4.5, own || el.value || "");
    }
    if (isField && el.placeholder && !el.value) judge(el, "chữ phụ", getComputedStyle(el, "::placeholder").color, 3, "placeholder: " + el.placeholder);
    // ô gốc: icon lịch / mũi tên / nút chọn tệp do trình duyệt vẽ theo color-scheme
    if ((tag === "select" || (tag === "input" && /^(date|time|datetime-local|month|week|file|number|color|search)$/.test(el.type)))) {
      const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      const schemes = cs.colorScheme.split(" ");
      if (!(schemes.includes(theme) || (theme === "light" && schemes.includes("normal")))) out.violations.push({ kind: "icon gốc", el: name(el), text: `${tag}[${el.type}]`, fg: "color-scheme: " + cs.colorScheme, bg: "", ratio: 0, need: 3 });
    }
    // icon vẽ bằng background-image SVG nhúng (vd mũi tên select)
    const svgBg = cs.backgroundImage.match(/stroke='%23([0-9a-f]{6})'/i);
    if (svgBg) judge(el, "icon", `rgb(${parseInt(svgBg[1].slice(0, 2), 16)}, ${parseInt(svgBg[1].slice(2, 4), 16)}, ${parseInt(svgBg[1].slice(4), 16)})`, 3, "mũi tên nền SVG");
  }
  void rs;
  return out;
}

// Các trạng thái chính của mỗi tab: mở mặc định + vài popup / bảng mở thêm.
const EXTRA = {
  batch: [
    // #215: chế độ Khoe đồ nhanh (FlowFit thật chưa có /api/showcase thì màn trống vẫn phải đạt), rồi trả về Prompt cố định
    ["chế độ Khoe đồ nhanh", `document.querySelector('[data-dir-mode="showcase"]')?.click()`],
    // #227: Ghép trang phục bật (Công cụ ghép + Ghi chú ghép) và ô Lịch sử bật ra
    ["Khoe đồ nhanh · Ghép trang phục + Lịch sử", `const c=document.querySelector('#scSwap'); if(c && !c.checked) c.click(); document.querySelector('#scHistBtn')?.click()`],
    ["Khoe đồ nhanh · tắt Ghép trang phục", `document.querySelector('#scHistWrap')?.classList.remove('open'); const c=document.querySelector('#scSwap'); if(c && c.checked) c.click()`],
    ["về Prompt cố định", `document.querySelector('[data-dir-mode="prompt"]')?.click()`],
  ],
  publish: [
    // #190: bố cục mới — nút nhanh + ô ngày giờ kiểu Việt + lịch tháng, bước Tài khoản mở, nguồn Thư viện / Máy, tab Hàng đợi
    ["hẹn giờ + lịch tháng", `document.querySelector('[data-pb-quick="tomorrow"]')?.click(); document.querySelector('#pbCalBtn')?.click()`],
    ["bước Tài khoản mở (nhập cookie)", `document.querySelector('[data-pb-open="account"]')?.click()`],
    ["nguồn Thư viện", `document.querySelector('[data-pb-src="library"]')?.click()`],
    ["nguồn Máy", `document.querySelector('[data-pb-src="upload"]')?.click()`],
    ["tab Hàng đợi", `document.querySelector('[data-pb-tab="queue"]')?.click()`],
  ],
  post: [
    ["timeline luồng mở", `document.querySelector('[data-open-row="r1"]')?.click()`],
  ],
  accounts: [
    ["menu ⋯ mở", `document.querySelector('#view-accounts [data-menu-trigger]')?.click()`],
    ["hộp Thêm tài khoản AI", `document.querySelector('#btnAiAdd')?.click()`],
  ],
  skills: [
    ["thẻ skill mở", `document.querySelector('#skList .sk-row')?.click()`],
  ],
};

async function main() {
  const appDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e191-"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "e2e191-chrome-"));
  const { store, ffData } = seed(appDir);
  const ff = await startFlowfit(ffData);
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir: appDir, port: 0, engine, store });
  server.flowfit = { status: () => ({ running: true, port: ff.port }), start: async () => true, stop: async () => {} };
  const base = await server.start();
  const cdpPort = await freePort();
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
  const { ws, send } = await cdpConnect(cdpPort);
  const all = [];
  const summary = [];
  try {
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    const ev = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const shot = async (name) => {
      if (!OUT) return;
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    };
    if (OUT) fs.mkdirSync(OUT, { recursive: true });
    await send("Page.navigate", { url: `${base}/` });
    for (let i = 0; i < 100 && !(await ev(`return document.readyState==='complete' && !!window.EmBongUI`).catch(() => false)); i++) await sleep(100);
    const auditSrc = pageAudit.toString();
    const measure = async (theme, tab, state) => {
      await sleep(700);
      const r = await ev(`return (${auditSrc})(${JSON.stringify(state === "khung" ? ".sidebar" : state === "mặc định" ? `#view-${tab}` : "body")})`);
      const tag = `${theme} · ${tab} · ${state}`;
      for (const v of r.violations) all.push({ theme, tab, state, ...v });
      summary.push({ tag, checked: r.checked, imageBg: r.imageBg, bad: r.violations.length });
      console.log(`${r.violations.length ? "VI PHẠM" : "ok     "} ${tag}: đo ${r.checked}, nền ảnh ${r.imageBg}, vi phạm ${r.violations.length}`);
      await shot(`${theme}-${tab}-${state.replace(/[^a-z0-9]+/gi, "_")}.png`);
    };
    for (const theme of ["dark", "light"]) {
      await ev(`localStorage.setItem('embong_theme', ${JSON.stringify(theme)})`);
      await send("Page.reload");
      await sleep(400);
      for (let i = 0; i < 100 && !(await ev(`return document.readyState==='complete' && !!window.EmBongUI && document.documentElement.dataset.theme===${JSON.stringify(theme)}`).catch(() => false)); i++) await sleep(100);
      await measure(theme, "batch", "khung");
      for (const tab of TABS) {
        await ev(`window.EmBongUI.switchView(${JSON.stringify(tab)})`);
        await sleep(900);
        await measure(theme, tab, "mặc định");
        for (const [state, act] of EXTRA[tab] || []) {
          await ev(act).catch(() => {});
          await sleep(600);
          await measure(theme, tab, state);
        }
        await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          document.querySelectorAll('[id$="Modal"]:not(.hidden)').forEach((m) => m.classList.add('hidden'));
          document.querySelectorAll('.menu-wrap.open').forEach((m) => m.classList.remove('open'))`).catch(() => {});
      }
    }
  } finally {
    ws.close();
    chrome.kill("SIGKILL");
    await server.stop();
    try { process.kill(-ff.child.pid, "SIGTERM"); } catch {}
    await sleep(500);
    try { process.kill(-ff.child.pid, "SIGKILL"); } catch {}
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(appDir, { recursive: true, force: true });
  }
  // gộp trùng: cùng phần tử + cùng cặp màu ở nhiều trạng thái
  const seen = new Map();
  for (const v of all) {
    const k = [v.theme, v.kind, v.el, v.fg, v.bg].join("|");
    if (!seen.has(k)) seen.set(k, { ...v, where: new Set() });
    seen.get(k).where.add(`${v.tab}/${v.state}`);
  }
  const uniq = [...seen.values()].map((v) => ({ ...v, where: [...v.where].join(", ") }));
  if (uniq.length) {
    console.log(`\n| theme | loại | phần tử | mẫu | màu | nền | tỉ lệ | cần | ở đâu |\n|---|---|---|---|---|---|---|---|---|`);
    for (const v of uniq) console.log(`| ${v.theme} | ${v.kind} | \`${v.el}\` | ${v.text.replace(/\|/g, "/")} | ${v.fg} | ${v.bg} | ${v.ratio} | ${v.need} | ${v.where} |`);
  }
  const by = (t, k) => uniq.filter((v) => v.theme === t && (k ? v.kind === k : true)).length;
  console.log(`\nTổng: tối ${by("dark")} (icon ${by("dark", "icon") + by("dark", "icon gốc")}, chữ ${by("dark", "chữ")}, chữ phụ ${by("dark", "chữ phụ")}) · sáng ${by("light")} (icon ${by("light", "icon") + by("light", "icon gốc")}, chữ ${by("light", "chữ")}, chữ phụ ${by("light", "chữ phụ")})`);
  if (JSON_OUT) fs.writeFileSync(path.resolve(JSON_OUT), JSON.stringify({ summary, violations: uniq }, null, 2));
  process.exit(uniq.length && !NO_FAIL ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
