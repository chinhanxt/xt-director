"use strict";
/* Chế độ Hiện của tab Hậu kỳ (#87): timeline 5 track vẽ từ edit.json, xem trước 9:16 không render,
   con trỏ agent diễn từng sự kiện `op` theo thứ tự rev, sửa tay gửi POST /ops (mockup docs/mockups/hau-ky-agent.html). */
(() => {
  const FPS = 24; // khớp post_render.timeline: 24 fps, mối hòa 0,25 s, nối liền bớt 1 khung
  const XFADE = 0.25;
  const MIN_KEEP = 0.2; // post_edit.MIN_KEEP: clip sau khi cắt còn ít nhất chừng này giây
  const EPS = 1e-3;
  const frame = (t) => Math.round(t * FPS) / FPS;
  const r3 = (t) => Math.round(t * 1000) / 1000;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const frac = (x) => x - Math.floor(x);
  const rnd = (seed) => frac(Math.sin(seed * 12.9898 + 78.233) * 43758.5453);

  // Mốc bắt đầu từng clip trên video ghép, như post_edit.starts / post_render.timeline.
  function layout(edit) {
    const list = (edit && edit.clips) || [];
    const joins = ["cut", ...((edit && edit.joins) || []).map((j) => j.type)];
    const clips = [];
    let end = 0;
    list.forEach((c, i) => {
      const cin = c.in || 0;
      let d = c.out - cin;
      const t0 = i === 0 ? 0 : end - (joins[i] === "fade" ? XFADE : 0);
      if (i > 0 && joins[i] === "lien") d -= 1 / FPS;
      clips.push({ i, t0, t1: t0 + d, src: c.src, in: cin, out: c.out, dur: c.dur || c.out, join: joins[i] });
      end = t0 + d;
    });
    const spans = ["captions", "texts", "fx"].flatMap((k) => ((edit && edit[k]) || []).map((x) => x.t1));
    return { clips, total: Math.max(end, 0, ...spans) };
  }

  function activeAt(edit, t) {
    const L = layout(edit);
    let clip = null;
    for (const c of L.clips) if (t >= c.t0 - EPS && t < c.t1) clip = c; // mối hòa: clip sau thắng
    if (!clip && L.clips.length && t >= L.clips[L.clips.length - 1].t0) clip = L.clips[L.clips.length - 1];
    const caption = ((edit && edit.captions) || []).find((c) => t >= c.t0 && t < c.t1) || null;
    const word = caption ? (caption.words || []).find((w) => t >= w.t0 && t < w.t1) || null : null;
    const texts = ((edit && edit.texts) || []).filter((x) => t >= x.t0 && t < x.t1);
    return { clip, local: clip ? Math.min(clip.out, clip.in + (t - clip.t0)) : 0, caption, word, texts };
  }

  const styleOf = (edit) => String((edit && edit.caption_style && edit.caption_style.style) || (edit && edit.meta && edit.meta.caption_style) || "K01").toUpperCase();
  const escHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // Phụ đề vẽ đè DOM: K01 tô chữ đang nói, K03 nhấn từ dài nhất, K05 một chữ to; kiểu khác dùng lớp mẫu của màn bắt đầu.
  // ponytail: gần đúng để xem trước, bản thật là render FlowFit (GĐ H2).
  function captionHtml(caption, word, style) {
    if (!caption) return "";
    const id = /^K\d\d$/.test(style) ? style : "K01";
    const cls = `cs ${id.toLowerCase()}`;
    const words = String(caption.text).split(/\s+/).filter(Boolean);
    const cur = word ? String(word.w).trim().toLowerCase() : "";
    if (id === "K05") return `<span class="${cls}">${escHtml((word ? word.w : words[0] || "").toUpperCase())}</span>`;
    const key = id === "K03" ? words.reduce((a, w) => (w.length > a.length ? w : a), "") : "";
    const html = String(caption.text)
      .split("\n")
      .map((line) =>
        line
          .split(/\s+/)
          .filter(Boolean)
          .map((w) => ((id === "K01" && cur && w.toLowerCase().replace(/[.,!?]/g, "") === cur.replace(/[.,!?]/g, "")) || (key && w === key) ? `<b>${escHtml(w)}</b>` : escHtml(w)))
          .join(" ")
      )
      .join("<br/>");
    return `<span class="${cls}">${html}</span>`;
  }

  // Sự kiện `op` → con trỏ diễn động tác gì, ở đâu (track · index · mốc giờ), so trạng thái trước / sau.
  function intent(prev, next, op) {
    const P = prev || {};
    const N = next || {};
    const name = (op && op.op) || "";
    const LP = layout(P);
    const LN = layout(N);
    const label = (x) => (x && (x.text ?? x.block)) || "";
    const span = (a, b, track, index) => {
      if (!b) return { track, index, action: "remove" };
      if (!a) return { track, index, action: "drop", at: b.t0, to: b.t1, text: label(b) };
      const moved = Math.abs(a.t0 - b.t0) > EPS;
      if (moved && Math.abs(a.t1 - a.t0 - (b.t1 - b.t0)) < EPS) return { track, index, action: "move", from: a.t0, to: b.t0 };
      if (Math.abs(a.t1 - b.t1) > EPS) return { track, index, action: "edge-r", from: a.t1, to: b.t1 };
      if (moved) return { track, index, action: "edge-l", from: a.t0, to: b.t0 };
      if (label(a) !== label(b)) return { track, index, action: "type", text: label(b) };
      return { track, index, action: "click" };
    };
    const list = (track, key, i) => span((P[key] || [])[i], (N[key] || [])[i], track, i);
    switch (name) {
      case "caption.set":
      case "caption.from_words": {
        const a = P.captions || [];
        const b = N.captions || [];
        const same = (x, y) => x && y && Math.abs(x.t0 - y.t0) < EPS && Math.abs(x.t1 - y.t1) < EPS && x.text === y.text;
        let i = b.findIndex((c, k) => !same(a[k], c));
        if (i < 0) i = b.length < a.length ? b.length : -1;
        if (i < 0) return { track: "cap", index: -1, action: "click" };
        if (a.length !== b.length) return b.length > a.length ? { track: "cap", index: i, action: "drop", at: b[i].t0, to: b[i].t1, text: b[i].text } : { track: "cap", index: i, action: "remove" };
        return span(a[i], b[i], "cap", i);
      }
      case "caption.style":
        return { track: "cap", index: -1, action: "click" };
      case "text.add":
        return list("txt", "texts", (N.texts || []).length - 1);
      case "text.update":
      case "text.remove":
        return list("txt", "texts", op.index);
      case "fx.add":
        return list("fx", "fx", (N.fx || []).length - 1);
      case "fx.update":
      case "fx.remove":
        return list("fx", "fx", op.index);
      case "clip.trim": {
        const a = LP.clips[op.index];
        const b = LN.clips[op.index];
        if (!a || !b) return { track: "vid", index: op.index, action: "click" };
        if (Math.abs(a.out - b.out) > EPS) return { track: "vid", index: op.index, action: "edge-r", from: a.t1, to: a.t1 + (b.out - a.out) };
        return { track: "vid", index: op.index, action: "edge-l", from: a.t0, to: a.t0 + (b.in - a.in) };
      }
      case "clip.move":
        return { track: "vid", index: op.index, action: "move", from: (LP.clips[op.index] || {}).t0 || 0, to: (LN.clips[op.to] || {}).t0 || 0 };
      case "clip.add": {
        const i = op.at ?? LN.clips.length - 1;
        const c = LN.clips[i] || { t0: 0, t1: 0 };
        return { track: "vid", index: i, action: "drop", at: c.t0, to: c.t1 };
      }
      case "clip.split":
      case "clip.cut_ranges": {
        const a = LP.clips[op.index] || { t0: 0, in: 0 };
        const t = name === "clip.split" ? op.t : op.ranges[0][0];
        return { track: "vid", index: op.index, action: "cut", at: a.t0 + (t - a.in) };
      }
      case "clip.remove":
        return { track: "vid", index: op.index, action: "remove" };
      case "join.set":
        return { track: "join", index: op.index, action: "click" };
      case "audio.set":
        return { track: "au", index: -1, action: "click" };
      case "undo":
        return { track: "btn", index: -1, action: "click" };
      default:
        return { track: "vid", index: -1, action: "click" };
    }
  }

  // Sửa tay → thao tác gửi server + bản dựng dự kiến để vẽ ngay (server trả trạng thái thật qua stream).
  // ch: {track: cap|txt|fx|vid, index, t0?, t1?, text?, remove?, to?, split?}
  function manual(edit, ch) {
    const E = clone(edit);
    const i = ch.index;
    const T = (t) => r3(frame(Math.max(0, t)));
    const spanEdit = (x) => {
      if (ch.t0 != null && ch.t1 != null && Math.abs(ch.t1 - ch.t0 - (x.t1 - x.t0)) < EPS) {
        const d = T(ch.t0) - x.t0; // kéo cả khối: chữ karaoke dời theo
        (x.words || []).forEach((w) => ((w.t0 = r3(w.t0 + d)), (w.t1 = r3(w.t1 + d))));
      }
      if (ch.t0 != null) x.t0 = T(ch.t0);
      if (ch.t1 != null) x.t1 = T(ch.t1);
      if (x.t1 <= x.t0) x.t1 = r3(x.t0 + 1 / FPS);
    };
    if (ch.track === "cap") {
      const caps = E.captions || (E.captions = []);
      if (ch.remove) caps.splice(i, 1);
      else {
        spanEdit(caps[i]);
        if (ch.text != null) (caps[i].text = ch.text), (caps[i].words = []); // chữ mới không còn khớp mốc từng chữ
      }
      return { op: { op: "caption.set", captions: clone(caps) }, edit: E };
    }
    if (ch.track === "txt" || ch.track === "fx") {
      const key = ch.track === "txt" ? "texts" : "fx";
      const kind = ch.track === "txt" ? "text" : "fx";
      const items = E[key] || (E[key] = []);
      if (ch.remove) return items.splice(i, 1), { op: { op: `${kind}.remove`, index: i }, edit: E };
      const before = { ...items[i] };
      spanEdit(items[i]);
      const op = { op: `${kind}.update`, index: i };
      if (items[i].t0 !== before.t0) op.t0 = items[i].t0;
      if (items[i].t1 !== before.t1) op.t1 = items[i].t1;
      if (ch.text != null) op.text = items[i].text = ch.text;
      return { op, edit: E };
    }
    // video
    const clips = E.clips || [];
    const joins = E.joins || (E.joins = []);
    const L = layout(edit).clips[i];
    if (ch.remove) {
      clips.splice(i, 1);
      if (joins.length) joins.splice(Math.max(i - 1, 0), 1);
      return { op: { op: "clip.remove", index: i }, edit: E };
    }
    if (ch.to != null) {
      clips.splice(ch.to, 0, clips.splice(i, 1)[0]);
      return { op: { op: "clip.move", index: i, to: ch.to }, edit: E };
    }
    const c = clips[i];
    if (ch.split != null) {
      const t = r3(clamp(L.in + (ch.split - L.t0), c.in + MIN_KEEP, c.out - MIN_KEEP));
      clips.splice(i + 1, 0, { ...c, in: t });
      c.out = t;
      joins.splice(i, 0, { type: "lien" });
      return { op: { op: "clip.split", index: i, t }, edit: E };
    }
    if (ch.t1 != null) {
      c.out = r3(clamp(frame(L.out + (ch.t1 - L.t1)), c.in + MIN_KEEP, c.dur || c.out)); // hút khung trên file gốc
      return { op: { op: "clip.trim", index: i, out: c.out }, edit: E };
    }
    c.in = r3(clamp(frame(L.in + (ch.t0 - L.t0)), 0, c.out - MIN_KEEP));
    return { op: { op: "clip.trim", index: i, in: c.in }, edit: E };
  }

  // Con trỏ như người thật: cong nhẹ (Bézier bậc hai lệch 3–8% quãng đường), thời gian theo luật Fitts,
  // vượt đích 2–4 px rồi về, dừng 80–200 ms trước khi bấm / kéo. Số ngẫu nhiên cố định theo rev để lặp lại được.
  function cursorPlan(from, to, seed = 1) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const d = Math.hypot(dx, dy);
    const k = 0.03 + 0.05 * rnd(seed); // độ lệch lớn nhất / quãng đường
    const side = rnd(seed + 0.37) < 0.5 ? -1 : 1;
    const nx = d ? -dy / d : 0;
    const ny = d ? dx / d : 0;
    // Bézier bậc hai lệch xa nhất ở giữa đúng bằng nửa độ lệch của điểm điều khiển
    const c = { x: from.x + dx / 2 + nx * d * k * 2 * side, y: from.y + dy / 2 + ny * d * k * 2 * side };
    const over = 2 + 2 * rnd(seed + 0.71);
    const end = d ? { x: to.x + (dx / d) * over, y: to.y + (dy / d) * over } : { ...to };
    const ms = Math.round(clamp(180 + 75 * Math.log2(1 + d / 16), 250, 700));
    const pauseMs = Math.round(80 + 120 * rnd(seed + 0.13));
    return { c, end, over, ms, pauseMs, settleMs: 90, deviation: k };
  }
  const bez = (p0, c, p1, t) => ({
    x: (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * c.x + t * t * p1.x,
    y: (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * c.y + t * t * p1.y,
  });
  const ease = (t) => t * t * t * (10 - 15 * t + 6 * t * t); // jerk nhỏ nhất: nhanh ở giữa, chậm dần tới đích

  // Hàng diễn: sự kiện op xếp theo rev. Chỉ là lớp hiển thị — thao tác tay không xếp ở đây mà gửi ngay.
  function enqueue(items, task) {
    const at = items.findIndex((x) => x.rev > task.rev);
    at < 0 ? items.push(task) : items.splice(at, 0, task);
    return items;
  }

  // Đè các thao tác tay chưa thấy trên một bản dựng (bản server mới nhất, hoặc bản đang hiện).
  // Thao tác không còn áp được (khối đã bị xóa) thì bỏ qua, không làm hỏng bản dựng.
  function rebase(edit, locals) {
    return (locals || []).reduce((e, l) => {
      if (!e || !l.ch) return e;
      try {
        return manual(e, l.ch).edit;
      } catch {
        return e;
      }
    }, edit);
  }

  const fmt = (t) => {
    const s = Math.max(0, t);
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")},${Math.floor((s * 10) % 10)}`;
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { FPS, layout, activeAt, captionHtml, intent, manual, cursorPlan, bez, ease, enqueue, rebase, fmt };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const TRACKS = [["txt", "type", "Chữ"], ["cap", "captions", "Phụ đề"], ["vid", "video", "Video"], ["fx", "zap", "Hiệu ứng"], ["au", "audio-lines", "Âm thanh"]];
  const JOIN_ICON = { cut: "square-split-horizontal", fade: "blend", lien: "link" };
  const JOIN_NAME = { cut: "Cắt thẳng", fade: "Hòa 0,25 s", lien: "Nối liền" };
  const POINTER = `<svg viewBox="0 0 24 24"><path d="M4.04 4.95a.75.75 0 0 1 .91-.91l15.2 5.6a.75.75 0 0 1-.02 1.42l-6.06 2.04a1 1 0 0 0-.63.63l-2.04 6.06a.75.75 0 0 1-1.42.02z" fill="var(--agent)" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Hai trạng thái: `server` = bản mới nhất server đã báo (sự kiện op / trả lời POST), sửa tay luôn dựng từ đây;
  // `base` + `rev` = bản con trỏ đã diễn tới, `edit` = base đè các thao tác tay chưa diễn tới (cái đang vẽ).
  const st = {
    edit: null,
    base: null,
    rev: 0,
    server: { edit: null, rev: 0 },
    local: [], // thao tác tay đã bấm: {ch?, ops?, kind, rev?}; rev có khi server nhận
    chain: Promise.resolve(), // gửi tay nối tiếp, đúng thứ tự người dùng làm
    url: "", // /flowfit/api/post/edits/<id>
    mediaDir: "",
    t: 0,
    playing: false,
    zoom: 1,
    pps: 40,
    magnet: true,
    speed: (() => {
      const v = localStorage.getItem("pa.cursorSpeed");
      return v === "skip" ? "skip" : Number(v) === 2 ? 2 : 1;
    })(),
    sel: null, // {track, index}
    plan: [],
    queue: [],
    busy: false,
    mine: new Map(), // rev → "user" | "redo": sự kiện op do chính mình gửi, áp thẳng không diễn
    hist: [], // thao tác còn hiệu lực đã thấy trong phiên, để làm lại sau khi hoàn tác
    redo: [],
    gen: 0, // tăng mỗi lần mở bản dựng khác
    cur: null, // vị trí con trỏ agent
    stats: { moves: [], applied: [] },
  };

  const x = (t) => t * st.pps;
  const tAt = (px) => Math.max(0, px / st.pps);
  const total = () => layout(st.edit).total;

  function clipUrl(src) {
    const s = String(src || "");
    if (s.startsWith("/files/")) return `/flowfit${s}`;
    if (/^(https?:|\/v1\/|\/flowfit\/)/.test(s)) return s;
    const dir = String(st.mediaDir || "").replace(/\/$/, "");
    if (dir && s.startsWith(`${dir}/`)) return `/v1/media/${encodeURIComponent(s.slice(dir.length + 1))}`;
    return "";
  }

  // sóng âm giả cố định theo tên file (ponytail: chưa đọc âm thật, đủ để thấy chỗ có clip)
  function wave(seed, w) {
    let s = [...String(seed)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 233280, 7);
    const n = Math.max(4, Math.floor(w / 4));
    const bars = Array.from({ length: n }, (_, i) => {
      s = (s * 9301 + 49297) % 233280;
      const h = 3 + (s / 233280) * 18;
      return `<rect x="${i * 4 + 1}" y="${13 - h / 2}" width="2" height="${h.toFixed(1)}" rx="1"/>`;
    }).join("");
    return `<svg class="wave" viewBox="0 0 ${n * 4} 26" preserveAspectRatio="none"><g>${bars}</g></svg>`;
  }

  // ---------- vẽ timeline ----------
  function fit() {
    const box = $("#paTlScroll");
    const w = box ? box.clientWidth - 24 : 600;
    st.pps = (Math.max(w, 200) / Math.max(total(), 4)) * st.zoom;
  }

  const block = (k, i, l, w, cls, inner, title) =>
    `<div class="tc ${cls}${st.sel && st.sel.track === k && st.sel.index === i ? " sel" : ""}" data-k="${k}" data-i="${i}" style="left:${l.toFixed(1)}px;width:${Math.max(w, 6).toFixed(1)}px" title="${escHtml(title)}">${inner}<i class="eg l"></i><i class="eg r"></i></div>`;

  function paint() {
    const tracks = $("#paTlTracks");
    if (!tracks) return;
    const E = st.edit;
    $("#paTl").classList.toggle("is-empty", !E);
    fit();
    const T = Math.max(total(), 4);
    const width = x(T) + 24;
    tracks.style.width = `${width}px`;
    const step = [0.5, 1, 2, 3, 5, 10, 15, 30].find((s) => x(s) >= 64) || 60;
    let ruler = "";
    for (let s = 0; s <= T + EPS; s += step) ruler += `<span style="left:${x(s).toFixed(1)}px">${fmt(s).replace(/,0$/, "")}</span>`;
    const rows = { txt: "", cap: "", vid: "", fx: "", au: "" };
    if (E) {
      (E.texts || []).forEach((it, i) => (rows.txt += block("txt", i, x(it.t0), x(it.t1 - it.t0), "txt", `<span>${escHtml(it.text)}</span>`, `Chữ · ${fmt(it.t0)}–${fmt(it.t1)} · bấm đúp để sửa`)));
      (E.captions || []).forEach((it, i) => (rows.cap += block("cap", i, x(it.t0), x(it.t1 - it.t0), "cap", `<span>${escHtml(it.text.replace(/\n/g, " "))}</span>`, `${it.text} · ${fmt(it.t0)}–${fmt(it.t1)} · bấm đúp để sửa`)));
      (E.fx || []).forEach((it, i) => (rows.fx += block("fx", i, x(it.t0), x(it.t1 - it.t0), "fx", `<span>${escHtml(it.block)}</span>`, `Hiệu ứng ${it.block}`)));
      layout(E).clips.forEach((c) => {
        const url = clipUrl(c.src);
        const thumb = url ? `<video src="${escHtml(url)}#t=${c.in.toFixed(2)}" muted preload="metadata"></video>` : "";
        rows.vid += block("vid", c.i, x(c.t0), x(c.t1 - c.t0), `v v${c.i % 3}`, `${thumb}<span>Clip ${c.i + 1}</span>`, `Clip ${c.i + 1} · ${c.src.split("/").pop()} · ${fmt(c.in)}–${fmt(c.out)}`);
        if (c.i > 0) rows.vid += `<span class="joint-mk" data-k="join" data-i="${c.i - 1}" style="left:${x(c.t0).toFixed(1)}px" title="${JOIN_NAME[c.join] || c.join}">${ic(JOIN_ICON[c.join] || "link")}</span>`;
        rows.au += `<div class="tc au" style="left:${x(c.t0).toFixed(1)}px;width:${x(c.t1 - c.t0).toFixed(1)}px" title="Thoại gốc clip ${c.i + 1}">${wave(c.src, x(c.t1 - c.t0))}</div>`;
      });
      if (E.audio && E.audio.music) rows.au += `<span class="au-music">${ic("music")}${escHtml(E.audio.music)}</span>`;
    }
    st.plan.forEach((p) => rows[p.track] !== undefined && (rows[p.track] += `<div class="tc plan" style="left:${x(p.t0).toFixed(1)}px;width:${x(p.t1 - p.t0).toFixed(1)}px" title="Kế hoạch, chưa áp">${escHtml(p.label || "")}</div>`));
    tracks.innerHTML =
      `<div class="ruler" data-k="ruler">${ruler}</div>` +
      TRACKS.map(([k]) => `<div class="track" data-track="${k}">${rows[k]}</div>`).join("") +
      `<span class="playhead" id="paTlHead"></span><span class="snap hidden" id="paTlSnap"></span><span class="tip-agent hidden" id="paTlTip"></span>` +
      (E ? "" : `<div class="tl-empty">Timeline hiện ở đây khi có bản dựng</div>`);
    $("#paTlTotal").textContent = fmt(total());
    $("#btnTlUndo").disabled = !E || st.rev < 1;
    $("#btnTlRedo").disabled = !st.redo.length;
    $("#btnTlDel").disabled = !st.sel;
    paintHead();
  }

  function paintHead() {
    const head = $("#paTlHead");
    if (head) head.style.transform = `translate3d(${x(st.t).toFixed(1)}px,0,0)`;
    const tm = $("#paLiveTime");
    if (tm) tm.innerHTML = `<b>${fmt(st.t)}</b> / ${fmt(total())}`;
  }

  function el(track, index) {
    if (track === "join") return document.querySelector(`#paTlTracks .joint-mk[data-i="${index}"]`);
    return document.querySelector(`#paTlTracks .tc[data-k="${track}"][data-i="${index}"]`);
  }

  // ---------- xem trước 9:16 ----------
  let playRaf = 0;
  let pendingSeek = null;
  function showFrame() {
    const v = $("#paLive");
    if (!v) return;
    const a = activeAt(st.edit, st.t);
    const url = a.clip ? clipUrl(a.clip.src) : "";
    if ((v.dataset.src || "") !== url) {
      v.dataset.src = url;
      url ? (v.src = url) : v.removeAttribute("src");
      pendingSeek = a.local;
      if (st.playing && url) v.play().catch(() => {});
    } else if (url && (!st.playing || Math.abs(v.currentTime - a.local) > 0.25)) {
      if (v.readyState >= 1) v.currentTime = a.local;
      else pendingSeek = a.local;
    }
    $("#paLiveCap").innerHTML = captionHtml(a.caption, a.word, styleOf(st.edit));
    $("#paLiveTexts").innerHTML = a.texts.map((it) => `<div class="pv-txt ${escHtml(it.pos || "top")}">${escHtml(it.text)}</div>`).join("");
    $("#paLiveEmpty").classList.toggle("hidden", Boolean(url));
  }

  function seek(t) {
    st.t = clamp(t, 0, total());
    showFrame();
    paintHead();
  }

  function play(on) {
    const v = $("#paLive");
    st.playing = on && Boolean(st.edit);
    $("#btnLivePlay").innerHTML = ic(st.playing ? "pause" : "play");
    cancelAnimationFrame(playRaf);
    if (!st.playing) return v.pause();
    if (st.t >= total() - 0.05) st.t = 0;
    let last = performance.now();
    showFrame();
    v.play().catch(() => {});
    const tick = (now) => {
      st.t += (now - last) / 1000;
      last = now;
      if (st.t >= total()) return (st.t = total()), paintHead(), play(false);
      showFrame();
      paintHead();
      playRaf = requestAnimationFrame(tick);
    };
    playRaf = requestAnimationFrame(tick);
  }

  // ---------- con trỏ agent ----------
  const layer = () => $("#paCurLayer");
  const visible = () => $("#postAgent")?.dataset.mode === "hien" && $("#view-post")?.classList.contains("active") && !document.hidden;
  const speed = () => (st.speed === "skip" ? 0 : st.speed);
  let move = null; // thống kê của lần diễn đang chạy

  function cursorEl() {
    let c = $("#paCur");
    if (!c) {
      layer().insertAdjacentHTML("beforeend", `<svg class="acur-trail" id="paCurTrail"><path d=""/></svg><div class="acur hidden" id="paCur">${POINTER}<span class="lab">Agent</span></div>`);
      c = $("#paCur");
    }
    return c;
  }

  function place(p, now) {
    st.cur = p;
    cursorEl().style.transform = `translate3d(${(p.x - 4).toFixed(2)}px,${(p.y - 4).toFixed(2)}px,0)`;
    if (!move) return;
    move.frames.push({ t: now, x: p.x, y: p.y });
    const tail = move.frames.slice(-10);
    $("#paCurTrail path").setAttribute("d", tail.map((f, i) => `${i ? "L" : "M"}${f.x.toFixed(1)},${f.y.toFixed(1)}`).join(""));
  }

  function tween(ms, fn) {
    return new Promise((done) => {
      const t0 = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - t0) / ms);
        fn(p, now);
        p < 1 ? requestAnimationFrame(tick) : done();
      };
      requestAnimationFrame(tick);
    });
  }

  function shape(kind) {
    const c = cursorEl();
    c.dataset.shape = kind || "";
    layer().classList.toggle("dragging", kind === "grabbing" || kind === "col-resize");
  }

  // Điểm đích trên màn (toạ độ trong lớp con trỏ) của một ý định.
  function locate(it) {
    const base = layer().getBoundingClientRect();
    const box = $("#paTlScroll");
    const at = (t) => {
      const px = x(t);
      if (px < box.scrollLeft + 20 || px > box.scrollLeft + box.clientWidth - 40) box.scrollLeft = Math.max(0, px - box.clientWidth / 2);
      return $("#paTlTracks").getBoundingClientRect().left + px - base.left;
    };
    const rowMid = (k) => {
      const r = document.querySelector(`#paTlTracks .track[data-track="${k === "join" ? "vid" : k}"]`).getBoundingClientRect();
      return r.top + r.height / 2 - base.top;
    };
    if (it.track === "btn") {
      const r = $("#btnTlUndo").getBoundingClientRect();
      return { x: r.left + r.width / 2 - base.left, y: r.top + r.height / 2 - base.top };
    }
    if (it.index < 0 || it.action === "drop" || it.action === "cut") {
      if (it.index < 0) {
        const r = document.querySelector(`.tl-labels [data-track="${it.track}"]`).getBoundingClientRect();
        return { x: r.left + 40 - base.left, y: r.top + r.height / 2 - base.top };
      }
      return { x: at(it.at || 0), y: rowMid(it.track) };
    }
    const e = el(it.track, it.index);
    if (!e) return { x: at(0), y: rowMid(it.track) };
    const l = parseFloat(e.style.left) || 0;
    const w = e.offsetWidth;
    const px = it.track === "join" || it.action === "edge-l" ? l : it.action === "edge-r" ? l + w : l + Math.min(w / 2, 28);
    at(tAt(px));
    return { x: $("#paTlTracks").getBoundingClientRect().left + px - base.left, y: rowMid(it.track) };
  }

  async function glide(to, seed) {
    const from = st.cur || { x: to.x + 180, y: to.y - 260 }; // lần đầu: từ khung xem trước xuống
    const k = speed();
    const plan = cursorPlan(from, to, seed);
    move = { frames: [], seed, ms: plan.ms / k, deviation: plan.deviation, from, to, action: "" };
    cursorEl().classList.remove("hidden", "fade");
    await tween(plan.ms / k, (p, now) => place(bez(from, plan.c, plan.end, ease(p)), now));
    await tween(plan.settleMs / k, (p, now) => place({ x: plan.end.x + (to.x - plan.end.x) * ease(p), y: plan.end.y + (to.y - plan.end.y) * ease(p) }, now));
    move.arrived = performance.now();
    move.glideFrames = move.frames.length;
    await sleep(plan.pauseMs / k);
    return plan;
  }

  function tip(text, px) {
    const t = $("#paTlTip");
    if (!t) return;
    t.classList.toggle("hidden", !text);
    if (!text) return;
    t.textContent = text;
    t.style.left = `${px.toFixed(1)}px`;
  }

  // Diễn một thao tác agent trên timeline đang hiện (trạng thái trước), rồi mới áp trạng thái mới.
  async function perform(task) {
    const it = intent(st.edit, shownOf(task.edit, task.rev), task.op);
    const to = locate(it);
    await glide(to, task.rev || 1);
    move.action = it.action;
    move.dragStart = performance.now();
    move.pauseMs = move.dragStart - move.arrived;
    const k = speed();
    const e = it.index >= 0 ? el(it.track, it.index) : null;
    if ((it.action === "edge-r" || it.action === "edge-l" || it.action === "move") && e) {
      shape(it.action === "move" ? "grabbing" : "col-resize");
      const l0 = parseFloat(e.style.left);
      const w0 = e.offsetWidth;
      const d = x(it.to) - x(it.from);
      const ms = clamp(220 + Math.abs(d) * 1.2, 220, 650) / k;
      $("#paTlSnap").classList.remove("hidden");
      await tween(ms, (p, now) => {
        const dd = d * ease(p);
        if (it.action === "move") e.style.left = `${l0 + dd}px`;
        else if (it.action === "edge-r") e.style.width = `${Math.max(6, w0 + dd)}px`;
        else (e.style.left = `${l0 + dd}px`), (e.style.width = `${Math.max(6, w0 - dd)}px`);
        const edge = x(it.from) + dd;
        $("#paTlSnap").style.transform = `translate3d(${edge.toFixed(1)}px,0,0)`;
        tip(`${(it.from + (it.to - it.from) * ease(p)).toFixed(2).replace(".", ",")} s`, edge);
        place({ x: to.x + dd, y: to.y }, now);
      });
      $("#paTlSnap").classList.add("hidden");
    } else if (it.action === "drop") {
      shape("grabbing");
      const row = document.querySelector(`#paTlTracks .track[data-track="${it.track}"]`);
      row.insertAdjacentHTML("beforeend", `<div class="tc drop" style="left:${x(it.at).toFixed(1)}px;width:${Math.max(6, x((it.to ?? it.at + 1) - it.at)).toFixed(1)}px">${escHtml(it.text || "")}</div>`);
      const ghost = row.lastElementChild;
      const from = { x: to.x - 40, y: to.y - 34 };
      await tween(260 / k, (p, now) => {
        const q = ease(p);
        ghost.style.transform = `translate3d(${(-40 * (1 - q)).toFixed(1)}px,${(-34 * (1 - q)).toFixed(1)}px,0)`;
        place({ x: from.x + 40 * q, y: from.y + 34 * q }, now);
      });
    } else if (it.action === "type" && e) {
      shape("text");
      const span = e.querySelector("span");
      const text = String(it.text || "");
      const n = Math.min(text.length, 40);
      await tween(Math.min(900, 30 * n) / k, (p) => span && (span.textContent = text.slice(0, Math.ceil(p * n))));
    } else {
      shape("press");
      if (it.action === "cut") $("#paTlSnap").classList.remove("hidden"), ($("#paTlSnap").style.transform = `translate3d(${x(it.at).toFixed(1)}px,0,0)`);
      await sleep(140 / k);
      $("#paTlSnap").classList.add("hidden");
    }
    shape("");
    tip("");
    move.end = performance.now();
    st.stats.moves.push(move);
    move = null;
    $("#paCurTrail path").setAttribute("d", "");
    return it;
  }

  // ---------- áp trạng thái ----------
  // thao tác tay server chưa trả rev, hoặc rev mới hơn bản đang hiện: vẫn vẽ đè để người dùng thấy ngay
  const pendingAt = (rev) => st.local.filter((l) => l.ch && !(l.rev && l.rev <= rev));
  const shownOf = (edit, rev) => rebase(edit, pendingAt(rev));

  function apply(task, it) {
    st.base = task.edit;
    st.rev = task.rev;
    st.local = st.local.filter((l) => !(l.rev && l.rev <= st.rev));
    st.edit = shownOf(st.base, st.rev);
    st.stats.applied.push(task.rev);
    const by = st.mine.get(task.rev);
    st.mine.delete(task.rev);
    if (task.op && task.op.op === "undo") {
      const last = st.hist.pop();
      if (last) st.redo.push(last);
    } else if (task.op) {
      st.hist.push(task.op);
      if (by !== "redo") st.redo = [];
    }
    if (it && it.index >= 0) {
      const rows = { txt: "txt", cap: "cap", fx: "fx" };
      st.plan = st.plan.filter((p) => !(p.track === (rows[it.track] || it.track) && (it.at ?? it.to ?? 0) < p.t1 + EPS && (it.to ?? it.at ?? 0) > p.t0 - EPS));
    }
    if (st.sel && !el(st.sel.track, st.sel.index)) st.sel = null;
    paint();
    if (it && it.index >= 0 && it.action !== "remove") {
      const e = el(it.track, it.index);
      if (e) {
        e.classList.add("hl");
        setTimeout(() => e.classList.remove("hl"), 1200);
      }
    }
    showFrame();
  }

  async function run(task) {
    if (task.rev <= st.rev) return; // bản dựng đang hiện đã mới hơn (nối lại stream, hoặc sự kiện tới trễ)
    const live = !st.mine.has(task.rev) && task.by !== "user" && st.speed !== "skip" && !reduced() && visible() && st.edit;
    if (!live) {
      if (st.speed === "skip") cursorEl().classList.add("hidden");
      return apply(task, intent(st.edit, shownOf(task.edit, task.rev), task.op));
    }
    const gen = st.gen;
    const it = await perform(task);
    if (gen === st.gen) apply(task, it); // đổi bản dựng giữa lúc diễn: bỏ, không áp trạng thái cũ lên bản mới
  }

  async function pump() {
    if (st.busy) return;
    st.busy = true;
    while (st.queue.length) {
      const task = st.queue.shift();
      try {
        await run(task);
      } catch (err) {
        console.warn("timeline:", err);
        apply(task, null);
      }
    }
    st.busy = false;
    if (!st.busy && st.speed !== "skip") cursorEl().classList.add("fade"); // mờ dần khi hết việc, không biến mất đột ngột
  }

  // Vẽ lại bản đang hiện; đang diễn thì để apply() của lần diễn vẽ, không cắt ngang con trỏ.
  function repaint() {
    st.edit = shownOf(st.base, st.rev);
    if (move) return;
    if (st.sel && !el(st.sel.track, st.sel.index)) st.sel = null;
    paint();
    showFrame();
  }

  // Gửi một thao tác tay, dựng từ bản server mới nhất (đã gồm mọi op agent đã nhận, kể cả op chưa diễn).
  async function send(task) {
    const gen = st.gen;
    try {
      if (task.ch) task.ops = [manual(st.server.edit, task.ch).op];
      task.sending = true;
      const res = await fetch(`${st.url}/ops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: task.ops, by: "user" }),
      });
      const data = await res.json().catch(() => ({}));
      task.sending = false;
      if (!res.ok) throw new Error((typeof data.detail === "string" && data.detail) || `HTTP ${res.status}`);
      if (gen !== st.gen) return;
      const rev = Number(data.rev) || 0;
      for (let r = rev - task.ops.length + 1; r <= rev; r++) st.mine.set(r, task.kind || "user");
      task.rev = rev;
      if (data.clips && rev > st.server.rev) st.server = { edit: data, rev }; // trả lời POST là bản server sau thao tác này
      if (rev <= st.rev) (st.local = st.local.filter((l) => l !== task)), repaint();
    } catch (err) {
      if (gen !== st.gen) return;
      window.EmBongUI?.showToast(`Sửa tay lỗi: ${err.message}`, true);
      st.local = st.local.filter((l) => l !== task);
      repaint();
    }
  }

  // what: một thay đổi tay {track, index, …} cho manual(), hoặc mảng op gửi thẳng (undo / redo).
  // Gửi ngay (nối tiếp sau lần gửi tay trước), không chờ con trỏ agent diễn xong.
  function submit(what, kind) {
    if (!st.url || !st.edit) return;
    const task = Array.isArray(what) ? { ops: what, kind } : { ch: what, kind };
    st.local.push(task);
    repaint();
    st.chain = st.chain.then(() => send(task));
  }

  // ---------- sửa tay ----------
  function edges(skip) {
    const out = [st.t];
    const E = st.edit || {};
    ["captions", "texts", "fx"].forEach((k) => (E[k] || []).forEach((it, i) => (skip && skip.key === k && skip.i === i) || out.push(it.t0, it.t1)));
    layout(E).clips.forEach((c) => out.push(c.t0, c.t1));
    return out;
  }
  const KEY = { cap: "captions", txt: "texts", fx: "fx" };
  function snapT(t, k, i) {
    if (!st.magnet) return frame(t);
    const near = edges({ key: KEY[k], i }).find((e) => Math.abs(x(e) - x(t)) <= 6);
    return frame(near ?? t);
  }

  function startDrag(e, target) {
    const k = target.dataset.k;
    const i = Number(target.dataset.i);
    const edge = e.target.closest(".eg");
    const mode = edge ? (edge.classList.contains("r") ? "r" : "l") : "move";
    const item = k === "vid" ? layout(st.edit).clips[i] : (st.edit[KEY[k]] || [])[i];
    if (!item) return;
    const x0 = e.clientX;
    const l0 = parseFloat(target.style.left);
    const w0 = target.offsetWidth;
    let moved = false;
    let ch = null;
    st.sel = { track: k, index: i };
    document.querySelectorAll("#paTlTracks .tc.sel").forEach((n) => n.classList.remove("sel"));
    target.classList.add("sel");
    $("#btnTlDel").disabled = false;
    const onMove = (ev) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 3) return;
      moved = true;
      target.classList.add("dragging");
      if (mode === "r") {
        const t1 = snapT(item.t1 + dx / st.pps, k, i);
        target.style.width = `${Math.max(6, x(t1) - l0)}px`;
        ch = { track: k, index: i, t1 };
        tip(`${t1.toFixed(2).replace(".", ",")} s`, x(t1));
      } else if (mode === "l") {
        const t0 = snapT(item.t0 + dx / st.pps, k, i);
        target.style.left = `${x(t0)}px`;
        target.style.width = `${Math.max(6, l0 + w0 - x(t0))}px`;
        ch = { track: k, index: i, t0 };
        tip(`${t0.toFixed(2).replace(".", ",")} s`, x(t0));
      } else if (k === "vid") {
        target.style.transform = `translate3d(${dx}px,0,0)`;
        const mid = item.t0 + (item.t1 - item.t0) / 2 + dx / st.pps;
        const to = layout(st.edit).clips.filter((c) => c.i !== i && c.t0 + (c.t1 - c.t0) / 2 < mid).length;
        ch = to !== i ? { track: k, index: i, to } : null;
      } else {
        const t0 = snapT(item.t0 + dx / st.pps, k, i);
        target.style.left = `${x(t0)}px`;
        ch = { track: k, index: i, t0, t1: t0 + (item.t1 - item.t0) };
        tip(`${t0.toFixed(2).replace(".", ",")} s`, x(t0));
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      target.classList.remove("dragging");
      tip("");
      if (!moved) return;
      if (!ch) return paint();
      submit(ch);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function editText(target) {
    const k = target.dataset.k;
    const i = Number(target.dataset.i);
    const item = (st.edit[KEY[k]] || [])[i];
    if (!item || (k !== "cap" && k !== "txt")) return;
    const input = document.createElement("input");
    input.className = "tl-edit";
    input.value = item.text;
    input.style.left = target.style.left;
    input.style.width = `${Math.max(140, target.offsetWidth)}px`;
    target.parentElement.appendChild(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      input.remove();
      if (!ok || !text || text === item.text) return;
      submit({ track: k, index: i, text });
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") e.preventDefault(), finish(true);
      if (e.key === "Escape") finish(false);
      e.stopPropagation();
    });
    input.addEventListener("blur", () => finish(true));
  }

  function removeSel() {
    if (!st.sel || !st.edit) return;
    const ch = { ...st.sel, remove: true };
    st.sel = null;
    submit(ch);
  }

  function split() {
    const a = activeAt(st.edit, st.t);
    if (!a.clip || st.t - a.clip.t0 < MIN_KEEP || a.clip.t1 - st.t < MIN_KEEP) return window.EmBongUI?.showToast("Đặt đầu phát vào giữa một clip để tách", true);
    submit({ track: "vid", index: a.clip.i, split: st.t });
  }

  function bind() {
    const tracks = $("#paTlTracks");
    tracks.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest(".tl-edit")) return;
      const target = e.target.closest(".tc[data-k]");
      if (target && st.edit) return e.preventDefault(), startDrag(e, target);
      if (st.sel) (st.sel = null), paint();
      const r = tracks.getBoundingClientRect();
      seek(tAt(e.clientX - r.left));
    });
    tracks.addEventListener("dblclick", (e) => {
      const target = e.target.closest(".tc[data-k]");
      if (target) editText(target);
    });
    $("#btnTlUndo").addEventListener("click", () => submit([{ op: "undo" }]));
    $("#btnTlRedo").addEventListener("click", () => {
      const op = st.redo.pop();
      if (op) submit([op], "redo");
      $("#btnTlRedo").disabled = !st.redo.length;
    });
    $("#btnTlSplit").addEventListener("click", split);
    $("#btnTlDel").addEventListener("click", removeSel);
    $("#btnTlMagnet").addEventListener("click", (e) => {
      st.magnet = !st.magnet;
      e.currentTarget.classList.toggle("is-active", st.magnet);
    });
    $("#paTlSpeed").addEventListener("click", (e) => {
      const b = e.target.closest("[data-speed]");
      if (!b) return;
      st.speed = b.dataset.speed === "skip" ? "skip" : Number(b.dataset.speed);
      localStorage.setItem("pa.cursorSpeed", String(st.speed));
      paintSpeed();
      if (st.speed === "skip") cursorEl().classList.add("hidden");
    });
    $("#paTlZoom").addEventListener("input", (e) => {
      const box = $("#paTlScroll");
      const center = tAt(box.scrollLeft + box.clientWidth / 2);
      st.zoom = Number(e.target.value) || 1;
      paint();
      box.scrollLeft = Math.max(0, x(center) - box.clientWidth / 2);
    });
    document.addEventListener("keydown", (e) => {
      if (!visible() || !st.sel || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
      if (e.key === "Delete" || e.key === "Backspace") e.preventDefault(), removeSel();
    });
    $("#btnLivePlay").addEventListener("click", () => play(!st.playing));
    $("#btnLiveStart").addEventListener("click", () => seek(0));
    $("#btnLiveEnd").addEventListener("click", () => seek(total()));
    const v = $("#paLive");
    v.addEventListener("loadedmetadata", () => {
      if (pendingSeek != null) v.currentTime = pendingSeek;
      pendingSeek = null;
    });
    window.addEventListener("resize", () => st.edit && paint());
    paintSpeed();
  }

  function paintSpeed() {
    document.querySelectorAll("#paTlSpeed [data-speed]").forEach((b) => b.classList.toggle("is-active", b.dataset.speed === String(st.speed)));
  }

  // ---------- cổng cho post-agent.js ----------
  function load(edit, opts = {}) {
    play(false);
    const rev = (edit && edit.rev) || 0;
    Object.assign(st, { gen: st.gen + 1, edit: edit || null, base: edit || null, rev, server: { edit: edit || null, rev }, local: [], t: 0, sel: null, plan: [], queue: [], mine: new Map(), hist: [], redo: [] });
    if (opts.url !== undefined) st.url = opts.url;
    if (opts.mediaDir !== undefined) st.mediaDir = opts.mediaDir;
    $("#paLive").dataset.src = "";
    paint();
    showFrame();
  }

  function onOp(data) {
    if (!data || !data.edit) return;
    if (!st.edit) return load(data.edit);
    const rev = Number(data.rev) || 0;
    if (rev > st.server.rev) st.server = { edit: data.edit, rev };
    // sự kiện của lần gửi tay đang chờ trả lời (server phát trước khi trả): ghi rev ngay để không đè thao tác hai lần
    const mine = data.by === "user" && st.local.find((l) => l.sending);
    if (mine) mine.rev = Math.max(mine.rev || 0, rev);
    enqueue(st.queue, { rev, op: data.op, edit: data.edit, by: data.by });
    pump();
  }

  // Kế hoạch từ say / step: [{track: txt|cap|fx|vid|au, t0, t1, label}] vẽ viền đứt tới khi agent áp thao tác trùng chỗ.
  function setPlan(items) {
    st.plan = (Array.isArray(items) ? items : []).filter((p) => p && TRACKS.some(([k]) => k === p.track) && p.t1 > p.t0);
    paint();
  }

  // post-agent gọi mỗi lần vẽ chế độ Hiện: chỉ vẽ lại khi bề rộng đổi (lúc tab vừa hiện), không cắt ngang con trỏ đang diễn.
  let lastW = -1;
  function refresh() {
    const w = $("#paTlScroll")?.clientWidth || 0;
    if (move || w === lastW) return;
    lastW = w;
    paint();
  }

  window.PostTimeline = { load, onOp, setPlan, paint: refresh, seek, x, state: st, hasEdit: () => Boolean(st.edit) };
  document.addEventListener("DOMContentLoaded", () => {
    if (!$("#paTl")) return;
    bind();
    paint();
  });
})();
