"use strict";
/* Kịch bản AI (#28): khối Tùy chọn gập (agy + model, skill), menu Mẫu (FlowFit /api/scripts),
   tab Trợ lý (FlowFit /api/agent) với thẻ tóm tắt + Tạo luồng Đạo diễn AI. Muse chat và 3 provider cũ ở renderer.js. */
(() => {
  const PROVIDERS = { agy: "Antigravity", gemini: "Gemini", claude: "Claude", "muse-spark": "Muse-Spark" };
  const DURATIONS = [5, 6, 8, 10, 15, 20, 30, 40, 50, 60]; // các lựa chọn Thời lượng của Sản xuất

  // Dòng tóm tắt của khối Tùy chọn: "Antigravity · KOC review có thoại · 3 cảnh · 30s"
  function optionsSummary({ provider, skillName, count, duration }) {
    return [PROVIDERS[provider] || provider, skillName, `${count} cảnh`, duration].filter(Boolean).join(" · ");
  }

  // Brief của Trợ lý sang ô của Đạo diễn AI: thời lượng làm tròn lên lựa chọn gần nhất.
  function handoff(brief, settings, userTexts) {
    const total = Number(settings?.actual_seconds || brief.total_seconds || 20);
    const sec = DURATIONS.find((d) => d >= total) || 60;
    return {
      skillId: brief.skill_id || "",
      request: [brief.goal, ...userTexts].filter(Boolean).join("\n"),
      duration: `${sec}s`,
      aspect: brief.aspect || "9:16",
      audio: brief.dialogue === "none" ? "nodialogue" : "on",
    };
  }

  // Ảnh của phiên Trợ lý (FlowFit /files/uploads/...) sang ô ảnh Sản xuất: ảnh đầu của mỗi SP, KOL là ảnh nhân vật.
  function sessionImages(assets) {
    const file = (url) => url.split("/").pop();
    const model = assets?.model_image;
    return {
      character: model ? { name: file(model), url: `/flowfit${model}` } : null,
      products: (assets?.products || [])
        .filter((p) => p.images?.length)
        .map((p) => ({ name: p.name || file(p.images[0]), url: `/flowfit${p.images[0]}` })),
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { optionsSummary, handoff, sessionImages };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const toast = (msg, err) => ui()?.showToast(msg, err);
  const GREETING = "Bạn muốn làm video gì?";

  const st = { skills: [], templates: null, manage: false, sid: localStorage.getItem("embong_agent_sid") || "", session: null, busy: false, assetsKey: "" };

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
      const e = data.error?.message || data.error || (typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg).join("; ") : "");
      const err = new Error(e || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ---------- Tùy chọn ----------
  const skillName = (id) => st.skills.find((s) => s.id === id)?.name || "";

  function renderSummary() {
    $("#scriptOptionsSub").textContent = optionsSummary({
      provider: $("#scriptProviderSelect").value,
      skillName: skillName($("#scriptSkillSelect").value),
      count: $("#scriptCountSelect").value,
      duration: $("#scriptDurationSelect").value,
    });
  }

  async function loadSkills() {
    if (st.skills.length) return;
    const sel = $("#scriptSkillSelect");
    try {
      st.skills = await api("/flowfit/api/skills");
    } catch (err) {
      sel.title = `Chưa đọc được skill (FlowFit chưa chạy?): ${err.message}`;
      return;
    }
    const saved = localStorage.getItem("embong_script_skill") || "";
    sel.innerHTML =
      `<option value="">Không dùng</option>` +
      st.skills.map((s) => `<option value="${esc(s.id)}" title="${esc(s.desc || "")}">${esc(s.name)}</option>`).join("");
    sel.value = st.skills.some((s) => s.id === saved) ? saved : "";
    renderSummary();
  }

  async function loadAgyModels() {
    const sel = $("#scriptAgyModelSelect");
    try {
      const { models = [] } = await api("/admin/ai/models");
      for (const m of models) sel.add(new Option(m, m));
      sel.value = localStorage.getItem("embong_script_agy_model") || "";
      if (sel.selectedIndex < 0) sel.value = "";
    } catch (err) {
      sel.title = `Không đọc được danh sách model Antigravity: ${err.message}`;
    }
  }

  function bindOptions() {
    const provider = $("#scriptProviderSelect");
    const saved = localStorage.getItem("embong_script_provider");
    if (saved && PROVIDERS[saved] && saved !== provider.value) {
      provider.value = saved;
      provider.dispatchEvent(new Event("change"));
    }
    provider.addEventListener("change", () => localStorage.setItem("embong_script_provider", provider.value));
    $("#scriptAgyModelSelect").addEventListener("change", (e) => localStorage.setItem("embong_script_agy_model", e.target.value));
    $("#scriptSkillSelect").addEventListener("change", (e) => localStorage.setItem("embong_script_skill", e.target.value));
    $("#scriptOptions").addEventListener("change", renderSummary);
    $("#scriptOptions").addEventListener("toggle", () => $("#scriptOptions").open && loadSkills());
    renderSummary();
  }

  // ---------- Mẫu ----------
  async function loadTemplates() {
    try {
      st.templates = await api("/flowfit/api/scripts");
    } catch (err) {
      st.templates = null;
      $("#scriptTplList").innerHTML = `<div class="menu-item is-empty" title="${esc(err.message)}">FlowFit chưa chạy</div>`;
      return;
    }
    renderTemplates();
  }

  function renderTemplates() {
    const list = st.templates || [];
    const date = (t) => {
      const d = new Date(t * 1000);
      return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
    };
    $("#scriptTplList").innerHTML = list.length
      ? list
          .map((t) =>
            st.manage
              ? `<button class="menu-item danger" type="button" data-tpl-del="${esc(t.id)}" title="Xóa mẫu này">${ic("trash-2")}<span>${esc(t.title)}</span></button>`
              : `<button class="menu-item" type="button" data-tpl-use="${esc(t.id)}" title="Nạp mẫu">${ic("file-text")}<span>${esc(t.title)}</span><small>${date(t.created)}</small></button>`
          )
          .join("")
      : `<div class="menu-item is-empty">Chưa có mẫu</div>`;
    $("#btnScriptTplManage").querySelector("span").textContent = st.manage ? "Xong" : "Quản lý mẫu";
  }

  const reopenMenu = () => setTimeout(() => $(".tpl-menu").classList.add("open"));

  async function saveTemplate() {
    const topic = $("#scriptTopicInput").value.trim();
    const content = $("#scriptResultOutput").value.trim() || topic;
    if (!topic) return toast("Nhập Chủ đề trước khi lưu mẫu", true);
    if (content.length < 20) return toast("Kết quả quá ngắn để lưu mẫu (ít nhất 20 ký tự)", true);
    await loadSkills();
    const skillId = $("#scriptSkillSelect").value || st.skills.find((s) => s.id === "review")?.id || st.skills[0]?.id;
    if (!skillId) return toast("FlowFit chưa chạy, chưa lưu được mẫu", true);
    try {
      await api("/flowfit/api/scripts", { method: "POST", body: { title: topic.slice(0, 80), content: content.slice(0, 4500), skill_id: skillId } });
      toast("Đã lưu mẫu kịch bản");
      await loadTemplates();
    } catch (err) {
      toast(`Lưu mẫu lỗi: ${err.message}`, true);
    }
  }

  async function onTemplateClick(e) {
    const use = e.target.closest("[data-tpl-use]");
    const del = e.target.closest("[data-tpl-del]");
    if (use) {
      const t = (st.templates || []).find((x) => x.id === use.dataset.tplUse);
      if (!t) return;
      $("#scriptTopicInput").value = t.description || t.title;
      $("#scriptResultOutput").value = t.content;
      await loadSkills();
      if (st.skills.some((s) => s.id === t.skill_id)) {
        $("#scriptSkillSelect").value = t.skill_id;
        $("#scriptSkillSelect").dispatchEvent(new Event("change", { bubbles: true }));
      }
      toast(`Đã nạp mẫu "${t.title}"`);
    } else if (del) {
      reopenMenu();
      if (!confirm("Xóa mẫu kịch bản này?")) return;
      try {
        await api(`/flowfit/api/scripts/${encodeURIComponent(del.dataset.tplDel)}`, { method: "DELETE" });
        await loadTemplates();
      } catch (err) {
        toast(`Xóa mẫu lỗi: ${err.message}`, true);
      }
    }
  }

  function bindTemplates() {
    $(".tpl-menu [data-menu-trigger]").addEventListener("click", () => {
      st.manage = false;
      loadTemplates();
    });
    $("#scriptTplList").addEventListener("click", onTemplateClick);
    $("#btnScriptTplSave").addEventListener("click", saveTemplate);
    $("#btnScriptTplSaveQuick").addEventListener("click", saveTemplate);
    $("#btnScriptTplManage").addEventListener("click", () => {
      st.manage = !st.manage;
      renderTemplates();
      reopenMenu();
    });
  }

  // ---------- Tab chat ----------
  function setTab(tab) {
    $("#chatBox").dataset.tab = tab;
    document.querySelectorAll("[data-chat-tab]").forEach((b) => b.classList.toggle("is-active", b.dataset.chatTab === tab));
    $("#chatPromptInput").placeholder = tab === "agent" ? "Mô tả video muốn làm, Enter để gửi" : "Nhập tin nhắn, Enter để gửi";
    localStorage.setItem("embong_chat_tab", tab);
    if (tab === "agent" && st.sid && !st.session) loadSession();
  }

  // ---------- Trợ lý ----------
  const box = () => $("#agentMessagesBox");

  function bubble(role, text) {
    const div = document.createElement("div");
    div.className = `chat-msg ${role}`;
    div.textContent = text;
    box().appendChild(div);
    box().scrollTop = box().scrollHeight;
    return div;
  }

  function render() {
    const s = st.session;
    box().innerHTML = "";
    bubble("assistant", GREETING);
    if (!s) return;
    // Phiên cũ còn câu nhắc mở Google Flow (worker đã bỏ): ẩn đi, thẻ tóm tắt thay cho nó.
    for (const m of s.messages || []) if (!(m.role === "assistant" && /Google Flow/.test(m.text))) bubble(m.role, m.text);
    if (s.status === "ready" && s.plan?.ready) renderBrief(s);
    box().scrollTop = box().scrollHeight;
  }

  function renderBrief(s) {
    const b = s.brief || {};
    const products = (s.assets?.products || []).map((p) => p.name).filter(Boolean);
    const rows = [
      ["Mục tiêu", b.goal],
      ["Sản phẩm", products.join(", ")],
      ["Skill", skillName(b.skill_id) || b.skill_id],
      ["Video", `${s.plan.settings?.actual_seconds || b.total_seconds}s · ${b.aspect}`],
      ["Thoại", b.dialogue === "none" ? "Không thoại" : "Có thoại"],
    ].filter(([, v]) => v);
    const card = document.createElement("div");
    card.className = "brief-card";
    card.innerHTML = `
      <div class="kv">${rows.map(([k, v]) => `<span>${k}</span><span>${esc(v)}</span>`).join("")}</div>
      <div class="row-actions">
        <button class="icon-btn sm" type="button" data-brief-edit title="Sửa bản tóm tắt: gõ điều muốn đổi rồi gửi">${ic("pencil")}</button>
        <span class="grow"></span>
        <button class="btn btn-primary sm" type="button" data-brief-flow title="Mở Đạo diễn AI trong Sản xuất với tóm tắt này">${ic("list-plus")}<span>Tạo luồng</span></button>
      </div>`;
    box().appendChild(card);
  }

  async function loadSession() {
    try {
      st.session = await api(`/flowfit/api/agent/sessions/${encodeURIComponent(st.sid)}`);
    } catch (err) {
      if (err.status === 404) forget();
      return;
    }
    await loadSkills();
    render();
  }

  function forget() {
    st.sid = "";
    st.session = null;
    st.assetsKey = "";
    localStorage.removeItem("embong_agent_sid");
    render();
  }

  async function uploadImage(img) {
    const src = img.dataUrl || `data:${img.mime || "image/png"};base64,${img.b64}`;
    const blob = await (await fetch(src)).blob();
    const fd = new FormData();
    fd.append("file", blob, img.name || "anh.jpg");
    return (await api("/flowfit/api/uploads", { method: "POST", body: fd })).image;
  }

  // Ảnh của khung Viết kịch bản: mỗi ảnh sản phẩm là một sản phẩm, ảnh nhân vật là người mẫu.
  async function sessionAssets() {
    const { character, products } = ui().getScriptImages();
    const key = [character?.name, ...products.map((p) => `${p.name}:${(p.b64 || "").length}`)].join("|");
    if (key === st.assetsKey) return null;
    const list = products.slice(0, 20);
    const urls = await Promise.all(list.map(uploadImage));
    return {
      key,
      body: {
        products: list.map((p, i) => ({ name: String(p.name || `SP ${i + 1}`).replace(/\.[^.]+$/, "").slice(0, 200), images: [urls[i]] })),
        model_image: character ? await uploadImage(character) : null,
      },
    };
  }

  async function send() {
    if ($("#chatBox").dataset.tab !== "agent" || st.busy) return;
    const input = $("#chatPromptInput");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    st.busy = true;
    bubble("user", text);
    const wait = bubble("assistant", "Trợ lý đang đọc yêu cầu…");
    try {
      await loadSkills();
      const assets = await sessionAssets();
      if (!st.sid) {
        const s = await api("/flowfit/api/agent/sessions", { method: "POST", body: assets?.body || {} });
        st.sid = s.id;
        localStorage.setItem("embong_agent_sid", st.sid);
      } else if (assets) {
        await api(`/flowfit/api/agent/sessions/${encodeURIComponent(st.sid)}/assets`, { method: "PUT", body: assets.body });
      }
      if (assets) st.assetsKey = assets.key;
      const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      st.session = await api(`/flowfit/api/agent/sessions/${encodeURIComponent(st.sid)}/messages`, {
        method: "POST",
        body: { text, request_id: id },
      });
      render();
    } catch (err) {
      wait.textContent = err.status === 503 ? "Trợ lý cần dịch vụ FlowFit, hiện chưa chạy." : `Lỗi: ${err.message}`;
    } finally {
      st.busy = false;
    }
  }

  async function loadImage({ name, url }, role) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`không tải được ảnh ${name} (HTTP ${res.status})`);
    const blob = await res.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
    const id = `${role}_${Math.random().toString(36).slice(2, 9)}`;
    return { id, name, mime: blob.type || "image/jpeg", dataUrl, b64: dataUrl.slice(dataUrl.indexOf(",") + 1), role };
  }

  // Tạo luồng: điền Đạo diễn AI theo brief, chuyển ảnh SP + KOL của phiên, rồi tự viết storyboard.
  async function createFlow() {
    const s = st.session;
    if (!s?.plan?.ready || st.flowing) return;
    st.flowing = true;
    try {
      const h = handoff(s.brief || {}, s.plan.settings, (s.messages || []).filter((m) => m.role === "user").map((m) => m.text));
      const imgs = sessionImages(s.assets);
      const [character, ...products] = await Promise.all([
        imgs.character ? loadImage(imgs.character, "character") : null,
        ...imgs.products.map((p) => loadImage(p, "product")),
      ]);
      ui().switchView("batch");
      document.querySelector('[data-dir-mode="director"]')?.click();
      await window.DirectorView?.loadSkills();
      const set = (sel, value, ev = "change") => {
        const el = $(sel);
        if (!el || (el.tagName === "SELECT" && ![...el.options].some((o) => o.value === value))) return;
        el.value = value;
        el.dispatchEvent(new Event(ev, { bubbles: true }));
      };
      set("#dirSkillSelect", h.skillId);
      set("#dirRequestInput", h.request, "input");
      set("#bulkDurationSelect", h.duration);
      set("#bulkAspectSelect", h.aspect);
      set("#bulkAudioSelect", h.audio);
      const [productRowId] = ui().addSessionImages({ character, products });
      st.session = await api(`/flowfit/api/agent/sessions/${encodeURIComponent(st.sid)}/start`, { method: "POST" });
      await window.DirectorView?.writeStoryboard({ productRowId });
      if (window.DirectorView?.state.sb?.scenes?.length) $("#dirStoryboard").open = true; // mở sẵn để xem / sửa rồi Chạy
    } catch (err) {
      toast(`Tạo luồng lỗi: ${err.message}`, true);
    } finally {
      st.flowing = false;
    }
  }

  function bindAgent() {
    $("#btnSendChat").addEventListener("click", send);
    $("#chatPromptInput").addEventListener("keydown", (e) => e.key === "Enter" && send());
    $("#btnClearChat").addEventListener("click", () => $("#chatBox").dataset.tab === "agent" && forget());
    box().addEventListener("click", (e) => {
      if (e.target.closest("[data-brief-flow]")) createFlow();
      if (e.target.closest("[data-brief-edit]")) {
        const input = $("#chatPromptInput");
        input.placeholder = "Gõ điều muốn sửa, VD: đổi sang 20 giây, không thoại";
        input.focus();
      }
    });
  }

  function init() {
    bindOptions();
    bindTemplates();
    bindAgent();
    document.querySelectorAll("[data-chat-tab]").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.chatTab)));
    setTab(localStorage.getItem("embong_chat_tab") === "agent" ? "agent" : "muse");
    loadAgyModels();
    loadSkills();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
