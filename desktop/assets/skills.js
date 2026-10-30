"use strict";
/* Trang Quản lý skill (#161): danh sách skill của các agent theo khu, tìm, xem / sửa (lint ngay khi lưu), bật / tắt,
   số lần được chọn + lần gần nhất (router-stats.jsonl), ô "Thử câu" hiện skill được chọn, điểm và tầng.
   API: /flowfit/api/skills/catalog · /file (GET, PUT) · /toggle · /try (flowfit/skill_select.py). */
(() => {
  const TIER = { a: "luật", b: "nhúng", c: "model nhẹ" };
  // #183 icon + màu nhấn nhẹ theo khu (màu ở styles.css .sk-a-<khu>)
  const AREA_ICON = { "dao-dien": "clapperboard", "hau-ky": "scissors", "tao-anh": "image-plus", "video-mau": "film" };

  // Lọc theo khu + chữ tìm (bỏ dấu, như bộ chọn): tên, key, mô tả, triggers.
  const fold = (s) =>
    String(s || "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  function filterItems(items, area, query) {
    const q = fold(query);
    return items.filter(
      (it) => (!area || it.area === area) && (!q || fold([it.name, it.key, it.description, ...(it.triggers || [])].join(" ")).includes(q)),
    );
  }

  // "3 lần · 2 giờ trước" từ {uses, last} (giây epoch)
  function usageText(it, now = Date.now() / 1000) {
    if (!it.uses) return "Chưa dùng";
    const s = Math.max(0, now - (it.last || now));
    const ago = s < 60 ? "vừa xong" : s < 3600 ? `${Math.floor(s / 60)} phút trước` : s < 86400 ? `${Math.floor(s / 3600)} giờ trước` : `${Math.floor(s / 86400)} ngày trước`;
    return `Chọn ${it.uses} lần · ${ago}`;
  }

  const lintCount = (it) => ({
    errors: (it.lint || []).filter((x) => x.level === "error").length,
    warns: (it.lint || []).filter((x) => x.level !== "error").length,
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { filterItems, usageText, lintCount, fold, TIER, AREA_ICON };
    return;
  }

  // ==================== UI ====================
  const API = "/flowfit/api/skills";
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const toast = (msg, err) => window.EmBongUI?.showToast(msg, err);
  const st = { items: [], areas: {}, area: "", query: "", key: null, text: "", loaded: false };

  async function api(path, opts = {}) {
    const res = await fetch(API + path, {
      ...opts,
      headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data?.detail?.message || data?.detail || data?.error?.message || `Lỗi ${res.status}`);
      err.lint = data?.detail?.lint;
      throw err;
    }
    return data;
  }

  async function load() {
    try {
      const data = await api("/catalog");
      st.items = data.items;
      st.areas = data.areas;
      st.loaded = true;
      renderAreas();
      renderList();
      const sel = $("#skTryArea");
      if (sel.options.length === 1)
        sel.insertAdjacentHTML("beforeend", Object.entries(st.areas).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(""));
    } catch (e) {
      $("#skList").innerHTML = `<p class="sk-empty">Không tải được skill: ${esc(e.message)}</p>`;
    }
  }

  function renderAreas() {
    const count = (a) => st.items.filter((it) => !a || it.area === a).length;
    $("#skAreas").innerHTML = [["", "Tất cả"], ...Object.entries(st.areas)]
      .map(([k, v]) => `<button class="sk-area ${k ? `sk-a-${k}` : ""} ${st.area === k ? "on" : ""}" data-area="${k}">${k ? `<i data-lucide="${AREA_ICON[k] || "puzzle"}"></i>` : ""}${esc(v)}<span>${count(k)}</span></button>`)
      .join("");
    $("#skCount").textContent = `${st.items.length} skill`;
  }

  function row(it) {
    const { errors, warns } = lintCount(it);
    const flags = [
      it.off ? `<span class="sk-flag" title="Bộ chọn bỏ qua skill này"><i data-lucide="eye-off"></i>Tắt</span>` : "",
      it.load === "always" ? `<span class="sk-flag" title="Luôn nạp, không qua bộ chọn"><i data-lucide="pin"></i>Luôn nạp</span>` : "",
      errors ? `<span class="sk-flag err" title="Lỗi chuẩn viết skill">${errors} lỗi</span>` : "",
      !errors && warns ? `<span class="sk-flag warn" title="Cảnh báo chuẩn viết skill">${warns} cảnh báo</span>` : "",
    ].join("");
    return `<button class="sk-row sk-a-${esc(it.area)} ${it.key === st.key ? "on" : ""} ${it.off ? "off" : ""}" data-key="${esc(it.key)}" title="${esc(it.key)}.md">
      <span class="sk-row-top"><span class="sk-ic"><i data-lucide="${AREA_ICON[it.area] || "puzzle"}"></i></span><b>${esc(it.name)}</b></span>
      <span class="sk-row-desc">${esc(it.description)}</span>
      <span class="sk-row-foot">${flags}<span class="sk-use ${it.uses ? "" : "none"}">${esc(usageText(it))}</span><code>${esc(it.key)}</code></span>
    </button>`;
  }

  // #192: sắp xếp (thứ tự gốc / tên / dùng gần đây / dùng nhiều), đếm "x / tổng", tải dần (ListKit)
  const lk = { sort: "", limit: 0, page: 200 }; // dòng skill nhẹ: trang 200 để thấy đủ các khu một lần
  const SORTS = [["", "Thứ tự gốc"], ["name", "Tên A–Z"], ["new", "Dùng gần đây"], ["uses", "Dùng nhiều"]];
  function renderList() {
    const kit = window.ListKit;
    const bar = $("#skLk");
    if (kit && bar && !bar.firstChild) {
      bar.innerHTML = kit.bar("skills", lk, { search: false, sorts: SORTS });
      kit.register("skills", lk, renderList);
    }
    let found = filterItems(st.items, st.area, st.query);
    if (lk.sort === "uses") found = found.slice().sort((a, b) => (b.uses || 0) - (a.uses || 0));
    const res = kit ? kit.query(found, { ...lk, sort: lk.sort === "uses" ? "" : lk.sort }, { time: (it) => it.last || 0 }) : { list: found, all: found, matched: found.length };
    res.total = st.items.length;
    kit?.count("skills", res);
    const items = res.list;
    if (!items.length) {
      $("#skList").innerHTML = `<p class="sk-empty">Không có skill khớp.</p>`;
      return;
    }
    const by = {};
    for (const it of items) (by[it.area] ||= []).push(it);
    $("#skList").innerHTML = Object.keys(st.areas)
      .filter((a) => by[a])
      .map((a) => `<div class="sk-group sk-a-${esc(a)}"><div class="sk-group-head">${esc(st.areas[a])}<span>${by[a].length}</span></div><div class="sk-cards">${by[a].map(row).join("")}</div></div>`)
      .join("") + (kit ? kit.foot("skills", res) : "");
  }

  function renderLint(issues, saved) {
    const box = $("#skLint");
    if (!issues?.length) {
      box.innerHTML = saved ? `<p class="sk-ok"><i data-lucide="circle-check"></i>Đã lưu · đúng chuẩn viết skill</p>` : "";
      return;
    }
    box.innerHTML = issues
      .map((x) => `<p class="sk-issue ${x.level === "error" ? "err" : "warn"}"><i data-lucide="${x.level === "error" ? "circle-x" : "triangle-alert"}"></i>${esc(x.msg)}</p>`)
      .join("");
  }

  async function open(key) {
    st.key = key;
    renderList();
    const it = st.items.find((x) => x.key === key);
    try {
      const data = await api(`/file?key=${encodeURIComponent(key)}`);
      st.text = data.text;
      $("#skEditName").textContent = it?.name || key;
      $("#skEditMeta").innerHTML = `<code>${esc(key)}.md</code><span>${esc(st.areas[it?.area] || "")}</span><span>${esc(usageText(it || {}))}</span>`;
      $("#skText").value = data.text;
      $("#skText").disabled = false;
      $("#skSave").disabled = true;
      $("#skOnWrap").classList.remove("hidden");
      $("#skOn").checked = !it?.off;
      renderLint(data.lint);
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function save() {
    const text = $("#skText").value;
    $("#skSave").disabled = true;
    try {
      const data = await api("/file", { method: "PUT", body: JSON.stringify({ key: st.key, text }) });
      st.text = text;
      renderLint(data.lint, true);
      toast("Đã lưu skill");
      await load();
    } catch (e) {
      renderLint(e.lint || [{ level: "error", msg: e.message }]);
      $("#skSave").disabled = false;
      toast("Skill chưa đúng chuẩn, chưa lưu", true);
    }
  }

  async function toggle() {
    const off = !$("#skOn").checked;
    try {
      await api("/toggle", { method: "POST", body: JSON.stringify({ key: st.key, off }) });
      const it = st.items.find((x) => x.key === st.key);
      if (it) it.off = off;
      renderList();
      toast(off ? "Đã tắt skill: bộ chọn bỏ qua" : "Đã bật skill");
    } catch (e) {
      $("#skOn").checked = off;
      toast(e.message, true);
    }
  }

  async function tryText() {
    const text = $("#skTryText").value.trim();
    if (!text) return;
    const out = $("#skTryOut");
    out.innerHTML = `<p class="sk-empty">Đang chọn…</p>`;
    try {
      const data = await api("/try", { method: "POST", body: JSON.stringify({ text, area: $("#skTryArea").value || null }) });
      const ms = Object.entries(data.ms || {}).map(([k, v]) => `${TIER[k] || k} ${Number(v).toFixed(1)} ms`).join(" · ");
      out.innerHTML = data.picks.length
        ? `<table class="data-table sk-try-table"><thead><tr><th>Skill</th><th>Điểm</th><th>Tầng</th><th>Vì sao</th></tr></thead><tbody>${data.picks
            .map(
              (p, i) => `<tr class="${i === 0 ? "row-selected" : ""}"><td><button class="sk-link" data-key="${esc(p.key)}">${esc(p.name)}</button><code>${esc(p.key)}</code></td><td class="num">${Number(p.score).toFixed(3)}</td><td><span class="badge ${p.tier === "a" ? "badge-ok" : "badge-idle"}">${esc(TIER[p.tier] || p.tier)}</span></td><td>${esc(p.why)}</td></tr>`,
            )
            .join("")}</tbody></table><p class="sk-ms">Tầng quyết định: ${esc(TIER[data.tier] || data.tier)} · ${esc(ms)}</p>`
        : `<p class="sk-empty">Không skill nào đủ gần. Agent sẽ nạp mặc định.</p>`;
    } catch (e) {
      out.innerHTML = `<p class="sk-empty">${esc(e.message)}</p>`;
    }
  }

  function bind() {
    $("#skRefresh").addEventListener("click", load);
    $("#skSearch").addEventListener("input", (e) => {
      st.query = e.target.value;
      lk.limit = 0;
      renderList();
    });
    $("#skAreas").addEventListener("click", (e) => {
      const b = e.target.closest("[data-area]");
      if (!b) return;
      st.area = b.dataset.area;
      lk.limit = 0;
      renderAreas();
      renderList();
    });
    $("#skList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-key]");
      if (b) open(b.dataset.key);
    });
    $("#skTryOut").addEventListener("click", (e) => {
      const b = e.target.closest("[data-key]");
      if (b) open(b.dataset.key);
    });
    $("#skText").addEventListener("input", () => {
      $("#skSave").disabled = $("#skText").value === st.text;
      $("#skLint").innerHTML = ""; // lỗi cũ không còn đúng với nội dung đang sửa
    });
    $("#skSave").addEventListener("click", save);
    $("#skOn").addEventListener("change", toggle);
    $("#skTryBtn").addEventListener("click", tryText);
    $("#skTryText").addEventListener("keydown", (e) => e.key === "Enter" && tryText());
  }

  function init() {
    if (!$("#view-skills")) return;
    bind();
    window.SkillsView = { show: () => (st.loaded ? null : load()), reload: load };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
