"use strict";
/* Tạo ảnh (#124): ảnh đầu vào theo vai trò, mẫu ảnh, AI viết prompt, tạo song song bằng agy qua FlowFit /api/images,
   thẻ tiến độ từng ảnh, Kho ảnh ẩn / hiện (nhớ trạng thái), "Dùng cho Sản xuất" gắn ảnh vào luồng đang chọn.
   Mockup chinhan duyệt 29/10: docs/mockups/tao-anh.html (10–10f).
   #134: bước 1 chọn mẫu (ảnh mẫu thật desktop/assets/thumbs/img-<id>.webp), bước 2 chỉ hiện ô ảnh mẫu đó dùng
   (front matter needs / optional + số tối đa, GET /api/images/templates). */
(() => {
  // Thứ tự ô = thứ tự ảnh gửi AI (Reference image N). Mã vai trò khớp flowfit/image_gen.py ROLES.
  const ROLES = [
    { k: "char", nm: "Nhân vật / Người mẫu", short: "Nhân vật", ic: "user-round", cls: "r-model", max: 1, sub: "1 ảnh · bắt buộc khi mẫu có người" },
    { k: "outfit", nm: "Trang phục", short: "Trang phục", ic: "shirt", cls: "r-outfit", max: 3, sub: "1–3 ảnh · ảnh đồ hoặc người khác mặc" },
    { k: "prod", nm: "Sản phẩm chính", short: "Sản phẩm", ic: "package", cls: "r-prod", max: 2, sub: "1–2 ảnh" },
    { k: "acc", nm: "Phụ kiện", short: "Phụ kiện", ic: "gem", cls: "r-acc", max: 4, sub: "0–4 · túi, giày, kính, trang sức, mũ" },
    { k: "bg", nm: "Bối cảnh / Phong cách", short: "Bối cảnh", ic: "palette", cls: "r-bg", max: 2, sub: "0–2 · tùy chọn" },
  ];
  const R = Object.fromEntries(ROLES.map((r) => [r.k, r]));
  const GROUPS = [
    { k: "video", nm: "Cho video", ic: "film" },
    { k: "san-pham", nm: "Sản phẩm", ic: "package" },
    { k: "quang-cao", nm: "Quảng cáo", ic: "send" },
  ];
  const ASPECTS = ["16:9", "9:16", "1:1", "4:5"];

  const emptyZones = () => Object.fromEntries(ROLES.map((r) => [r.k, []]));

  function orderInputs(zones) {
    const out = [];
    for (const r of ROLES)
      for (const it of zones[r.k] || [])
        out.push(r.k === "outfit" ? { role: r.k, path: it.path, mode: it.mode === "worn" ? "worn" : "product" } : { role: r.k, path: it.path });
    return out;
  }

  // Ảnh kèm số thứ tự gửi AI (để vẽ số trên ảnh, ô kết quả)
  function numbered(zones) {
    let n = 0;
    const out = [];
    for (const r of ROLES) for (const it of zones[r.k] || []) out.push({ ...it, role: r.k, n: ++n });
    return out;
  }

  const filledRoles = (zones) => new Set(ROLES.filter((r) => (zones[r.k] || []).length).map((r) => r.k));

  // Ô ảnh của mẫu (#134): vai trò trong needs (bắt buộc) + optional (tùy chọn), số tối đa theo mẫu, theo thứ tự ROLES
  function slotsOf(tpl) {
    if (!tpl) return [];
    const needs = tpl.needs || [];
    const use = new Set([...needs, ...(tpl.optional || [])]);
    return ROLES.filter((r) => use.has(r.k)).map((r) => ({ ...r, max: tpl.max?.[r.k] ?? r.max, req: needs.includes(r.k) }));
  }

  const slotSub = (s) => (s.req ? `bắt buộc · cần ${s.max > 1 ? `1–${s.max}` : "1"} ảnh` : `tùy chọn · 0–${s.max} ảnh`);

  // Đổi mẫu: giữ ảnh ở ô trùng vai trò (cắt bớt theo số tối đa mới), bỏ ảnh ở ô mẫu mới không dùng
  function fitZones(zones, tpl) {
    const max = new Map(slotsOf(tpl).map((x) => [x.k, x.max]));
    const out = emptyZones();
    const dropped = [];
    const trimmed = [];
    for (const r of ROLES) {
      const items = zones[r.k] || [];
      if (!items.length) continue;
      if (!max.has(r.k)) {
        dropped.push(r.short);
        continue;
      }
      out[r.k] = items.slice(0, max.get(r.k));
      if (items.length > max.get(r.k)) trimmed.push(`${max.get(r.k)} ảnh ${r.short.toLowerCase()}`);
    }
    return { zones: out, dropped, trimmed };
  }

  const fitNote = ({ dropped, trimmed }) =>
    [
      dropped.length ? `Mẫu này không dùng ảnh ${dropped.map((x) => x.toLowerCase()).join(", ")}, đã bỏ ra` : "",
      trimmed.length ? `Mẫu này nhận tối đa ${trimmed.join(", ")}, đã bỏ bớt` : "",
    ]
      .filter(Boolean)
      .join(". ");

  const thumbOf = (id) => `/assets/thumbs/img-${id}.webp`;

  function promptBody({ zones, tpl, note, aspect, count, sensitive }) {
    return {
      ...(tpl ? { template: tpl } : {}),
      inputs: orderInputs(zones),
      note: String(note || "").trim(),
      ...(aspect ? { aspect } : {}),
      count: Number(count) || 1,
      ...(sensitive ? { sensitive: true } : {}), // tắt thì body y như chưa có công tắc
    };
  }

  // Bảng "Ảnh N · vai trò · lấy gì": ảnh liền nhau cùng vai trò, cùng ý gộp thành "5–7"
  function roleRows(roles) {
    const rows = [];
    for (const r of roles || []) {
      const last = rows[rows.length - 1];
      if (last && last.role === r.role && last.take === r.take && last.to === r.n - 1) last.to = r.n;
      else rows.push({ from: r.n, to: r.n, role: r.role, take: r.take, ok: r.ok });
    }
    return rows.map((x) => ({ ...x, label: x.from === x.to ? String(x.from) : `${x.from}–${x.to}` }));
  }

  const missingRoles = (tpl, roles) => (tpl?.needs || []).filter((k) => !roles.has(k)).map((k) => R[k]?.short || k);

  // "Dùng cho Sản xuất": ảnh sản phẩm / quảng cáo vào ô Sản phẩm, khung đầu vào ô khung đầu, còn lại ô Nhân vật
  function useSlot(templateId, byId) {
    const t = byId?.[templateId];
    if (templateId === "frame") return "referenceImage";
    if (t && (t.group === "san-pham" || t.group === "quang-cao")) return "productImage";
    return "characterImage";
  }

  function filterLib(items, { filter, q, sort }, names = {}) {
    const needle = String(q || "").trim().toLowerCase();
    const out = (items || []).filter(
      (x) =>
        (filter === "all" || !filter || x.template === filter) &&
        (!needle || `${x.summary_vi || ""} ${x.prompt || ""} ${names[x.template] || ""}`.toLowerCase().includes(needle))
    );
    return out.sort((a, b) => (sort === "old" ? a.created - b.created : b.created - a.created));
  }

  // Sự kiện step của FlowFit → trạng thái thẻ ảnh (#142: phase write | gen | check | fallback; sự kiện cũ không có phase).
  function stepState(d) {
    const phase = d.phase || (/Tự kiểm/.test(d.text || "") ? "check" : "gen");
    const st = phase === "check" ? "check" : phase === "fallback" ? "fb" : "gen";
    const label = st === "check" ? "Đang tự kiểm…" : st === "fb" ? `Đang vẽ lại · lùi bậc ${d.fallback || 1}` : "Đang vẽ…";
    return { st, label, text: d.text || "", fallback: d.fallback || 0, error: d.error || "" };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { ROLES, GROUPS, ASPECTS, orderInputs, numbered, slotsOf, slotSub, fitZones, fitNote, thumbOf, promptBody, roleRows, missingRoles, useSlot, filterLib, stepState };
    return;
  }

  // ==================== UI ====================
  const API = "/flowfit/api/images";
  const $ = (sel) => document.querySelector(sel);
  const ic = (name, cls) => `<i data-lucide="${name}"${cls ? ` class="${cls}"` : ""}></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const toast = (msg, err) => ui()?.showToast(msg, err);
  const fileUrl = (p) => (String(p || "").startsWith("/files/") ? `/flowfit${p}` : p);
  const LIB_KEY = "embong_img_lib_open";
  const RUN_KEY = "embong_img_run";
  const SKIP_CHECK_KEY = "embong_img_skip_check"; // #152: công tắc "Bỏ tự kiểm", nhớ lựa chọn
  const EST_SEC = 90; // chạy thật 29/10: 88–235 s một ảnh; ước lượng cho thanh tiến độ

  const st = {
    zones: emptyZones(),
    templates: [],
    byId: {},
    tpl: null,
    tplTab: "video",
    note: "",
    ai: true,
    aipOpen: true,
    written: null, // kết quả /prompt
    promptText: "",
    promptEdited: false,
    writing: false,
    writeErr: "",
    writeSeq: 0,
    aspect: "",
    count: 1,
    sensitive: false,
    skipCheck: localStorage.getItem(SKIP_CHECK_KEY) === "1",
    writeStage: "", // #152: tiến độ AI viết prompt (đang xem ảnh / đang viết)
    writeStarted: 0,
    writeStopped: false,
    lib: [],
    filter: "all",
    q: "",
    sort: "new",
    libOpen: localStorage.getItem(LIB_KEY) !== "0",
    run: null,
    drawer: null,
    picker: null, // { tpl, cat, q }
    pick: null, // { src: "kol"|"lib", role }
    kols: [],
    media: [],
    agy: null,
    loaded: false,
    ff: true,
  };
  let writeTimer = 0;
  let writeCtl = null; // AbortController của lượt AI viết prompt đang chạy (nút Dừng)
  let writeClock = 0;
  let tick = 0;
  let es = null;

  async function api(url, opts = {}) {
    const isForm = opts.body instanceof FormData;
    const res = await fetch(url, {
      method: opts.method || "GET",
      headers: opts.body !== undefined && !isForm ? { "Content-Type": "application/json" } : {},
      body: opts.body === undefined || isForm ? opts.body : JSON.stringify(opts.body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const d = data.detail;
      const e = data.error?.message || (typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg).join("; ") : "");
      const err = new Error(e || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const tplName = (id) => (id === "import" ? "Ảnh nhập" : st.byId[id]?.name || id || "Ảnh");
  const curTpl = () => st.byId[st.tpl] || null;
  const curAspect = () => st.aspect || curTpl()?.aspect || "1:1";
  const ratioOf = (entry) => {
    const [w, h] = entry?.size || [];
    return w && h ? `${w} / ${h}` : (entry?.aspect || "1:1").replace(":", " / ");
  };
  const secText = (s) => {
    s = Math.round(Number(s) || 0);
    return s >= 60 ? `${Math.floor(s / 60)} phút ${s % 60} giây` : `${s} giây`;
  };
  const isToday = (t) => new Date((t || 0) * 1000).toDateString() === new Date().toDateString();

  // ảnh mẫu thật (#134): kết quả agy của đúng mẫu, tạo bằng flowfit/tools/make_thumbs.py images
  const pv = (k) => `<span class="pv shot"><img src="${thumbOf(k)}" alt="" loading="lazy" draggable="false" /></span>`;

  // ==================== 2. ẢNH ĐẦU VÀO ====================
  function srcMenu(role) {
    return `<div class="menu" role="menu" style="min-width:170px">
        <button class="menu-item" data-src="kol" data-role="${role}">${ic("contact-round")}<span>KOL</span></button>
        <button class="menu-item" data-src="lib" data-role="${role}">${ic("images")}<span>Thư viện / Kho ảnh</span></button>
        <button class="menu-item" data-src="pc" data-role="${role}">${ic("upload")}<span>Máy</span></button>
      </div>`;
  }

  const maxOf = (role) => slotsOf(curTpl()).find((x) => x.k === role)?.max || 0;

  function renderZones() {
    const t = curTpl();
    const slots = slotsOf(t);
    const nums = numbered(st.zones);
    let n = 0;
    $("#igZones").innerHTML = slots
      .map((r) => {
        const items = st.zones[r.k];
        const filled = items.length > 0;
        const cards = items
          .map((it, idx) => {
            n++;
            const th = `<div class="th" title="${esc(it.name || r.short)} · từ ${esc(it.src || "Máy")}"><img src="${esc(it.url)}" alt="" draggable="false" /><span class="no">${n}</span><button class="x" data-rm="${r.k}" data-idx="${idx}" title="Bỏ ảnh">${ic("x")}</button></div>`;
            if (r.k !== "outfit") return th;
            return `<div class="oitem">${th}<div class="omode" role="radiogroup" title="Ảnh này là gì?">
              <button class="${it.mode !== "worn" ? "on" : ""}" data-omode="product" data-idx="${idx}" title="Ảnh trải phẳng / treo móc: lấy đúng thiết kế">Ảnh sản phẩm</button>
              <button class="${it.mode === "worn" ? "on" : ""}" data-omode="worn" data-idx="${idx}" title="AI chỉ lấy trang phục, không lấy mặt người trong ảnh">Người khác mặc<em>chỉ lấy đồ</em></button>
            </div></div>`;
          })
          .join("");
        const add =
          items.length < r.max
            ? `<div class="menu-wrap">${
                filled
                  ? `<button class="zadd" data-menu-trigger title="Thêm ảnh ${r.short.toLowerCase()} · từ KOL, Thư viện, Máy">${ic("plus")}</button>`
                  : `<button class="zdrop" data-menu-trigger title="Thả ảnh vào đây hoặc bấm để chọn">${ic("plus")}<span>Thả hoặc chọn ảnh</span></button>`
              }${srcMenu(r.k)}</div>`
            : "";
        const mark = r.req ? `<span class="req${filled ? " ok" : ""}" title="Ô bắt buộc">*</span>` : "";
        return `<div class="zone ${filled ? "filled" : "empty"}${r.req ? " need" : ""}" data-zone="${r.k}">
          <div class="zl"><span class="role ${r.cls}">${ic(r.ic)}${r.short}</span>${mark}<span class="zc">${items.length}/${r.max}</span><small>${slotSub(r)}</small></div>
          <div class="zi">${cards}${add}</div>
        </div>`;
      })
      .join("");
    $("#igZones").classList.toggle("hidden", !t);
    $("#igSrcBtns").classList.toggle("hidden", !t);
    $("#igInCount").textContent = t ? `${nums.length} ảnh · ${slots.length} ô` : "";
    const miss = t ? missingRoles(t, filledRoles(st.zones)) : [];
    $("#igHint").innerHTML = !t
      ? `${ic("layout-template")}<span>Chọn mẫu ở bước 1, các ô ảnh mẫu đó cần sẽ hiện ở đây.</span>`
      : miss.length
        ? `${ic("info")}<span>Mẫu <b>${esc(t.name)}</b> cần ảnh <b>${esc(miss.join(", "))}</b>. Số trên ảnh là thứ tự AI đọc.</span>`
        : `${ic("check")}<span>Đủ ảnh bắt buộc cho mẫu <b>${esc(t.name)}</b>. Số trên ảnh là thứ tự AI đọc.</span>`;
  }

  function addInput(role, item) {
    const r = R[role];
    if (!r) return false;
    const max = maxOf(role);
    if (!max) {
      toast(curTpl() ? `Mẫu ${curTpl().name} không dùng ảnh ${r.short.toLowerCase()}` : "Chọn mẫu ảnh trước", true);
      return false;
    }
    if (st.zones[role].length >= max) {
      toast(`Ô ${r.short} đã đủ ${max} ảnh`, true);
      return false;
    }
    st.zones[role].push({ mode: role === "outfit" ? "product" : undefined, ...item, url: item.url || fileUrl(item.path) });
    st.promptEdited = false;
    inputsChanged();
    return true;
  }

  // #152: thả ảnh là AI mô tả ảnh ở nền (FlowFit cache theo băm ảnh + vai trò); lỗi thì bước viết prompt sẽ báo
  function describeInputs() {
    const inputs = orderInputs(st.zones);
    if (inputs.length) api(`${API}/describe`, { method: "POST", body: { inputs } }).catch(() => {});
  }

  function inputsChanged() {
    describeInputs();
    renderZones();
    renderTpl();
    renderOpts();
    queueWrite();
  }

  // ô nhận ảnh khi bấm nguồn ở tiêu đề bước 2: KOL vào Nhân vật nếu mẫu có ô đó, còn lại ô trống đầu tiên
  function firstFreeRole(src) {
    const slots = slotsOf(curTpl());
    const char = slots.find((x) => x.k === "char");
    if (src === "kol" && char && st.zones.char.length < char.max) return "char";
    return (slots.find((x) => st.zones[x.k].length < x.max) || slots[0])?.k || "";
  }

  async function uploadFile(file) {
    const fd = new FormData();
    fd.append("file", file, file.name || "anh.png");
    return (await api("/flowfit/api/uploads", { method: "POST", body: fd })).image;
  }

  async function addFiles(role, files) {
    for (const f of files) {
      if (!/^image\//.test(f.type || "") && !/\.(png|jpe?g|webp)$/i.test(f.name || "")) continue;
      if (st.zones[role].length >= maxOf(role)) {
        toast(maxOf(role) ? `Ô ${R[role].short} đã đủ ${maxOf(role)} ảnh` : "Chọn mẫu ảnh trước", true);
        break;
      }
      try {
        const path = await uploadFile(f);
        addInput(role, { path, name: f.name, src: "Máy" });
      } catch (err) {
        toast(err.status === 503 ? "Tạo ảnh cần dịch vụ FlowFit, hiện chưa chạy." : `Không tải được ảnh: ${err.message}`, true);
        return;
      }
    }
  }

  // ==================== 1. CHỌN MẪU ====================
  function renderTpl() {
    const box = $("#igTpl");
    if (!st.templates.length) {
      box.innerHTML = `<div class="sec-hd"><span class="stepn">1</span>Chọn mẫu</div><div class="hint-line">${ic("info")}<span>${st.ff ? "Đang tải mẫu ảnh…" : "Tạo ảnh cần dịch vụ FlowFit, hiện chưa chạy."}</span></div>`;
      return;
    }
    const list = st.templates.filter((x) => x.group === st.tplTab);
    box.innerHTML = `<div class="sec-hd"><span class="stepn">1</span>Chọn mẫu<span class="grow"></span>
        <div class="seg">${GROUPS.map((g) => `<button class="seg-btn ${g.k === st.tplTab ? "is-active" : ""}" data-tpl-tab="${g.k}">${g.nm}</button>`).join("")}</div>
        <button class="btn xs btn-ghost" data-open-picker title="Mở bảng chọn mẫu đầy đủ">${ic("layout-grid")}Tất cả ${st.templates.length}</button></div>
      <div class="tgrid">${list
        .map(
          (x) =>
            `<button class="tcard ${x.id === st.tpl ? "on" : ""}" data-tpl="${x.id}" title="${esc(x.desc)}"><span class="ok">${ic("check")}</span>${pv(x.id)}<span class="nm">${esc(x.name)}</span><span class="sub">${esc(x.needs.map((k) => R[k]?.short || k).join(" + "))} · ${esc(x.aspect)}</span></button>`
        )
        .join("")}</div>`;
  }

  function pickTemplate(id) {
    if (!st.byId[id]) return;
    if (id !== st.tpl) {
      const fit = fitZones(st.zones, st.byId[id]);
      st.zones = fit.zones;
      const note = fitNote(fit);
      if (note) toast(note);
      st.aspect = "";
      st.promptEdited = false;
    }
    st.tpl = id;
    st.tplTab = st.byId[id].group || st.tplTab;
    renderZones();
    renderTpl();
    renderOpts();
    queueWrite();
  }

  function renderPicker() {
    const box = $("#igOverlay");
    const p = st.picker;
    if (!p) return;
    const roles = filledRoles(st.zones);
    const q = p.q.trim().toLowerCase();
    const match = (t) => (p.cat === "all" || t.group === p.cat) && (!q || `${t.name} ${t.desc}`.toLowerCase().includes(q));
    const cnt = (g) => st.templates.filter((t) => t.group === g).length;
    const sel = st.byId[p.tpl];
    const selMiss = sel ? missingRoles(sel, roles) : [];
    box.innerHTML = `<div class="scrim" data-close-picker></div>
      <div class="tp-modal" role="dialog" aria-label="Chọn mẫu ảnh">
        <div class="hd">${ic("layout-template")}<b>Chọn mẫu ảnh</b><span class="muted-badge">${st.templates.length} mẫu</span>
          <label class="search">${ic("search")}<input class="input" id="igTplSearch" placeholder="Tìm mẫu: góc, lookbook, poster…" value="${esc(p.q)}" /></label>
          <button class="icon-btn sm" data-close-picker title="Đóng (Esc)">${ic("x")}</button></div>
        <nav class="tp-cats">
          <button class="${p.cat === "all" ? "on" : ""}" data-cat="all">${ic("layout-grid")}<span>Tất cả</span><small>${st.templates.length}</small></button>
          <span class="sep"></span>
          ${GROUPS.map((g) => `<button class="${p.cat === g.k ? "on" : ""}" data-cat="${g.k}">${ic(g.ic)}<span>${g.nm}</span><small>${cnt(g.k)}</small></button>`).join("")}
          <div class="note">Mẫu cần ô chưa điền có dấu nhắc «chưa có».</div>
        </nav>
        <div class="tp-body">
          ${GROUPS.map((g) => {
            const list = st.templates.filter((t) => t.group === g.k && match(t));
            if (!list.length) return "";
            return `<div class="gsec">${g.nm}</div><div class="tp-grid">${list
              .map((t) => {
                const need = t.needs.map((k) => `<span class="role ${R[k]?.cls || ""}">${ic(R[k]?.ic || "image")}${R[k]?.short || k}${roles.has(k) ? "" : " · chưa có"}</span>`).join("") +
                  (t.optional || []).map((k) => `<span class="role opt" title="Tùy chọn">${ic(R[k]?.ic || "image")}${R[k]?.short || k}</span>`).join("");
                return `<button class="tbig ${t.id === p.tpl ? "on" : ""}" data-pick-tpl="${t.id}"><span class="ok">${ic("check")}</span>${pv(t.id)}<div class="t"><b>${esc(t.name)}</b><span class="muted-badge">${esc(t.aspect)}</span></div><p>${esc(t.desc)}</p><div class="need">${need}</div></button>`;
              })
              .join("")}</div>`;
          }).join("")}
        </div>
        <div class="tp-foot">${sel ? `Đang chọn <b>${esc(sel.name)}</b> · ${selMiss.length ? `cần thêm ảnh ${esc(selMiss.join(", "))}` : "đủ ảnh đầu vào"}` : "Chưa chọn mẫu"}<span class="grow"></span>
          <button class="btn btn-ghost" data-close-picker>Hủy</button><button class="btn btn-primary" id="igPickerOk" ${sel ? "" : "disabled"}>${ic("check")}Dùng mẫu này</button></div>
      </div>`;
  }

  // ==================== 3. MÔ TẢ + PROMPT ====================
  function canWrite() {
    const t = curTpl();
    const roles = filledRoles(st.zones);
    return Boolean(t && roles.size && !missingRoles(t, roles).length);
  }

  function queueWrite(now) {
    clearTimeout(writeTimer);
    if (!st.ai || st.promptEdited) return renderPrompt();
    if (!canWrite()) {
      st.written = null;
      st.writeErr = "";
      return renderPrompt();
    }
    writeTimer = setTimeout(writePrompt, now ? 0 : 700);
    renderPrompt();
  }

  // Đọc NDJSON của /prompt/stream: dòng tiến độ {phase, text} rồi {result} hoặc {error}
  async function readPromptStream(body, signal, onStep) {
    const res = await fetch(`${API}/prompt/stream`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const d = data.detail;
      const err = new Error(data.error?.message || (typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg).join("; ") : "") || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      buf += dec.decode(value || new Uint8Array(), { stream: !done });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const d = JSON.parse(line);
        if (d.result) return d.result;
        if (d.error) throw new Error(d.error);
        onStep(d);
      }
      if (done) throw new Error("FlowFit ngắt giữa chừng khi AI đang viết prompt");
    }
  }

  function stopWrite() {
    writeCtl?.abort();
    writeCtl = null;
    st.writeSeq++;
    st.writing = false;
    st.writeStopped = true;
    clearInterval(writeClock);
    renderPrompt();
  }

  async function writePrompt() {
    const seq = ++st.writeSeq;
    writeCtl?.abort();
    const ctl = (writeCtl = new AbortController());
    Object.assign(st, { writing: true, writeErr: "", writeStopped: false, writeStage: "AI đang chuẩn bị…", writeStarted: Date.now() });
    clearInterval(writeClock);
    writeClock = setInterval(() => {
      const el = $("#igWriteSec");
      if (el && st.writing) el.textContent = `${Math.round((Date.now() - st.writeStarted) / 1000)} giây`;
    }, 1000);
    renderPrompt();
    try {
      const out = await readPromptStream(promptBody({ ...st, count: st.count }), ctl.signal, (d) => {
        if (seq !== st.writeSeq) return;
        st.writeStage = d.text || st.writeStage;
        renderPrompt();
      });
      if (seq !== st.writeSeq) return;
      st.written = out;
      st.promptText = out.prompt || "";
    } catch (err) {
      if (seq !== st.writeSeq || err.name === "AbortError") return;
      st.writeErr = err.status === 503 ? "Tạo ảnh cần dịch vụ FlowFit, hiện chưa chạy." : err.message;
    } finally {
      if (seq === st.writeSeq) {
        st.writing = false;
        writeCtl = null;
        clearInterval(writeClock);
        renderPrompt();
      }
    }
  }

  function renderPrompt() {
    const box = $("#igAip");
    box.classList.toggle("hidden", !st.ai);
    if (!st.ai) return;
    box.open = st.aipOpen;
    const t = curTpl();
    const n = numbered(st.zones).length;
    $("#igAipSub").textContent = t ? `${t.name} · ${n} ảnh tham chiếu · ${curAspect()}` : "Chọn ảnh và mẫu để AI viết";
    const body = $("#igAipBody");
    if (st.writing) {
      const sec = Math.round((Date.now() - st.writeStarted) / 1000);
      body.innerHTML = `<div class="vi-sum wait" data-write-wait>${ic("loader-circle", "spin")}<span>${esc(st.writeStage)} · <b id="igWriteSec">${sec} giây</b><br><small>AI viết theo skill của mẫu và mô tả từng ảnh; AI chậm thì vẫn chờ.</small></span><button class="btn btn-ghost btn-sm" data-write-stop title="Dừng AI viết prompt">${ic("circle-stop")}Dừng</button></div>`;
      return;
    }
    const again = `<button class="btn btn-ghost btn-sm" data-rewrite title="AI viết lại theo mẫu và ảnh hiện tại">${ic("refresh-cw")}Viết lại bằng AI</button>`;
    if (st.writeErr) {
      body.innerHTML = `<div class="vi-sum err" data-write-err>${ic("circle-alert")}<span>${esc(st.writeErr)}</span>${again}</div>`;
      return;
    }
    if (st.writeStopped && !st.promptText) {
      body.innerHTML = `<div class="vi-sum" data-write-stopped>${ic("circle-stop")}<span>Đã dừng AI viết prompt.</span>${again}</div>`;
      return;
    }
    const w = st.written;
    if (!w && !st.promptText) {
      const roles = filledRoles(st.zones);
      const miss = t ? missingRoles(t, roles) : [];
      body.innerHTML = `<div class="vi-sum">${ic("info")}<span>${!roles.size ? "Thêm ảnh đầu vào để AI viết prompt." : miss.length ? `Mẫu cần thêm ảnh ${esc(miss.join(", "))}.` : "Chọn mẫu ảnh."}</span></div>`;
      return;
    }
    const rows = roleRows(w?.roles || []);
    body.innerHTML = `<div class="vi-sum">${ic("text-quote")}<span><b>Tóm tắt:</b> ${esc(w?.summary_vi || "Prompt đã sửa tay")}</span>
        <button class="icon-btn xs" data-rewrite title="AI viết lại theo mẫu và ảnh hiện tại">${ic("refresh-cw")}</button><button class="icon-btn xs" data-copy-prompt title="Sao chép prompt">${ic("copy")}</button></div>
      <div class="imap">${rows
        .map((r) => `<div class="mrow"><span class="mn">Ảnh ${r.label}</span><span class="role ${R[r.role]?.cls || ""}">${ic(R[r.role]?.ic || "image")}${R[r.role]?.short || r.role}</span><span class="mw" title="${esc(r.take)}">${esc(r.take)}</span></div>`)
        .join("")}</div>
      <textarea class="textarea aip-txt" id="igPromptTxt" spellcheck="false" title="Sửa trực tiếp được; Tạo ảnh sẽ dùng bản đã sửa">${esc(st.promptText)}</textarea>`;
  }

  // ==================== CHÂN BẢNG ====================
  function renderOpts() {
    const a = curAspect();
    $("#igRatio").innerHTML = ASPECTS.map((r) => `<button class="seg-btn ${r === a ? "is-active" : ""}" data-aspect="${r}">${r}</button>`).join("");
    $("#igNum").innerHTML = [1, 2, 3, 4].map((n) => `<button class="seg-btn ${n === st.count ? "is-active" : ""}" data-count="${n}">${n}</button>`).join("");
    const agy = st.agy ? ` · ${st.agy.ready}/${st.agy.total} tài khoản sẵn sàng` : "";
    $("#igCost").innerHTML = `<span><b>${st.count} ảnh</b> · tối đa 3 lệnh agy cùng lúc</span><span>${ic("clock")}khoảng ${EST_SEC} giây mỗi ảnh${agy}</span>`;
    const go = $("#igGo");
    const running = st.run?.status === "running";
    const done = st.run ? st.run.cards.filter((c) => c.st === "done" || c.st === "err").length : 0;
    go.classList.toggle("busy", running);
    if (running) {
      const pct = Math.round((done / st.run.count) * 100);
      go.innerHTML = `${ic("loader-circle")}<span>Đang tạo ${done}/${st.run.count}</span><span class="fill" style="width:${Math.max(6, pct)}%"></span>`;
      go.disabled = true;
      go.title = "Đang tạo ảnh";
    } else {
      go.innerHTML = `${ic("wand-sparkles")}<span>Tạo ảnh</span>`;
      const why = goBlocked();
      go.disabled = Boolean(why);
      go.title = why || `Tạo ${st.count} ảnh bằng agy`;
    }
    $("#igStop").classList.toggle("hidden", !running);
  }

  function goBlocked() {
    const roles = filledRoles(st.zones);
    const t = curTpl();
    if (!t) return "Chọn mẫu ảnh ở bước 1";
    if (!roles.size) return "Thêm ảnh đầu vào";
    const miss = missingRoles(t, roles);
    if (miss.length) return `Mẫu ${t.name} cần ảnh ${miss.join(", ")}`;
    if (!st.ai && !st.note.trim()) return "Tắt AI viết prompt thì Mô tả thêm là prompt gửi agy";
    return "";
  }

  // ==================== TẠO ẢNH + TIẾN ĐỘ ====================
  async function startJob() {
    if (goBlocked() || st.run?.status === "running") return;
    const body = promptBody(st);
    const prompt = st.ai ? (st.promptText || "").trim() : st.note.trim();
    if (prompt && !st.writing) body.prompt = prompt;
    if (st.skipCheck) body.skip_check = true; // #152: bỏ bước model xem lại ảnh sau khi tạo
    let res;
    try {
      res = await api(`${API}/jobs`, { method: "POST", body });
    } catch (err) {
      return toast(err.status === 503 ? "Tạo ảnh cần dịch vụ FlowFit, hiện chưa chạy." : `Không tạo được ảnh: ${err.message}`, true);
    }
    const job = res.job;
    st.run = {
      id: job.id,
      tpl: job.template,
      count: job.count,
      status: "running",
      started: Date.now(),
      finished: 0,
      inputs: numbered(st.zones).map(({ n, role, url, name }) => ({ n, role, url, name })),
      cards: Array.from({ length: job.count }, () => ({ st: "wait", text: "Chờ lượt agy trống" })),
      collapsed: false,
      hidden: false,
    };
    saveRun();
    listen();
    renderAll();
  }

  function saveRun() {
    const r = st.run;
    if (r && r.status === "running") localStorage.setItem(RUN_KEY, JSON.stringify({ id: r.id, tpl: r.tpl, count: r.count, started: r.started, inputs: r.inputs }));
    else localStorage.removeItem(RUN_KEY);
  }

  function listen() {
    es?.close();
    const run = st.run;
    // sự kiện ghi ra jsonl: mở lại (tải lại trang) thì FlowFit phát lại từ đầu
    run.cards = Array.from({ length: run.count }, () => ({ st: "wait", text: "Chờ lượt agy trống" }));
    run.newIds = [];
    es = new EventSource(`${API}/jobs/${encodeURIComponent(run.id)}/events`);
    const on = (name, fn) =>
      es.addEventListener(name, (ev) => {
        if (st.run !== run) return;
        let d = {};
        try {
          d = JSON.parse(ev.data || "{}");
        } catch {}
        fn(d);
        renderRun();
        renderOpts();
        paintNav();
      });
    on("step", (d) => {
      if (d.prompt && !st.promptEdited) {
        st.written = { template: run.tpl, summary_vi: d.summary_vi, roles: d.roles, prompt: d.prompt };
        st.promptText = d.prompt;
        renderPrompt();
      }
      if (d.i == null) {
        run.note = d.text || ""; // bước của cả lượt (viết prompt) hiện ở đầu dải
        return;
      }
      const c = run.cards[d.i];
      if (!c || c.st === "done") return;
      if (c.st === "wait") c.started = Date.now();
      const s = stepState(d);
      Object.assign(c, { st: s.st, label: s.label, text: s.text, ...(s.fallback ? { fallback: s.fallback } : {}), ...(s.error ? { reason: s.error } : {}) });
    });
    on("image", (d) => {
      const c = run.cards[d.i];
      if (!c) return;
      Object.assign(c, { st: "done", image: d.image, checks: d.checks || [], pass: d.pass, retried: d.retried, fallback: d.fallback || 0 });
      run.newIds.push(d.image.id);
      if (!st.lib.some((x) => x.id === d.image.id)) st.lib.unshift(d.image);
      renderLib();
    });
    on("error", (d) => {
      if (d.i != null) {
        const c = run.cards[d.i];
        if (c) Object.assign(c, { st: "err", text: d.error });
        return;
      }
      finish(run, "failed", d.error);
    });
    on("done", () => finish(run, "done"));
    on("cancelled", () => finish(run, "cancelled"));
    const mine = es;
    es.onerror = () => {
      // FlowFit tắt giữa chừng thì EventSource tự nối lại; 404 (lượt không còn) thì đóng hẳn: bỏ lượt này
      if (mine.readyState !== 2 || st.run !== run || run.status !== "running") return;
      st.run = null;
      saveRun();
      paintNav();
      renderRun();
      renderOpts();
    };
    clearInterval(tick);
    tick = setInterval(() => {
      if (st.run?.status !== "running") return clearInterval(tick);
      renderRun();
    }, 1000);
  }

  function finish(run, status, error) {
    run.status = status;
    run.error = error || "";
    run.finished = Date.now();
    for (const c of run.cards) if (c.st !== "done" && c.st !== "err") Object.assign(c, { st: "err", text: status === "cancelled" ? "Đã dừng" : error || "Không tạo được" });
    es?.close();
    es = null;
    clearInterval(tick);
    saveRun();
    if (status === "failed") toast(`Tạo ảnh lỗi: ${error}`, true);
    else if (status === "cancelled") toast("Đã dừng tạo ảnh, giữ các ảnh đã xong");
    else toast(`Đã tạo ${run.cards.filter((c) => c.st === "done").length} ảnh, lưu vào Kho ảnh`);
    loadLib();
  }

  async function stopJob() {
    const run = st.run;
    if (!run || run.status !== "running") return;
    try {
      await api(`${API}/jobs/${encodeURIComponent(run.id)}`, { method: "DELETE" });
    } catch (err) {
      toast(`Không dừng được: ${err.message}`, true);
    }
  }

  function ring(p) {
    const C = 50.27;
    return `<svg class="ring" viewBox="0 0 22 22"><circle class="bg" cx="11" cy="11" r="8"/><circle class="fg" cx="11" cy="11" r="8" stroke-dasharray="${C}" stroke-dashoffset="${(C * (1 - p / 100)).toFixed(2)}"/></svg>`;
  }

  function paintNav() {
    const nav = document.querySelector('.nav-item[data-view="image"]');
    if (!nav) return;
    const run = st.run;
    const running = run?.status === "running";
    nav.classList.toggle("has-job", running);
    let prog = nav.querySelector(".nav-prog");
    if (!running) return prog?.remove();
    if (!prog) nav.insertAdjacentHTML("beforeend", `<span class="nav-prog"></span>`), (prog = nav.querySelector(".nav-prog"));
    const done = run.cards.filter((c) => c.st === "done" || c.st === "err").length;
    prog.title = `Đang tạo ảnh · ${tplName(run.tpl)} · ${done}/${run.count} xong`;
    prog.innerHTML = `${ring(Math.max(4, (done / run.count) * 100))}<span>${done}/${run.count}</span>`;
  }

  function keptChips(checks) {
    const rows = roleRows((checks || []).filter((c) => c.n > 0).map((c) => ({ n: c.n, role: c.role, take: c.ok ? "ok" : "no", ok: c.ok })));
    if (!rows.length) return "";
    return `<div class="kept">${rows
      .map((r) => `<span class="role ${r.ok ? R[r.role]?.cls || "" : "r-bad"}" title="${esc((checks.find((c) => c.n === r.from) || {}).note || "")}">${ic(r.ok ? "check" : "x")}${esc(R[r.role]?.short || r.role)} ${r.label}</span>`)
      .join("")}</div>`;
  }

  function cardHtml(c, k, run) {
    if (c.st === "done") {
      const e = c.image;
      const badge = c.pass === false ? `<span class="badge warn">${ic("triangle-alert")}Bản ${k + 1} · chưa đạt</span>` : `<span class="badge">${ic("check")}Bản ${k + 1}</span>`;
      return `<div class="pc" data-card="${k}"><div class="face" style="aspect-ratio:${ratioOf(e)}"><img class="im" src="${esc(fileUrl(e.file))}" alt="" data-act="view" data-id="${e.id}" />${badge}</div>
          <div class="meta"><b>${c.fallback ? `Lùi bậc ${c.fallback} · ` : ""}${c.retried ? "Tạo lại 1 lần · " : ""}${secText(e.seconds)}</b><span class="acts">
            <button class="icon-btn xs" data-act="view" data-id="${e.id}" title="Xem">${ic("eye")}</button>
            <button class="icon-btn xs" data-act="kol" data-id="${e.id}" title="Lưu vào KOL">${ic("contact-round")}</button>
            <button class="icon-btn xs" data-act="again" data-id="${e.id}" title="Tạo lại tương tự">${ic("refresh-cw")}</button></span></div>
          ${keptChips(c.checks)}</div>`;
    }
    if (c.st === "err")
      return `<div class="pc err" data-card="${k}"><div class="face gen wait" style="aspect-ratio:${curAspectOf(run)}"><div class="mid">${ic("circle-x")}<span>${esc(c.text)}</span></div></div><div class="meta"><b>Bản ${k + 1}</b><span>lỗi</span></div></div>`;
    const wait = c.st === "wait";
    const el = c.started ? (Date.now() - c.started) / 1000 : 0;
    const p = wait ? 0 : Math.min(95, Math.round((el / EST_SEC) * 100));
    const why = c.st === "fb" && c.reason ? `<div class="hint-line" data-fb-reason title="${esc(c.reason)}">${ic("triangle-alert")}<span>${esc(c.reason)}</span></div>` : "";
    return `<div class="pc" data-card="${k}" data-st="${c.st}"><div class="face gen ${wait ? "wait" : ""}" style="aspect-ratio:${curAspectOf(run)}"><div class="mid">${ic(wait ? "hourglass" : "loader-circle")}<span>${wait ? "Đang chờ" : esc(c.label || "Đang vẽ…")}</span></div></div>
        <div class="meta"><b>${esc(c.text)}</b><span>${wait ? "hàng đợi" : `${Math.round(el)} giây`}</span></div>${wait ? "" : `<div class="bar-l"><i style="width:${p}%"></i></div>`}${why}</div>`;
  }

  const curAspectOf = (run) => (run.aspect || st.byId[run.tpl]?.aspect || "1:1").replace(":", " / ");

  function renderRun() {
    const open = st.libOpen;
    const slotLib = $("#igRunLib");
    const slotMk = $("#igRunMk");
    const run = st.run;
    const html = run && !run.hidden ? runHtml(run) : "";
    if (slotLib) slotLib.innerHTML = open ? html : "";
    if (slotMk) slotMk.innerHTML = open ? "" : html;
  }

  function runHtml(run) {
    const name = tplName(run.tpl);
    const ok = run.cards.filter((c) => c.st === "done");
    let hd;
    if (run.status === "running") {
      const done = run.cards.filter((c) => c.st === "done" || c.st === "err").length;
      hd = `<div class="run-hd live">${ic("loader-circle")}Đang tạo · ${esc(name)}<small>${done}/${run.count} xong · ${esc(run.note || "tối đa 3 lệnh agy cùng lúc")}</small><span class="grow"></span>
          <button class="btn btn-ghost" data-run-collapse title="${run.collapsed ? "Hiện thẻ từng ảnh" : "Ẩn dải này, vẫn tạo ở nền"}">${ic(run.collapsed ? "chevron-down" : "chevron-up")}${run.collapsed ? "Mở" : "Thu gọn"}</button></div>`;
    } else {
      const secs = Math.round(((run.finished || Date.now()) - run.started) / 1000);
      const icon = run.status === "done" ? "circle-check" : run.status === "cancelled" ? "circle-stop" : "circle-alert";
      const what = run.status === "done" ? "Vừa tạo" : run.status === "cancelled" ? "Đã dừng" : "Lỗi";
      const sub = run.status === "failed" ? esc(run.error) : `${ok.length} ảnh${run.inputs.length >= 2 ? ` · từ ${run.inputs.length} ảnh đầu vào` : ""} · ${secText(secs)} · đã lưu vào Kho ảnh`;
      hd = `<div class="run-hd ${run.status === "done" ? "done" : "bad"}">${ic(icon)}${what} · ${esc(name)}<small>${sub}</small><span class="grow"></span>
          ${ok.length ? `<button class="btn" data-use-run title="Đưa ${ok.length} ảnh làm ảnh tham chiếu cho dòng Sản xuất">${ic("layout-list")}${ok.length > 1 ? `Dùng cả ${ok.length} cho Sản xuất` : "Dùng cho Sản xuất"}</button>` : ""}
          <button class="btn btn-ghost" data-run-hide title="Ẩn dải kết quả">${ic("x")}</button></div>`;
    }
    if (run.collapsed && run.status === "running") return `<div class="run">${hd}</div>`;
    const cards = run.cards.map((c, k) => cardHtml(c, k, run)).join("");
    if (run.inputs.length >= 2) {
      const ins = run.inputs.map((i) => `<div class="ci"><img src="${esc(i.url)}" alt="" /><span class="no">${i.n}</span></div>`).join("");
      return `<div class="run combo">${hd}<div class="combo-row"><div class="cins"><span class="lb">Đầu vào</span><div class="cgrid">${ins}</div>${ic("arrow-right", "carr")}</div><div class="cres-list">${cards}</div></div></div>`;
    }
    return `<div class="run">${hd}<div class="run-grid">${cards}</div></div>`;
  }

  // ==================== KHO ẢNH ====================
  async function loadLib() {
    try {
      st.lib = await api(API);
      st.ff = true;
    } catch (err) {
      st.lib = [];
      st.ff = err.status !== 503 && err.status !== 502;
    }
    renderLib();
    renderStats();
  }

  function renderStats() {
    $("#igStTotal").textContent = String(st.lib.length);
    $("#igStToday").textContent = String(st.lib.filter((x) => isToday(x.created)).length);
    const agy = $("#igStAgy");
    agy.classList.toggle("hidden", !st.agy);
    if (st.agy) agy.querySelector("strong").textContent = `${st.agy.ready}/${st.agy.total}`;
    $("#igRailCount").textContent = String(st.lib.length);
  }

  function renderLib() {
    const names = Object.fromEntries(st.templates.map((t) => [t.id, t.name]));
    names.import = "Ảnh nhập";
    const counts = {};
    for (const x of st.lib) counts[x.template] = (counts[x.template] || 0) + 1;
    if (st.filter !== "all" && !counts[st.filter]) st.filter = "all";
    $("#igLibCount").textContent = `${st.lib.length} ảnh`;
    $("#igChips").innerHTML = [["all", "Tất cả", st.lib.length], ...Object.entries(counts).map(([k, n]) => [k, names[k] || k, n])]
      .map(([k, nm, n]) => `<button class="fchip ${st.filter === k ? "on" : ""}" data-filter="${esc(k)}">${esc(nm)}<span>${n}</span></button>`)
      .join("");
    const items = filterLib(st.lib, st, names);
    const fresh = new Set(st.run?.newIds || []);
    const gi = (x) => {
      const nm = x.summary_vi || names[x.template] || "Ảnh";
      return `<div class="gi ${fresh.has(x.id) ? "new" : ""}" data-gi="${x.id}">
          <div class="face" style="aspect-ratio:${ratioOf(x)}" draggable="true" data-drag="${x.id}"><img src="${esc(fileUrl(x.file))}" alt="" loading="lazy" draggable="false" /><span class="tag">${esc(names[x.template] || x.template || "Ảnh")}</span>
            <div class="hov">
              <div class="top">
                <button class="ib" data-act="view" data-id="${x.id}" title="Xem">${ic("eye")}</button>
                <button class="ib" data-act="kol" data-id="${x.id}" title="Lưu vào KOL">${ic("contact-round")}</button>
                <button class="ib" data-act="again" data-id="${x.id}" title="Tạo lại tương tự">${ic("refresh-cw")}</button>
                <a class="ib" href="${esc(fileUrl(x.file))}" download="${esc(`kho-anh-${x.id}.png`)}" title="Tải về">${ic("download")}</a>
                <button class="ib danger" data-act="del" data-id="${x.id}" title="Xóa">${ic("trash-2")}</button>
              </div>
              <div class="bot"><button class="use" data-act="use" data-id="${x.id}" title="Dùng làm ảnh tham chiếu cho dòng Sản xuất">${ic("layout-list")}Dùng cho Sản xuất</button></div>
            </div></div>
          <div class="cap"><b title="${esc(nm)}">${esc(nm)}</b><span>${esc(x.aspect || "")}</span></div></div>`;
    };
    const today = items.filter((x) => isToday(x.created));
    const older = items.filter((x) => !isToday(x.created));
    const sec = (title, list) => (list.length ? `<div class="gsec">${title}</div><div class="gal">${list.map(gi).join("")}</div>` : "");
    const empty = !st.lib.length
      ? `<div class="empty">${ic("images")}<strong>${st.ff ? "Kho ảnh trống" : "Dịch vụ FlowFit chưa chạy"}</strong><span>${st.ff ? "Ảnh tạo xong hoặc nhập từ máy sẽ hiện ở đây." : "Bật FlowFit để tạo ảnh và xem Kho ảnh."}</span></div>`
      : !items.length
        ? `<div class="empty">${ic("search")}<strong>Không có ảnh khớp</strong><span>Đổi bộ lọc hoặc từ khóa tìm.</span></div>`
        : "";
    $("#igLibGrid").innerHTML = empty || sec("Hôm nay", today) + sec("Trước đó", older);
    renderRun();
    if (st.drawer) renderDrawer();
  }

  function setLibOpen(open) {
    st.libOpen = open;
    localStorage.setItem(LIB_KEY, open ? "1" : "0");
    applyLib();
  }

  function applyLib() {
    const open = st.libOpen;
    $("#igTa").classList.toggle("lib-closed", !open);
    const b = $("#igLibToggle");
    b.classList.toggle("is-active", open);
    b.title = open ? "Thu gọn Kho ảnh, phần tạo ảnh rộng ra" : "Mở Kho ảnh";
    b.innerHTML = `${ic(open ? "panel-right-close" : "panel-right-open")}<span>${open ? "Thu gọn kho" : "Mở Kho ảnh"}</span>`;
    renderRun();
  }

  // ==================== CHI TIẾT ẢNH ====================
  function renderDrawer() {
    const box = $("#igOverlay");
    const names = Object.fromEntries(st.templates.map((t) => [t.id, t.name]));
    const list = filterLib(st.lib, st, names);
    const i = list.findIndex((x) => x.id === st.drawer);
    const e = list[i] || st.lib.find((x) => x.id === st.drawer);
    if (!e) {
      st.drawer = null;
      box.innerHTML = "";
      return;
    }
    const t = st.byId[e.template];
    const g = GROUPS.find((x) => x.k === t?.group);
    const [w, h] = e.size || [];
    const when = new Date((e.created || 0) * 1000).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    const used = usedIn(e.id);
    const check = e.pass === true ? "Đạt mọi vai trò" : e.pass === false ? "Chưa đạt sau 1 lần tạo lại" : e.check_error ? "Không tự kiểm được" : "";
    box.innerHTML = `<div class="scrim" data-close-drawer></div>
      <aside class="drawer-r" role="dialog" aria-label="Chi tiết ảnh">
        <div class="hd"><b>${esc(e.summary_vi || tplName(e.template))}</b><small>${i >= 0 ? `Ảnh ${i + 1} / ${list.length}` : ""}</small><span class="grow"></span>
          <button class="icon-btn sm" data-drawer-step="-1" title="Ảnh trước" ${i > 0 ? "" : "disabled"}>${ic("chevron-left")}</button>
          <button class="icon-btn sm" data-drawer-step="1" title="Ảnh sau" ${i >= 0 && i < list.length - 1 ? "" : "disabled"}>${ic("chevron-right")}</button>
          <button class="icon-btn sm" data-close-drawer title="Đóng (Esc)">${ic("x")}</button></div>
        <div class="bd">
          <div class="big"><img src="${esc(fileUrl(e.file))}" alt="" /><div class="zoom"><a class="icon-btn" href="${esc(fileUrl(e.file))}" target="_blank" title="Xem cỡ thật">${ic("maximize")}</a></div></div>
          <div class="dacts">
            <button class="btn btn-primary" data-act="use" data-id="${e.id}" title="Dùng làm ảnh tham chiếu cho dòng Sản xuất">${ic("layout-list")}Dùng cho Sản xuất</button>
            <button class="btn" data-act="kol" data-id="${e.id}" title="Lưu vào thư viện KOL">${ic("contact-round")}Lưu vào KOL</button>
            ${e.template !== "import" ? `<button class="btn" data-act="again" data-id="${e.id}" title="Mở lại bảng tạo với cùng đầu vào và prompt">${ic("refresh-cw")}Tạo lại tương tự</button>` : ""}
            <a class="btn" href="${esc(fileUrl(e.file))}" download="${esc(`kho-anh-${e.id}.png`)}" title="Tải PNG về máy">${ic("download")}</a>
            <button class="btn btn-danger-soft" data-act="del" data-id="${e.id}" title="Xóa khỏi Kho ảnh">${ic("trash-2")}</button>
          </div>
          <dl class="kv">
            <dt>Mẫu</dt><dd>${esc(tplName(e.template))}${g ? ` <span class="muted-badge">${g.nm}</span>` : ""}</dd>
            ${(e.inputs || []).length ? `<dt>Ảnh đầu vào</dt><dd><div class="ins">${e.inputs.map((x) => `<div class="it"><img src="${esc(fileUrl(x.path))}" alt="" /><span class="role ${R[x.role]?.cls || ""}">${ic(R[x.role]?.ic || "image")}Ảnh ${x.n} · ${R[x.role]?.short || x.role}</span></div>`).join("")}</div></dd>` : ""}
            <dt>Tạo lúc</dt><dd>${esc(when)}${e.seconds ? ` <span class="faint">· mất ${secText(e.seconds)}</span>` : ""}</dd>
            ${e.model ? `<dt>Model</dt><dd>agy · ${esc(e.model)} <span class="faint">· generate_image</span></dd>` : ""}
            <dt>Kích thước</dt><dd>${w && h ? `${w}×${h}` : "—"} <span class="faint">· ${esc(e.aspect || "")} · PNG</span></dd>
            ${check ? `<dt>Tự kiểm</dt><dd>${esc(check)}${e.attempts > 1 ? ` <span class="faint">· tạo ${e.attempts} lần</span>` : ""}</dd>` : ""}
          </dl>
          ${(e.checks || []).length ? `<div class="pblock"><div class="lb">Giữ đúng từng ảnh</div>${keptChips(e.checks)}</div>` : ""}
          ${e.prompt ? `<div class="pblock"><div class="lb">Prompt đã dùng<span class="grow"></span><button class="btn btn-ghost" data-copy="${e.id}" title="Sao chép prompt">${ic("copy")}Sao chép</button></div><pre>${esc(e.prompt)}</pre></div>` : ""}
          ${used ? `<div class="used-in">${ic("circle-check")}<span>Đang làm ảnh tham chiếu cho <b>${esc(used)}</b></span></div>` : ""}
        </div>
      </aside>`;
  }

  const refName = (id) => `kho-anh-${id}.png`;

  function usedIn(id) {
    const rows = ui()?.getRows?.() || [];
    const hit = rows.filter((r) => [r.characterImage, r.productImage, r.referenceImage].some((x) => x?.name === refName(id)));
    return hit.map((r) => r.streamLabel || `Luồng ${r.streamIndex || ""}`).join(", ");
  }

  // ==================== HÀNH ĐỘNG TRÊN ẢNH ====================
  async function toImageObj(entry) {
    const res = await fetch(fileUrl(entry.file));
    if (!res.ok) throw new Error(`không tải được ảnh (HTTP ${res.status})`);
    const blob = await res.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
    return { name: refName(entry.id), mime: blob.type || "image/png", dataUrl, b64: dataUrl.slice(dataUrl.indexOf(",") + 1) };
  }

  async function useForBatch(entries) {
    if (!entries.length || !ui()?.attachImages) return;
    try {
      const slot = useSlot(entries[0].template, st.byId);
      const imgs = await Promise.all(entries.map(toImageObj));
      const rows = ui().attachImages(imgs, slot);
      const what = { characterImage: "ảnh Nhân vật", productImage: "ảnh Sản phẩm", referenceImage: "ảnh khung đầu" }[slot];
      toast(`Đã gắn ${imgs.length} ${what} vào ${rows.length > 1 ? `${rows.length} luồng` : rows[0]}`);
    } catch (err) {
      toast(`Không gắn được ảnh: ${err.message}`, true);
    }
  }

  function again(entry) {
    st.zones = emptyZones();
    for (const x of entry.inputs || []) if (R[x.role]) st.zones[x.role].push({ path: x.path, url: fileUrl(x.path), name: `Ảnh ${x.n}`, src: "Kho ảnh", mode: x.mode });
    if (st.byId[entry.template]) {
      st.tpl = entry.template;
      st.tplTab = st.byId[entry.template].group || st.tplTab;
    }
    st.zones = fitZones(st.zones, curTpl()).zones;
    st.aspect = entry.aspect && ASPECTS.includes(entry.aspect) ? entry.aspect : "";
    st.written = { template: entry.template, summary_vi: entry.summary_vi, roles: (entry.inputs || []).map((x) => ({ n: x.n, role: x.role, take: "như lần trước" })), prompt: entry.prompt };
    st.promptText = String(entry.prompt || "").replace(/\n\nFix from the previous attempt:[\s\S]*$/, "");
    st.promptEdited = true;
    st.drawer = null;
    $("#igOverlay").innerHTML = "";
    renderZones();
    renderTpl();
    renderPrompt();
    renderOpts();
    $("#igBody").scrollTop = 0;
    toast("Đã mở lại đầu vào và prompt của ảnh này");
  }

  async function act(name, id) {
    const e = st.lib.find((x) => x.id === id);
    if (!e) return;
    if (name === "view") {
      st.drawer = id;
      return renderDrawer();
    }
    if (name === "use") return useForBatch([e]);
    if (name === "again") return again(e);
    if (name === "kol") {
      try {
        const kol = await api(`${API}/${encodeURIComponent(id)}/to-kol`, { method: "POST", body: { name: (e.summary_vi || "Ảnh từ kho").slice(0, 40) } });
        toast(`Đã lưu vào KOL: ${kol.name}`);
      } catch (err) {
        toast(`Không lưu được vào KOL: ${err.message}`, true);
      }
      return;
    }
    if (name === "del") {
      try {
        await api(`${API}/${encodeURIComponent(id)}`, { method: "DELETE" });
        st.lib = st.lib.filter((x) => x.id !== id);
        if (st.drawer === id) {
          st.drawer = null;
          $("#igOverlay").innerHTML = "";
        }
        toast("Đã xóa ảnh khỏi Kho ảnh");
        renderLib();
        renderStats();
      } catch (err) {
        toast(`Không xóa được: ${err.message}`, true);
      }
    }
  }

  // ==================== CHỌN ẢNH TỪ KOL / THƯ VIỆN ====================
  async function openPick(src, role) {
    st.pick = { src, role: role || firstFreeRole(src), loading: true };
    renderPick();
    try {
      if (src === "kol") st.kols = await api("/flowfit/api/kols");
      else {
        const m = await api("/admin/media").catch(() => ({ media: [] }));
        st.media = (m.media || []).filter((x) => x.type === "image");
        if (!st.lib.length) await loadLib();
      }
    } catch (err) {
      st.pick.err = err.status === 503 ? "Cần dịch vụ FlowFit, hiện chưa chạy." : err.message;
    }
    st.pick.loading = false;
    renderPick();
  }

  function renderPick() {
    const p = st.pick;
    const box = $("#igOverlay");
    if (!p) return (box.innerHTML = "");
    const items =
      p.src === "kol"
        ? st.kols.map((k) => ({ key: `k:${k.id}`, path: k.image, url: fileUrl(k.image), name: k.name, src: "KOL" }))
        : [
            ...st.lib.map((x) => ({ key: `i:${x.id}`, path: x.file, url: fileUrl(x.file), name: x.summary_vi || tplName(x.template), src: "Kho ảnh" })),
            ...st.media.map((m) => ({ key: `m:${m.name}`, media: m.url, url: m.url, name: m.name, src: "Thư viện" })),
          ];
    const used = new Set(Object.values(st.zones).flat().map((x) => x.path));
    const r = R[p.role];
    box.innerHTML = `<div class="scrim" data-close-pick></div>
      <div class="pick-modal" role="dialog" aria-label="Chọn ảnh">
        <div class="hd">${ic(p.src === "kol" ? "contact-round" : "images")}<b>${p.src === "kol" ? "Chọn chân dung KOL" : "Chọn từ Thư viện / Kho ảnh"}</b>
          <span class="grow"></span><small>Đưa vào ô</small>
          <div class="seg">${slotsOf(curTpl()).map((x) => `<button class="seg-btn ${x.k === p.role ? "is-active" : ""}" data-pick-role="${x.k}">${x.short} ${st.zones[x.k].length}/${x.max}</button>`).join("")}</div>
          <button class="icon-btn sm" data-close-pick title="Đóng (Esc)">${ic("x")}</button></div>
        <div class="bd">${
          p.loading
            ? `<div class="empty">${ic("loader-circle", "spin")}<strong>Đang tải…</strong></div>`
            : p.err
              ? `<div class="empty">${ic("circle-alert")}<strong>${esc(p.err)}</strong></div>`
              : !items.length
                ? `<div class="empty">${ic("images")}<strong>${p.src === "kol" ? "Chưa có KOL nào" : "Thư viện chưa có ảnh"}</strong><span>${p.src === "kol" ? "Lưu ảnh từ Kho ảnh vào KOL, hoặc chọn ảnh từ Máy." : "Ảnh tạo xong hoặc nhập vào kho sẽ hiện ở đây."}</span></div>`
                : `<div class="pick-grid">${items
                    .map((it) => `<button class="pk ${it.path && used.has(it.path) ? "on" : ""}" data-pick="${esc(it.key)}" title="${esc(it.name)} · ${it.src}"><img src="${esc(it.url)}" alt="" loading="lazy" /><span>${esc(it.name)}</span></button>`)
                    .join("")}</div>`
        }</div>
        <div class="ft"><span>Bấm ảnh để thêm vào ô <b>${r.short}</b> (${st.zones[p.role].length}/${maxOf(p.role)})</span><span class="grow"></span><button class="btn btn-primary" data-close-pick>${ic("check")}Xong</button></div>
      </div>`;
    p.items = items;
  }

  async function pickItem(key) {
    const p = st.pick;
    const it = p?.items?.find((x) => x.key === key);
    if (!it) return;
    let path = it.path;
    if (!path && it.media) {
      try {
        const blob = await (await fetch(it.media)).blob();
        path = await uploadFile(new File([blob], it.name, { type: blob.type || "image/png" }));
      } catch (err) {
        return toast(`Không lấy được ảnh: ${err.message}`, true);
      }
    }
    if (addInput(p.role, { path, name: it.name, src: it.src })) {
      if (st.zones[p.role].length >= maxOf(p.role)) {
        const next = slotsOf(curTpl()).find((x) => st.zones[x.k].length < x.max);
        if (p.src === "kol" || !next) {
          st.pick = null;
          return renderPick();
        }
      }
      renderPick();
    }
  }

  // ==================== CHUNG ====================
  function renderAll() {
    renderZones();
    renderTpl();
    renderPrompt();
    renderOpts();
    renderLib();
    renderStats();
    paintNav();
  }

  async function loadTemplates() {
    try {
      // thứ tự như mockup 10 / 10e (FlowFit trả theo tên file)
      const ORDER = ["combo", "sheet", "look", "thumb", "frame", "bg", "psheet", "studio", "flat", "detail", "poster", "banner", "info"];
      const rank = (id) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);
      st.templates = (await api(`${API}/templates`)).sort((a, b) => rank(a.id) - rank(b.id));
      st.byId = Object.fromEntries(st.templates.map((t) => [t.id, t]));
      st.ff = true;
    } catch (err) {
      st.ff = false;
    }
    renderZones();
    renderTpl();
    renderOpts();
    renderLib();
  }

  async function loadAgy() {
    try {
      const [proxy, acc] = await Promise.all([api("/admin/ai/proxy"), api("/admin/ai/accounts").catch(() => ({ accounts: [] }))]);
      st.agy = { ready: proxy.ready?.gemini || 0, total: (acc.accounts || []).length };
    } catch {
      st.agy = null;
    }
    renderStats();
    renderOpts();
  }

  async function show() {
    api(`${API}/warm`, { method: "POST" }).catch(() => {}); // mở sẵn phiên agy viết prompt (#142), lỗi thì bỏ qua
    if (!st.loaded) {
      st.loaded = true;
      await loadTemplates();
      queueWrite(true);
    }
    loadLib();
    loadAgy();
  }

  function closeOverlay() {
    st.picker = null;
    st.pick = null;
    st.drawer = null;
    $("#igOverlay").innerHTML = "";
  }

  function bind() {
    const view = $("#view-image");
    if (!view) return;
    view.addEventListener("click", (e) => {
      const t = e.target;
      const q = (sel) => t.closest(sel);
      let el;
      if ((el = q("[data-src]"))) {
        const src = el.dataset.src;
        const role = el.dataset.role || firstFreeRole(src);
        if (!role) return toast("Chọn mẫu ảnh ở bước 1 trước", true);
        if (src === "pc") {
          const input = $("#igFileInput");
          input.dataset.role = role;
          input.click();
        } else openPick(src, role);
        return;
      }
      if ((el = q("[data-rm]"))) {
        st.zones[el.dataset.rm].splice(Number(el.dataset.idx), 1);
        st.promptEdited = false;
        return inputsChanged();
      }
      if ((el = q("[data-omode]"))) {
        const it = st.zones.outfit[Number(el.dataset.idx)];
        if (it) it.mode = el.dataset.omode;
        st.promptEdited = false;
        describeInputs();
        renderZones();
        return queueWrite();
      }
      if ((el = q("[data-tpl-tab]"))) {
        st.tplTab = el.dataset.tplTab;
        return renderTpl();
      }
      if ((el = q("[data-tpl]"))) return pickTemplate(el.dataset.tpl);
      if (q("[data-open-picker]")) {
        st.picker = { tpl: st.tpl, cat: "all", q: "" };
        return renderPicker();
      }
      if (q("[data-close-picker]")) return closeOverlay();
      if ((el = q("[data-cat]"))) {
        st.picker.cat = el.dataset.cat;
        return renderPicker();
      }
      if ((el = q("[data-pick-tpl]"))) {
        st.picker.tpl = el.dataset.pickTpl;
        return renderPicker();
      }
      if (q("#igPickerOk")) {
        const id = st.picker?.tpl;
        closeOverlay();
        return pickTemplate(id);
      }
      if ((el = q("[data-aspect]"))) {
        st.aspect = el.dataset.aspect;
        renderOpts();
        renderPrompt();
        st.promptEdited = false;
        return queueWrite();
      }
      if ((el = q("[data-count]"))) {
        st.count = Number(el.dataset.count);
        return renderOpts();
      }
      if (q("[data-write-stop]")) return stopWrite();
      if (q("[data-rewrite]")) {
        st.promptEdited = false;
        return queueWrite(true);
      }
      if (q("[data-copy-prompt]")) {
        navigator.clipboard?.writeText(st.promptText || "").catch(() => {});
        return toast("Đã sao chép prompt");
      }
      if ((el = q("[data-copy]"))) {
        navigator.clipboard?.writeText(st.lib.find((x) => x.id === el.dataset.copy)?.prompt || "").catch(() => {});
        return toast("Đã sao chép prompt");
      }
      if (q("#igGo")) return startJob();
      if (q("#igStop")) return stopJob();
      if (q("#igLibToggle") || q("#igLibClose") || q("#igRail")) return setLibOpen(!st.libOpen);
      if ((el = q("[data-filter]"))) {
        st.filter = el.dataset.filter;
        return renderLib();
      }
      if (q("[data-run-collapse]")) {
        st.run.collapsed = !st.run.collapsed;
        return renderRun();
      }
      if (q("[data-run-hide]")) {
        st.run.hidden = true;
        return renderRun();
      }
      if (q("[data-use-run]")) return useForBatch(st.run.cards.filter((c) => c.st === "done").map((c) => st.lib.find((x) => x.id === c.image.id) || c.image));
      if ((el = q("[data-act]"))) {
        if (el.tagName === "A") return;
        e.preventDefault();
        return act(el.dataset.act, el.dataset.id);
      }
      if (q("[data-close-drawer]")) return closeOverlay();
      if ((el = q("[data-drawer-step]"))) {
        const names = Object.fromEntries(st.templates.map((x) => [x.id, x.name]));
        const list = filterLib(st.lib, st, names);
        const i = list.findIndex((x) => x.id === st.drawer) + Number(el.dataset.drawerStep);
        if (list[i]) st.drawer = list[i].id;
        return renderDrawer();
      }
      if ((el = q("[data-pick-role]"))) {
        st.pick.role = el.dataset.pickRole;
        return renderPick();
      }
      if ((el = q("[data-pick]"))) return pickItem(el.dataset.pick);
      if (q("[data-close-pick]")) {
        st.pick = null;
        return renderPick();
      }
      if (q("#igImport")) return $("#igImportInput").click();
      if ((el = q(".gi .face")) && !q("a, button")) act("view", el.dataset.drag);
    });

    view.addEventListener("input", (e) => {
      const t = e.target;
      if (t.id === "igDesc") {
        st.note = t.value;
        st.promptEdited = false;
        renderOpts();
        return queueWrite();
      }
      if (t.id === "igPromptTxt") {
        st.promptText = t.value;
        st.promptEdited = true;
        return;
      }
      if (t.id === "igSearch") {
        st.q = t.value;
        return renderLib();
      }
      if (t.id === "igTplSearch") {
        st.picker.q = t.value;
        renderPicker();
        const inp = $("#igTplSearch");
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    view.addEventListener("change", async (e) => {
      const t = e.target;
      if (t.id === "igAiOn") {
        st.ai = t.checked;
        renderOpts();
        return queueWrite(true);
      }
      if (t.id === "igSkipCheck") {
        st.skipCheck = t.checked;
        localStorage.setItem(SKIP_CHECK_KEY, t.checked ? "1" : "0");
        return;
      }
      if (t.id === "igSens") {
        st.sensitive = t.checked;
        st.promptEdited = false;
        return queueWrite();
      }
      if (t.id === "igSort") {
        st.sort = t.value;
        return renderLib();
      }
      if (t.id === "igFileInput") {
        const files = [...(t.files || [])];
        t.value = "";
        return addFiles(t.dataset.role || firstFreeRole("pc"), files);
      }
      if (t.id === "igImportInput") {
        const files = [...(t.files || [])];
        t.value = "";
        if (!files.length) return;
        const fd = new FormData();
        for (const f of files) fd.append("file", f, f.name);
        try {
          const added = await api(`${API}/import`, { method: "POST", body: fd });
          toast(`Đã nhập ${added.length} ảnh vào Kho ảnh`);
          loadLib();
        } catch (err) {
          toast(`Không nhập được ảnh: ${err.message}`, true);
        }
      }
    });

    $("#igAip").addEventListener("toggle", (e) => {
      st.aipOpen = e.target.open;
    });

    // kéo thả: file từ máy, hoặc ảnh trong Kho ảnh, vào đúng ô vai trò
    view.addEventListener("dragstart", (e) => {
      const f = e.target.closest?.("[data-drag]");
      if (!f) return;
      e.dataTransfer.setData("text/x-kho", f.dataset.drag);
      e.dataTransfer.effectAllowed = "copy";
    });
    view.addEventListener("dragover", (e) => {
      const z = e.target.closest?.("[data-zone]");
      if (!z) return;
      e.preventDefault();
      view.querySelectorAll(".zone.hot").forEach((x) => x !== z && x.classList.remove("hot"));
      z.classList.add("hot");
    });
    view.addEventListener("dragleave", (e) => {
      const z = e.target.closest?.("[data-zone]");
      if (z && !z.contains(e.relatedTarget)) z.classList.remove("hot");
    });
    view.addEventListener("drop", (e) => {
      const z = e.target.closest?.("[data-zone]");
      if (!z) return;
      e.preventDefault();
      z.classList.remove("hot");
      const role = z.dataset.zone;
      const kho = e.dataTransfer.getData("text/x-kho");
      if (kho) {
        const x = st.lib.find((i) => i.id === kho);
        if (x) addInput(role, { path: x.file, name: x.summary_vi || tplName(x.template), src: "Kho ảnh" });
        return;
      }
      addFiles(role, [...(e.dataTransfer.files || [])]);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && $("#igOverlay")?.innerHTML) closeOverlay();
    });
  }

  function init() {
    if (!$("#view-image")) return;
    bind();
    applyLib();
    if ($("#igSkipCheck")) $("#igSkipCheck").checked = st.skipCheck;
    renderAll();
    // tải lại trang khi đang tạo: nối lại SSE, FlowFit phát lại sự kiện từ đầu
    try {
      const saved = JSON.parse(localStorage.getItem(RUN_KEY) || "null");
      if (saved?.id) {
        st.run = { ...saved, status: "running", finished: 0, cards: [], collapsed: false, hidden: false };
        listen();
        paintNav();
      }
    } catch {
      localStorage.removeItem(RUN_KEY);
    }
  }

  window.ImageGen = { show, state: st, setLibOpen };
  document.addEventListener("DOMContentLoaded", init);
})();
