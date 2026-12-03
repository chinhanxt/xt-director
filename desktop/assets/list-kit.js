"use strict";
/* Bộ danh sách chung (#192): mọi lưới / danh sách dài (Hậu kỳ Nguồn, Thư viện, Kho ảnh, chọn ảnh, KOL, Video mẫu,
   Quản lý skill, danh sách luồng) dùng chung cách tìm không dấu, sắp xếp, lọc loại, đếm "x / tổng", tải dần.
   - query(items, st, get) lọc + sắp xếp + cắt trang; st = { q, sort, kind, limit }; get = { text, name, time, kind }.
   - bar(id, st, opt) HTML thanh công cụ (ô tìm, lọc, sắp xếp, đếm); foot(id, res) HTML "Tải thêm" / "không khớp".
   - register(id, st, run): sự kiện của thanh + nút "Tải thêm" (ủy quyền ở document) đổi st rồi gọi run();
     lúc "Tải thêm" st.grow = số mục đã vẽ, nơi vẽ dùng append(box, id, res, html) để chỉ nối phần mới.
     Cuộn gần đáy khung có nút "Tải thêm" thì tự tải trang kế (cuộn liền, không phải bấm). */
(() => {
  const PAGE = 60;
  const SORTS = [["new", "Mới nhất"], ["old", "Cũ nhất"], ["name", "Tên A–Z"]];

  // chữ thường, bỏ dấu tiếng Việt (đ → d), gộp khoảng trắng: "Váy  Lụa Đỏ" → "vay lua do"
  const fold = (s) =>
    String(s ?? "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

  const num = (v) => (typeof v === "number" ? v : Number.isFinite(Date.parse(v)) ? Date.parse(v) / 1000 : Number(v) || 0);

  // Lọc (mọi từ của ô tìm đều có trong chữ của mục, không dấu) → sắp xếp → cắt `limit` mục đầu.
  // sort: "new" | "old" theo get.time · "name" theo get.name · khác ("" / "order") giữ thứ tự gốc.
  function query(items, st = {}, get = {}) {
    const all = Array.isArray(items) ? items : [];
    const name = get.name || ((it) => it.name);
    const text = get.text || name;
    const kind = get.kind || ((it) => it.kind);
    const time = get.time || ((it) => it.created ?? it.created_at);
    const words = fold(st.q).split(" ").filter(Boolean);
    let out = all.filter((it) => {
      if (st.kind && st.kind !== "all" && kind(it) !== st.kind) return false;
      if (!words.length) return true;
      const t = fold(text(it));
      return words.every((w) => t.includes(w));
    });
    if (st.sort === "name") {
      const key = new Map(out.map((it) => [it, fold(name(it))]));
      out = out.slice().sort((a, b) => key.get(a).localeCompare(key.get(b), "vi", { numeric: true }));
    } else if (st.sort === "new" || st.sort === "old") {
      const dir = st.sort === "new" ? -1 : 1;
      out = out.slice().sort((a, b) => dir * (num(time(a)) - num(time(b))));
    }
    const limit = Math.max(1, st.limit || st.page || PAGE); // st.page: cỡ trang riêng của danh sách (mặc định 60)
    return { list: out.slice(0, limit), all: out, matched: out.length, total: all.length, more: out.length > limit, left: Math.max(0, out.length - limit) };
  }

  const countText = (res) => `${res.matched} / ${res.total}`;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { PAGE, SORTS, fold, query, countText };
    return;
  }

  // ==================== UI ====================
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const opts = (list, cur) => list.map(([k, n]) => `<option value="${esc(k)}"${k === cur ? " selected" : ""}>${esc(n)}</option>`).join("");

  // opt: { search = true, placeholder, sorts = SORTS (false = ẩn), kinds: [[k, tên]] (có "all" đầu nếu muốn), count = true }
  function bar(id, st, opt = {}) {
    const sorts = opt.sorts === false ? null : opt.sorts || SORTS;
    return `<div class="lk-bar" data-lk="${esc(id)}">` +
      (opt.search === false ? "" : `<label class="lk-q">${ic("search")}<input type="search" class="input" data-lk-q value="${esc(st.q || "")}" placeholder="${esc(opt.placeholder || "Tìm (gõ không dấu cũng được)")}" /></label>`) +
      (opt.kinds?.length ? `<select class="select sm" data-lk-kind title="Lọc">${opts(opt.kinds, st.kind || opt.kinds[0][0])}</select>` : "") +
      (sorts ? `<select class="select sm" data-lk-sort title="Sắp xếp">${opts(sorts, st.sort)}</select>` : "") +
      (opt.count === false ? "" : `<span class="lk-count" data-lk-count title="Đang hiện / tổng"></span>`) +
      `</div>`;
  }

  // Cuối danh sách: còn mục thì nút "Tải thêm"; có mục mà không khớp tìm / lọc thì báo + nút xóa tìm. Trống hẳn: "".
  function foot(id, res, opt = {}) {
    if (res.total && !res.matched)
      return `<div class="lk-none">${ic("search-x")}<strong>${esc(opt.none || "Không có mục khớp")}</strong><span>Đổi từ khóa hoặc bộ lọc.</span>` +
        `<button type="button" class="btn btn-ghost sm" data-lk-clear="${esc(id)}">${ic("x")}Xóa tìm và lọc</button></div>`;
    if (res.more)
      return `<button type="button" class="btn btn-ghost sm lk-more" data-lk-more="${esc(id)}">${ic("chevrons-down")}Tải thêm<span>còn ${res.left}</span></button>`;
    return "";
  }

  // "Tải thêm": box đang có đúng st.grow mục (sel) thì nối mục mới + chân mới, trả true; không thì false (vẽ lại cả).
  // Nối từng nhóm CHUNK mục mỗi khung hình: cuộn không khựng một nhịp dài; bị vẽ lại giữa chừng (số mục lệch) thì thôi.
  const CHUNK = 12;
  function append(box, id, st, res, sel, html, footHtml = foot(id, res)) {
    const from = st.grow;
    if (!box || !from || box.querySelectorAll(sel).length !== from) return false;
    box.querySelectorAll(`[data-lk-more="${CSS.escape(id)}"]`).forEach((n) => (n.closest(".lk-row") || n).remove());
    const add = res.list.slice(from);
    const size = st.chunk || CHUNK; // dòng nặng (bảng luồng) nối ít hơn mỗi khung hình
    const step = (k) => {
      if (!box.isConnected || box.querySelectorAll(sel).length !== from + k) return;
      const part = add.slice(k, k + size);
      const last = k + size >= add.length;
      box.insertAdjacentHTML("beforeend", part.map(html).join("") + (last ? footHtml : ""));
      if (!last) requestAnimationFrame(() => step(k + size));
    };
    step(0);
    return true;
  }

  const reg = new Map(); // id → { st, run }
  function register(id, st, run) {
    reg.set(id, { st, run });
  }

  // đổi đếm "x / tổng" ở mọi thanh của id
  function count(id, res) {
    document.querySelectorAll(`[data-lk="${CSS.escape(id)}"] [data-lk-count]`).forEach((n) => (n.textContent = countText(res)));
  }

  const of = (el) => {
    const id = el.closest("[data-lk]")?.dataset.lk;
    return id ? [id, reg.get(id)] : [];
  };
  function more(id) {
    const r = reg.get(id);
    if (!r) return;
    r.st.grow = r.st.limit || r.st.page || PAGE; // số mục đang có: nơi vẽ nối thêm được thì chỉ vẽ phần mới
    r.st.limit = r.st.grow + (r.st.page || PAGE);
    r.run();
    r.st.grow = 0;
  }

  document.addEventListener("input", (e) => {
    if (!e.target.matches?.("[data-lk-q]")) return;
    const [, r] = of(e.target);
    if (!r) return;
    r.st.q = e.target.value;
    r.st.limit = 0;
    r.run();
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (!t.matches?.("[data-lk-sort], [data-lk-kind]")) return;
    const [, r] = of(t);
    if (!r) return;
    r.st[t.matches("[data-lk-sort]") ? "sort" : "kind"] = t.value;
    r.st.limit = 0;
    r.run();
  });
  document.addEventListener("click", (e) => {
    const m = e.target.closest?.("[data-lk-more]");
    if (m) return more(m.dataset.lkMore);
    const c = e.target.closest?.("[data-lk-clear]");
    const r = c && reg.get(c.dataset.lkClear);
    if (!r) return;
    r.st.q = "";
    r.st.kind = "all";
    r.st.limit = 0;
    document.querySelectorAll(`[data-lk="${CSS.escape(c.dataset.lkClear)}"] [data-lk-q]`).forEach((n) => (n.value = ""));
    document.querySelectorAll(`[data-lk="${CSS.escape(c.dataset.lkClear)}"] [data-lk-kind]`).forEach((n) => (n.selectedIndex = 0));
    r.run();
  });
  // cuộn gần đáy khung có nút "Tải thêm": tự tải trang kế (một lần mỗi khung hình)
  let ticking = false;
  document.addEventListener("scroll", (e) => {
    const box = e.target === document ? document.scrollingElement : e.target;
    if (ticking || !box?.querySelector) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const b = box.querySelector("[data-lk-more]");
      if (b && box.scrollTop + box.clientHeight >= box.scrollHeight - 400) more(b.dataset.lkMore);
    });
  }, true);

  window.ListKit = { PAGE, SORTS, fold, query, countText, bar, foot, register, count, append };
})();
