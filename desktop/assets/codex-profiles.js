// #205: mục "Codex (tạo ảnh)" ở tab Tài khoản. Hồ sơ Codex = thư mục CODEX_HOME; API FlowFit /api/images/codex/*.
// App chỉ hiện nhãn, email, gói, trạng thái (không bao giờ có token). Thêm: đăng nhập ChatGPT (link + mã thiết bị)
// hoặc đường dẫn thư mục có sẵn. Bật / tắt, xoá khỏi app (không xoá thư mục).
// #211: thanh quota 5h / tuần mỗi hồ sơ (FlowFit đọc qua codex app-server, cache 60 s; nút làm mới đọc lại ngay)
// + ô "Model Codex (tạo ảnh)" và "Effort Codex (tạo ảnh)" ở API & Cài đặt (lưu trong FlowFit codex_settings.json, trống = mặc định).
(function () {
  const API = "/flowfit/api/images/codex";
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ic = (name, cls) => `<i data-lucide="${name}"${cls ? ` class="${cls}"` : ""}></i>`;
  const toast = (msg, err) => window.EmBongUI?.showToast(msg, err);
  const PLAN = { plus: "Plus", pro: "Pro", free: "Free", team: "Team", business: "Business", enterprise: "Enterprise" };
  const st = { form: "", login: null, poll: 0 };

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      method: opts.method || "GET",
      headers: opts.body !== undefined ? { "Content-Type": "application/json" } : {},
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.error?.message || `HTTP ${res.status}`);
    return data;
  }

  const hhmm = (sec) => new Date(sec * 1000).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

  function badge(p) {
    const err = esc(p.error || "");
    if (p.status === "ready") return `<span class="badge badge-ok">Sẵn sàng</span>`;
    if (p.status === "resting") return `<span class="badge badge-warn" title="${err}">Hết lượt đến ${hhmm(p.rest_until)}</span>`;
    if (p.status === "off") return `<span class="badge badge-idle">Tắt</span>`;
    if (p.status === "no_login") return `<span class="badge badge-fail" title="Thư mục chưa có auth.json">Chưa đăng nhập</span>`;
    return `<span class="badge badge-fail" title="${err}">Lỗi</span>`;
  }

  // "1h 7m" / "5d 11h" / "12m" tới lúc làm mới
  function until(sec, now = Date.now() / 1000) {
    const d = Math.max(0, Math.round(sec - now));
    if (d < 60) return "sắp làm mới";
    const day = Math.floor(d / 86400), h = Math.floor((d % 86400) / 3600), m = Math.floor((d % 3600) / 60);
    return `làm mới sau ${day ? `${day}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`}`;
  }

  const level = (left) => (left > 50 ? "hi" : left >= 20 ? "mid" : "low");

  function bar(w) {
    if (!w) return "";
    const left = Math.round(w.left);
    return `<div class="cxq ${level(w.left)}" data-cx-quota title="${esc(w.label)}: còn ${left}%">
      <span class="cxq-l">${esc(w.label)}</span>
      <span class="cxq-bar"><i style="width:${Math.max(0, Math.min(100, w.left))}%"></i></span>
      <span class="cxq-v">${left}%</span>
      <span class="cxq-r">${w.resets_at ? esc(until(w.resets_at)) : ""}</span>
    </div>`;
  }

  function quota(q) {
    if (!q) return `<span class="muted">—</span>`;
    if (q.error) return `<span class="badge badge-${q.error === "Cần đăng nhập lại" ? "fail" : "idle"}" title="${esc(q.error)}">${esc(q.error === "Cần đăng nhập lại" ? q.error : "Chưa đọc được")}</span>`;
    return bar(q.primary) + bar(q.secondary) || `<span class="muted">—</span>`;
  }

  function row(p) {
    const id = esc(p.id);
    return `<tr data-cx-id="${id}" title="${esc(p.path)}${p.error ? `\n${esc(p.error)}` : ""}">
      <td><strong>${esc(p.label)}</strong></td>
      <td>${esc(p.email || "—")}</td>
      <td>${esc(PLAN[p.plan] || p.plan || "—")}</td>
      <td class="cxq-cell">${quota(p.quota)}</td>
      <td>${badge(p)}${p.uses ? ` <span class="muted">${p.uses} ảnh</span>` : ""}</td>
      <td>
        <div class="menu-wrap">
          <button class="icon-btn sm" data-menu-trigger title="Thao tác">${ic("ellipsis")}</button>
          <div class="menu right" role="menu">
            <button class="menu-item" data-cx-action="toggle" data-id="${id}" data-on="${p.enabled ? "1" : ""}">${ic(p.enabled ? "pause" : "play")}<span>${p.enabled ? "Tắt" : "Bật lại"}</span></button>
            <div class="menu-sep"></div>
            <button class="menu-item danger" data-cx-action="delete" data-id="${id}" data-label="${esc(p.label)}">${ic("trash-2")}<span>Xoá khỏi app</span></button>
          </div>
        </div>
      </td>
    </tr>`;
  }

  function renderForm() {
    const box = $("#cxForm");
    const lg = st.login;
    if (lg && lg.status === "waiting") {
      box.innerHTML = `<div class="kv-line cx-login">
        <span>${ic("log-in")} Đăng nhập hồ sơ <b>${esc(lg.label)}</b>: mở <a href="${esc(lg.url)}" target="_blank" rel="noopener" id="cxLoginUrl">${esc(lg.url || "đang lấy link…")}</a> rồi nhập mã <b id="cxLoginCode">${esc(lg.code || "…")}</b></span>
        <span class="muted">Chờ đăng nhập xong · mã hết hạn sau 15 phút</span>
        <button class="btn sm" id="cxLoginCancel">${ic("x")}<span>Huỷ</span></button>
      </div>`;
    } else if (st.form === "login") {
      box.innerHTML = `<form class="kv-line" id="cxLoginForm">
        <input class="input sm" id="cxLabel" maxlength="40" placeholder="Nhãn hồ sơ, vd acc7" required />
        <span class="muted">App tạo thư mục ~/.codex_profiles/&lt;nhãn&gt; rồi chạy codex login</span>
        <button class="btn btn-primary sm" type="submit">${ic("log-in")}<span>Đăng nhập</span></button>
        <button class="btn sm" type="button" data-cx-close>${ic("x")}<span>Đóng</span></button>
      </form>`;
    } else if (st.form === "path") {
      box.innerHTML = `<form class="kv-line" id="cxPathForm">
        <input class="input sm" id="cxPath" maxlength="500" placeholder="Thư mục hồ sơ, vd /home/chinhan/.codex_profiles/acc1" required style="min-width:340px" />
        <input class="input sm" id="cxPathLabel" maxlength="40" placeholder="Nhãn (tuỳ chọn)" />
        <button class="btn btn-primary sm" type="submit">${ic("plus")}<span>Thêm</span></button>
        <button class="btn sm" type="button" data-cx-close>${ic("x")}<span>Đóng</span></button>
      </form>`;
    } else {
      box.innerHTML = "";
    }
    box.classList.toggle("hidden", !box.innerHTML);
  }

  async function load(refresh) {
    const block = $("#cxBlock");
    if (!block) return;
    try {
      const d = await api(`${API}/profiles${refresh ? "?refresh=1" : ""}`);
      $("#cxSumReady").textContent = `${d.ready || 0}/${d.total || 0}`;
      $("#cxBody").innerHTML = (d.profiles || []).length
        ? d.profiles.map(row).join("")
        : `<tr><td colspan="6" class="muted" style="text-align:center;padding:18px">Chưa có hồ sơ Codex · bấm Thêm tài khoản Codex</td></tr>`;
      block.classList.remove("hidden");
    } catch {
      block.classList.add("hidden"); // FlowFit chưa chạy
    }
  }

  async function pollLogin() {
    clearTimeout(st.poll);
    const lg = st.login;
    if (!lg || lg.status !== "waiting") return;
    try {
      st.login = await api(`${API}/login/${encodeURIComponent(lg.id)}`);
    } catch (err) {
      st.login = { ...lg, status: "failed", error: err.message };
    }
    const now = st.login;
    if (now.status === "waiting") {
      renderForm();
      st.poll = setTimeout(pollLogin, 2000);
      return;
    }
    if (now.status === "done") toast(`Đã thêm hồ sơ Codex ${now.label}${now.email ? ` (${now.email})` : ""}`);
    else if (now.status === "failed") toast(`Đăng nhập Codex ${now.label} không xong: ${now.error}`, true);
    st.form = now.status === "failed" ? "login" : "";
    renderForm();
    load();
  }

  async function act(el) {
    const id = el.dataset.id;
    if (el.dataset.cxAction === "toggle") {
      const p = await api(`${API}/profiles/${encodeURIComponent(id)}`, { method: "PATCH", body: { enabled: !el.dataset.on } });
      toast(p.enabled ? `Đã bật hồ sơ Codex ${p.label}` : `Đã tắt hồ sơ Codex ${p.label}`);
    } else if (el.dataset.cxAction === "delete") {
      await api(`${API}/profiles/${encodeURIComponent(id)}`, { method: "DELETE" });
      toast(`Đã xoá hồ sơ Codex ${el.dataset.label} khỏi app (thư mục giữ nguyên)`);
    }
    load();
  }

  function bind() {
    const block = $("#cxBlock");
    if (!block || block.dataset.bound) return;
    block.dataset.bound = "1";
    block.querySelector("summary").addEventListener("click", (e) => {
      const stop = e.target.closest("[data-stop]");
      if (!stop) return;
      e.preventDefault();
      block.open = true;
      if (stop.id === "btnCxRefresh") {
        stop.disabled = true;
        load(true).finally(() => (stop.disabled = false));
        return;
      }
      if (st.login?.status !== "waiting") st.form = stop.id === "btnCxLogin" ? "login" : "path";
      renderForm();
      ($("#cxLabel") || $("#cxPath"))?.focus();
    });
    block.addEventListener("click", async (e) => {
      const el = e.target.closest("[data-cx-action], [data-cx-close], #cxLoginCancel");
      if (!el) return;
      try {
        if (el.matches("[data-cx-close]")) {
          st.form = "";
          renderForm();
        } else if (el.id === "cxLoginCancel") {
          clearTimeout(st.poll);
          st.login = await api(`${API}/login/${encodeURIComponent(st.login.id)}`, { method: "DELETE" });
          st.form = "";
          renderForm();
          toast("Đã huỷ đăng nhập Codex");
        } else {
          await act(el);
        }
      } catch (err) {
        toast(err.message, true);
      }
    });
    block.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        if (e.target.id === "cxLoginForm") {
          st.login = await api(`${API}/login`, { method: "POST", body: { label: $("#cxLabel").value.trim() } });
          renderForm();
          st.poll = setTimeout(pollLogin, 2000);
        } else if (e.target.id === "cxPathForm") {
          const p = await api(`${API}/profiles`, { method: "POST", body: { path: $("#cxPath").value.trim(), label: $("#cxPathLabel").value.trim() } });
          toast(`Đã thêm hồ sơ Codex ${p.label}${p.email ? ` (${p.email})` : ""}`);
          st.form = "";
          renderForm();
          load();
        }
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  // ─── API & Cài đặt: Model + Effort Codex (tạo ảnh) ───
  let codexModels = [];

  function fillEfforts(cur) {
    const eff = $("#setCodexEffort");
    const sel = $("#setCodexModel");
    if (!eff || !sel) return;
    const m = codexModels.find((x) => x.id === sel.value) || codexModels.find((x) => x.default);
    const list = m?.efforts || [];
    eff.innerHTML = `<option value="">Mặc định của model${m?.default_effort ? ` (${m.default_effort})` : ""}</option>`;
    for (const e of list) eff.add(new Option(e, e));
    if (cur && !list.includes(cur)) eff.add(new Option(cur, cur));
    eff.value = cur || "";
  }

  async function loadModels() {
    const sel = $("#setCodexModel");
    const eff = $("#setCodexEffort");
    if (!sel) return;
    try {
      const d = await api(`${API}/models`);
      codexModels = d.models || [];
      const cur = sel.dataset.dirty ? sel.value : d.model || "";
      const curEff = eff?.dataset.dirty ? eff.value : d.effort || "";
      sel.innerHTML = `<option value="">Mặc định của Codex</option>`;
      for (const m of codexModels) sel.add(new Option(`${m.name}${m.default ? " (mặc định)" : ""}`, m.id));
      if (cur && ![...sel.options].some((o) => o.value === cur)) sel.add(new Option(cur, cur));
      sel.value = cur;
      fillEfforts(curEff);
      sel.title = codexModels.length ? "Danh sách lấy từ Codex (model/list)" : "Chưa đọc được danh sách model (cần một hồ sơ Codex đã đăng nhập)";
    } catch {
      sel.title = "FlowFit chưa chạy";
    }
  }

  function bindSettings() {
    const sel = $("#setCodexModel");
    const eff = $("#setCodexEffort");
    if (!sel || sel.dataset.bound) return;
    sel.dataset.bound = "1";
    sel.addEventListener("change", () => {
      sel.dataset.dirty = "1";
      const keep = eff?.value || "";
      fillEfforts(keep);
      if (eff && eff.value !== keep) eff.dataset.dirty = "1";
    });
    eff?.addEventListener("change", () => (eff.dataset.dirty = "1"));
    sel.addEventListener("focus", () => sel.options.length <= 1 && loadModels());
    $("#btnSaveSettings")?.addEventListener("click", async () => {
      if (!sel.dataset.dirty && !eff?.dataset.dirty) return;
      try {
        await api(`${API}/settings`, { method: "PUT", body: { model: sel.value, effort: eff?.value || "" } });
        delete sel.dataset.dirty;
        if (eff) delete eff.dataset.dirty;
      } catch (err) {
        toast(`Chưa lưu được model Codex: ${err.message}`, true);
      }
    });
    loadModels();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindSettings);
  else bindSettings();

  window.CodexProfiles = {
    show() {
      bind();
      load();
    },
    loadModels,
    until,
    level,
  };
})();
