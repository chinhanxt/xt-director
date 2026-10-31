"use strict";
// Cửa sổ chọn KOL dùng chung (#157): tab KOL, nút "KOL từ thư viện" cạnh ô Nhân vật ở Sản xuất.
// Cùng giao diện với cửa sổ chọn KOL của Tạo ảnh (assets/image-gen.js openPick/renderPick); image-gen.js chưa nối vào đây.
(() => {
  const ic = (name, cls) => `<i data-lucide="${name}"${cls ? ` class="${cls}"` : ""}></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fileUrl = (p) => (String(p || "").startsWith("/files/") ? `/flowfit${p}` : p || "");
  const thumbUrl = (k) => fileUrl(k.thumb || k.image);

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
      const msg = data.error?.message || (typeof data.error === "string" ? data.error : "") || (typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg).join("; ") : "");
      const err = new Error(res.status === 503 ? "Cần dịch vụ FlowFit, hiện chưa chạy." : msg || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // KOL → ảnh như khi tải từ máy ở ô Nhân vật (renderer.js hiddenCharacterImageInput)
  async function toImage(kol) {
    const res = await fetch(fileUrl(kol.image));
    if (!res.ok) throw new Error(`không tải được ảnh KOL (HTTP ${res.status})`);
    const blob = await res.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
    return { name: `KOL ${kol.name}.jpg`, mime: blob.type || "image/jpeg", dataUrl, b64: dataUrl.slice(dataUrl.indexOf(",") + 1), role: "character", kolId: kol.id };
  }

  let box = null;
  function close() {
    box?.remove();
    box = null;
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e) {
    if (e.key === "Escape") close();
  }

  // Mở cửa sổ chọn; bấm một KOL thì gọi onPick(kol, ảnh) rồi đóng.
  async function open({ title = "Chọn chân dung KOL", hint = "Bấm một KOL để đưa vào ô Nhân vật", onPick } = {}) {
    close();
    box = document.createElement("div");
    box.className = "modal-backdrop kol-pick";
    box.innerHTML = `<div class="modal-box" role="dialog" aria-label="${esc(title)}">
        <div class="modal-header"><span>${ic("contact-round")}${esc(title)}</span><button class="icon-btn sm" data-kp-close title="Đóng (Esc)">${ic("x")}</button></div>
        <div class="kp-tools"></div>
        <div class="kp-bd"><div class="empty">${ic("loader-circle", "spin")}<strong>Đang tải…</strong></div></div>
        <div class="modal-foot"><span class="kp-hint">${esc(hint)}</span><button class="btn" data-kp-close>Đóng</button></div>
      </div>`;
    const me = box;
    document.body.appendChild(box);
    document.addEventListener("keydown", onKey);
    box.addEventListener("click", async (e) => {
      if (e.target === box || e.target.closest("[data-kp-close]")) return close();
      if (e.target.closest("[data-kp-tab]")) {
        close();
        return window.EmBongUI?.switchView("kol");
      }
      const btn = e.target.closest("[data-kp-id]");
      if (!btn || btn.disabled) return;
      const kol = kols.find((k) => k.id === btn.dataset.kpId);
      btn.disabled = true;
      btn.classList.add("is-busy");
      try {
        const img = await toImage(kol);
        close();
        onPick?.(kol, img);
      } catch (err) {
        btn.disabled = false;
        btn.classList.remove("is-busy");
        window.EmBongUI?.showToast(`Không lấy được ảnh KOL: ${err.message}`, true);
      }
    });
    let kols = [];
    const bd = box.querySelector(".kp-bd");
    try {
      kols = await api("/flowfit/api/kols");
    } catch (err) {
      if (box === me) bd.innerHTML = `<div class="empty">${ic("circle-alert")}<strong>${esc(err.message)}</strong></div>`;
      return;
    }
    if (box !== me) return;
    // #192: tìm không dấu, đếm "x / tổng", tải dần (ListKit); chỉ vẽ lại lưới nên ô tìm giữ con trỏ
    const kit = window.ListKit;
    const lk = { q: "", sort: "", limit: 0 };
    const paintGrid = () => {
      if (box !== me) return;
      const res = kit ? kit.query(kols, lk) : { list: kols, total: kols.length, matched: kols.length };
      kit?.count("kol-pick", res);
      const tile = (k) => `<button class="kp" data-kp-id="${esc(k.id)}" title="${esc(k.name)}"><img src="${esc(thumbUrl(k))}" alt="" loading="lazy" decoding="async" /><span>${esc(k.name)}</span></button>`;
      if (kit?.append(bd.querySelector(".kp-grid"), "kol-pick", lk, res, ".kp", tile, kit.foot("kol-pick", res))) return;
      bd.innerHTML = `<div class="kp-grid">${res.list
        .map((k) => `<button class="kp" data-kp-id="${esc(k.id)}" title="${esc(k.name)}"><img src="${esc(thumbUrl(k))}" alt="" loading="lazy" decoding="async" /><span>${esc(k.name)}</span></button>`)
        .join("")}${kit ? kit.foot("kol-pick", res, { none: "Không có KOL khớp" }) : ""}</div>`;
    };
    if (kols.length && kit) {
      kit.register("kol-pick", lk, paintGrid);
      box.querySelector(".kp-tools").innerHTML = kit.bar("kol-pick", lk, { placeholder: "Tìm KOL theo tên", sorts: false });
      return paintGrid();
    }
    bd.innerHTML = kols.length
      ? `<div class="kp-grid">${kols
          .map((k) => `<button class="kp" data-kp-id="${esc(k.id)}" title="${esc(k.name)}"><img src="${esc(thumbUrl(k))}" alt="" loading="lazy" decoding="async" /><span>${esc(k.name)}</span></button>`)
          .join("")}</div>`
      : `<div class="empty">${ic("contact-round")}<strong>Chưa có KOL nào</strong><span>Thêm KOL ở tab KOL (tải ảnh hoặc tạo bằng AI), hoặc "Lưu vào KOL" từ Kho ảnh.</span><div class="empty-actions"><button class="btn" data-kp-tab>${ic("arrow-right")}Mở tab KOL</button></div></div>`;
  }

  // #200 Sản xuất · chọn ảnh Kho ảnh (src "kho", lọc theo mẫu) / Thư viện (src "lib") cùng cửa sổ, cùng lưới với chọn KOL.
  // Ảnh chọn thành File (tên kho-anh-<id>.png như "Dùng cho Sản xuất" #124) để Sản xuất đọc y như tải từ máy.
  // multi: bấm ảnh để đánh dấu, nút "Thêm" gửi mọi ảnh đã chọn theo thứ tự bấm. onPick(files)
  const toFile = async (url, name) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`không tải được ảnh (HTTP ${res.status})`);
    const blob = await res.blob();
    return new File([blob], name, { type: blob.type || "image/png" });
  };
  async function openImages({ src = "kho", multi = false, hint, onPick } = {}) {
    close();
    const kho = src === "kho";
    const title = kho ? "Chọn ảnh từ Kho ảnh" : "Chọn ảnh từ Thư viện";
    box = document.createElement("div");
    box.className = "modal-backdrop kol-pick";
    box.innerHTML = `<div class="modal-box" role="dialog" aria-label="${esc(title)}">
        <div class="modal-header"><span>${ic(kho ? "images" : "folder-open")}${esc(title)}</span><button class="icon-btn sm" data-kp-close title="Đóng (Esc)">${ic("x")}</button></div>
        <div class="kp-tools"></div>
        <div class="kp-bd"><div class="empty">${ic("loader-circle", "spin")}<strong>Đang tải…</strong></div></div>
        <div class="modal-foot"><span class="kp-hint">${esc(hint || (multi ? "Bấm ảnh để chọn, rồi bấm Thêm" : "Bấm một ảnh để gắn vào ô"))}</span>${
          multi ? `<button class="btn btn-primary" data-kp-add disabled>${ic("check")}Thêm<span data-kp-n></span></button>` : ""
        }<button class="btn" data-kp-close>Đóng</button></div>
      </div>`;
    const me = box;
    document.body.appendChild(box);
    document.addEventListener("keydown", onKey);
    let items = [];
    const picked = []; // key theo thứ tự bấm
    const send = async (keys, btn) => {
      if (btn) btn.disabled = true;
      try {
        const files = await Promise.all(keys.map((k) => items.find((x) => x.key === k)).map((it) => toFile(it.url, it.file)));
        close();
        onPick?.(files);
      } catch (err) {
        if (btn) btn.disabled = false;
        window.EmBongUI?.showToast(`Không lấy được ảnh: ${err.message}`, true);
      }
    };
    const paintPicked = () => {
      box.querySelectorAll("[data-kp-id]").forEach((b) => b.classList.toggle("on", picked.includes(b.dataset.kpId)));
      const add = box.querySelector("[data-kp-add]");
      if (add) add.disabled = !picked.length;
      const n = box.querySelector("[data-kp-n]");
      if (n) n.textContent = picked.length ? ` ${picked.length} ảnh` : "";
    };
    box.addEventListener("click", (e) => {
      if (e.target === box || e.target.closest("[data-kp-close]")) return close();
      if (e.target.closest("[data-kp-tab]")) {
        close();
        return window.EmBongUI?.switchView(kho ? "image" : "media");
      }
      const add = e.target.closest("[data-kp-add]");
      if (add) return picked.length && send(picked.slice(), add);
      const btn = e.target.closest("[data-kp-id]");
      if (!btn || btn.disabled) return;
      const key = btn.dataset.kpId;
      if (!multi) return send([key], btn);
      const i = picked.indexOf(key);
      i >= 0 ? picked.splice(i, 1) : picked.push(key);
      paintPicked();
    });
    const bd = box.querySelector(".kp-bd");
    let names = {};
    try {
      if (kho) {
        const [list, tpls] = await Promise.all([api("/flowfit/api/images"), api("/flowfit/api/images/templates").catch(() => [])]);
        names = Object.fromEntries((tpls || []).map((t) => [t.id, t.name]));
        items = (list || []).filter((x) => x.file).map((x) => ({
          key: x.id, url: fileUrl(x.file), file: `kho-anh-${x.id}.png`, name: x.summary_vi || names[x.template] || x.template || "Ảnh",
          kind: x.template || "", created: x.created,
        }));
      } else {
        const m = await api("/admin/media");
        items = (m.media || []).filter((x) => x.type === "image").map((x) => ({ key: x.name, url: x.url, file: x.name, name: x.name, created: x.created_at }));
      }
    } catch (err) {
      if (box === me) bd.innerHTML = `<div class="empty">${ic("circle-alert")}<strong>${esc(err.message)}</strong></div>`;
      return;
    }
    if (box !== me) return;
    if (!items.length) {
      bd.innerHTML = `<div class="empty">${ic("images")}<strong>${kho ? "Kho ảnh chưa có ảnh" : "Thư viện chưa có ảnh"}</strong><span>${
        kho ? "Tạo ảnh ở tab Tạo ảnh, ảnh xong sẽ vào Kho ảnh." : "Ảnh tải về từ Muse sẽ hiện ở Thư viện."
      }</span><div class="empty-actions"><button class="btn" data-kp-tab>${ic("arrow-right")}${kho ? "Mở Tạo ảnh" : "Mở Thư viện"}</button></div></div>`;
      return;
    }
    const kit = window.ListKit;
    const lk = { q: "", sort: "new", kind: "all", limit: 0 };
    const kinds = kho ? [["all", "Mọi mẫu"], ...[...new Set(items.map((x) => x.kind).filter(Boolean))].map((k) => [k, names[k] || k])] : null;
    const tile = (it) => `<button class="kp${picked.includes(it.key) ? " on" : ""}" data-kp-id="${esc(it.key)}" title="${esc(it.name)}"><img src="${esc(it.url)}" alt="" loading="lazy" decoding="async" /><span>${esc(it.name)}</span></button>`;
    const paintGrid = () => {
      if (box !== me) return;
      const res = kit ? kit.query(items, lk, { time: (it) => it.created, text: (it) => `${it.name} ${names[it.kind] || ""}` }) : { list: items, total: items.length, matched: items.length };
      kit?.count("img-pick", res);
      if (kit?.append(bd.querySelector(".kp-grid"), "img-pick", lk, res, ".kp", tile, kit.foot("img-pick", res, { none: "Không có ảnh khớp" }))) return;
      bd.innerHTML = `<div class="kp-grid">${res.list.map(tile).join("")}${kit ? kit.foot("img-pick", res, { none: "Không có ảnh khớp" }) : ""}</div>`;
    };
    if (kit) {
      kit.register("img-pick", lk, paintGrid);
      box.querySelector(".kp-tools").innerHTML = kit.bar("img-pick", lk, { placeholder: kho ? "Tìm ảnh theo tóm tắt, mẫu" : "Tìm ảnh theo tên", kinds: kinds && kinds.length > 2 ? kinds : null });
    }
    paintGrid();
  }

  window.KolPicker = { open, openImages, close, toImage, api, fileUrl, thumbUrl };
})();
