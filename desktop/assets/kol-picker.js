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
      const msg = data.error?.message || (typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg).join("; ") : "");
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

  window.KolPicker = { open, close, toImage, api, fileUrl, thumbUrl };
})();
