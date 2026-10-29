"use strict";
/* Tab Đăng bài (#158): đăng bản Xuất MP4 của Hậu kỳ qua AutoSocial (FlowFit /api/publishing).
   Luồng: 1 chọn video (bản Xuất, có ảnh bìa) · 2 chọn tài khoản (Kết nối = cửa sổ đăng nhập, worker tự đọc ID)
   · 3 nội dung (caption, AI gợi ý, giờ đăng, YouTube "dành cho trẻ em?") · 4 Đăng, xác nhận 1 lần · hàng đợi.
   Công tắc "Bật đăng bài" ở API & Cài đặt (tắt mặc định). Đăng thật chỉ chạy khi người dùng bấm Đăng. */
(() => {
  const API = "/flowfit/api/publishing";
  const PLATFORMS = { tiktok: "TikTok", youtube: "YouTube", instagram: "Instagram" };
  // Trạng thái hàng đợi (publish_store) → nhãn tiếng Việt, màu badge, nút xử lý
  const STATUS = {
    scheduled: { label: "Chờ lịch", cls: "badge-idle", action: "cancel" },
    uploading: { label: "Đang đăng", cls: "badge-running", action: "" },
    submitting: { label: "Đang đăng", cls: "badge-running", action: "" },
    published: { label: "Đã đăng", cls: "badge-ok", action: "link" },
    failed: { label: "Lỗi", cls: "badge-fail", action: "retry" },
    cancelled: { label: "Đã hủy", cls: "badge-idle", action: "retry" },
    unknown: { label: "Cần kiểm tra", cls: "badge-warn", action: "reconcile" },
  };
  const ACTIONS = { cancel: "Hủy", retry: "Thử lại", reconcile: "Kiểm tra lại", link: "Xem bài" };
  const ACCOUNT = { ready: "Đã kết nối", connecting: "Đang kết nối", disconnected: "Chưa kết nối" };

  const statusOf = (s) => STATUS[s] || { label: "Cần kiểm tra", cls: "badge-warn", action: "" };
  const accountStatus = (s) => ACCOUNT[s] || ACCOUNT.disconnected;
  const accountName = (a) => `${a.label}${a.username ? ` · ${a.platform === "youtube" ? a.username : "@" + a.username}` : ""}`;

  // Văn bản lời thoại của bản dựng từ analysis.json (clips[].words[].w)
  function transcript(analysis) {
    return ((analysis && analysis.clips) || []).flatMap((c) => (c.words || []).map((w) => w.w)).join(" ").replace(/\s+/g, " ").trim();
  }

  function captionPrompt({ title, platform, speech }) {
    return [
      `Viết 1 caption tiếng Việt để đăng video bán hàng lên ${PLATFORMS[platform] || "mạng xã hội"}.`,
      "Ảnh đính kèm là ảnh bìa của video.",
      title ? `Tên bản dựng: ${title}.` : "",
      speech ? `Lời thoại trong video: "${speech.slice(0, 1500)}".` : "",
      "Câu mở đầu gây tò mò, 1–3 câu ngắn, cuối có 3–5 hashtag liên quan. Không dùng emoji.",
      "Chỉ trả về đúng nội dung caption, không giải thích.",
    ].filter(Boolean).join("\n");
  }

  // Nội dung lệnh đăng gửi FlowFit; when = giá trị ô datetime-local ("" = đăng ngay)
  function jobBody({ source, account, caption, when, kids, requestId }) {
    const body = { request_id: requestId, source, account_id: account.id, caption, confirmed: true,
      timezone: "Asia/Ho_Chi_Minh", scheduled_at: when ? new Date(when).toISOString() : null };
    if (account.platform === "youtube") body.made_for_kids = kids;
    return body;
  }

  // Thiếu gì để bấm Đăng (câu tiếng Việt) — rỗng = đủ
  function missing(s) {
    if (!s.enabled) return "Bật đăng bài trong API & Cài đặt trước";
    if (!s.source) return "Chọn video ở bước 1";
    const acc = s.accounts.find((a) => a.id === s.account);
    if (!acc) return "Chọn tài khoản ở bước 2";
    if (acc.status !== "ready") return "Kết nối tài khoản trước khi đăng";
    if (acc.platform === "youtube" && typeof s.kids !== "boolean") return "Chọn video có dành cho trẻ em không";
    if (s.when && new Date(s.when).getTime() < Date.now()) return "Giờ đăng đã qua, chọn giờ mới";
    return "";
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { STATUS, ACTIONS, statusOf, accountStatus, accountName, transcript, captionPrompt, jobBody, missing };
    return;
  }

  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const toast = (msg, err) => ui()?.showToast(msg, err);
  const ff = (p) => (p ? `/flowfit${p}` : "");
  const st = { enabled: false, exports: [], accounts: [], jobs: [], source: "", account: "", caption: "", when: "",
    kids: null, scheduleOn: false, note: "", busy: false, suggesting: false, loaded: false, timer: null, addPlatform: "tiktok" };

  async function api(url, opts = {}) {
    const res = await fetch(url, { method: opts.method || "GET",
      headers: opts.body !== undefined ? { "Content-Type": "application/json" } : {},
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const d = data.detail;
      const msg = data.error?.message || (typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg).join("; ") : "");
      throw new Error(msg || `HTTP ${res.status}`);
    }
    return data;
  }

  async function load() {
    try {
      const [acc, ex, jobs] = await Promise.all([api(`${API}/accounts`), api(`${API}/exports`), api(`${API}/jobs`)]);
      Object.assign(st, { enabled: acc.enabled, accounts: acc.accounts || [], exports: ex.exports || [], jobs, loaded: true, note: "" });
      if (st.source && !st.exports.some((e) => e.source === st.source)) st.source = "";
      if (!st.account && st.accounts.length) st.account = (st.accounts.find((a) => a.status === "ready") || st.accounts[0]).id;
    } catch (err) {
      st.loaded = true;
      st.note = `Chưa tải được Đăng bài: ${err.message}`;
    }
    paint();
    syncSwitch();
    poll();
  }

  function poll() {
    clearTimeout(st.timer);
    const live = st.jobs.some((j) => ["scheduled", "uploading", "submitting"].includes(j.status))
      || st.accounts.some((a) => a.status === "connecting");
    if (live && $("#view-publish.active")) st.timer = setTimeout(refreshQueue, 4000);
  }

  async function refreshQueue() {
    try {
      const [acc, jobs] = await Promise.all([api(`${API}/accounts`), api(`${API}/jobs`)]);
      Object.assign(st, { accounts: acc.accounts || [], jobs, enabled: acc.enabled });
      paint();
    } catch { /* thử lại ở lượt sau */ }
    poll();
  }

  const selected = () => st.exports.find((e) => e.source === st.source);
  const chosenAccount = () => st.accounts.find((a) => a.id === st.account);
  const when = (iso) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "");
  const fromEpoch = (s) => (s ? when(new Date(s * 1000).toISOString()) : "");

  function videoStep() {
    const tiles = st.exports.map((e) => `
      <button class="pb-video${e.source === st.source ? " is-active" : ""}" data-pb-video="${esc(e.source)}" title="${esc(e.title || "Bản xuất")}">
        <img src="${esc(ff(e.cover))}" alt="" loading="lazy" />
        <span class="pb-video-name">${esc(e.title || "Bản xuất Hậu kỳ")}</span>
        <span class="pb-video-sub">${esc(fromEpoch(e.exported_at))} · ${Math.max(1, Math.round((e.size || 0) / 1048576))} MB</span>
      </button>`).join("");
    return `<div class="card pb-step">
      <div class="card-head"><span class="card-title">${ic("film")}1 · Chọn video</span><span class="pb-hint">Bản Xuất MP4 của Hậu kỳ</span></div>
      ${st.note ? `<div class="pb-note">${ic("info")}<span>${esc(st.note)}</span></div>` : ""}
      ${tiles ? `<div class="pb-videos">${tiles}</div>` : `<div class="empty sm">${ic("film")}<strong>Chưa có bản Xuất</strong><span>Vào Hậu kỳ, bấm Xuất MP4. Bản xuất sẽ hiện ở đây.</span></div>`}
    </div>`;
  }

  function accountStep() {
    const rows = st.accounts.map((a) => `
      <label class="pb-acc${a.id === st.account ? " is-active" : ""}">
        <input type="radio" name="pbAccount" value="${esc(a.id)}" ${a.id === st.account ? "checked" : ""} />
        <span class="chip">${esc(PLATFORMS[a.platform] || a.platform)}</span>
        <span class="pb-acc-name" title="${esc(a.error || "")}">${esc(accountName(a))}</span>
        <span class="badge ${a.status === "ready" ? "badge-ok" : a.status === "connecting" ? "badge-running" : "badge-idle"}">${accountStatus(a.status)}</span>
        ${a.status === "ready" ? "" : `<button class="btn sm" data-pb-login="${esc(a.id)}" ${a.status === "connecting" || !st.enabled ? "disabled" : ""}>${ic("log-in")}<span>Kết nối</span></button>`}
      </label>`).join("");
    const opts = Object.entries(PLATFORMS).map(([k, v]) => `<option value="${k}" ${k === st.addPlatform ? "selected" : ""}>${v}</option>`).join("");
    return `<div class="card pb-step">
      <div class="card-head"><span class="card-title">${ic("user-round")}2 · Chọn tài khoản</span></div>
      ${rows ? `<div class="pb-accs">${rows}</div>` : `<div class="pb-hint">Chưa có tài khoản đăng bài.</div>`}
      <div class="pb-add">
        <select class="select sm" id="pbAddPlatform">${opts}</select>
        <input class="input" id="pbAddLabel" placeholder="Tên gợi nhớ, ví dụ: Kênh chính" maxlength="60" />
        <button class="btn sm" id="pbAddAccount" ${st.enabled ? "" : "disabled"}>${ic("plus")}<span>Kết nối</span></button>
      </div>
      <div class="pb-hint">Bấm Kết nối mở cửa sổ đăng nhập. Đăng nhập xong, app tự đọc ID / tên tài khoản.</div>
    </div>`;
  }

  function contentStep() {
    const acc = chosenAccount();
    const yt = acc?.platform === "youtube";
    return `<div class="card pb-step">
      <div class="card-head"><span class="card-title">${ic("pencil")}3 · Nội dung</span>
        <button class="btn sm" id="pbSuggest" ${st.source && !st.suggesting ? "" : "disabled"}>${ic(st.suggesting ? "loader" : "sparkles")}<span>${st.suggesting ? "AI đang viết…" : "AI gợi ý caption"}</span></button></div>
      <textarea class="textarea" id="pbCaption" rows="4" maxlength="2200" placeholder="Caption của bài đăng (sửa được)">${esc(st.caption)}</textarea>
      <div class="pb-row">
        <span class="field-label">${ic("clock")}Giờ đăng</span>
        <div class="seg"><button class="seg-btn${st.scheduleOn ? "" : " is-active"}" data-pb-when="now">Đăng ngay</button><button class="seg-btn${st.scheduleOn ? " is-active" : ""}" data-pb-when="later">Hẹn giờ</button></div>
        ${st.scheduleOn ? `<input type="datetime-local" class="input" id="pbWhen" value="${esc(st.when)}" />` : ""}
      </div>
      ${yt ? `<div class="pb-row"><span class="field-label">Dành cho trẻ em?</span>
        <div class="seg"><button class="seg-btn${st.kids === true ? " is-active" : ""}" data-pb-kids="1">Có</button><button class="seg-btn${st.kids === false ? " is-active" : ""}" data-pb-kids="0">Không</button></div></div>` : ""}
    </div>`;
  }

  function submitStep() {
    const why = missing(st);
    return `<div class="pb-submit">
      <button class="btn btn-primary" id="pbPublish" ${why || st.busy ? "disabled" : ""}>${ic("send")}<span>${st.busy ? "Đang tạo lệnh…" : "Đăng"}</span></button>
      <span class="pb-hint" id="pbWhy">${esc(why)}</span>
    </div>`;
  }

  function queue() {
    const acc = (id) => st.accounts.find((a) => a.id === id);
    const rows = st.jobs.map((j) => {
      const s = statusOf(j.status);
      const a = acc(j.account_id);
      const action = s.action === "link"
        ? (j.post_url ? `<a class="btn sm" href="${esc(j.post_url)}" target="_blank" rel="noopener">${ic("external-link")}<span>${ACTIONS.link}</span></a>` : "")
        : s.action ? `<button class="btn sm" data-pb-job="${esc(j.id)}" data-pb-act="${s.action}">${ic(s.action === "cancel" ? "x" : "rotate-ccw")}<span>${ACTIONS[s.action]}</span></button>` : "";
      return `<div class="pb-job">
        ${j.cover ? `<img src="${esc(ff(j.cover))}" alt="" />` : `<span class="pb-job-ph">${ic("film")}</span>`}
        <div class="pb-job-main">
          <div class="pb-job-cap" title="${esc(j.caption)}">${esc(j.caption || "(không caption)")}</div>
          <div class="pb-hint">${esc(PLATFORMS[j.platform] || j.platform)}${a ? ` · ${esc(accountName(a))}` : ""} · ${esc(when(j.scheduled_at))}</div>
          ${j.error ? `<div class="pb-job-err">${esc(j.error)}</div>` : ""}
        </div>
        <span class="badge ${s.cls}">${s.label}</span>
        ${action}
      </div>`;
    }).join("");
    return `<div class="card pb-queue">
      <div class="card-head"><span class="card-title">${ic("clock")}Hàng đợi</span><button class="icon-btn sm" id="pbRefresh" title="Tải lại">${ic("refresh-cw")}</button></div>
      ${rows || `<div class="empty sm">${ic("send")}<span>Chưa có bài nào trong hàng đợi.</span></div>`}
    </div>`;
  }

  function paint() {
    const root = $("#publishBody");
    if (!root) return;
    const off = st.loaded && !st.enabled
      ? `<div class="card pb-off">${ic("info")}<span>Đăng bài đang tắt. Bật ở API &amp; Cài đặt, mục Đăng bài.</span><button class="btn sm" id="pbOpenSettings">${ic("settings")}<span>Mở Cài đặt</span></button></div>` : "";
    root.innerHTML = `${off}<div class="pb-grid"><div class="pb-flow">${videoStep()}${accountStep()}${contentStep()}${submitStep()}</div>${queue()}</div>`;
  }

  function paintSubmit() {
    const box = $("#publishBody .pb-submit");
    if (box) box.outerHTML = submitStep();
  }

  async function blobSha(url) {
    const buf = await (await fetch(url)).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // Menu Thư viện "Gửi sang… Đăng bài": chọn sẵn bản xuất có cùng nội dung (sha256) với video trong Thư viện
  async function open(media) {
    st.note = "";
    await load();
    if (!media?.url) return;
    const direct = st.exports.find((e) => ff(e.source) === media.url || e.source === media.url);
    let hit = direct;
    if (!hit && st.exports.length) {
      try {
        const sha = await blobSha(media.url);
        hit = st.exports.find((e) => e.sha256 === sha);
      } catch { /* không đọc được file: báo như chưa xuất */ }
    }
    if (hit) {
      st.source = hit.source;
      st.note = "";
    } else {
      st.note = `"${media.name || "Video này"}" chưa phải bản Xuất MP4 của Hậu kỳ nên chưa đăng được. Mở video ở Hậu kỳ, bấm Xuất MP4 rồi chọn bản mới.`;
    }
    paint();
  }

  async function suggest() {
    const e = selected();
    if (!e) return;
    st.suggesting = true;
    paint();
    try {
      let speech = "";
      if (e.edit) speech = transcript(await api(`/flowfit/api/post/edits/${encodeURIComponent(e.edit)}/analysis`).catch(() => null));
      const images = [];
      if (e.cover) {
        const buf = new Uint8Array(await (await fetch(ff(e.cover))).arrayBuffer());
        let bin = "";
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        images.push({ name: "cover.jpg", b64: btoa(bin) });
      }
      const r = await api("/flowfit/api/agy/text", { method: "POST",
        body: { prompt: captionPrompt({ title: e.title, platform: chosenAccount()?.platform, speech }), images } });
      st.caption = String(r.response || "").trim();
    } catch (err) {
      toast(`AI gợi ý caption lỗi: ${err.message}`, true);
    } finally {
      st.suggesting = false;
      paint();
    }
  }

  async function connect(id) {
    try {
      await api(`${API}/accounts/${encodeURIComponent(id)}/login`, { method: "POST" });
      toast("Đã mở cửa sổ đăng nhập. Đăng nhập xong app tự nhận tài khoản.");
    } catch (err) {
      toast(`Kết nối lỗi: ${err.message}`, true);
    }
    refreshQueue();
  }

  async function addAccount() {
    const label = $("#pbAddLabel")?.value.trim();
    const platform = $("#pbAddPlatform")?.value || "tiktok";
    if (!label) return toast("Nhập tên gợi nhớ cho tài khoản", true);
    try {
      const a = await api(`${API}/accounts`, { method: "POST", body: { platform, label } });
      st.account = a.id;
      await connect(a.id);
    } catch (err) {
      toast(`Thêm tài khoản lỗi: ${err.message}`, true);
    }
  }

  async function publish() {
    const why = missing(st);
    if (why) return toast(why, true);
    const acc = chosenAccount();
    const e = selected();
    const at = st.scheduleOn && st.when ? new Date(st.when).toLocaleString("vi-VN") : "ngay bây giờ";
    if (!window.confirm(`Đăng "${e.title || "bản xuất"}" lên ${PLATFORMS[acc.platform]} (${accountName(acc)}) ${at === "ngay bây giờ" ? at : "lúc " + at}?`)) return;
    st.busy = true;
    paintSubmit();
    try {
      await api(`${API}/jobs`, { method: "POST", body: jobBody({ source: st.source, account: acc, caption: st.caption,
        when: st.scheduleOn ? st.when : "", kids: st.kids, requestId: `pb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}` }) });
      toast(st.scheduleOn ? "Đã lên lịch đăng" : "Đã đưa vào hàng đợi đăng");
      st.caption = "";
    } catch (err) {
      toast(`Đăng bài: ${err.message}`, true);
    } finally {
      st.busy = false;
    }
    await refreshQueue();
  }

  async function jobAction(id, act) {
    const path = { cancel: "cancel", retry: "retry", reconcile: "reconcile" }[act];
    try {
      await api(`${API}/jobs/${encodeURIComponent(id)}/${path}`, { method: "POST" });
    } catch (err) {
      toast(`${ACTIONS[act]}: ${err.message}`, true);
    }
    refreshQueue();
  }

  // Công tắc "Bật đăng bài" ở API & Cài đặt
  async function syncSwitch() {
    const box = $("#setPublishEnabled");
    if (box) box.checked = st.enabled;
  }

  async function setEnabled(on) {
    try {
      const r = await api(`${API}/settings`, { method: "POST", body: { enabled: on } });
      st.enabled = r.enabled;
      toast(on ? "Đã bật đăng bài" : "Đã tắt đăng bài");
    } catch (err) {
      toast(`Đăng bài: ${err.message}`, true);
    }
    syncSwitch();
    paint();
  }

  function bind() {
    const root = $("#publishBody");
    root.addEventListener("click", (ev) => {
      const t = ev.target;
      const video = t.closest("[data-pb-video]");
      if (video) { st.source = video.dataset.pbVideo; st.note = ""; return paint(); }
      const login = t.closest("[data-pb-login]");
      if (login) { ev.preventDefault(); return connect(login.dataset.pbLogin); }
      const w = t.closest("[data-pb-when]");
      if (w) { st.scheduleOn = w.dataset.pbWhen === "later"; return paint(); }
      const k = t.closest("[data-pb-kids]");
      if (k) { st.kids = k.dataset.pbKids === "1"; return paint(); }
      const job = t.closest("[data-pb-job]");
      if (job) return jobAction(job.dataset.pbJob, job.dataset.pbAct);
      if (t.closest("#pbSuggest")) return suggest();
      if (t.closest("#pbPublish")) return publish();
      if (t.closest("#pbAddAccount")) return addAccount();
      if (t.closest("#pbRefresh")) return load();
      if (t.closest("#pbOpenSettings")) return ui()?.switchView("api");
    });
    root.addEventListener("change", (ev) => {
      if (ev.target.name === "pbAccount") { st.account = ev.target.value; return paint(); }
      if (ev.target.id === "pbAddPlatform") st.addPlatform = ev.target.value;
      if (ev.target.id === "pbWhen") { st.when = ev.target.value; paintSubmit(); }
    });
    root.addEventListener("input", (ev) => {
      if (ev.target.id === "pbCaption") st.caption = ev.target.value;
      if (ev.target.id === "pbWhen") { st.when = ev.target.value; paintSubmit(); }
    });
    $("#setPublishEnabled")?.addEventListener("change", (ev) => setEnabled(ev.target.checked));
  }

  function init() {
    if (!$("#publishBody")) return;
    bind();
    paint();
    load();
  }

  window.PublishView = { show: load, open, state: st };
  document.addEventListener("DOMContentLoaded", init);
})();
