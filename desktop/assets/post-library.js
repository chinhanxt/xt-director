"use strict";
/* Tab Hậu kỳ kiểu CapCut (#108): cột thư viện bên trái (Nguồn, Chữ, Phụ đề, Hiệu ứng, Chuyển cảnh, Âm thanh, Mẫu).
   Ô đọc từ flowfit/skills/post/library.json (GET /api/post/library); kéo ô xuống track hoặc bấm "+" gửi đúng các ops
   của mục qua POST /edits/{id}/ops (PostTimeline.submitOps). Nút gợi ý trong khung chat cũng chạy ops ở đây, không gọi AI.
   Mockup: docs/mockups/hau-ky-capcut.html (09, 09b). */
(() => {
  const FPS = 24;
  const SLOT = /^\$(t0|t1|end)([+-]\d+(?:\.\d+)?)?$/;
  const r3 = (x) => Math.round(x * 1000) / 1000;

  // Điền chỗ trống trong ops của một mục: $t0 mốc thả · $t1 = $t0 + dur · $end / $end-3 mốc cuối · $join chỗ nối ·
  // $style kiểu phụ đề · "$scale*1.15" cỡ phụ đề hiện tại × hệ số · caption.style {"$merge": true} giữ caption_style cũ.
  // ctx: {t0, end, join, style, caption_style}. Mirror Python: flowfit/tests/test_post_library.py resolve().
  function resolve(item, ctx) {
    const dur = item.dur ?? 2;
    const cs = ctx.caption_style || {};
    const val = (v) => {
      if (typeof v === "string") {
        const m = v.match(SLOT);
        if (m) return r3(Math.max(0, { t0: ctx.t0, t1: ctx.t0 + dur, end: ctx.end }[m[1]] + Number(m[2] || 0)));
        if (v === "$join") return ctx.join;
        if (v === "$style") return ctx.style;
        if (v.startsWith("$scale*")) return r3((Number(cs.scale) || 1) * Number(v.slice(7)));
        return v;
      }
      if (Array.isArray(v)) return v.map(val);
      if (v && typeof v === "object") {
        const out = {};
        for (const [k, x] of Object.entries(v)) if (k !== "$merge") out[k] = val(x);
        return v.$merge ? { ...cs, ...out } : out;
      }
      return v;
    };
    // "index": "$each" (kiểu edit #141): một join.set cho mỗi chỗ nối, type quay vòng theo danh sách
    const ops = item.ops.flatMap((raw) => {
      if (raw.index !== "$each") return [val(raw)];
      const types = Array.isArray(raw.type) ? raw.type : [raw.type];
      const { index, type, ...rest } = raw;
      return Array.from({ length: Number(ctx.joins) || 0 }, (_, i) => ({ ...val(rest), index: i, type: types[i % types.length] }));
    });
    for (const op of ops) if (op.t0 != null && op.t1 != null && ctx.end > 0) op.t1 = Math.min(op.t1, ctx.end);
    return ops;
  }

  // Ô thả được vào track nào: chu → Chữ, phu-de → Phụ đề, … ; mau = cả bản dựng (track nào cũng được).
  const TRACK_OF = { chu: "txt", "phu-de": "cap", "hieu-ung": "fx", chuyen: "vid", "am-thanh": "au", nguon: "vid" };
  const accepts = (tab, track) => tab === "mau" || tab === "kieu" || TRACK_OF[tab] === track || (tab === "nguon" && track === "ov");

  // #143: mục Âm thanh thả vào một track âm thanh → audio.add đúng track + mốc thả (nhạc: mục music tự lặp, hạ khi có
  // thoại; SFX: đặt đúng mốc). Mục bám chỗ nối / CTA (whoosh, chime: audio.set) → null, chạy ops cũ của mục.
  function dropOps(it, at) {
    const op = (it.ops || [])[0] || {};
    const music = op.op === "audio.set" && op.music;
    if (!it.preview || !(music || op.op === "sfx.add")) return null;
    return [{ op: "audio.add", track: at.tid, src: it.preview, t0: at.t0, kind: music ? "music" : "sfx" }];
  }

  // Mục theo id; không có thì theo kiểu phụ đề ("K01" → phu-de-k01), như flowfit/post_library.py find().
  const find = (items, key) =>
    (items || []).find((it) => it.id === key) || (items || []).find((it) => it.style && String(it.style).toUpperCase() === String(key || "").toUpperCase());

  // Một dòng trong khung chat cho việc agent làm bằng mục thư viện (#109, mockup 09c): "Đã thêm hook · 2,1 s".
  // ops: các thao tác của mục (đã áp), edit: bản dựng sau cùng; now: đang kéo, chưa thả.
  const TRACK_NAME = { txt: "Chữ", cap: "Phụ đề", fx: "Hiệu ứng", vid: "Video", au: "Âm thanh" };
  const lc = (s) => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
  const sec = (x) => `${(Math.round(x * 10) / 10).toFixed(1).replace(".", ",")} s`;
  function actLine(it, ops, edit, now) {
    const caps = (ops || []).some((o) => o.op === "caption.from_words");
    const style = (ops || []).map((o) => o.style?.style || (typeof o.style === "string" ? o.style : "")).find(Boolean) || it.style || "";
    const short = it.tab === "phu-de" ? style || "phụ đề" : it.name;
    if (now) return { text: `Đang kéo ${short} vào ${TRACK_NAME[TRACK_OF[it.tab] || "cap"]}`, detail: "" };
    const span = (ops || []).find((o) => o.t0 != null && o.t1 != null);
    const scale = (ops || []).find((o) => o.op === "caption.style" && o.style?.scale != null && it.tab === "nhanh");
    if (caps && it.tab !== "mau") return { text: `Đã tạo phụ đề ${style}`, detail: `${(edit?.captions || []).length} câu` };
    if (scale) return { text: "Đã tăng cỡ phụ đề", detail: `${String(scale.style.scale).replace(".", ",")}×` };
    const text = {
      chu: `Đã thêm ${lc(it.name)}`, "phu-de": `Đã đổi phụ đề sang ${style}`, "hieu-ung": `Đã thêm hiệu ứng ${lc(it.name)}`,
      chuyen: `Đã đặt chuyển cảnh ${lc(it.name)}`, mau: `Đã áp mẫu ${it.name}`, kieu: `Đã áp kiểu ${it.name}`,
      "am-thanh": it.ops?.[0]?.music ? `Đã thêm nhạc ${it.name}` : it.ops?.[0]?.op === "sfx.add" ? `Đã thêm SFX ${lc(it.name)}` : `Đã bật ${lc(it.name)}`,
    }[it.tab] || `Đã ${lc(it.name)}`;
    return { text, detail: span ? sec(span.t1 - span.t0) : "" };
  }

  // Menu Gợi ý (#141): khi đóng chỉ hiện các mục `top`; mục chạy thẳng có `item`, mục cần AI có `chat` (điền ô chat).
  const SUGGEST_KEY = "pa.suggestOpen";
  const suggestAll = (sug) => (sug?.groups || []).flatMap((g) => g.items.map((c, i) => ({ ...c, group: g.id, key: `${g.id}:${i}` })));
  const suggestTop = (sug) => (sug?.top || []).map((label) => suggestAll(sug).find((c) => c.label === label)).filter(Boolean);

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { resolve, accepts, dropOps, TRACK_OF, find, actLine, suggestTop, SUGGEST_KEY };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const toast = (t, err) => window.EmBongUI?.showToast(t, err);
  const tl = () => window.PostTimeline;
  const pa = () => window.PostAgent;
  const pv = () => window.PostView;
  const TABS = [["nguon", "Nguồn", "folder-open"], ["chu", "Chữ", "type"], ["phu-de", "Phụ đề", "captions"], ["hieu-ung", "Hiệu ứng", "sparkles"],
    ["chuyen", "Chuyển cảnh", "arrow-left-right"], ["am-thanh", "Âm thanh", "music"], ["mau", "Mẫu", "layout-template"], ["kieu", "Phong cách", "palette"]];
  const readOpen = () => {
    try {
      return localStorage.getItem(SUGGEST_KEY) === "1";
    } catch {
      return false;
    }
  };
  const st = { lib: null, tab: "nguon", src: "row", q: "", audio: null, playing: "", loading: null, sugOpen: readOpen(),
    nq: { q: "", sort: "old", limit: 0 }, picked: [], extra: { export: null, ref: null } };
  const byId = (id) => find(st.lib?.items, id);
  const items = (tab) => (st.lib?.items || []).filter((it) => it.tab === tab);
  const edit = () => tl()?.state.edit || null;
  const GRIP = `<span class="grip" title="Kéo vào timeline">${ic("grip-vertical")}</span>`;
  const ADD = `<button class="add" data-add title="Thêm tại đầu phát">${ic("plus")}</button>`;

  async function load() {
    if (st.lib) return st.lib;
    if (!st.loading) {
      st.loading = fetch("/flowfit/api/post/library")
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((lib) => (st.lib = lib))
        .catch(() => null)
        .finally(() => (st.loading = null));
    }
    return st.loading;
  }

  // ---------- vẽ ----------
  function paint() {
    const tabs = st.lib?.tabs || TABS;
    $("#paRail").innerHTML = tabs
      .map(([k, name, icon], i) => `${i === 1 ? `<span class="rail-sep"></span>` : ""}<button class="rail-btn${k === st.tab ? " on" : ""}" data-lib-tab="${k}" title="${esc(name)}">${ic(icon)}${esc(name)}</button>`)
      .join("");
    const name = (tabs.find((t) => t[0] === st.tab) || TABS[0])[1];
    $("#paLibTitle").textContent = name;
    $("#paLibSearch").placeholder = `Tìm trong ${name.toLowerCase()}…`;
    const body = $("#paLibBody");
    const html = st.tab === "nguon" ? paneNguon() : st.lib ? pane(st.tab) : `<p class="lib-note">Chưa tải được thư viện. Mở lại tab Hậu kỳ khi FlowFit đã chạy.</p>`;
    if (html == null) body.dataset.html = ""; // Nguồn vừa nối thêm ô (ListKit.append): lần vẽ sau dựng lại cả
    else if (body.dataset.html !== html) (body.dataset.html = html), (body.innerHTML = html);
    if (st.tab === "nguon") loadDurs();
    body.classList.toggle("picking", st.tab === "nguon" && st.picked.length > 0);
    filter();
    paintChips();
  }

  // Ảnh mẫu thật (#134, flowfit/tools/make_thumbs.py): khung render HyperFrames trên clip mẫu; chuyển cảnh / hiệu ứng có
  // thêm webp động, chỉ tải và chạy khi rê chuột (đứng yên hiện khung giữa).
  const THUMBS = "/assets/thumbs/";
  const shot = (it) =>
    `<img class="shot" src="${THUMBS}${esc(it.thumb)}" alt="" loading="lazy" draggable="false" />` +
    (it.anim ? `<img class="anim" data-anim="${THUMBS}${esc(it.anim)}" alt="" draggable="false" />` : "");

  const tile = (it, face, faceCls = "") =>
    `<div class="lt${it.off ? " off" : ""}${used(it) ? " used" : ""}${it.thumb ? " has-shot" : ""}" data-item="${esc(it.id)}" title="${esc(it.name)}${it.sub ? ` · ${esc(it.sub)}` : ""}${it.off ? " · chưa có" : " · kéo vào timeline"}">` +
    `<div class="face ${faceCls}">${face}</div>${it.off ? "" : GRIP + ADD}<span class="nm"><b>${esc(it.name)}</b>${esc(it.sub || "")}</span></div>`;

  function used(it) {
    const E = edit();
    if (!E) return false;
    if (it.tab === "phu-de" && it.style) return Boolean((E.captions || []).length) && String(E.caption_style?.style || "K01").toUpperCase() === it.style;
    if (it.tab === "am-thanh") {
      const a = E.audio || {};
      const op = it.ops[0];
      return Boolean((op.music && a.music === op.music) || (op.whoosh && a.whoosh) || (op.chime && a.chime) || (op.op === "sfx.add" && (a.sfx || []).some((c) => c.id === op.id)));
    }
    if (it.tab === "hieu-ung") return (E.fx || []).some((f) => f.block === it.block);
    return false;
  }

  const groups = (list) => {
    const out = [];
    for (const it of list) {
      const g = it.group || "";
      if (!out.length || out.at(-1).g !== g) out.push({ g, list: [] });
      out.at(-1).list.push(it);
    }
    return out;
  };

  function pane(tab) {
    const list = items(tab);
    if (tab === "chu")
      return groups(list)
        .map(({ g, list: l }) => `<div class="grp">${esc(g)}</div><div class="tiles">${l.map((it) => (it.thumb ? tile(it, shot(it), "shot-face") : tile(it, it.preview))).join("")}</div>`)
        .join("");
    if (tab === "phu-de") {
      const auto = list.find((it) => it.needs === "analysis");
      const style = String(edit()?.caption_style?.style || "K01").toUpperCase();
      const n = (edit()?.clips || []).length;
      return `<div class="auto-cap"><button class="btn btn-primary" data-run="${esc(auto?.id || "")}" title="Chép lời bằng Whisper, khớp từng chữ, đặt kiểu đang chọn lên track Phụ đề">${ic("wand-sparkles")}<span>Tạo phụ đề tự động</span></button>` +
        `<span>Chép lời ${n || ""} clip rồi đặt kiểu <b>${esc(style)}</b>. Kéo kiểu khác vào track để đổi.</span></div>` +
        `<div class="grp">Kiểu phụ đề</div><div class="tiles three">${list.filter((it) => it.style).map((it) => (it.thumb ? tile(it, shot(it), "shot-face") : tile(it, it.preview, it.style === "K15" ? "k15-face" : ""))).join("")}</div>` +
        `<p class="lib-note">K03 là lớp nhấn: kéo đè lên phụ đề đang có. K16 cần mặt nạ tách người (GĐ H6), tạm chưa dùng. Bản xuất vẽ đúng K01–K15 như ô mẫu.</p>`;
    }
    if (tab === "hieu-ung")
      return groups(list)
        .map(({ g, list: l }) => `<div class="grp">${esc(g)}</div><div class="tiles">${l.map((it) => tile(it, `${it.thumb ? shot(it) : ""}<span class="dur">${String(it.dur).replace(".", ",")} s</span>`, `fx-face fx-${esc(it.block)}${it.thumb ? " shot-face" : ""}`)).join("")}</div>`)
        .join("") +
        `<p class="lib-note">Chỉ hiện khối HyperFrames đã cài trong máy. Kéo vào track Hiệu ứng đúng giây cần.</p>`;
    if (tab === "chuyen")
      return `<p class="lib-note">Kéo thả vào điểm nối giữa hai clip trên track Video.</p><div class="tiles">${list
        .map((it) => (it.thumb ? tile(it, shot(it), "tr-face shot-face") : tile(it, `<span class="a"></span><span class="b"></span>${ic(it.preview)}`, "tr-face")))
        .join("")}</div>`;
    if (tab === "am-thanh") {
      const duck = edit()?.audio?.duck !== false;
      return `<label class="switch" title="Tự hạ nhạc khi có thoại"><input type="checkbox" id="paLibDuck"${duck ? " checked" : ""} /><span>Tự hạ nhạc khi có thoại</span></label>` +
        groups(list).map(({ g, list: l }) => `<div class="grp">${esc(g)}</div><div class="au-list">${l.map(auRow).join("")}</div>`).join("");
    }
    if (tab === "mau" || tab === "kieu")
      return `<p class="lib-note">${tab === "kieu" ? "Phong cách gộp nhịp nối, hook, phụ đề, nhạc và hiệu ứng thành một lần áp." : "Áp mẫu đặt sẵn phụ đề, hook, CTA và nhạc lên timeline."} Hoàn tác bằng nút hoàn tác trên timeline.</p><div class="tpl-list">${list
        .map(
          (it) =>
            `<div class="tpl-row" data-item="${esc(it.id)}" title="${esc(it.name)} · ${esc(it.preview)} · kéo vào timeline hoặc bấm Áp mẫu">` +
            `<span class="ph">${it.thumb || it.poster ? `<img src="${it.poster ? `/flowfit${esc(it.poster)}` : THUMBS + esc(it.thumb)}" alt="" loading="lazy" draggable="false" />` : ""}<button class="btn" data-run="${esc(it.id)}" title="Áp lên timeline">${tab === "kieu" ? "Áp kiểu" : "Áp mẫu"}</button></span>` +
            `<div class="nm"><b>${esc(it.name)}</b><span>${esc(it.sub)}</span></div></div>`
        )
        .join("")}</div>`;
    return "";
  }

  const auRow = (it) =>
    `<div class="au-row${used(it) ? " used" : ""}${st.playing === it.preview ? " playing" : ""}" data-item="${esc(it.id)}" title="${esc(it.name)} · kéo vào track Âm thanh">` +
    `<button class="pl" data-play="${esc(it.preview)}" title="${st.playing === it.preview ? "Dừng nghe" : "Nghe thử"}">${ic(st.playing === it.preview ? "pause" : "play")}</button>` +
    (it.thumb ? `<img class="au-th" src="${THUMBS}${esc(it.thumb)}" alt="" loading="lazy" draggable="false" />` : "") +
    `<div class="nm"><b>${esc(it.name)}</b><span>${esc(it.sub || "")}</span></div>${ADD}<span class="g">${ic("grip-vertical")}</span></div>`;

  // #153: ô Nguồn hiện ảnh jpg cache (FlowFit tạo một lần), lazy-load theo khung nhìn, khung xám chạy trong lúc chờ.
  // Trước đây mỗi ô một <video preload>: 18 ô cần ~17 s mới đủ hình, tranh kết nối với xem trước nên nhiều ô trống.
  // Ảnh đã nạp nhớ trong `shown`: vẽ lại ô không chớp. Lỗi ảnh thì ô hiện biểu tượng phim, không bao giờ trống.
  const shown = new Set();
  const face = (url, dir) => {
    const src = pv()?.posterUrl ? pv().posterUrl(url, dir) : "";
    if (!src) return `<video src="${esc(url)}#t=0.5" muted preload="metadata"></video>`;
    return `<img class="pst${shown.has(src) ? " on" : ""}" src="${esc(src)}" alt="" loading="lazy" decoding="async" draggable="false" />${ic("film")}`;
  };
  // #175: nhãn thời lượng ô Nguồn từ API (ffprobe một lần, cache cạnh poster), một lần gọi cho cả lưới; không nạp <video>.
  const durs = new Map(); // đường dẫn file → giây (null = đo lỗi)
  const srcOf = (url, dir) => {
    const p = pv()?.posterUrl ? pv().posterUrl(url, dir) : "";
    return p ? new URLSearchParams(p.split("?")[1]).get("src") : "";
  };
  const durTxt = (d) => (Number.isFinite(d) ? `${d.toFixed(1).replace(".", ",")}s` : "");
  let durAsk = null;
  function loadDurs() {
    const want = [...new Set([...document.querySelectorAll("#paLibBody .ctile [data-src]")].map((n) => n.dataset.src))].filter((s) => s && !durs.has(s));
    if (!want.length || durAsk) return;
    const q = want.map((s) => `src=${encodeURIComponent(s)}`).join("&");
    durAsk = fetch(`/flowfit/api/post/durations?${q}`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((got) => {
        want.forEach((s) => durs.set(s, got[s] ?? null));
        durAsk = null;
        document.querySelectorAll("#paLibBody .ctile [data-src]").forEach((n) => {
          const d = durs.get(n.dataset.src);
          if (d != null) n.textContent = durTxt(d);
        });
      });
  }

  // Nguồn (#192): clip của luồng (Sản xuất), video Thư viện, bản xuất Hậu kỳ, video mẫu, nhập từ máy.
  // Danh sách dài: tìm không dấu (ô tìm chung), sắp xếp, đếm "x / tổng", tải dần (ListKit). Tick nhiều clip rồi
  // "Thêm vào timeline" đúng thứ tự chọn.
  const SRCS = [["row", "Luồng", "Clip của các luồng Sản xuất"], ["media", "Thư viện", "Video trong Thư viện"], ["export", "Bản xuất", "Bản xuất Hậu kỳ: dựng tiếp từ bản đã xuất"],
    ["ref", "Mẫu", "Video mẫu: lấy clip mẫu làm nguồn"], ["import", "Máy", "Nhập file từ máy"]];
  const SORT_OF = { row: "old", media: "new", export: "new", ref: "new" };
  const LK = () => window.ListKit;
  async function loadExtra(src) {
    st.extra[src] = undefined; // đang tải
    try {
      if (src === "export") {
        const jobs = (await (await fetch("/flowfit/api/post/jobs")).json()).jobs || [];
        const titles = pa()?.state.edits || {};
        st.extra.export = jobs.filter((j) => j.status === "done" && j.file).map((j) => ({
          url: `/flowfit${j.file}`, time: j.finished || j.created || 0,
          name: `${titles[j.edit]?.title || `Bản dựng ${j.edit}`} · ${j.quality === "final" ? "bản cuối" : "bản nháp"}`,
        }));
      } else {
        const refs = await (await fetch("/flowfit/api/references")).json();
        st.extra.ref = (Array.isArray(refs) ? refs : []).filter((j) => j.status === "done" && !j.legacy).map((j) => ({
          url: `/flowfit/files/references/${j.id}/source.mp4`, time: j.created || 0, name: j.name || j.title || "Video mẫu",
        }));
      }
    } catch {
      st.extra[src] = [];
    }
    if (st.tab === "nguon" && st.src === src) paint();
  }
  const pickNo = (url) => st.picked.findIndex((p) => p.url === url) + 1;
  function paneNguon() {
    const seg = `<div class="lib-tabs"><div class="seg" role="group" id="paSrcSeg">${SRCS
      .map(([k, n, t]) => `<button class="seg-btn${st.src === k ? " is-active" : ""}" data-src="${k}" title="${t}">${n}</button>`)
      .join("")}</div></div>`;
    const dir = pa()?.state.mediaDir || "";
    const inEdit = new Set((edit()?.clips || []).map((c) => c.src));
    const ctile = (url, name, row = "") => {
      const on = dir && inEdit.has(pv().sourcePath(url, dir));
      const no = pickNo(url);
      return `<div class="ctile${on ? " used" : ""}${no ? " picked" : ""}" data-clip="${esc(url)}" data-name="${esc(name)}" data-row="${esc(row)}" title="${esc(name)} · kéo vào track Video">` +
        `<div class="ph">${face(url, dir)}<span class="d" data-src="${esc(srcOf(url, dir))}">${durTxt(durs.get(srcOf(url, dir)))}</span></div>` +
        `<button type="button" class="pick" data-pick="${esc(url)}" aria-pressed="${no ? "true" : "false"}" title="${no ? "Bỏ chọn" : "Chọn nhiều, thêm một lần"}">${no || ""}</button>` +
        `${on ? `<span class="ok">${ic("check")}</span>` : ""}${GRIP}${ADD}<span class="cn">${esc(name)}</span></div>`;
    };
    const kit = LK();
    const nq = { ...st.nq, q: st.q };
    const bar = (n) => (kit ? kit.bar("hk-nguon", nq, { search: false }) : "") + (n ?? "");
    let html = "";
    let res = null;
    let inlineFoot = false; // Thư viện / Bản xuất / Video mẫu: "Tải thêm" nằm trong lưới để nối thêm được
    if (st.src === "row") {
      const rows = pv()?.rowsWithClips() || [];
      const cur = pa()?.state.job?.source || "";
      const get = { name: ({ r, i }) => pv().rowLabel(r, i), text: ({ r, i }) => `${pv().rowLabel(r, i)} ${r.productTitle || ""} ${r.prompt || ""}`, time: ({ i }) => i };
      res = kit ? kit.query(rows, nq, get) : { list: rows, total: rows.length, matched: rows.length };
      html = rows.length
        ? bar() + res.list
            .map(({ r, i }) => {
              const clips = pv().rowClips(r);
              const here = cur === `row:${r.id}`;
              return `<div class="src-grp"><div class="hd">${esc(pv().rowLabel(r, i))}${here ? ` <span>· đang dựng</span>` : ""}<span class="grow"></span>` +
                `<button class="btn btn-ghost xs" data-open-row="${esc(r.id)}" title="Mở cả luồng trên timeline (bản dựng mới)">${ic("folder-open")}<span>Mở</span></button></div>` +
                `<div class="clips3">${clips.map((c, k) => ctile(c.url, `Clip ${k + 1}`, r.id)).join("")}</div></div>`;
            })
            .join("")
        : `<p class="lib-note">Chưa có luồng nào có clip. Tạo video ở tab Sản xuất, hoặc lấy từ Thư viện / Máy.</p>`;
    } else if (st.src === "import") {
      html = `<button class="drop-in" id="paDropIn" title="Chọn file MP4 trên máy">${ic("upload")}Thả file video từ máy vào đây</button>`;
    } else {
      const list = st.src === "media"
        ? (pa()?.state.media || []).filter((m) => m.type === "video").map((m) => ({ url: m.url, name: m.name, time: m.created_at || 0 }))
        : st.extra[st.src];
      const label = { media: "Thư viện", export: "Bản xuất Hậu kỳ", ref: "Video mẫu" }[st.src];
      const none = { media: "Thư viện chưa có video.", export: "Chưa có bản xuất Hậu kỳ nào. Xuất MP4 xong sẽ hiện ở đây để dựng tiếp.", ref: "Chưa có video mẫu đã học. Thêm ở tab Video mẫu." }[st.src];
      if (list == null) {
        if (list === null) loadExtra(st.src);
        html = `<p class="lib-note">Đang tải ${label.toLowerCase()}…</p>`;
      } else {
        res = kit ? kit.query(list, nq, { time: (x) => x.time }) : { list, total: list.length, matched: list.length };
        const tile = (m) => ctile(m.url, m.name);
        const foot = kit ? kit.foot("hk-nguon", res, { none: "Không có video khớp" }) : "";
        // "Tải thêm": chỉ nối ô mới vào lưới đang có (vẽ lại cả khung làm cuộn khựng)
        if (kit?.append(document.querySelector("#paLibBody .clips3"), "hk-nguon", st.nq, res, ".ctile", tile, foot)) {
          queueMicrotask(() => kit.count("hk-nguon", res));
          return null;
        }
        html = list.length
          ? bar() + `<div class="src-grp"><div class="hd">${esc(label)} <span>· ${list.length} video</span></div><div class="clips3">${res.list.map(tile).join("")}${foot}</div></div>`
          : `<p class="lib-note">${none}</p>`;
        inlineFoot = true;
      }
    }
    if (res && kit) {
      if (!inlineFoot) html += kit.foot("hk-nguon", res, { none: "Không có video khớp" });
      queueMicrotask(() => kit.count("hk-nguon", res));
    }
    const picks = st.picked.length
      ? `<div class="pick-bar" id="paPickBar"><button class="icon-btn sm" data-pick-clear title="Bỏ chọn tất cả">${ic("x")}</button><span>Chọn <b>${st.picked.length}</b></span><span class="grow"></span>` +
        `<button class="btn btn-primary sm" data-pick-add title="Thêm ${st.picked.length} video đã chọn vào cuối timeline, đúng thứ tự chọn">${ic("plus")}<span>Thêm vào timeline</span></button></div>`
      : "";
    return seg + html + picks + `<div class="lib-foot"><button class="btn btn-ghost sm" id="btnPaManual" title="Ghép clip, nhạc, khóa giọng bằng tay như trước">${ic("scissors")}<span>Dựng tay kiểu cũ</span></button></div>`;
  }

  // tick / bỏ tick một clip (giữ thứ tự chọn)
  function togglePick(node) {
    const url = node.dataset.clip;
    const i = st.picked.findIndex((p) => p.url === url);
    if (i >= 0) st.picked.splice(i, 1);
    else st.picked.push({ url, name: node.dataset.name, row: node.dataset.row || "" });
    paint();
  }
  async function addPicked() {
    const list = st.picked.slice();
    if (!list.length) return;
    const E = edit();
    if (!E) {
      const rows = new Set(list.map((p) => p.row));
      const row = rows.size === 1 ? [...rows][0] : "";
      const hit = row && (pv()?.rowsWithClips() || []).find(({ r }) => r.id === row);
      const title = hit ? hit.r.productTitle || pv().rowLabel(hit.r, hit.i) : list.length > 1 ? `${list[0].name} + ${list.length - 1} video` : list[0].name;
      st.picked = [];
      await pa().openClips(list.map(({ url, name }) => ({ url, name })), { title, source: hit ? `row:${row}` : st.src });
      return paint();
    }
    if (!tl().submitOps(list.map((p) => ({ op: "clip.add", src: pv().sourcePath(p.url, pa().state.mediaDir) }))))
      return toast("Agent đang thao tác, bấm Bỏ qua rồi thêm lại", true);
    st.picked = [];
    toast(`Đã thêm ${list.length} video vào timeline`);
    paint();
  }

  // tab khác Nguồn: ẩn ô không khớp (không dấu); Nguồn lọc bằng ListKit lúc vẽ
  function filter() {
    const fold = LK()?.fold || ((x) => String(x).toLowerCase().trim());
    const q = st.tab === "nguon" ? "" : fold(st.q);
    document.querySelectorAll("#paLibBody [data-item], #paLibBody [data-clip]").forEach((n) => n.classList.toggle("hidden", Boolean(q) && !fold(n.textContent).includes(q)));
  }

  // Menu Gợi ý (#141) thay 5 nút: nút "Gợi ý" mở / đóng bảng chia nhóm (nhớ trong localStorage), đóng thì chỉ hiện
  // 2–3 mục `top`. Mục `item` làm ngay không gọi AI; mục `chat` điền sẵn câu vào ô chat để chinhan sửa rồi gửi.
  const sugChip = (c, key) =>
    `<button type="button" class="chip sug-chip${c.chat ? " ai" : ""}" data-sug="${esc(key)}" title="${c.chat ? "Điền câu vào ô chat, sửa rồi gửi cho agent" : "Làm ngay, không gọi AI"}">${ic(c.chat ? "message-circle" : "zap")}${esc(c.label)}</button>`;
  function paintChips() {
    const box = $("#paQuickHien");
    if (!box) return;
    const sug = st.lib?.suggest;
    if (!sug) return void (box.dataset.html = box.innerHTML = "");
    const toggle = `<button type="button" class="sug-btn${st.sugOpen ? " on" : ""}" id="paSugBtn" aria-expanded="${st.sugOpen}" aria-controls="paSugPanel" title="${st.sugOpen ? "Ẩn gợi ý" : "Mở bảng gợi ý"}">${ic("lightbulb")}Gợi ý${ic(st.sugOpen ? "chevron-down" : "chevron-up")}</button>`;
    const panel = st.sugOpen
      ? `<div class="sug-panel" id="paSugPanel" role="menu">${sug.groups
          .map((g) => `<div class="sug-grp"><div class="sug-hd">${ic(g.icon)}${esc(g.name)}</div><div class="sug-row">${g.items.map((c, i) => sugChip(c, `${g.id}:${i}`)).join("")}</div></div>`)
          .join("")}</div>`
      : "";
    const top = st.sugOpen ? "" : suggestTop(sug).map((c) => sugChip(c, c.key)).join("");
    const html = `${panel}<div class="sug-bar">${toggle}${top}</div>`;
    if (box.dataset.html !== html) (box.dataset.html = html), (box.innerHTML = html);
  }
  function toggleSuggest(open = !st.sugOpen) {
    st.sugOpen = open;
    try {
      localStorage.setItem(SUGGEST_KEY, open ? "1" : "0");
    } catch {}
    paintChips();
  }

  // ---------- áp một mục ----------
  const busy = new Set();
  async function run(id, at, forceStyle, tid) {
    const it = byId(id);
    const E = edit();
    if (!it || it.off) return false;
    if (!E || !(E.clips || []).length) return toast("Thêm clip vào timeline trước (tab Nguồn)", true), false;
    if (it.tab === "phu-de" && it.style && !(E.captions || []).length) {
      // chưa có phụ đề: thả kiểu nào thì tạo phụ đề tự động bằng kiểu đó
      const auto = items("phu-de").find((x) => x.needs === "analysis");
      if (auto) return run(auto.id, at, it.style);
    }
    const style = forceStyle || String(E.caption_style?.style || "K01").toUpperCase();
    const total = tl().total();
    let t0 = at ?? tl().state.t;
    if (it.dur) t0 = Math.min(t0, Math.max(0, total - Math.min(it.dur, 0.5)));
    const join = tl().jointNear(t0);
    if (it.tab === "chuyen" && join < 0) return toast("Cần ít nhất 2 clip để đặt chuyển cảnh", true), false;
    if (busy.has(it.id)) return false;
    busy.add(it.id);
    try {
      if (it.needs === "analysis") await pa().ensureAnalysis();
      const joins = Math.max(0, (edit()?.clips || []).length - 1);
      const ops = it.style_ref ? await styleOps(it) : resolve(it, { t0: Math.round(t0 * FPS) / FPS, end: total, join, joins, style, caption_style: edit()?.caption_style || {} });
      if (tid && it.tab === "hieu-ung") ops.forEach((o) => o.op === "fx.add" && (o.track = tid)); // #154: thả vào track hiệu ứng nào thì nằm track đó
      if (!tl().submitOps(ops)) toast("Agent đang thao tác, bấm Bỏ qua rồi thêm lại", true);
      return true;
    } catch (err) {
      toast(`${it.name}: ${err.message}`, true);
      return false;
    } finally {
      busy.delete(it.id);
    }
  }

  // #159 phong cách học từ Video mẫu: server tính nhịp cắt theo độ dài clip thật + mục thư viện của skill
  async function styleOps(it) {
    const E = edit();
    const r = await fetch(`/flowfit/api/references/styles/${encodeURIComponent(it.id)}/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clips: (E.clips || []).map((c) => [c.in ?? 0, c.out]), caption_style: E.caption_style || {} }),
    });
    if (!r.ok) throw new Error(`không lấy được công thức (HTTP ${r.status})`);
    return (await r.json()).ops;
  }

  async function addClip(url, name, at, row = "") {
    const E = edit();
    if (!E) {
      const hit = row && (pv()?.rowsWithClips() || []).find(({ r }) => r.id === row);
      const title = hit ? hit.r.productTitle || pv().rowLabel(hit.r, hit.i) : name;
      return pa().openClips([{ url, name }], { title, source: hit ? `row:${row}` : st.src });
    }
    if (!tl().submitOps([{ op: "clip.add", src: pv().sourcePath(url, pa().state.mediaDir), ...(at != null && at < E.clips.length ? { at } : {}) }]))
      toast("Agent đang thao tác, bấm Bỏ qua rồi thêm lại", true);
  }

  function addOverlay(url, at) {
    if (!tl().submitOps([{ op: "overlay.add", track: at.tid, src: pv().sourcePath(url, pa().state.mediaDir), t0: Math.round(at.t0 * FPS) / FPS, t1: Math.round(at.t1 * FPS) / FPS, x: 0.72, y: 0.3, w: 0.4 }]))
      toast("Agent đang thao tác, bấm Bỏ qua rồi thêm lại", true);
  }

  function openRow(id) {
    const rows = pv()?.rowsWithClips() || [];
    const hit = rows.find(({ r }) => r.id === id);
    if (!hit) return;
    const clips = pv().rowClips(hit.r).map((c) => ({ url: c.url, name: c.name }));
    pa().openClips(clips, { title: hit.r.productTitle || pv().rowLabel(hit.r, hit.i), source: `row:${id}` });
  }

  function chip(key) {
    const [gid, i] = String(key).split(":");
    const c = st.lib?.suggest?.groups.find((g) => g.id === gid)?.items[Number(i)];
    if (!c) return;
    if (c.chat) {
      const input = $("#paInput");
      if (input) (input.value = c.chat), input.focus(), input.setSelectionRange(c.chat.length, c.chat.length);
      return;
    }
    run(c.item, c.at);
  }

  // ---------- nghe thử ----------
  function play(id) {
    if (st.audio) st.audio.pause();
    if (st.playing === id) {
      st.playing = "";
    } else {
      st.playing = id;
      st.audio = new Audio(`/flowfit/api/post/music/${encodeURIComponent(id)}`);
      st.audio.addEventListener("ended", () => ((st.playing = ""), paint()));
      st.audio.play().catch((err) => err.name !== "AbortError" && toast("Không nghe thử được", true)); // AbortError: vừa bấm dừng
    }
    paint();
  }

  // ---------- kéo thả bằng con trỏ (pointer events, giống kéo khối trên timeline) ----------
  function drag(e, node) {
    const isClip = Boolean(node.dataset.clip);
    const it = isClip ? null : byId(node.dataset.item);
    if (!isClip && (!it || it.off)) return;
    const tab = isClip ? "nguon" : it.tab;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let ghost = null;
    let target = null;
    const face = node.querySelector(".face, .ph");
    const onMove = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      if (!ghost) {
        ghost = document.createElement("div");
        ghost.className = "lib-ghost";
        ghost.innerHTML = `<div class="face">${face ? face.innerHTML : ""}</div><span class="cnt">${esc(isClip ? node.dataset.name : it.name)}</span>`;
        document.body.appendChild(ghost);
        node.classList.add("lifted");
      }
      ghost.style.transform = `translate3d(${ev.clientX - 20}px,${ev.clientY - 18}px,0) rotate(-3deg)`;
      target = hover(tab, it, isClip, ev.clientX, ev.clientY);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      node.classList.remove("lifted");
      ghost?.remove();
      tl().hint(null);
      if (!ghost || !target) return;
      if (isClip && target.ov) addOverlay(node.dataset.clip, target);
      else if (isClip) addClip(node.dataset.clip, node.dataset.name, target.index, node.dataset.row);
      else if (target.tid && dropOps(it, target)) tl().submitOps(dropOps(it, target)) || toast("Agent đang thao tác, bấm Bỏ qua rồi thêm lại", true);
      else run(it.id, target.t0, undefined, target.tid);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  // Chỗ thả dưới con trỏ: khung nét đứt + nhãn mốc giờ (PostTimeline.hint); null khi không thả được.
  function hover(tab, it, isClip, cx, cy) {
    const T = tl();
    const track = T.trackAt(cx, cy);
    if (!track || !accepts(tab, track)) return T.hint(null), null;
    const E = edit();
    const total = Math.max(T.total(), 0);
    const tid = T.tidAt ? T.tidAt(cx, cy) : "";
    if (isClip && track === "ov") { // #143: clip / ảnh từ Nguồn chồng lên khung (hình trong hình)
      if (!E || !tid) return T.hint(null), null;
      const t0 = Math.min(T.snap(T.timeAt(cx)), Math.max(0, total - 0.5));
      const t1 = Math.min(t0 + 3, Math.max(total, t0 + 0.5));
      T.hint({ track, tid, t0, t1, label: "Chồng hình", tip: `${T.fmt(t0)} – ${T.fmt(t1)}` });
      return { ov: true, tid, t0, t1 };
    }
    if (tab === "am-thanh" && E && tid && dropOps(it, { t0: 0, tid })) {
      const t0 = Math.min(T.snap(T.timeAt(cx)), Math.max(0, total - 0.2));
      const t1 = Math.min(t0 + (it.dur || total - t0), Math.max(total, t0 + 0.2));
      T.hint({ track, tid, t0, t1, label: it.name, tip: T.fmt(t0) });
      return { t0, tid };
    }
    if (isClip) {
      if (!E) return T.hint({ track, t0: 0, t1: Math.max(total, 4), label: "Mở clip trên timeline" }), { index: null };
      const t = T.timeAt(cx);
      const clips = T.layout().clips;
      const index = clips.filter((c) => c.t0 + (c.t1 - c.t0) / 2 < t).length;
      const at = index < clips.length ? clips[index].t0 : total;
      T.hint({ track, t0: at, t1: at + 1, label: "Thêm clip", tip: `Clip ${index + 1}` });
      return { index };
    }
    if (!E) return T.hint(null), null;
    if (tab === "chuyen") {
      const j = T.jointNear(T.timeAt(cx), 0.6);
      if (j < 0) return T.hint(null), null;
      const at = T.layout().clips[j + 1].t0;
      T.hint({ track, t0: Math.max(0, at - 0.3), t1: at + 0.3, label: it.name, joint: j });
      return { t0: at };
    }
    if (tab === "mau" || tab === "kieu" || !it.dur) {
      T.hint({ track, t0: 0, t1: total, label: tab === "mau" ? `Áp mẫu ${it.name}` : tab === "kieu" ? `Áp kiểu ${it.name}` : it.name });
      return { t0: 0 };
    }
    const t0 = Math.min(T.snap(T.timeAt(cx)), Math.max(0, total - 0.5));
    const t1 = Math.min(t0 + it.dur, total);
    T.hint({ track, tid, t0, t1, label: it.name, tip: `${T.fmt(t0)} – ${T.fmt(t1)}` });
    return { t0, tid: track === "fx" ? tid : "" };
  }

  // ---------- sự kiện ----------
  function bind() {
    $("#paRail").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lib-tab]");
      if (!b) return;
      st.tab = b.dataset.libTab;
      st.q = "";
      $("#paLibSearch").value = "";
      paint();
      $("#paLibBody").scrollTop = 0;
    });
    $("#paLibSearch").addEventListener("input", (e) => {
      st.q = st.nq.q = e.target.value;
      st.nq.limit = 0;
      return st.tab === "nguon" ? paint() : filter();
    });
    LK()?.register("hk-nguon", st.nq, () => {
      if (st.q !== st.nq.q) $("#paLibSearch").value = st.q = st.nq.q; // "Xóa tìm" của ListKit
      paint();
    });
    const body = $("#paLibBody");
    body.addEventListener("click", (e) => {
      const t = e.target;
      const src = t.closest("[data-src]");
      if (src && src.closest("#paSrcSeg")) {
        if (src.dataset.src === "import" && st.src === "import") return $("#paImportInput").click();
        if (st.src !== src.dataset.src) Object.assign(st.nq, { sort: SORT_OF[src.dataset.src] || "new", limit: 0 });
        if (src.dataset.src === "export" || src.dataset.src === "ref") st.extra[src.dataset.src] = null; // mỗi lần mở: danh sách mới
        st.src = src.dataset.src;
        $("#paLibBody").scrollTop = 0;
        return paint();
      }
      const pk = t.closest("[data-pick]");
      if (pk) return togglePick(pk.closest("[data-clip]"));
      if (t.closest("[data-pick-clear]")) return (st.picked = []), paint();
      if (t.closest("[data-pick-add]")) return addPicked();
      if (t.closest("#paDropIn")) return $("#paImportInput").click();
      if (t.closest("#btnPaManual")) return pa()?.manual();
      const row = t.closest("[data-open-row]");
      if (row) return openRow(row.dataset.openRow);
      const p = t.closest("[data-play]");
      if (p) return play(p.dataset.play);
      const r = t.closest("[data-run]");
      if (r) return r.dataset.run && run(r.dataset.run, 0);
      if (t.closest("[data-add]")) {
        const c = t.closest("[data-clip]");
        if (c) return addClip(c.dataset.clip, c.dataset.name, null, c.dataset.row);
        const it = t.closest("[data-item]");
        if (it) return run(it.dataset.item);
      }
    });
    body.addEventListener("pointerover", (e) => {
      const a = e.target.closest?.(".lt")?.querySelector("img.anim[data-anim]");
      if (a && !a.getAttribute("src")) a.src = a.dataset.anim;
    });
    body.addEventListener("change", (e) => {
      if (e.target.id === "paLibDuck" && edit()) tl().submitOps([{ op: "audio.set", duck: e.target.checked }]) || paint();
    });
    body.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button, input, label")) return;
      const node = e.target.closest("[data-item], [data-clip]");
      if (node) e.preventDefault(), drag(e, node);
    });
    body.addEventListener("load", (e) => {
      const img = e.target;
      if (!img.classList?.contains("pst")) return;
      shown.add(img.getAttribute("src"));
      img.classList.add("on");
      img.closest(".ph")?.classList.remove("bad");
    }, true);
    body.addEventListener("error", (e) => {
      if (e.target.classList?.contains("pst")) e.target.closest(".ph")?.classList.add("bad");
    }, true);
    body.addEventListener("loadedmetadata", (e) => {
      const v = e.target;
      const d = v.closest(".ph")?.querySelector(".d");
      if (d && Number.isFinite(v.duration)) d.textContent = `${v.duration.toFixed(1).replace(".", ",")}s`;
    }, true);
    // Máy: thả file từ trình quản lý file (kéo thả gốc của hệ điều hành)
    body.addEventListener("dragover", (e) => e.dataTransfer?.types.includes("Files") && e.preventDefault());
    body.addEventListener("drop", (e) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      importFiles([...e.dataTransfer.files]);
    });
    $("#paImportInput").addEventListener("change", (e) => {
      importFiles([...e.target.files]);
      e.target.value = "";
    });
    $("#paQuickHien").addEventListener("click", (e) => {
      if (e.target.closest("#paSugBtn")) return toggleSuggest();
      const c = e.target.closest("[data-sug]");
      if (c) chip(c.dataset.sug);
    });
  }

  async function importFiles(files) {
    for (const f of files) {
      try {
        const saved = await pv().upload(f);
        pa().state.media.unshift({ type: "video", url: saved.url, name: saved.name });
        st.src = "import";
        await addClip(saved.url, saved.name);
      } catch (err) {
        toast(`Không nhập được ${f.name}: ${err.message}`, true);
      }
    }
    paint();
  }

  // bản dựng đổi (sự kiện op): vẽ lại dấu "trên timeline" + số clip; không vẽ giữa lúc đang kéo
  let refreshT = 0;
  function refresh() {
    clearTimeout(refreshT);
    refreshT = setTimeout(() => (document.querySelector(".lib-ghost") ? refresh() : paint()), 150);
  }

  async function show() {
    paint();
    if (!st.lib && (await load())) paint();
  }

  // agent (#109): mở đúng tab rồi lấy ô của mục để con trỏ agent bay tới, kéo xuống timeline
  function showTab(k) {
    if (st.tab === k && !st.q) return;
    st.tab = k;
    st.q = "";
    $("#paLibSearch").value = "";
    paint();
  }
  function tileOf(id) {
    const it = byId(id);
    const n = it && document.querySelector(`#paLibBody [data-item="${CSS.escape(it.id)}"]`);
    if (n) n.scrollIntoView({ block: "nearest" });
    return n || null;
  }

  window.PostLibrary = { show, paint, refresh, run, chip, toggleSuggest, load, state: st, resolve, byId, showTab, tile: tileOf, actLine, TRACK_OF };
  document.addEventListener("DOMContentLoaded", () => {
    if (!$("#paRail")) return;
    bind();
    paint();
  });
})();
