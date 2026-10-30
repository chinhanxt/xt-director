"use strict";
// Tab KOL (#157): lưới thẻ chân dung như Thư viện. Thêm KOL bằng tải ảnh hoặc tạo bằng AI (flowfit /api/kols/generate),
// sửa tên, xóa (xóa cả file ảnh), Dùng = đưa ảnh vào ô Nhân vật của luồng đang chọn ở Sản xuất.
(() => {
  const $ = (sel) => document.querySelector(sel);
  const ic = (name, cls) => `<i data-lucide="${name}"${cls ? ` class="${cls}"` : ""}></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const KP = () => window.KolPicker;
  const ui = () => window.EmBongUI;
  const toast = (msg, err) => ui()?.showToast(msg, err);
  const API = "/flowfit/api/kols";

  const st = { kols: [], uploading: [], editing: null, err: "", loaded: false };
  let poll = 0;

  const ago = (t) => {
    const s = Math.max(0, Date.now() / 1000 - (t || 0));
    if (s < 60) return "vừa xong";
    if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
    if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
    return `${Math.floor(s / 86400)} ngày trước`;
  };

  async function load() {
    try {
      st.kols = await KP().api(`${API}?all=1`);
      st.err = "";
    } catch (err) {
      st.err = err.message;
    }
    st.loaded = true;
    render();
    clearTimeout(poll);
    if (st.kols.some((k) => k.status === "creating")) poll = setTimeout(() => $("#view-kol.active") && load(), 3000);
  }

  function card(k) {
    if (k.status === "creating")
      return `<div class="media-item kol-card is-creating" data-kol="${esc(k.id)}">
          <div class="kol-ph">${ic("loader-circle", "spin")}<span>AI đang tạo ảnh<br />thường 1–4 phút</span></div>
          <div class="media-meta"><div class="media-name" title="${esc(k.description || "")}">${esc(k.name)}</div>
            <div class="media-sub"><span>Tạo bằng AI</span><span>${ago(k.created)}</span></div>
            <div class="media-actions"><span class="grow"></span><button class="icon-btn sm danger" data-kol-del="${esc(k.id)}" title="Hủy và xóa">${ic("trash-2")}</button></div></div></div>`;
    if (k.status === "error")
      return `<div class="media-item kol-card is-error" data-kol="${esc(k.id)}">
          <div class="kol-ph">${ic("circle-alert")}<span title="${esc(k.error)}">${esc(k.error || "Tạo ảnh lỗi")}</span></div>
          <div class="media-meta"><div class="media-name">${esc(k.name)}</div>
            <div class="media-sub"><span>Tạo bằng AI lỗi</span><span>${ago(k.created)}</span></div>
            <div class="media-actions"><span class="grow"></span><button class="icon-btn sm danger" data-kol-del="${esc(k.id)}" title="Xóa">${ic("trash-2")}</button></div></div></div>`;
    const name =
      st.editing === k.id
        ? `<input class="input kol-name-input" data-kol-name="${esc(k.id)}" value="${esc(k.name)}" maxlength="80" aria-label="Tên KOL" />`
        : `<div class="media-name" title="${esc(k.name)}">${esc(k.name)}</div>`;
    return `<div class="media-item kol-card" data-kol="${esc(k.id)}">
        <img class="media-preview" src="${esc(KP().thumbUrl(k))}" alt="" loading="lazy" decoding="async" data-kol-view="${esc(k.id)}" />
        <div class="media-meta">${name}
          <div class="media-sub"><span>${k.description ? "Tạo bằng AI" : "Chân dung"}</span><span>${ago(k.created)}</span></div>
          <div class="media-actions">
            <button class="btn sm grow" data-kol-use="${esc(k.id)}" title="Đưa ảnh vào ô Nhân vật của luồng đang chọn ở Sản xuất">${ic("user-check")}<span>Dùng</span></button>
            <button class="icon-btn sm" data-kol-edit="${esc(k.id)}" title="Sửa tên">${ic("pencil")}</button>
            <button class="icon-btn sm danger" data-kol-del="${esc(k.id)}" title="Xóa KOL và file ảnh">${ic("trash-2")}</button>
          </div></div></div>`;
  }

  const lk = { q: "", sort: "new", limit: 0 };
  function render() {
    const grid = $("#kolGrid");
    if (!grid) return;
    const bar = $("#kolLk");
    if (window.ListKit && bar && !bar.firstChild) {
      bar.innerHTML = window.ListKit.bar("kol", lk, { placeholder: "Tìm KOL theo tên, mô tả" });
      window.ListKit.register("kol", lk, render);
    }
    const ready = st.kols.filter((k) => !k.status).length;
    $("#kolStatTotal").textContent = String(ready);
    const up = st.uploading
      .map(
        (u) => `<div class="media-item kol-card is-creating"><div class="kol-ph">${ic("loader-circle", "spin")}<span>Đang nhập ảnh</span></div>
          <div class="media-meta"><div class="media-name">${esc(u)}</div><div class="media-sub"><span>Tải ảnh lên</span><span></span></div></div></div>`
      )
      .join("");
    if (!st.loaded) grid.innerHTML = `<div class="empty card" style="grid-column: 1 / -1">${ic("loader-circle", "spin")}<strong>Đang tải…</strong></div>`;
    else if (st.err) grid.innerHTML = `<div class="empty card" style="grid-column: 1 / -1">${ic("circle-alert")}<strong>${esc(st.err)}</strong></div>`;
    else if (!st.kols.length && !st.uploading.length)
      grid.innerHTML = `<div class="empty card" style="grid-column: 1 / -1">${ic("contact-round")}<strong>Chưa có KOL nào</strong>
          <span>KOL là chân dung dùng lại nhiều video: tải ảnh lên, hoặc mô tả để AI tạo. Bấm Dùng để gắn vào ô Nhân vật ở Sản xuất.</span>
          <div class="empty-actions"><button class="btn" data-kol-add="upload">${ic("upload")}Tải ảnh</button><button class="btn" data-kol-add="ai">${ic("sparkles")}Tạo bằng AI</button></div></div>`;
    else {
      // #192: tìm không dấu theo tên / mô tả, sắp xếp, đếm "x / tổng", tải dần (ListKit)
      const kit = window.ListKit;
      const res = kit ? kit.query(st.kols, lk, { text: (k) => `${k.name} ${k.description || ""}` }) : { list: st.kols, total: st.kols.length, matched: st.kols.length };
      kit?.count("kol", res);
      const foot = kit ? kit.foot("kol", res, { none: "Không có KOL khớp" }) : "";
      if (!up && kit?.append(grid, "kol", lk, res, ".kol-card", card, foot)) return;
      grid.innerHTML = up + res.list.map(card).join("") + foot;
    }
    const input = grid.querySelector("[data-kol-name]");
    if (input) {
      input.focus();
      input.select();
    }
  }

  async function upload(files) {
    const list = [...files].filter((f) => /^image\//.test(f.type));
    if (!list.length) return;
    const names = list.map((f) => f.name.replace(/\.[^.]+$/, "").slice(0, 80) || "KOL");
    st.uploading.push(...names);
    render();
    let ok = 0;
    for (const [i, f] of list.entries()) {
      const fd = new FormData();
      fd.append("name", names[i]);
      fd.append("file", f);
      try {
        const kol = await KP().api(API, { method: "POST", body: fd });
        st.kols.unshift(kol);
        ok++;
      } catch (err) {
        toast(`Không nhập được «${f.name}»: ${err.message}`, true);
      }
      st.uploading.splice(st.uploading.indexOf(names[i]), 1);
      render();
    }
    if (ok) toast(`Đã thêm ${ok} KOL`);
  }

  function openAiForm() {
    const box = document.createElement("div");
    box.className = "modal-backdrop kol-ai";
    box.innerHTML = `<div class="modal-box" role="dialog" aria-label="Tạo KOL bằng AI">
        <div class="modal-header"><span>${ic("sparkles")}Tạo KOL bằng AI</span><button class="icon-btn sm" data-x title="Đóng (Esc)">${ic("x")}</button></div>
        <div class="kol-form">
          <label class="field"><span class="field-label">Tên KOL</span><input class="input" id="kolAiName" maxlength="80" placeholder="VD: Linh" /></label>
          <label class="field"><span class="field-label">Mô tả chân dung</span><textarea class="input textarea" id="kolAiDesc" rows="4" maxlength="1500" placeholder="VD: cô gái Việt 25 tuổi, tóc ngang vai, da sáng, áo sơ mi trắng, nụ cười nhẹ"></textarea></label>
          <span class="kol-note">AI dùng tài khoản agy để vẽ một ảnh chân dung (thường 1–4 phút). Thẻ KOL hiện ngay, ảnh tự hiện khi xong.</span>
        </div>
        <div class="modal-foot"><button class="btn" data-x>Hủy</button><button class="btn btn-primary" id="kolAiGo">${ic("sparkles")}Tạo</button></div>
      </div>`;
    const close = () => {
      box.remove();
      document.removeEventListener("keydown", onKey);
    };
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    document.body.appendChild(box);
    box.querySelector("#kolAiName").focus();
    box.addEventListener("click", async (e) => {
      if (e.target === box || e.target.closest("[data-x]")) return close();
      if (!e.target.closest("#kolAiGo")) return;
      const description = box.querySelector("#kolAiDesc").value.trim();
      if (description.length < 3) return toast("Viết vài chữ mô tả chân dung KOL trước đã", true);
      const go = box.querySelector("#kolAiGo");
      go.disabled = true;
      go.classList.add("is-busy");
      try {
        const kol = await KP().api(`${API}/generate`, { method: "POST", body: { name: box.querySelector("#kolAiName").value, description } });
        close();
        st.kols.unshift(kol);
        render();
        toast(`AI đang tạo KOL ${kol.name}`);
        clearTimeout(poll);
        poll = setTimeout(load, 3000);
      } catch (err) {
        go.disabled = false;
        go.classList.remove("is-busy");
        toast(`Không tạo được KOL: ${err.message}`, true);
      }
    });
  }

  // Dùng: ảnh KOL vào ô Nhân vật của mọi luồng đang chọn chưa chạy (không có thì thêm 1 luồng mới)
  async function useKol(kol, img) {
    const rows = ui()?.getRows?.() || [];
    const n = rows.filter((r) => r.selected && r.status !== "running").length || 1;
    const labels = ui().attachImages(Array.from({ length: n }, () => img), "characterImage");
    toast(`Đã gắn KOL ${kol.name} vào ô Nhân vật: ${labels.join(", ")}`);
  }

  async function rename(id, name) {
    const k = st.kols.find((x) => x.id === id);
    st.editing = null;
    name = name.trim();
    if (!k || !name || name === k.name) return render();
    try {
      Object.assign(k, await KP().api(`${API}/${encodeURIComponent(id)}`, { method: "PATCH", body: { name } }));
      toast("Đã đổi tên KOL");
    } catch (err) {
      toast(`Không đổi được tên: ${err.message}`, true);
    }
    render();
  }

  function bind() {
    const view = $("#view-kol");
    $("#kolFileInput")?.addEventListener("change", (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = "";
      upload(files);
    });
    $("#btnKolRefresh")?.addEventListener("click", load);
    view?.addEventListener("click", async (e) => {
      const add = e.target.closest("[data-kol-add]");
      if (add) return add.dataset.kolAdd === "ai" ? openAiForm() : $("#kolFileInput").click();
      const t = (k) => e.target.closest(`[data-kol-${k}]`)?.getAttribute(`data-kol-${k}`);
      const kol = (id) => st.kols.find((x) => x.id === id);
      if (t("edit")) {
        st.editing = t("edit");
        return render();
      }
      if (t("view")) {
        const k = kol(t("view"));
        return k && ui()?.openPreview(KP().fileUrl(k.image), "image", k.name);
      }
      if (t("use")) {
        const btn = e.target.closest("[data-kol-use]");
        const k = kol(t("use"));
        btn.disabled = true;
        try {
          await useKol(k, await KP().toImage(k));
        } catch (err) {
          toast(`Không dùng được KOL: ${err.message}`, true);
        }
        btn.disabled = false;
        return;
      }
      if (t("del")) {
        const k = kol(t("del"));
        if (!k || !confirm(`Xóa KOL «${k.name}» và file ảnh của KOL này?`)) return;
        try {
          await KP().api(`${API}/${encodeURIComponent(k.id)}`, { method: "DELETE" });
          st.kols = st.kols.filter((x) => x.id !== k.id);
          render();
          toast(`Đã xóa KOL ${k.name}`);
        } catch (err) {
          toast(`Không xóa được: ${err.message}`, true);
        }
      }
    });
    view?.addEventListener("keydown", (e) => {
      const input = e.target.closest("[data-kol-name]");
      if (!input) return;
      if (e.key === "Enter") rename(input.dataset.kolName, input.value);
      if (e.key === "Escape") {
        st.editing = null;
        render();
      }
    });
    view?.addEventListener("focusout", (e) => {
      const input = e.target.closest("[data-kol-name]");
      if (input && st.editing === input.dataset.kolName) rename(input.dataset.kolName, input.value);
    });
    // Sản xuất: nút "KOL từ thư viện" cạnh ô Nhân vật
    $("#btnPickBulkKol")?.addEventListener("click", () =>
      KP().open({
        hint: "Bấm một KOL để làm ảnh Nhân vật cố định cho mọi luồng",
        onPick: (kol, img) => ui()?.setBulkCharacter(img, kol.name),
      })
    );
  }

  function show() {
    load();
  }

  window.KolView = { show, state: st, reload: load };
  document.addEventListener("DOMContentLoaded", bind);
})();
