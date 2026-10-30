"use strict";
/* Sản xuất · Đạo diễn AI (#26): AI viết storyboard theo skill qua FlowFit /api/storyboard, mỗi clip một prompt + thoại,
   bấm Chạy thì luồng mang clipPlan và /admin/generate nhận `clips`. Chế độ Prompt cố định giữ nguyên như cũ. */
(() => {
  const MAX_CLIP = 10; // Muse tạo tối đa 10 giây mỗi clip
  const MAX_CLIPS = 6; // FlowFit /api/storyboard nhận 1–6 clip

  const seconds = (v) => Math.max(5, parseInt(String(v || "").replace(/[^\d]/g, ""), 10) || 20);

  // Cùng công thức với engine (clipSec = round(tổng / số clip), kẹp 5–10) để storyboard và clip Muse dài bằng nhau.
  function clipLayout(duration) {
    const total = seconds(duration);
    const clips = Math.min(MAX_CLIPS, Math.max(1, Math.ceil(total / MAX_CLIP)));
    return { clips, clipSec: Math.min(MAX_CLIP, Math.max(5, Math.round(total / clips))) };
  }

  function storyboardBody({ skillId, prompt, kolImage, productImage, duration, aspect, model, sensitive }) {
    const { clips, clipSec } = clipLayout(duration);
    return {
      skill_id: skillId,
      prompt: String(prompt || "").trim(),
      kol_image: kolImage || null,
      product_images: [productImage],
      clips,
      duration: clipSec,
      aspect,
      model: model || null,
      ...(sensitive ? { sensitive: true } : {}), // Chế độ nhạy cảm (#122): tắt thì body y như cũ
    };
  }

  function clipPlan(sb) {
    return (sb?.scenes || [])
      .map((s) => ({ prompt: String(s.video_prompt || "").trim(), dialogue: String(s.dialogue || "").trim() }))
      .filter((c) => c.prompt);
  }

  const clipRange = (i, clipSec) => `${i * clipSec}–${(i + 1) * clipSec}s`;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { clipLayout, storyboardBody, clipPlan, clipRange };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const toast = (msg, err) => ui()?.showToast(msg, err);
  const AUDIO = { on: "Có thoại", nodialogue: "Không thoại", off: "Tắt tiếng" };

  const st = {
    mode: ["director", "showcase"].includes(localStorage.getItem("embong_dir_mode")) ? localStorage.getItem("embong_dir_mode") : "prompt", // showcase = Khoe đồ nhanh (#215)
    skills: [],
    sb: null, // storyboard FlowFit + meta {skillId, skillName, clips, clipSec, model, productRowId}
    busy: false,
  };
  try {
    st.sb = JSON.parse(localStorage.getItem("embong_storyboard") || "null");
  } catch {
    st.sb = null;
  }
  const saveSb = () => localStorage.setItem("embong_storyboard", JSON.stringify(st.sb));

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
      throw new Error(e || `HTTP ${res.status}`);
    }
    return data;
  }

  // ---------- chế độ ----------
  function applyMode() {
    const director = st.mode === "director";
    $("#view-batch").classList.toggle("is-director", director);
    $("#view-batch").classList.toggle("is-showcase", st.mode === "showcase"); // assets/showcase.js
    document.querySelectorAll("[data-dir-mode]").forEach((b) => b.classList.toggle("is-active", b.dataset.dirMode === st.mode));
    renderAdvancedSub();
    if (director && !st.skills.length) loadSkills();
  }

  function renderAdvancedSub() {
    const audio = AUDIO[$("#bulkAudioSelect").value] || "";
    const box = st.mode === "director" ? "#dirMuseStitchCheck" : "#bulkMuseStitchCheck";
    const stitch = $(box).checked ? "Muse ghép clip" : "Từng clip";
    const adult = st.mode === "director" && $("#dirSensitiveCheck").checked ? " · 18+" : "";
    $("#bulkAdvancedSub").textContent = `${audio} · ${stitch}${adult}`;
  }

  // ---------- skill ----------
  async function loadSkills() {
    const sel = $("#dirSkillSelect");
    try {
      st.skills = await api("/flowfit/api/skills");
      const saved = localStorage.getItem("embong_dir_skill");
      sel.innerHTML = st.skills
        .map((s) => `<option value="${esc(s.id)}" title="${esc(s.desc || "")}" ${s.id === saved ? "selected" : ""}>${esc(s.name)}</option>`)
        .join("");
      sel.title = "Chủ đề video, quyết định cách AI dựng cảnh";
    } catch (err) {
      st.skills = [];
      sel.innerHTML = `<option value="">FlowFit chưa chạy</option>`;
      sel.title = `Không đọc được skill: ${err.message}`;
    }
  }

  const skillName = (id) => st.skills.find((s) => s.id === id)?.name || id;

  // ---------- viết storyboard ----------
  async function uploadImage(img) {
    const src = img.dataUrl || `data:${img.mime || "image/png"};base64,${img.b64}`;
    const blob = await (await fetch(src)).blob();
    const fd = new FormData();
    fd.append("file", blob, img.name || "anh.jpg");
    return (await api("/flowfit/api/uploads", { method: "POST", body: fd })).image;
  }

  // productRowId: Trợ lý · Tạo luồng chọn đúng SP của phiên; bấm nút thì dùng SP đầu.
  async function writeStoryboard(opts) {
    if (st.busy) return;
    if (!st.skills.length) await loadSkills(); // FlowFit có thể bật sau app
    const skillId = $("#dirSkillSelect").value;
    if (!skillId) return toast("Chưa có skill: FlowFit chưa chạy", true);
    const { character, products } = ui().getBulkImages();
    const product = products.find((p) => opts?.productRowId && p.rowId === opts.productRowId) || products[0];
    if (!product) return toast("Cần ít nhất 1 ảnh sản phẩm", true);
    const duration = $("#bulkDurationSelect").value;
    const model = $("#setAiModel")?.value || "";
    const sensitive = $("#dirSensitiveCheck").checked;
    st.busy = true;
    renderBusy();
    try {
      const [kolImage, productImage] = await Promise.all([character ? uploadImage(character) : "", uploadImage(product)]);
      const body = storyboardBody({
        skillId,
        prompt: $("#dirRequestInput").value,
        kolImage,
        productImage,
        duration,
        aspect: $("#bulkAspectSelect").value,
        model,
        sensitive,
      });
      const sb = await api("/flowfit/api/storyboard", { method: "POST", body });
      st.sb = {
        ...sb,
        meta: { skillId, skillName: skillName(skillId), clips: body.clips, clipSec: body.duration, duration, model, productRowId: product.rowId || "", sensitive },
      };
      saveSb();
      renderStoryboard();
      toast(`Đã viết storyboard ${body.clips} clip`);
    } catch (err) {
      toast(`Viết storyboard lỗi: ${err.message}`, true);
    } finally {
      st.busy = false;
      renderBusy();
    }
  }

  function renderBusy() {
    $("#btnDirWrite").disabled = st.busy;
    if ($("#btnDirRewrite")) $("#btnDirRewrite").disabled = st.busy;
    $("#btnDirWrite").querySelector("span:last-child").textContent = st.busy ? "Đang viết…" : "Viết storyboard";
  }

  // ---------- storyboard ----------
  function renderStoryboard() {
    const card = $("#dirStoryboard");
    const sb = st.sb;
    const scenes = sb?.scenes || [];
    $("#btnDirRun").disabled = !scenes.length;
    if (!scenes.length) {
      card.open = false;
      $("#dirSbTitle").textContent = "Chưa có · bấm Viết storyboard";
      $("#dirSbChips").innerHTML = "";
      $("#dirSbBody").innerHTML = "";
      return;
    }
    const m = sb.meta || {};
    $("#dirSbTitle").textContent = sb.title || "";
    $("#dirSbTitle").title = sb.title || "";
    $("#dirSbChips").innerHTML = [`${scenes.length} clip`, `${scenes.length * m.clipSec}s`, m.skillName]
      .filter(Boolean)
      .map((t) => `<span class="chip">${esc(t)}</span>`)
      .join("");
    const bible = (icon, label, text) =>
      `<details class="dx mini boxed"><summary>${ic(icon)}${label}<span class="dx-sub" title="${esc(text)}">${esc(text)}</span><span class="grow"></span>${ic("chevron-down")}</summary><div class="mini-body"><p class="bible">${esc(text)}</p></div></details>`;
    $("#dirSbBody").innerHTML = `
      <div class="sb-meta">
        <label class="inline-field"><span class="field-label">Tiêu đề</span><input class="input" data-sb-field="title" value="${esc(sb.title)}" /></label>
        <label class="inline-field"><span class="field-label">Caption</span><input class="input" data-sb-field="caption" value="${esc(sb.caption)}" /></label>
      </div>
      <div class="sb-bibles">${bible("user-round", "KOL", sb.kol_bible || "")}${bible("package-plus", "Sản phẩm", sb.product_bible || "")}</div>
      <div class="sb-clips">
        ${scenes
          .map(
            (s, i) => `
          <div class="clip-card">
            <div class="clip-head"><b>Clip ${i + 1}</b><span class="badge">${esc(s.purpose)}</span><span class="t">${clipRange(i, m.clipSec)}</span></div>
            <div class="with-ic">${ic("message-circle")}<input class="input" data-sb-clip="${i}" data-sb-key="dialogue" value="${esc(s.dialogue)}" placeholder="Không thoại" title="Lời thoại" /></div>
            <details class="dx mini">
              <summary>Prompt (EN)<span class="grow"></span>${ic("chevron-down")}</summary>
              <div class="mini-body">
                <textarea class="textarea" spellcheck="false" data-sb-clip="${i}" data-sb-key="video_prompt">${esc(s.video_prompt)}</textarea>
                <div class="end-state" title="Trạng thái cuối, clip sau nối từ đây">${ic("arrow-right")}<span>${esc(s.end_state)}</span></div>
              </div>
            </details>
          </div>`
          )
          .join("")}
      </div>
      <div class="row-actions">
        <button class="btn btn-ghost sm" id="btnDirRewrite" type="button" title="Bỏ bản này, AI viết lại từ đầu">${ic("rotate-ccw")}<span>Viết lại</span></button>
        <span class="grow"></span>
        ${m.model ? `<span class="muted-badge" title="Model viết storyboard">${esc(m.model)}</span>` : ""}
      </div>`;
    $("#btnDirRewrite").addEventListener("click", writeStoryboard);
  }

  function onEdit(e) {
    const t = e.target;
    if (!st.sb) return;
    if (t.dataset.sbField) st.sb[t.dataset.sbField] = t.value;
    else if (t.dataset.sbClip) st.sb.scenes[Number(t.dataset.sbClip)][t.dataset.sbKey] = t.value;
    else return;
    if (t.dataset.sbField === "title") $("#dirSbTitle").textContent = t.value;
    saveSb();
  }

  // ---------- chạy ----------
  function run(e) {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    const plan = clipPlan(st.sb);
    if (!plan.length) return toast("Chưa có storyboard", true);
    const m = st.sb.meta || {};
    const title = String(st.sb.title || "").trim();
    ui().runPlannedRow({
      prompt: ["Đạo diễn AI", m.skillName, title].filter(Boolean).join(" · "),
      clipPlan: plan,
      duration: m.duration, // thời lượng lúc viết storyboard, để clip Muse dài đúng như storyboard
      productRowId: m.productRowId,
      sensitive: Boolean(m.sensitive),
    });
  }

  function bind() {
    document.querySelectorAll("[data-dir-mode]").forEach((b) =>
      b.addEventListener("click", () => {
        st.mode = b.dataset.dirMode;
        localStorage.setItem("embong_dir_mode", st.mode);
        applyMode();
      })
    );
    $("#dirSkillSelect").addEventListener("change", (e) => localStorage.setItem("embong_dir_skill", e.target.value));
    const req = $("#dirRequestInput");
    req.value = localStorage.getItem("embong_dir_request") || "";
    req.addEventListener("input", () => localStorage.setItem("embong_dir_request", req.value));
    $("#btnDirClear").addEventListener("click", () => {
      req.value = "";
      localStorage.removeItem("embong_dir_request");
      st.sb = null;
      saveSb();
      renderStoryboard();
    });
    // Menu ⋯ của card Yêu cầu: gọi đúng các nút cũ của chế độ Prompt cố định.
    document.querySelectorAll("[data-dir-proxy]").forEach((b) => b.addEventListener("click", () => $(`#${b.dataset.dirProxy}`).click()));
    $("#btnDirWrite").addEventListener("click", writeStoryboard);
    $("#btnDirRun").addEventListener("click", run);
    $("#dirSbBody").addEventListener("input", onEdit);
    $("#bulkAudioSelect").addEventListener("change", renderAdvancedSub);
    $("#bulkMuseStitchCheck").addEventListener("change", renderAdvancedSub);
    $("#dirMuseStitchCheck").addEventListener("change", renderAdvancedSub);
    const adult = $("#dirSensitiveCheck");
    adult.checked = localStorage.getItem("embong_dir_sensitive") === "1";
    adult.addEventListener("change", () => {
      localStorage.setItem("embong_dir_sensitive", adult.checked ? "1" : "0");
      renderAdvancedSub();
    });
  }

  function init() {
    bind();
    applyMode();
    renderStoryboard();
  }

  document.addEventListener("DOMContentLoaded", init);
  window.DirectorView = { state: st, loadSkills, renderStoryboard, writeStoryboard, runStoryboard: run };
})();
