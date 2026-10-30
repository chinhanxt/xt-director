"use strict";
/* #154: kéo thả / đổi cỡ / xoay hiệu ứng, chữ, lớp chồng ngay trên khung xem trước như CapCut.
   Lớp DOM phủ trên <hyperframes-player> (#paPlayerCard .vframe), toạ độ theo tỉ lệ khung 0–1: box = {x, y (tâm), w, h, rot}.
   Bấm mục đang hiện ở mốc đầu phát → khung chọn có tay cầm; kéo = dời (gióng tâm / mép, hít vào giữa), góc = đổi cỡ giữ tỉ lệ
   (Shift tự do), tay cầm tròn trên = xoay. Thả tay gửi đúng một *.update {box} qua PostTimeline.change (hoàn tác được).
   Chọn bên này thì khối trên timeline sáng (PostTimeline.select); Delete xoá, mũi tên dịch 1 % (Shift 5 %). */
(() => {
  const W = 1080;
  const H = 1920;
  const SNAP_PX = 6;
  const TEXT_W = { band: 930 / W, plain: 860 / W }; // post_hf.TEXT_W
  const TEXT_Y = { "top-band": 518 / H, top: 0.15, center: 0.47, bottom: 0.57 }; // placement.TEXT_Y
  const KIND = { fx: "fx", txt: "texts", ov: "overlays" };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const r3 = (v) => Math.round(v * 1000) / 1000;

  // ---------- phần thuần (test/post-canvas.test.js) ----------
  // Chỗ hiện tại của một mục: box đã đặt, không có thì chỗ mặc định (khối: box trong library.json; chữ: theo pos như
  // post_hf; lớp chồng: x, y, w + cao theo tỉ lệ ảnh). null = không đặt được (hiệu ứng toàn khung).
  // #174: hiệu ứng có keys: box ở mốc at.t (at = {t, cuts}).
  function boxOf(k, item, lib, measured, at) {
    if (!item) return null;
    if (k === "fx") {
      const meta = (lib || []).find((it) => it.tab === "hieu-ung" && it.block === item.block);
      if (!meta || meta.fullframe || !meta.box) return null;
      if (item.keys && item.keys.length && at) return keyBox(item.keys, at.t, at.cuts);
      return item.box ? { rot: 0, ...item.box } : { ...meta.box, rot: 0 };
    }
    if (item.box) return { rot: 0, ...item.box };
    if (measured) return { ...measured, rot: 0 };
    if (k === "ov") return { x: item.x ?? 0.5, y: item.y ?? 0.5, w: item.w ?? 0.4, h: r3((item.w ?? 0.4) * (W / H)), rot: item.rot || 0 };
    const role = (item.style && item.style.role) || (item.pos === "top" ? "hook" : "");
    let pos = ["top", "center", "middle", "bottom"].includes(item.pos) ? item.pos : role === "hook" ? "top" : role === "cta" ? "bottom" : "center";
    if (pos === "middle") pos = "center";
    const band = role === "hook" && pos === "top";
    return { x: 0.5, y: r3(TEXT_Y[band ? "top-band" : pos]), w: r3(band ? TEXT_W.band : TEXT_W.plain), h: role === "hook" ? 0.12 : 0.06, rot: 0 };
  }

  // #174: box theo keys ở mốc t, như post_hf.box_at: hai key cùng cảnh thì trượt đều; chỗ nối clip (cuts) ở giữa thì
  // giữ key trước tới chỗ nối rồi nhảy; key cut thì nhảy ở mốc của nó. Trước key đầu: key đầu.
  function keyBox(keys, t, cuts) {
    const ks = [...keys].sort((a, b) => a.t - b.t);
    let box = { rot: 0, ...ks[0].box };
    for (let n = 1; n < ks.length; n++) {
      const a = ks[n - 1];
      const b = ks[n];
      const jump = b.cut ? b.t : (cuts || []).find((c) => a.t < c && c <= b.t);
      const start = jump != null ? jump : b.t > a.t ? a.t : b.t;
      if (start > t + 1e-9) break;
      if (jump != null || b.t <= a.t) box = { rot: 0, ...b.box };
      else {
        const u = Math.min(1, (t - a.t) / (b.t - a.t));
        box = Object.fromEntries(["x", "y", "w", "h", "rot"].map((k) => [k, (a.box[k] || 0) + ((b.box[k] || 0) - (a.box[k] || 0)) * u]));
      }
    }
    return box;
  }

  // #174: kéo vòng có keys ở mốc t: đang đứng yên theo một key (giữ tới cảnh sau) thì sửa key đó, đang trượt giữa hai key
  // thì thêm key mới tại t.
  function withKey(keys, t, b, cuts) {
    const ks = [...keys].sort((a, c) => a.t - c.t);
    const g = Math.max(0, ks.reduce((n, k, i) => (k.t <= t + 1e-3 ? i : n), -1));
    const now = keyBox(ks, t, cuts);
    const held = ["x", "y", "w", "h"].every((k) => Math.abs(now[k] - ks[g].box[k]) < 1e-6);
    if (held) return ks.map((k, i) => (i === g ? { ...k, box: b } : k));
    return [...ks, { t: r3(t), box: b }].sort((a, c) => a.t - c.t);
  }

  // điểm p (tỉ lệ khung) nằm trong box đã xoay?
  function inside(b, p) {
    const a = (-b.rot * Math.PI) / 180;
    const dx = (p.x - b.x) * W;
    const dy = (p.y - b.y) * H;
    const lx = dx * Math.cos(a) - dy * Math.sin(a);
    const ly = dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(lx) <= (b.w * W) / 2 && Math.abs(ly) <= (b.h * H) / 2;
  }

  // Hút vào giữa / mép khung khi gần (tol theo tỉ lệ khung). Trả {box, gx: [x gióng], gy: [y gióng]}.
  function snap(b, tolX, tolY) {
    const out = { ...b };
    const gx = [];
    const gy = [];
    const try1 = (val, targets, tol, set, guides) => {
      for (const [edge, line] of targets) {
        if (Math.abs(val - edge) <= tol) return set(edge - val), guides.push(line), true;
      }
      return false;
    };
    const hw = b.w / 2;
    const hh = b.h / 2;
    try1(b.x, [[0.5, 0.5]], tolX, (d) => (out.x += d), gx) ||
      try1(b.x - hw, [[0, 0]], tolX, (d) => (out.x += d), gx) ||
      try1(b.x + hw, [[1, 1]], tolX, (d) => (out.x += d), gx);
    try1(b.y, [[0.5, 0.5]], tolY, (d) => (out.y += d), gy) ||
      try1(b.y - hh, [[0, 0]], tolY, (d) => (out.y += d), gy) ||
      try1(b.y + hh, [[1, 1]], tolY, (d) => (out.y += d), gy);
    return { box: out, gx, gy };
  }

  // Kéo góc: đổi cỡ quanh tâm. p0 / p = điểm bấm / điểm hiện tại (tỉ lệ khung); free (Shift) = không giữ tỉ lệ.
  function resize(b, p0, p, free) {
    const a = (-b.rot * Math.PI) / 180;
    const local = (q) => {
      const dx = (q.x - b.x) * W;
      const dy = (q.y - b.y) * H;
      return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
    };
    const l0 = local(p0);
    const l1 = local(p);
    if (free) return { ...b, w: r3(clamp((2 * Math.abs(l1.x)) / W, 0.02, 1.5)), h: r3(clamp((2 * Math.abs(l1.y)) / H, 0.02, 1.5)) };
    const k = Math.hypot(l1.x, l1.y) / Math.max(1, Math.hypot(l0.x, l0.y));
    const lim = Math.min(1.5 / b.w, 1.5 / b.h);
    const kk = clamp(k, Math.max(0.02 / b.w, 0.02 / b.h), lim);
    return { ...b, w: r3(b.w * kk), h: r3(b.h * kk) };
  }

  // Tay cầm xoay: góc từ tâm tới con trỏ (0 = thẳng lên), hít về 0 / ±90 / 180 trong 4°
  function rotateTo(b, p) {
    let deg = (Math.atan2((p.y - b.y) * H, (p.x - b.x) * W) * 180) / Math.PI + 90;
    if (deg > 180) deg -= 360;
    for (const s of [-180, -90, 0, 90, 180]) if (Math.abs(deg - s) <= 4) deg = s;
    return { ...b, rot: Math.round(deg * 10) / 10 };
  }

  const tidy = (b) => ({ x: r3(clamp(b.x, 0, 1)), y: r3(clamp(b.y, 0, 1)), w: r3(clamp(b.w, 0.02, 1.5)), h: r3(clamp(b.h, 0.02, 1.5)), rot: Math.round(clamp(b.rot || 0, -180, 180) * 10) / 10 });

  // thay đổi tay gửi PostTimeline.change: lớp chồng dùng x, y, w, rot (cao theo tỉ lệ ảnh), chữ / hiệu ứng dùng box
  // (#174: hiệu ứng có keys gửi keys đã sửa tại mốc at.t)
  function setOf(k, b, item, at) {
    if (k === "ov") return { x: b.x, y: b.y, w: r3(clamp(b.w, 0.05, 1)), rot: b.rot };
    if (k === "fx" && item && item.keys && item.keys.length && at) return { keys: withKey(item.keys, at.t, b, at.cuts) };
    return { box: b };
  }

  // Style của khối khi đặt theo box, như post_hf.fx_box_style (xem trước sống trong lúc kéo)
  function fxStyle(b, nat) {
    const f = (v) => String(Math.round(v * 1000) / 1000);
    return `position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 4; pointer-events: none; transform-origin: ${f(nat.x * 100)}% ${f(nat.y * 100)}%; transform: translate(${f((b.x - nat.x) * 100)}%, ${f((b.y - nat.y) * 100)}%) rotate(${f(b.rot)}deg) scale(${f(b.w / nat.w)}, ${f(b.h / nat.h)})`;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { boxOf, keyBox, withKey, inside, snap, resize, rotateTo, tidy, setOf, fxStyle };
    return;
  }

  // ==================== UI ====================
  const $ = (s) => document.querySelector(s);
  const T = () => window.PostTimeline;
  const lib = () => window.PostLibrary?.state?.lib?.items || [];
  const st = { drag: null, live: null }; // live = {k, i, box} đang kéo (vẽ theo box này, không theo edit)
  // #174: mốc đầu phát + chỗ nối clip (keys nhảy ở đó)
  const now = () => ({ t: T().state.t, cuts: (T().layout().clips || []).slice(1).map((c) => c.t0) });

  function layer() {
    let c = $("#paCanvas");
    const frame = $("#paPlayerCard .vframe");
    if (!c && frame) {
      frame.insertAdjacentHTML("beforeend", `<div class="pv-canvas" id="paCanvas" aria-label="Khung đặt vị trí"><span class="pc-guide v hidden"></span><span class="pc-guide h hidden"></span><div class="pc-sel hidden" id="paCanvasSel"><i class="pc-rot" data-h="rot" title="Xoay"></i><i class="pc-h nw" data-h="nw"></i><i class="pc-h ne" data-h="ne"></i><i class="pc-h sw" data-h="sw"></i><i class="pc-h se" data-h="se"></i></div></div>`);
      c = $("#paCanvas");
      bind(c);
    }
    return c;
  }

  // tài liệu bên trong player (cùng nguồn): đo chữ / lớp chồng thật, áp box sống lúc kéo
  function doc() {
    try {
      return T().player()?.iframeElement?.contentDocument || null;
    } catch {
      return null;
    }
  }

  function measure(k, i) {
    if (k === "fx") return null;
    const d = doc();
    const el = d && d.getElementById(k === "txt" ? `txt-${i}` : `ov-${i}`);
    const root = d && d.getElementById("root");
    if (!el || !root) return null;
    const R = root.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!R.width || !r.width || !r.height) return null;
    return { x: r3((r.left + r.width / 2 - R.left) / R.width), y: r3((r.top + r.height / 2 - R.top) / R.height), w: r3(r.width / R.width), h: r3(r.height / R.height) };
  }

  // mục đặt được đang hiện ở mốc đầu phát, thứ tự vẽ dưới → trên (lớp chồng, chữ, hiệu ứng: như composition)
  function shown() {
    const S = T().state;
    const E = S.edit;
    if (!E) return [];
    const t = S.t;
    const off = new Set((E.tracks || []).filter((x) => x.muted && x.kind !== "audio").map((x) => x.id));
    const out = [];
    const on = (it) => it.t0 - 1e-3 <= t && t < it.t1 && !off.has(it.track);
    (E.overlays || []).forEach((o, i) => on(o) && out.push({ k: "ov", i, item: o }));
    (E.texts || []).forEach((x, i) => on(x) && out.push({ k: "txt", i, item: x }));
    // hiệu ứng theo thứ tự vẽ của post_hf.fx_order: track dưới trước, trong track dòng dưới trước (dòng trên đè lên)
    const fxTracks = (E.tracks || []).filter((x) => x.kind === "fx").map((x) => x.id);
    const rank = [];
    (fxTracks.length ? fxTracks : [""]).forEach((tid, n) => {
      const mine = (E.fx || []).map((f, i) => ({ f, i })).filter(({ f }) => (f.track || fxTracks[0] || "") === tid);
      const L = T().lanes(mine.map(({ f }) => f));
      mine.forEach(({ i }, j) => (rank[i] = [-n, -L.lane[j], i]));
    });
    (E.fx || []).map((f, i) => ({ f, i })).filter(({ i }) => rank[i]).sort((a, b) => {
      const x = rank[a.i];
      const y = rank[b.i];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    }).forEach(({ f, i }) => on(f) && out.push({ k: "fx", i, item: f }));
    const at = now();
    return out.map((s) => ({ ...s, box: boxOf(s.k, s.item, lib(), s.item.box ? null : measure(s.k, s.i), at) })).filter((s) => s.box);
  }

  const rect = () => layer().getBoundingClientRect();
  const at = (e) => {
    const R = rect();
    return { x: (e.clientX - R.left) / R.width, y: (e.clientY - R.top) / R.height };
  };

  function drawBox(b) {
    const sel = $("#paCanvasSel");
    const R = rect();
    sel.style.left = `${(b.x - b.w / 2) * R.width}px`;
    sel.style.top = `${(b.y - b.h / 2) * R.height}px`;
    sel.style.width = `${b.w * R.width}px`;
    sel.style.height = `${b.h * R.height}px`;
    sel.style.transform = b.rot ? `rotate(${b.rot}deg)` : "";
    sel.classList.remove("hidden");
  }

  function guides(gx, gy) {
    const R = rect();
    const v = $("#paCanvas .pc-guide.v");
    const h = $("#paCanvas .pc-guide.h");
    v.classList.toggle("hidden", !gx.length);
    h.classList.toggle("hidden", !gy.length);
    if (gx.length) v.style.left = `${gx[0] * R.width}px`;
    if (gy.length) h.style.top = `${gy[0] * R.height}px`;
  }

  function paint() {
    const c = layer();
    if (!c || !T()) return;
    const S = T().state;
    c.classList.toggle("on", Boolean(S.edit && (S.edit.clips || []).length));
    if (st.live) return drawBox(st.live.box);
    const sel = S.sel;
    const hit = sel && KIND[sel.track] && shown().find((s) => s.k === sel.track && s.i === sel.index);
    if (!hit) return $("#paCanvasSel").classList.add("hidden");
    drawBox(hit.box);
    $("#paCanvasSel").dataset.k = hit.k;
  }

  // áp box ngay vào khung đang thấy (không chờ server) — bản server tới sau thay đúng như vậy
  function applyLive(k, i, b, item) {
    const d = doc();
    if (!d) return;
    try {
      if (k === "fx") {
        const meta = lib().find((it) => it.tab === "hieu-ung" && it.block === item.block);
        const el = d.getElementById(`fxbox-${i}`) || d.getElementById(`fx-${i}`);
        if (el && meta && meta.box) el.style.cssText = fxStyle(b, meta.box);
      } else if (k === "txt") {
        const el = d.getElementById(`txt-${i}`);
        if (!el) return;
        const base = el.classList.contains("hookband") ? 930 : 860;
        Object.assign(el.style, { left: `${b.x * W}px`, top: `${b.y * H}px`, bottom: "auto", width: `${base}px`, transform: `translate(-50%, -50%) rotate(${b.rot}deg) scale(${(b.w * W) / base})` });
      } else {
        const el = d.getElementById(`ov-${i}`);
        if (el) Object.assign(el.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, transform: `translate(-50%, -50%) rotate(${b.rot}deg)` });
      }
    } catch {
      /* khung đang nạp lại: bỏ qua, bản server vẽ đúng */
    }
  }

  function commit(k, i, b) {
    const item = ((T().state.edit || {})[KIND[k]] || [])[i];
    const ok = T().change({ track: k, index: i, set: setOf(k, tidy(b), item, now()) });
    if (!ok) window.EmBongUI?.showToast("Agent đang thao tác, bấm Bỏ qua rồi sửa", true);
  }

  const trackLocked = (item) => Boolean(((T().state.edit || {}).tracks || []).find((x) => x.id === item.track && x.locked));

  function down(e) {
    if (e.button !== 0 || !T() || !T().state.edit || T().locked()) return;
    const p = at(e);
    const S = T().state;
    const list = shown();
    const handle = e.target.closest("[data-h]")?.dataset.h;
    let cur = S.sel && list.find((s) => s.k === S.sel.track && s.i === S.sel.index);
    if (!handle && !(cur && inside(cur.box, p))) {
      cur = [...list].reverse().find((s) => inside(s.box, p)) || null; // mục trên cùng dưới con trỏ
      T().select(cur ? { track: cur.k, index: cur.i } : null);
    }
    if (!cur) return;
    e.preventDefault();
    if (trackLocked(cur.item)) return;
    const mode = handle === "rot" ? "rot" : handle ? "size" : "move";
    st.drag = { mode, s: cur, p0: p, b0: cur.box, moved: false };
    layer().setPointerCapture(e.pointerId);
  }

  function move(e) {
    const d = st.drag;
    if (!d) return;
    const p = at(e);
    const R = rect();
    if (!d.moved && Math.hypot((p.x - d.p0.x) * R.width, (p.y - d.p0.y) * R.height) < 3) return;
    d.moved = true;
    let b = d.b0;
    let gx = [];
    let gy = [];
    if (d.mode === "move") {
      const sn = snap({ ...b, x: b.x + p.x - d.p0.x, y: b.y + p.y - d.p0.y }, SNAP_PX / R.width, SNAP_PX / R.height);
      ({ box: b, gx, gy } = sn);
    } else if (d.mode === "size") b = resize(b, d.p0, p, e.shiftKey);
    else b = rotateTo(b, p);
    st.live = { k: d.s.k, i: d.s.i, box: b };
    guides(gx, gy);
    drawBox(b);
    applyLive(d.s.k, d.s.i, b, d.s.item);
  }

  function up() {
    const d = st.drag;
    st.drag = null;
    guides([], []);
    if (!d) return;
    const live = st.live;
    st.live = null;
    if (d.moved && live) commit(d.s.k, d.s.i, live.box);
    paint();
  }

  function key(e) {
    const S = T() && T().state;
    if (!S || !S.sel || !KIND[S.sel.track] || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
    if ($("#postAgent")?.dataset.mode !== "hien" || !$("#view-post")?.classList.contains("active")) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir || T().locked()) return;
    const cur = shown().find((s) => s.k === S.sel.track && s.i === S.sel.index);
    if (!cur || trackLocked(cur.item)) return;
    e.preventDefault();
    commit(cur.k, cur.i, { ...cur.box, x: cur.box.x + dir[0] * step, y: cur.box.y + dir[1] * step });
  }

  function bind(c) {
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!$("#paPlayerCard")) return;
    layer();
    document.addEventListener("keydown", key);
    window.addEventListener("resize", paint);
  });
  // #154: điểm con trỏ agent trên khung xem trước cho một op có box: từ tâm chỗ cũ tới tâm chỗ mới (toạ độ so với base)
  function points(edit, op, base) {
    const c = layer();
    if (!c || !edit) return null;
    const R = c.getBoundingClientRect();
    if (!R.width) return null;
    const m = String(op.op || "").match(/^(fx|text|overlay)\.(add|update)$/);
    if (!m) return null;
    const k = { fx: "fx", text: "txt", overlay: "ov" }[m[1]];
    const old = m[2] === "update" ? boxOf(k, (edit[KIND[k]] || [])[op.index], lib()) : null;
    const nb = op.box;
    const pt = (b) => ({ x: R.left + b.x * R.width - base.left, y: R.top + b.y * R.height - base.top });
    return { from: pt(old || { x: 0.5, y: 0.5 }), to: pt(nb) };
  }

  window.PostCanvas = { paint, shown, points, state: st };
})();
