// e2e #192: mọi danh sách dài dùng ListKit (assets/list-kit.js). Mỗi chỗ 200 mục giả: mở < 500 ms, tìm không dấu ra
// đúng 1 mục, cuộn tới đáy tự tải thêm, đo FPS lúc cuộn (≥ 50), ảnh lazy. Hậu kỳ Nguồn: tick 3 video Thư viện + 1 bản
// xuất → "Thêm vào timeline" gửi đủ 4 clip đúng thứ tự chọn.
// App thật (MuseServer, cổng ngẫu nhiên, dữ liệu tạm) + FlowFit giả (HTTP, không Python chạy nền, không AI, không Muse).
// Chạy: node test/e2e/list-kit-ui.e2e.js [thư-mục-ảnh]   (có thư mục: chụp 192-*.png)
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { Store } = require("../../src/store");
const { MuseServer } = require("../../src/server");

const ROOT = path.join(__dirname, "..", "..");
const puppeteer = require(path.join(ROOT, "flowfit/hf/node_modules/puppeteer-core"));
const outArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const OUT = outArg ? path.resolve(outArg) : null;
const SRC = path.join(ROOT, "flowfit/tools/thumb-src");
const JPGS = fs.readdirSync(SRC).filter((f) => f.endsWith(".jpg")).map((f) => path.join(SRC, f));
const N = 200;
const FPS_MIN = Number(process.env.FPS_MIN ?? 50); // máy đang chạy việc nặng khác: FPS_MIN=0 để chỉ in số đo
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LIBRARY = JSON.parse(fs.readFileSync(path.join(ROOT, "flowfit/skills/post/library.json"), "utf8"));
const TEMPLATES = JSON.parse(
  execFileSync(path.join(ROOT, "flowfit/.venv/bin/python"), ["-c",
    "import json, image_gen as g; print(json.dumps([{k: t.get(k) for k in ('id','name','group','aspect','needs','optional','max','desc','aidancing')} for t in g.load_templates()], ensure_ascii=False))"],
  { cwd: path.join(ROOT, "flowfit"), encoding: "utf8" })
);

// ảnh nhỏ đúng cỡ FlowFit thật: ảnh bìa clip rộng 270 (post_render.make_poster), ảnh bìa video mẫu rộng 360
// (style_measure.poster), ảnh nhỏ KOL cạnh dài 256 (server.KOL_THUMB)
function sized(dir, vf) {
  fs.mkdirSync(dir, { recursive: true });
  return JPGS.map((f) => {
    const out = path.join(dir, path.basename(f));
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", f, "-vf", vf, "-q:v", "5", out]);
    return out;
  });
}

function makeClip(file) {
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "gradients=s=180x320:c0=#8a7d6c:c1=#3b352e:d=1:r=12", "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
}

// FlowFit giả: 200 KOL / video mẫu / skill / ảnh Kho / bản xuất; /edits ghi lại thân request
function fakeFlowfit(clip, tmp) {
  const small = { poster: sized(path.join(tmp, "p270"), "scale=270:-2"), ref: sized(path.join(tmp, "p360"), "scale=360:-2"), thumb: sized(path.join(tmp, "t256"), "scale=-2:256") };
  const calls = [];
  const t0 = 1_760_000_000;
  const named = (i, special, base) => (i === 137 ? special : `${base} ${i + 1}`);
  const kols = Array.from({ length: N }, (_, i) => ({ id: `k${i}`, name: named(i, "Ngọc Hân áo dài", "KOL"), image: `/files/kol/${i}.jpg`, thumb: `/files/kol/${i}_thumb.jpg`, created: t0 + N - i }));
  const refs = Array.from({ length: N }, (_, i) => ({ id: `r${String(i).padStart(11, "0")}`, status: "done", name: named(i, "Hướng dẫn phối đồ", "Mẫu"), title: "", created: t0 + N - i, poster: `/files/references/r${i}/poster.jpg`, measure: { shot_count: 5 }, legacy: false }));
  const AREAS = { "dao-dien": "Đạo diễn", "hau-ky": "Hậu kỳ", "tao-anh": "Tạo ảnh", "video-mau": "Video mẫu" };
  const areas = Object.keys(AREAS);
  const skills = Array.from({ length: N }, (_, i) => ({ key: `x/s${i}`, id: `s${i}`, name: named(i, "Đồ bơi mùa hè", "Skill"), area: areas[i % 4], group: "", description: "Mô tả", triggers: [], load: "router", off: false, uses: i % 7, last: i % 7 ? t0 + i : null, lint: [] }));
  const images = Array.from({ length: N }, (_, i) => ({ id: `i${i}`, template: "sheet", summary_vi: named(i, "Túi xách đỏ đô", "Ảnh"), prompt: "", file: `/files/images/${i}.jpg`, aspect: "3:4", created: t0 - 86400 * 3 + N - i }));
  const jobs = Array.from({ length: N }, (_, i) => ({ id: `j${i}`, edit: `e${i}`, status: "done", quality: "final", file: `/files/post/e${i}/render-j${i}/hau_ky.mp4`, created: t0 + i, finished: t0 + i }));
  const srv = http.createServer((req, res) => {
    const send = (code, body) => (res.writeHead(code, { "Content-Type": "application/json" }), res.end(JSON.stringify(body)));
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = req.url.split("?")[0];
      if (url === "/api/kols") return send(200, kols);
      if (url === "/api/references") return send(200, refs);
      if (url === "/api/skills/catalog") return send(200, { areas: AREAS, items: skills });
      if (url === "/api/images") return send(200, images);
      if (url === "/api/images/templates") return send(200, TEMPLATES);
      if (url === "/api/post/library") return send(200, LIBRARY);
      if (url === "/api/post/jobs") return send(200, { jobs });
      if (url === "/api/post/durations") return send(200, {});
      if (url === "/api/post/edits" && req.method === "POST") {
        const body = JSON.parse(raw);
        calls.push(body);
        return send(200, { id: "e1a2b3c4d5", rev: 0, clips: body.clips.map((c) => ({ src: c.src, in: 0, out: 1, dur: 1 })), joins: body.clips.slice(1).map(() => ({ type: "cut" })), captions: [], caption_style: {}, texts: [], fx: [], audio: {}, meta: body.meta });
      }
      if (url === "/api/post/poster" || (url.startsWith("/files/") && url.endsWith(".jpg"))) {
        const i = Number((url.match(/(\d+)/) || [0, 0])[1]) || 0;
        const set = url === "/api/post/poster" ? small.poster : url.endsWith("/poster.jpg") ? small.ref : url.endsWith("_thumb.jpg") ? small.thumb : JPGS;
        res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "max-age=60" });
        return fs.createReadStream(set[i % set.length]).pipe(res);
      }
      if (url.startsWith("/files/") && url.endsWith(".mp4")) {
        res.writeHead(200, { "Content-Type": "video/mp4" });
        return fs.createReadStream(clip).pipe(res);
      }
      return send(404, { detail: "không có" });
    });
  });
  return { srv, calls };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e2e192-"));
  const clip = path.join(tmp, "clip.mp4");
  makeClip(clip);
  const ff = fakeFlowfit(clip, tmp);
  await new Promise((r) => ff.srv.listen(0, "127.0.0.1", r));
  const ffPort = ff.srv.address().port;

  const dataDir = path.join(tmp, "app");
  const store = new Store(dataDir);
  fs.mkdirSync(store.mediaDir, { recursive: true });
  // Thư viện: 150 video + 50 ảnh; một video tên có dấu để tìm không dấu
  for (let i = 0; i < N; i++) {
    const vid = i < 150;
    const name = i === 42 ? "Váy lụa đỏ.mp4" : `${vid ? "clip" : "anh"}-${String(i).padStart(3, "0")}.${vid ? "mp4" : "jpg"}`;
    const f = path.join(store.mediaDir, name);
    fs.copyFileSync(vid ? clip : JPGS[i % JPGS.length], f);
    const t = new Date((1_760_000_000 + i) * 1000);
    fs.utimesSync(f, t, t);
  }
  const row = (n) => ({ id: `r${n}`, selected: false, mode: "video", stepOrder: 1, streamIndex: n, streamId: `stream_r${n}`, streamLabel: `Luồng Video #${n}`, prompt: n === 77 ? "Áo dài hồng đi biển" : "Video thử", aspectRatio: "9:16", duration: "10s", quality: "720p", characterImage: null, productImage: null, referenceImage: null, accountId: "", status: n % 5 ? "idle" : "error", error: n % 5 ? "" : "Lỗi thử", mediaUrl: "", filename: "" });
  store.saveBatchRows(Array.from({ length: N }, (_, i) => row(i + 1)));
  const engine = { keepaliveTimer: null, keepaliveRunning: false, activeCount: 0, cdpPort: 0, chromeBin: "", startKeepaliveLoop() {}, getLogs: () => [], isChromeAlive: async () => false, log() {} };
  const server = new MuseServer({ rootDir: ROOT, dataDir, port: 0, engine, store });
  server.flowfit = { status: () => ({ running: true, port: ffPort }), start: async () => true, stop: async () => {} };
  const base = await server.start();

  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--window-size=1600,1000"], defaultViewport: { width: 1600, height: 1000 }, protocolTimeout: 60000 });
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
  const shot = (name) => OUT && page.screenshot({ path: path.join(OUT, `192-${name}.png`) });

  // Đo trong trang: bấm `open` (selector) tới khi `items` có ≥ `want` phần tử (không tính độ trễ điều khiển Chrome)
  const openMs = (open, items, want) =>
    page.evaluate((open, items, want) => new Promise((resolve, reject) => {
      const t = performance.now();
      const tick = () => {
        if (document.querySelectorAll(items).length >= want) return resolve(Math.round(performance.now() - t));
        if (performance.now() - t > 5000) return reject(new Error(`hết giờ chờ ${items}: ${document.querySelectorAll(items).length}`));
        requestAnimationFrame(tick);
      };
      document.querySelector(open).click();
      tick();
    }), open, items, want);
  // cuộn khung chứa danh sách từng khung hình tới đáy (tự tải thêm) trong `ms`: FPS + số mục cuối
  const scrollFps = (box, items, ms = 6000) =>
    page.evaluate((box, items, ms) => new Promise((resolve) => {
      // khung cuộn thật: `box`, hoặc tổ tiên gần nhất của mục đầu có thanh cuộn
      const scrolls = (n) => n && n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY);
      let el = document.querySelector(box);
      if (!scrolls(el)) for (el = document.querySelector(items); el && !scrolls(el); el = el.parentElement);
      el = el || document.scrollingElement;
      el.scrollTop = 0;
      let frames = 0;
      let worst = 0;
      let last = performance.now();
      const t = last;
      const step = (now) => {
        frames++;
        worst = Math.max(worst, now - last);
        last = now;
        el.scrollTop += 60;
        const end = !el.querySelector("[data-lk-more]") && el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
        if (now - t < ms && !(end && now - t > 1000)) requestAnimationFrame(step);
        else resolve({ fps: Math.round((frames * 1000) / (now - t)), worst: Math.round(worst), n: document.querySelectorAll(items).length });
      };
      requestAnimationFrame(step);
    }), box, items, ms);
  const typeIn = async (sel, text) => {
    await page.evaluate((sel) => {
      const i = document.querySelector(sel);
      i.focus();
      i.value = "";
      i.dispatchEvent(new Event("input", { bubbles: true }));
    }, sel);
    await page.type(sel, text);
    await sleep(150);
  };
  const lazyInfo = (items) =>
    page.evaluate((items) => {
      const imgs = [...document.querySelectorAll(`${items} img`)];
      return { n: imgs.length, lazy: imgs.filter((i) => i.loading === "lazy").length };
    }, items);
  const counts = (lk) => page.$eval(`[data-lk="${lk}"] [data-lk-count]`, (e) => e.textContent);

  // một chỗ danh sách: mở, đếm, ảnh lazy, cuộn tự tải đủ 200, tìm không dấu ra đúng 1 mục, xóa tìm về đủ
  async function place(o) {
    const ms = await openMs(o.open, o.items, o.first ?? 60);
    const shown = await page.$$eval(o.items, (n) => n.length);
    const img = o.noImg ? null : await lazyInfo(o.items);
    await shot(`${o.key}-truoc-tim`);
    const sc = await scrollFps(o.box, o.items);
    const all = o.noScroll ? sc.n : await page.$$eval(o.items, (n) => n.length);
    await typeIn(o.search, o.q);
    const hits = await page.$$eval(o.items, (n) => n.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
    await shot(`${o.key}-tim`);
    const cnt = o.lk ? await counts(o.lk) : "";
    await typeIn(o.search, "khong co gi het");
    const none = await page.evaluate((items) => ({ n: document.querySelectorAll(items).length, msg: Boolean(document.querySelector(".lk-none, .sk-empty, .empty")) }), o.items);
    await typeIn(o.search, "");
    console.log(`   ${o.key}: mở ${ms} ms · hiện ${shown} · ảnh ${img ? `${img.lazy}/${img.n} lazy` : "-"} · cuộn ${sc.fps} FPS (khung chậm nhất ${sc.worst} ms) → ${all} mục · tìm "${o.q}" → ${hits.length}${cnt ? ` · đếm ${cnt}` : ""}`);
    assert.ok(ms < 500, `${o.key}: mở ${ms} ms`);
    assert.ok(shown <= 60 + (o.extra || 0), `${o.key}: trang đầu ${shown} mục`);
    if (img) assert.equal(img.lazy, img.n, `${o.key}: ảnh không lazy`);
    assert.ok(sc.fps >= FPS_MIN, `${o.key}: ${sc.fps} FPS`);
    if (!o.noScroll) assert.equal(all, o.total ?? N, `${o.key}: cuộn tới đáy chỉ có ${all}`);
    assert.equal(hits.length, 1, `${o.key}: tìm ra ${hits.length}`);
    assert.ok(hits[0].includes(o.hit), `${o.key}: ${hits[0]}`);
    if (o.lk) assert.equal(cnt, `1 / ${o.total ?? N}`);
    assert.equal(none.n, 0);
    assert.ok(none.msg, `${o.key}: thiếu báo không khớp`);
  }

  try {
    await page.goto(base.replace(/\/?$/, "/"), { waitUntil: "networkidle2" });
    const idle = await page.evaluate(() => new Promise((r) => {
      let f = 0;
      const t = performance.now();
      const s = (now) => (++f, now - t < 1000 ? requestAnimationFrame(s) : r(Math.round((f * 1000) / (now - t))));
      requestAnimationFrame(s);
    }));
    console.log(`   FPS khi đứng yên (đối chứng máy): ${idle}`);

    await check("Sản xuất: 200 luồng mở < 500 ms, tìm không dấu, lọc trạng thái, tải dần", async () => {
      await place({ key: "san-xuat", open: '.nav-item[data-view="batch"]', items: "#batchTableBody tr[data-row-id]", box: "#view-batch .table-scroll", search: "#batchLk [data-lk-q]", q: "ao dai", hit: "Áo dài hồng", lk: "batch", noImg: true });
      await page.select("#batchLk [data-lk-kind]", "error");
      await sleep(100);
      assert.equal(await counts("batch"), `40 / ${N}`);
      await page.select("#batchLk [data-lk-kind]", "all");
      // #197: icon hàng luồng là <i class="lucide …"> vẽ bằng background-image tô sẵn màu (không svg / path / mask), đủ cỡ;
      // màu tô = màu chữ của nút chứa nó, cả lúc rê chuột và sau khi đổi theme
      const icons = () => page.$$eval("#batchTableBody tr[data-row-id] .lucide", (n) => n.map((s) => {
        const cs = getComputedStyle(s);
        const m = decodeURIComponent(cs.backgroundImage).match(/stroke="([^"]+)"/);
        return { name: [...s.classList].find((c) => c.startsWith("lucide-")), tag: s.tagName.toLowerCase(), mask: cs.webkitMaskImage, ink: m && m[1], color: cs.color, w: s.getBoundingClientRect().width };
      }));
      const same = (list, why) => {
        assert.ok(list.length >= 5 * 60, `chỉ ${list.length} icon`);
        for (const i of list) {
          assert.equal(i.tag, "i", `${i.name}: còn là ${i.tag}`);
          assert.equal(i.mask, "none", `${i.name}: còn mask`);
          assert.equal(i.ink, i.color, `${i.name} ${why}: màu tô khác màu chữ`);
          assert.ok(i.w >= 12 && i.w <= 16, `${i.name}: cỡ ${i.w}`);
        }
      };
      same(await icons(), "sáng");
      await page.click("#themeToggleBtn");
      await sleep(250); // màu nút chuyển 160 ms
      same(await icons(), "tối");
      await page.hover('#batchTableBody tr[data-row-id] [data-row-action="delete"]');
      await sleep(250);
      const hov = await page.$eval('#batchTableBody tr[data-row-id] [data-row-action="delete"] .lucide', (s) => [decodeURIComponent(getComputedStyle(s).backgroundImage).match(/stroke="([^"]+)"/)[1], getComputedStyle(s).color]);
      assert.equal(hov[0], hov[1], "rê chuột nút Xóa: màu icon khác màu chữ");
      await page.mouse.move(0, 0);
      await page.click("#themeToggleBtn");
      await sleep(250);
      same(await icons(), "sáng lại");
    });

    await check("Thư viện: 200 file mở < 500 ms, ảnh bìa video lazy, tìm không dấu", async () => {
      await place({ key: "thu-vien", open: '.nav-item[data-view="media"]', items: "#mediaGalleryGrid .media-item", box: "#view-media", search: "#mediaLk [data-lk-q]", q: "vay lua", hit: "Váy lụa đỏ.mp4", lk: "media" });
      const v = await page.$$eval("#mediaGalleryGrid video", (n) => n.length);
      assert.equal(v, 0, "video chưa rê chuột phải là ảnh bìa");
    });

    await check("KOL: 200 KOL mở < 500 ms, tìm không dấu", async () => {
      await place({ key: "kol", open: '.nav-item[data-view="kol"]', items: "#kolGrid .kol-card", box: "#view-kol", search: "#kolLk [data-lk-q]", q: "ngoc han", hit: "Ngọc Hân áo dài", lk: "kol" });
    });

    await check("Video mẫu: 200 mẫu mở < 500 ms, tìm không dấu", async () => {
      await place({ key: "video-mau", open: '.nav-item[data-view="ref"]', items: "#rfGrid .rf-card", box: "#rfGrid", search: "#rfLk [data-lk-q]", q: "phoi do", hit: "Hướng dẫn phối đồ", lk: "ref" });
    });

    await check("Quản lý skill: 200 skill mở < 500 ms, tìm không dấu", async () => {
      await place({ key: "skill", open: '.nav-item[data-view="skills"]', items: "#skList .sk-row", box: "#skList", search: "#skSearch", q: "do boi", hit: "Đồ bơi mùa hè", lk: "skills", noImg: true, extra: 140 }); // skill: trang 200 dòng nhẹ
    });

    await check("Tạo ảnh Kho ảnh: 200 ảnh mở < 500 ms, tìm không dấu", async () => {
      await place({ key: "kho-anh", open: '.nav-item[data-view="image"]', items: "#igLibGrid .gi", box: "#view-image .lib-body", search: "#igSearch", q: "tui do", hit: "Túi xách đỏ đô" });
      assert.match(await page.$eval("#igLibCount", (e) => e.textContent), new RegExp(`^${N} / ${N} ảnh$`));
    });

    await check("Tạo ảnh cửa sổ chọn ảnh: 250 ảnh (Kho + Thư viện) mở < 500 ms, tìm không dấu, lọc nguồn", async () => {
      await page.evaluate(() => document.querySelector('#igTpl [data-tpl="sheet"]')?.click() || document.querySelector("#igTpl [data-tpl-change]")?.click());
      await page.waitForSelector('#igTpl [data-tpl="sheet"], .sec-hd [data-src="lib"]');
      await page.evaluate(() => document.querySelector('#igTpl [data-tpl="sheet"]')?.click());
      await page.waitForSelector('.sec-hd [data-src="lib"]');
      await place({ key: "chon-anh", open: '.sec-hd [data-src="lib"]', items: "#igOverlay .pk", box: "#igOverlay .pick-modal .bd", search: '[data-lk="ig-pick"] [data-lk-q]', q: "tui xach", hit: "Túi xách đỏ đô", lk: "ig-pick", total: N + 50 });
      await page.select('[data-lk="ig-pick"] [data-lk-kind]', "Thư viện");
      await sleep(100);
      assert.equal(await counts("ig-pick"), `50 / ${N + 50}`);
      await page.keyboard.press("Escape");
    });

    await check("Sản xuất: cửa sổ chọn KOL 200 mục, tìm không dấu", async () => {
      await page.click('.nav-item[data-view="batch"]');
      await place({ key: "chon-kol", open: "#btnPickBulkKol", items: ".kol-pick .kp", box: ".kol-pick .kp-bd", search: '[data-lk="kol-pick"] [data-lk-q]', q: "ngoc han", hit: "Ngọc Hân áo dài", lk: "kol-pick" });
      await page.click(".kol-pick [data-kp-close]");
    });

    await check("Hậu kỳ Nguồn: Thư viện 151 video + Bản xuất 200 + Video mẫu 200, tìm không dấu", async () => {
      await page.click('.nav-item[data-view="post"]');
      await page.waitForSelector("#paSrcSeg");
      await place({ key: "hk-thu-vien", open: '#paSrcSeg [data-src="media"]', items: "#paLibBody .ctile", box: "#paLibBody", search: "#paLibSearch", q: "vay lua", hit: "Váy lụa đỏ", lk: "hk-nguon", total: 150 });
      await place({ key: "hk-ban-xuat", open: '#paSrcSeg [data-src="export"]', items: "#paLibBody .ctile", box: "#paLibBody", search: "#paLibSearch", q: "e137 ", hit: "Bản dựng e137", lk: "hk-nguon" });
      await place({ key: "hk-video-mau", open: '#paSrcSeg [data-src="ref"]', items: "#paLibBody .ctile", box: "#paLibBody", search: "#paLibSearch", q: "phoi do", hit: "Hướng dẫn phối đồ", lk: "hk-nguon" });
    });

    await check("Hậu kỳ: tick 3 video Thư viện + 1 bản xuất → Thêm vào timeline đủ 4 clip đúng thứ tự chọn", async () => {
      await page.click('#paSrcSeg [data-src="media"]');
      await page.waitForSelector('#paLibBody .ctile [data-pick]');
      const urls = await page.$$eval("#paLibBody .ctile", (n) => n.slice(0, 5).map((x) => x.dataset.clip));
      const order = [urls[2], urls[0], urls[4]];
      for (const u of order) await page.click(`#paLibBody .ctile[data-clip="${u}"] [data-pick]`);
      assert.deepEqual(await page.$$eval("#paLibBody .ctile.picked .pick", (n) => n.map((x) => x.textContent)), ["2", "1", "3"]);
      await page.click('#paSrcSeg [data-src="export"]');
      await page.waitForSelector('#paLibBody .ctile [data-pick]');
      const exp = await page.$eval("#paLibBody .ctile", (x) => x.dataset.clip);
      await page.click(`#paLibBody .ctile[data-clip="${exp}"] [data-pick]`);
      assert.equal(await page.$eval("#paPickBar b", (e) => e.textContent), "4");
      await shot("hk-chon-nhieu");
      await page.click("#paPickBar [data-pick-add]");
      for (let i = 0; i < 50 && !ff.calls.length; i++) await sleep(100);
      assert.equal(ff.calls.length, 1, "chưa gọi POST /edits");
      const srcs = ff.calls[0].clips.map((c) => c.src);
      const dir = store.mediaDir.replace(/\/$/, "");
      const want = [...order.map((u) => `${dir}/${decodeURIComponent(u.replace("/v1/media/", ""))}`), exp.replace(/^\/flowfit/, "")];
      assert.deepEqual(srcs, want);
      await page.waitForFunction(() => !document.querySelector("#paPickBar"));
      await sleep(300);
      await shot("hk-da-them");
      console.log(`   4 clip: ${srcs.map((s) => path.basename(s)).join(" → ")}`);
    });

    assert.deepEqual(errors, []);
    console.log(`\n${results.length} kiểm tra đạt`);
  } finally {
    await browser.close();
    await server.stop();
    ff.srv.close();
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  }
);
