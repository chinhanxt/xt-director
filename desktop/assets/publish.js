"use strict";
/* Tab Đăng bài (#158, thiết kế lại #190): đăng video qua AutoSocial (FlowFit /api/publishing).
   Bố cục 2 cột: trái là các bước 1 Video · 2 Tài khoản · 3 Nội dung · 4 Lịch (bước xong thu gọn 1 dòng),
   phải là xem trước 9:16 + caption + nút Đăng. Hàng đợi ở tab riêng.
   Video nhiều nguồn: Bản xuất Hậu kỳ · Thư viện · Máy (video ngoài Hậu kỳ hỏi xác nhận 1 lần, server ghi biên nhận sha256).
   Tài khoản: Nhập file cookie (Cookie-Editor, chọn hoặc kéo thả) hoặc đăng nhập trong cửa sổ.
   Giờ đăng kiểu Việt dd/mm/yyyy 24 giờ, nút nhanh. Công tắc "Bật đăng bài" ở API & Cài đặt (tắt mặc định). */
(() => {
  const API = "/flowfit/api/publishing";
  const PLATFORMS = { tiktok: "TikTok", youtube: "YouTube", instagram: "Instagram" };
  const COOKIE_SITE = { tiktok: "tiktok.com", youtube: "youtube.com", instagram: "instagram.com" };
  const SOURCES = { export: "Bản xuất Hậu kỳ", library: "Thư viện", upload: "Máy" };
  const PAGE = 48; // số ô ảnh bìa vẽ mỗi lượt cuộn
  const NOT_HAU_KY = "Video chưa qua Hậu kỳ, vẫn đăng?";
  // #231: video Thư viện / Máy có sha256 trong sổ biên nhận Hậu kỳ = bản Xuất đã duyệt (server ghi kind hau-ky-export)
  const APPROVED_KINDS = ["export", "hau-ky-export"];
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
  const QUICK = { now: "Ngay", hour: "+1 giờ", tonight: "Tối nay 20:00", tomorrow: "Mai 11:00" };
  const WEEK = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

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

  // Nội dung lệnh đăng gửi FlowFit; when = giờ địa phương "YYYY-MM-DDTHH:MM" ("" = đăng ngay)
  function jobBody({ source, account, caption, when, kids, requestId }) {
    const body = { request_id: requestId, source, account_id: account.id, caption, confirmed: true,
      timezone: "Asia/Ho_Chi_Minh", scheduled_at: when ? new Date(when).toISOString() : null };
    if (account.platform === "youtube") body.made_for_kids = kids;
    return body;
  }

  // ---- Ngày giờ kiểu Việt: dd/mm/yyyy, 24 giờ ----
  const p2 = (n) => String(n).padStart(2, "0");
  const localISO = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const vnDate = (when) => (when ? `${when.slice(8, 10)}/${when.slice(5, 7)}/${when.slice(0, 4)}` : "");
  const vnTime = (when) => (when ? when.slice(11, 16) : "");

  // "30/10/2026" + "20:05" → "2026-10-30T20:05"; sai dạng / ngày không có thật → ""
  function parseVN(date, time) {
    const d = String(date || "").trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    const t = String(time || "").trim().match(/^(\d{1,2})[:h.](\d{2})$/);
    if (!d || !t) return "";
    const [day, month, year, hh, mm] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
    const x = new Date(year, month - 1, day, hh, mm);
    if (hh > 23 || mm > 59 || x.getFullYear() !== year || x.getMonth() !== month - 1 || x.getDate() !== day) return "";
    return localISO(x);
  }

  // Nút nhanh → giờ địa phương; "Tối nay 20:00" đã qua thì null; "Ngay" = đăng ngay ("")
  function quickTime(kind, now = new Date()) {
    const d = new Date(now.getTime());
    d.setSeconds(0, 0);
    if (kind === "now") return "";
    if (kind === "hour") return localISO(new Date(d.getTime() + 3600000));
    if (kind === "tonight") {
      d.setHours(20, 0);
      return d.getTime() > now.getTime() ? localISO(d) : null;
    }
    if (kind === "tomorrow") {
      d.setDate(d.getDate() + 1);
      d.setHours(11, 0);
      return localISO(d);
    }
    return null;
  }

  // Lưới tháng của bộ chọn ngày: tuần bắt đầu thứ Hai, ô null = đệm đầu tháng
  function monthDays(year, month) {
    const lead = (new Date(year, month, 1).getDay() + 6) % 7;
    const n = new Date(year, month + 1, 0).getDate();
    return [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => i + 1)];
  }

  // ---- Danh sách video dài: tìm theo tên (bỏ dấu), sắp xếp mới nhất / tên ----
  const fold = (v) => String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  function filterVideos(items, { q = "", sort = "new" } = {}) {
    const words = fold(q).split(/\s+/).filter(Boolean);
    const hit = items.filter((v) => { const t = fold(v.title); return words.every((w) => t.includes(w)); });
    return sort === "name"
      ? hit.sort((a, b) => String(a.title).localeCompare(String(b.title), "vi", { numeric: true }))
      : hit.sort((a, b) => (b.time || 0) - (a.time || 0));
  }

  // Thiếu gì để bấm Đăng (câu tiếng Việt) — rỗng = đủ
  function missing(s) {
    if (!s.enabled) return "Bật đăng bài trong API & Cài đặt trước";
    if (!s.source) return "Chọn video ở bước 1";
    const acc = s.accounts.find((a) => a.id === s.account);
    if (!acc) return "Chọn tài khoản ở bước 2";
    if (acc.status !== "ready") return "Kết nối tài khoản trước khi đăng";
    if (acc.platform === "youtube" && typeof s.kids !== "boolean") return "Chọn video có dành cho trẻ em không";
    if (s.scheduleOn && s.whenBad) return "Giờ đăng chưa đúng dạng dd/mm/yyyy và 24 giờ (ví dụ 30/10/2026 20:00)";
    if (s.scheduleOn && !s.when) return "Chọn giờ đăng ở bước 4";
    if (s.when && new Date(s.when).getTime() < Date.now()) return "Giờ đăng đã qua, chọn giờ mới";
    return "";
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { STATUS, ACTIONS, statusOf, accountStatus, accountName, transcript, captionPrompt, jobBody, missing,
      localISO, vnDate, vnTime, parseVN, quickTime, monthDays, fold, filterVideos };
    return;
  }

  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const toast = (msg, err) => ui()?.showToast(msg, err);
  const ff = (p) => (p ? `/flowfit${p}` : "");
  const st = { enabled: false, exports: [], library: [], picks: {}, uploads: [], accounts: [], jobs: [], source: "", picked: "",
    account: "", caption: "", when: "", whenBad: false, rawDate: "", rawTime: "", quick: "now", kids: null, scheduleOn: false, note: "", busy: false,
    suggesting: false, loaded: false, timer: null, tab: "compose", srcTab: "export", q: "", sort: "new", limit: PAGE,
    open: "", addLabel: "", cookiePlatform: "tiktok", cookieFor: "", cookieBusy: "", uploading: false, picking: "", cal: null };

  async function api(url, opts = {}) {
    const raw = opts.raw !== undefined;
    const res = await fetch(url, { method: opts.method || "GET",
      headers: raw ? { "Content-Type": "video/mp4" } : opts.body !== undefined ? { "Content-Type": "application/json" } : {},
      body: raw ? opts.raw : opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const d = data.detail;
      const msg = data.error?.message || (typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg).join("; ") : "");
      throw new Error(msg || `HTTP ${res.status}`);
    }
    return data;
  }

  // Mọi nguồn về 1 dạng ô: key (duy nhất), kind, title, cover, time, size
  const exportItems = () => st.exports.map((e) => ({ key: e.source, kind: "export", source: e.source, title: e.title || "Bản xuất Hậu kỳ",
    cover: ff(e.cover), time: e.exported_at, size: e.size, edit: e.edit }));
  const libraryItems = () => st.library.map((v) => ({ key: "lib:" + v.name, kind: "library", name: v.name, title: v.name,
    cover: ff(v.cover), time: v.created_at, size: v.size, approved: Boolean(v.approved) }));
  const uploadItems = () => st.uploads.map((p) => ({ key: p.source, kind: "upload", source: p.source, title: p.title,
    cover: ff(p.cover), time: p.picked_at, size: p.size }));
  const itemsOf = (tab) => (tab === "library" ? libraryItems() : tab === "upload" ? uploadItems() : exportItems());

  // Video đang chọn: bản xuất, hoặc bản đã ghi biên nhận (Thư viện / Máy)
  function selected() {
    const e = st.exports.find((x) => x.source === st.source);
    if (e) return { kind: "export", source: e.source, title: e.title || "Bản xuất Hậu kỳ", cover: ff(e.cover), edit: e.edit, size: e.size };
    const p = st.picks[st.source];
    return p ? { kind: p.kind, source: p.source, title: p.title, cover: ff(p.cover), size: p.size, edit: p.edit } : null;
  }
  const chosenAccount = () => st.accounts.find((a) => a.id === st.account);

  async function load() {
    try {
      const [acc, ex, jobs, lib] = await Promise.all([api(`${API}/accounts`), api(`${API}/exports`), api(`${API}/jobs`),
        api(`${API}/library`).catch(() => ({ videos: [] }))]);
      Object.assign(st, { enabled: acc.enabled, accounts: acc.accounts || [], exports: ex.exports || [], library: lib.videos || [],
        jobs, loaded: true, note: "" });
      if (st.source && !selected()) st.source = "";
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

  const when = (iso) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", hour12: false }) : "");
  const fromEpoch = (s) => (s ? when(new Date(s * 1000).toISOString()) : "");
  const mb = (n) => `${Math.max(1, Math.round((n || 0) / 1048576))} MB`;

  // Bước gọn: tiêu đề + tóm tắt 1 dòng + nút Đổi; mở ra khi chưa xong hoặc người dùng bấm Đổi
  function step(id, n, icon, title, done, summary, body) {
    const folded = done && st.open !== id;
    return `<section class="pb-step${folded ? " is-folded" : ""}${done ? " is-done" : ""}" data-pb-step="${id}">
      <header class="pb-step-head"${folded ? ` data-pb-open="${id}" role="button" tabindex="0"` : ""}>
        <span class="pb-step-n">${done ? ic("check") : n}</span>
        <span class="pb-step-title">${ic(icon)}${title}</span>
        ${folded ? `<span class="pb-step-sum">${summary}</span><span class="pb-step-edit">Đổi</span>` : ""}
      </header>
      ${folded ? "" : `<div class="pb-step-body">${body}</div>`}
    </section>`;
  }

  function tile(v) {
    const on = v.kind === "library" ? st.picked === v.key && Boolean(st.source) : v.key === st.source;
    const busy = st.picking === v.key;
    return `<button class="pb-tile${on ? " is-active" : ""}" data-pb-item="${esc(v.key)}" title="${esc(v.title)}">
      <span class="pb-tile-img">${v.cover ? `<img src="${esc(v.cover)}" alt="" loading="lazy" decoding="async" />` : ic("film")}
        ${v.approved ? `<span class="badge badge-ok pb-tile-ok" title="Đã qua Hậu kỳ">${ic("shield-check")}Đã qua Hậu kỳ</span>` : ""}
        ${on ? `<span class="pb-tile-check">${ic("check")}</span>` : ""}${busy ? `<span class="pb-tile-busy">${ic("loader")}</span>` : ""}</span>
      <span class="pb-tile-name">${esc(v.title)}</span>
      <span class="pb-tile-sub">${esc(fromEpoch(v.time))}${v.size ? ` · ${mb(v.size)}` : ""}</span>
    </button>`;
  }

  function gridHtml() {
    const all = itemsOf(st.srcTab);
    const list = filterVideos(all, { q: st.q, sort: st.sort });
    const shown = list.slice(0, st.limit);
    const empty = !all.length
      ? { export: ["Chưa có bản Xuất", "Vào Hậu kỳ, bấm Xuất MP4. Bản xuất sẽ hiện ở đây."],
        library: ["Thư viện chưa có video", "Video trong tab Thư viện sẽ hiện ở đây."],
        upload: ["Chưa tải video nào", "Kéo file .mp4 vào khung trên hoặc bấm Chọn video."] }[st.srcTab]
      : ["Không thấy video", `Không có tên khớp "${st.q}".`];
    return `<div class="pb-grid-count">${list.length < all.length ? `${list.length} / ${all.length}` : all.length} video</div>
      ${shown.length ? `<div class="pb-tiles">${shown.map(tile).join("")}</div>` : `<div class="empty sm">${ic("film")}<strong>${esc(empty[0])}</strong><span>${esc(empty[1])}</span></div>`}
      ${list.length > shown.length ? `<div class="pb-more" data-pb-more>${ic("loader")}<span>Đang tải thêm…</span></div>` : ""}`;
  }

  function videoStep() {
    const v = selected();
    const tabs = Object.entries(SOURCES).map(([k, label]) => {
      const n = itemsOf(k).length;
      return `<button class="seg-btn${st.srcTab === k ? " is-active" : ""}" data-pb-src="${k}">${ic(k === "export" ? "film" : k === "library" ? "images" : "upload")}<span>${label}</span>${n ? `<span class="pb-count">${n}</span>` : ""}</button>`;
    }).join("");
    const drop = st.srcTab === "upload" ? `<label class="pb-drop" data-pb-drop="video">
        ${ic(st.uploading ? "loader" : "upload")}<span>${st.uploading ? "Đang tải video lên…" : "Kéo file .mp4 vào đây hoặc"}</span>
        ${st.uploading ? "" : `<span class="btn sm">Chọn video</span>`}
        <input type="file" id="pbVideoFile" accept="video/mp4,.mp4" hidden ${st.uploading ? "disabled" : ""} />
      </label>` : "";
    const body = `${st.note ? `<div class="pb-note">${ic("info")}<span>${esc(st.note)}</span></div>` : ""}
      <div class="seg seg-full pb-src">${tabs}</div>
      ${drop}
      <div class="pb-tools">
        <label class="pb-search">${ic("search")}<input class="input" id="pbSearch" placeholder="Tìm theo tên" value="${esc(st.q)}" autocomplete="off" /></label>
        <select class="select sm" id="pbSort" title="Sắp xếp"><option value="new" ${st.sort === "new" ? "selected" : ""}>Mới nhất</option><option value="name" ${st.sort === "name" ? "selected" : ""}>Tên A–Z</option></select>
      </div>
      <div class="pb-grid-box" id="pbGrid">${gridHtml()}</div>`;
    const summary = v ? `${v.cover ? `<img src="${esc(v.cover)}" alt="" />` : ""}<span class="pb-sum-text">${esc(v.title)}</span><span class="chip">${v.kind === "hau-ky-export" ? "Đã qua Hậu kỳ" : SOURCES[v.kind]}</span>` : "";
    return step("video", 1, "film", "Video", Boolean(v), summary, body);
  }

  function accountStep() {
    const acc = chosenAccount();
    const rows = st.accounts.map((a) => {
      const busy = st.cookieBusy === a.id;
      return `<label class="pb-acc${a.id === st.account ? " is-active" : ""}">
        <input type="radio" name="pbAccount" value="${esc(a.id)}" ${a.id === st.account ? "checked" : ""} />
        <span class="chip">${esc(PLATFORMS[a.platform] || a.platform)}</span>
        <span class="pb-acc-name" title="${esc(a.error || "")}">${esc(accountName(a))}${a.error && a.status !== "ready" ? `<small>${esc(a.error)}</small>` : ""}</span>
        <span class="badge ${a.status === "ready" ? "badge-ok" : a.status === "connecting" ? "badge-running" : "badge-idle"}">${accountStatus(a.status)}</span>
        ${a.status === "ready" ? "" : `<button class="icon-btn sm" data-pb-cookie="${esc(a.id)}" title="Nhập file cookie cho tài khoản này" ${busy || !st.enabled ? "disabled" : ""}>${ic(busy ? "loader" : "cookie")}</button>
        <button class="btn sm" data-pb-login="${esc(a.id)}" title="Mở cửa sổ đăng nhập" ${a.status === "connecting" || !st.enabled ? "disabled" : ""}>${ic("log-in")}<span>Kết nối</span></button>`}
      </label>`;
    }).join("");
    const plat = Object.entries(PLATFORMS).map(([k, v]) => `<button class="seg-btn${st.cookiePlatform === k ? " is-active" : ""}" data-pb-plat="${k}">${v}</button>`).join("");
    const busyNew = st.cookieBusy === "new";
    const body = `${rows ? `<div class="pb-accs">${rows}</div>` : ""}
      <div class="pb-add">
        <div class="pb-add-head"><span class="field-label">${ic("user-plus")}Thêm tài khoản</span><div class="seg">${plat}</div></div>
        <input class="input" id="pbAddLabel" placeholder="Tên gợi nhớ, ví dụ: Kênh chính" maxlength="60" value="${esc(st.addLabel)}" />
        <div class="pb-drop" data-pb-drop="cookie" ${st.enabled ? "" : 'aria-disabled="true"'}>
          ${ic(busyNew ? "loader" : "cookie")}
          <span>${busyNew ? "Đang kiểm cookie…" : `Kéo file cookie ${PLATFORMS[st.cookiePlatform]} vào đây hoặc`}</span>
          ${busyNew ? "" : `<button class="btn sm btn-primary" id="pbCookiePick" ${st.enabled ? "" : "disabled"}>${ic("upload")}<span>Nhập file cookie</span></button>`}
        </div>
        <div class="pb-hint">File JSON xuất bằng tiện ích Cookie-Editor khi đang đăng nhập ${COOKIE_SITE[st.cookiePlatform]}. Cookie chỉ nạp vào hồ sơ trình duyệt của tài khoản này.
          <button class="pb-link" id="pbAddAccount" ${st.enabled ? "" : "disabled"}>Hoặc đăng nhập trong cửa sổ</button></div>
        <input type="file" id="pbCookieFile" accept=".json,.txt,application/json,text/plain" hidden />
      </div>`;
    const summary = acc ? `<span class="chip">${esc(PLATFORMS[acc.platform])}</span><span class="pb-sum-text">${esc(accountName(acc))}</span>` : "";
    return step("account", 2, "user-round", "Tài khoản", acc?.status === "ready", summary, body);
  }

  function contentStep() {
    const acc = chosenAccount();
    const yt = acc?.platform === "youtube";
    return `<section class="pb-step" data-pb-step="content">
      <header class="pb-step-head"><span class="pb-step-n">3</span><span class="pb-step-title">${ic("pencil")}Nội dung</span>
        <button class="btn sm" id="pbSuggest" ${st.source && !st.suggesting ? "" : "disabled"}>${ic(st.suggesting ? "loader" : "sparkles")}<span>${st.suggesting ? "AI đang viết…" : "AI gợi ý caption"}</span></button></header>
      <div class="pb-step-body">
        <textarea class="textarea" id="pbCaption" rows="4" maxlength="2200" placeholder="Caption của bài đăng (sửa được)">${esc(st.caption)}</textarea>
        ${yt ? `<div class="pb-row"><span class="field-label">Dành cho trẻ em?</span>
          <div class="seg"><button class="seg-btn${st.kids === true ? " is-active" : ""}" data-pb-kids="1">Có</button><button class="seg-btn${st.kids === false ? " is-active" : ""}" data-pb-kids="0">Không</button></div></div>` : ""}
      </div>
    </section>`;
  }

  function calendar() {
    if (!st.cal) return "";
    const { y, m } = st.cal;
    const today = localISO(new Date()).slice(0, 10);
    const pick = st.when.slice(0, 10);
    const cells = monthDays(y, m).map((d) => {
      if (!d) return `<span></span>`;
      const iso = `${y}-${p2(m + 1)}-${p2(d)}`;
      return `<button class="pb-day${iso === pick ? " is-active" : ""}${iso === today ? " is-today" : ""}" data-pb-day="${iso}" ${iso < today ? "disabled" : ""}>${d}</button>`;
    }).join("");
    return `<div class="pb-cal" id="pbCal">
      <div class="pb-cal-head"><button class="icon-btn xs" data-pb-cal="-1" title="Tháng trước">${ic("chevron-left")}</button>
        <strong>Tháng ${m + 1}/${y}</strong><button class="icon-btn xs" data-pb-cal="1" title="Tháng sau">${ic("chevron-right")}</button></div>
      <div class="pb-cal-grid">${WEEK.map((w) => `<span class="pb-cal-w">${w}</span>`).join("")}${cells}</div>
    </div>`;
  }

  function scheduleStep() {
    const chips = Object.entries(QUICK).map(([k, label]) => {
      const off = k === "tonight" && quickTime("tonight") === null;
      return `<button class="pb-chip${st.quick === k ? " is-active" : ""}" data-pb-quick="${k}" ${off ? 'disabled title="Đã qua 20:00"' : ""}>${label}</button>`;
    }).join("");
    return `<section class="pb-step" data-pb-step="schedule">
      <header class="pb-step-head"><span class="pb-step-n">4</span><span class="pb-step-title">${ic("clock")}Lịch đăng</span></header>
      <div class="pb-step-body">
        <div class="pb-chips">${chips}</div>
        <div class="pb-when${st.scheduleOn ? "" : " is-off"}${st.whenBad ? " is-bad" : ""}">
          <label class="pb-when-field"><span>Ngày</span>
            <span class="pb-when-box"><input class="input" id="pbDate" inputmode="numeric" placeholder="dd/mm/yyyy" maxlength="10" value="${esc(st.whenBad ? st.rawDate : vnDate(st.when))}" autocomplete="off" />
            <button class="icon-btn xs" id="pbCalBtn" title="Chọn ngày trên lịch">${ic("calendar")}</button></span></label>
          <label class="pb-when-field"><span>Giờ (24 giờ)</span>
            <span class="pb-when-box"><input class="input" id="pbTime" inputmode="numeric" placeholder="HH:mm" maxlength="5" value="${esc(st.whenBad ? st.rawTime : vnTime(st.when))}" autocomplete="off" />${ic("clock")}</span></label>
        </div>
        ${calendar()}
        <div class="pb-hint">${st.whenBad ? "Ngày giờ chưa đúng: gõ dd/mm/yyyy và giờ 24 giờ, ví dụ 30/10/2026 20:00." : st.scheduleOn && st.when ? `Hẹn đăng lúc ${esc(vnTime(st.when))} ngày ${esc(vnDate(st.when))} (giờ Việt Nam).` : "Ngay: đăng khi bấm Đăng. Gõ ngày giờ hoặc bấm nút nhanh để hẹn."}</div>
      </div>
    </section>`;
  }

  function previewPane() {
    const v = selected();
    const acc = chosenAccount();
    const why = missing(st);
    const at = !st.scheduleOn ? "Đăng ngay" : st.whenBad || !st.when ? "Giờ hẹn chưa hợp lệ" : `${vnTime(st.when)} · ${vnDate(st.when)}`;
    return `<aside class="pb-side">
      <div class="card pb-preview">
        <div class="pb-phone">${v ? `<video src="${esc(ff(v.source))}" ${v.cover ? `poster="${esc(v.cover)}"` : ""} controls muted playsinline preload="none"></video>`
          : `<div class="pb-phone-empty">${ic("film")}<span>Chọn video ở bước 1</span></div>`}</div>
        <div class="pb-pv-meta">
          <div class="pb-pv-line">${ic("user-round")}<span>${acc ? `${esc(PLATFORMS[acc.platform])} · ${esc(accountName(acc))}` : "Chưa chọn tài khoản"}</span></div>
          <div class="pb-pv-line">${ic("clock")}<span>${esc(at)}</span></div>
          ${v ? `<div class="pb-pv-line">${ic(APPROVED_KINDS.includes(v.kind) ? "shield-check" : "triangle-alert")}<span>${APPROVED_KINDS.includes(v.kind) ? "Bản Xuất Hậu kỳ, đã kiểm toàn vẹn" : `${SOURCES[v.kind]}, chưa qua Hậu kỳ`}</span></div>` : ""}
          <div class="pb-pv-cap${st.caption ? "" : " is-empty"}" id="pbPvCap">${esc(st.caption || "Caption hiện ở đây")}</div>
        </div>
        <div class="pb-submit">
          <button class="btn btn-primary" id="pbPublish" ${why || st.busy ? "disabled" : ""}>${ic("send")}<span>${st.busy ? "Đang tạo lệnh…" : st.scheduleOn ? "Hẹn đăng" : "Đăng"}</span></button>
          <span class="pb-hint" id="pbWhy">${esc(why)}</span>
        </div>
      </div>
    </aside>`;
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
        ${j.cover ? `<img src="${esc(ff(j.cover))}" alt="" loading="lazy" />` : `<span class="pb-job-ph">${ic("film")}</span>`}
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
    const view = `${st.srcTab}|${st.q}|${st.sort}`; // đổi nguồn / tìm / sắp xếp thì về đầu lưới
    const keep = view === paint.view ? root.querySelector("#pbGrid")?.scrollTop || 0 : 0;
    paint.view = view;
    const active = st.jobs.filter((j) => ["scheduled", "uploading", "submitting", "unknown"].includes(j.status)).length;
    const off = st.loaded && !st.enabled
      ? `<div class="card pb-off">${ic("info")}<span>Đăng bài đang tắt. Bật ở API &amp; Cài đặt, mục Đăng bài.</span><button class="btn sm" id="pbOpenSettings">${ic("settings")}<span>Mở Cài đặt</span></button></div>` : "";
    const tabs = `<div class="seg pb-tabs"><button class="seg-btn${st.tab === "compose" ? " is-active" : ""}" data-pb-tab="compose">${ic("pencil")}<span>Soạn bài</span></button>
      <button class="seg-btn${st.tab === "queue" ? " is-active" : ""}" data-pb-tab="queue">${ic("list-checks")}<span>Hàng đợi</span>${active ? `<span class="pb-count">${active}</span>` : ""}</button></div>`;
    root.innerHTML = `${off}${tabs}${st.tab === "queue" ? queue()
      : `<div class="pb-layout"><div class="pb-flow">${videoStep()}${accountStep()}${contentStep()}${scheduleStep()}</div>${previewPane()}</div>`}`;
    const grid = root.querySelector("#pbGrid");
    if (grid) grid.scrollTop = keep;
  }

  function paintGrid() {
    const grid = $("#pbGrid");
    if (grid) grid.innerHTML = gridHtml();
  }

  function paintSubmit() {
    const box = $("#publishBody .pb-side");
    if (box) box.outerHTML = previewPane();
  }

  async function blobSha(url) {
    const buf = await (await fetch(url)).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  function choose(source, key) {
    st.source = source;
    st.picked = key || "";
    st.note = "";
    st.open = "";
    paint();
  }

  // Video Thư viện: hỏi 1 lần (trừ video Đã qua Hậu kỳ theo sổ biên nhận), server chép + ghi biên nhận sha256
  async function pickLibrary(name) {
    const approved = st.library.some((v) => v.name === name && v.approved);
    if (!approved && !window.confirm(`${NOT_HAU_KY}\n\n"${name}" lấy từ Thư viện, không phải bản Xuất MP4 của Hậu kỳ.`)) return false;
    st.picking = "lib:" + name;
    paintGrid();
    try {
      const p = await api(`${API}/picks`, { method: "POST", body: { library: name } });
      st.picks[p.source] = p;
      choose(p.source, "lib:" + name);
      return true;
    } catch (err) {
      toast(`Chọn video lỗi: ${err.message}`, true);
      return false;
    } finally {
      st.picking = "";
      paintGrid();
    }
  }

  async function uploadVideo(file) {
    if (!file) return;
    if (!/\.mp4$/i.test(file.name)) return toast("Chỉ nhận video .mp4", true);
    if (!window.confirm(`${NOT_HAU_KY}\n\n"${file.name}" tải lên từ máy, không phải bản Xuất MP4 của Hậu kỳ.`)) return;
    st.uploading = true;
    paint();
    try {
      const p = await api(`${API}/picks/upload?name=${encodeURIComponent(file.name)}`, { method: "POST", raw: file });
      st.picks[p.source] = p;
      st.uploads = [p, ...st.uploads.filter((u) => u.source !== p.source)];
      st.uploading = false;
      choose(p.source, p.source);
    } catch (err) {
      st.uploading = false;
      toast(`Tải video lỗi: ${err.message}`, true);
      paint();
    }
  }

  // Menu Thư viện "Gửi sang… Đăng bài": bản xuất cùng nội dung (sha256) thì chọn sẵn, không thì chọn từ Thư viện (hỏi xác nhận)
  async function open(media) {
    st.note = "";
    st.tab = "compose";
    await load();
    if (!media?.url) return;
    const direct = st.exports.find((e) => ff(e.source) === media.url || e.source === media.url);
    let hit = direct;
    if (!hit && st.exports.length) {
      try {
        const sha = await blobSha(media.url);
        hit = st.exports.find((e) => e.sha256 === sha);
      } catch { /* không đọc được file: xem như chưa xuất */ }
    }
    if (hit) {
      st.srcTab = "export";
      return choose(hit.source, hit.source);
    }
    const name = media.name || decodeURIComponent(String(media.url).split("/").pop() || "");
    st.srcTab = "library";
    st.q = "";
    paint();
    if (st.library.some((v) => v.name === name) && await pickLibrary(name)) return;
    st.note = `"${name || "Video này"}" chưa phải bản Xuất MP4 của Hậu kỳ. Chọn lại ở Thư viện (cần xác nhận) hoặc Xuất MP4 ở Hậu kỳ.`;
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
        const buf = new Uint8Array(await (await fetch(e.cover)).arrayBuffer());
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
    const platform = st.cookiePlatform;
    if (!label) return toast("Nhập tên gợi nhớ cho tài khoản", true);
    try {
      const a = await api(`${API}/accounts`, { method: "POST", body: { platform, label } });
      st.account = a.id;
      await connect(a.id);
    } catch (err) {
      toast(`Thêm tài khoản lỗi: ${err.message}`, true);
    }
  }

  // Nhập file cookie: tài khoản mới (nền tảng đang chọn) hoặc tài khoản có sẵn (st.cookieFor)
  async function importCookies(file) {
    if (!file) return;
    const target = st.accounts.find((a) => a.id === st.cookieFor);
    const platform = target ? target.platform : st.cookiePlatform;
    const label = $("#pbAddLabel")?.value.trim() || "";
    st.cookieBusy = target ? target.id : "new";
    paint();
    try {
      const text = await file.text();
      const a = await api(`${API}/accounts/import`, { method: "POST",
        body: { platform, label, account_id: target ? target.id : null, cookies: text } });
      st.account = a.id;
      st.open = "";
      st.addLabel = "";
      toast(`Đã kết nối ${PLATFORMS[a.platform]}: ${accountName(a)}`);
    } catch (err) {
      toast(`Nhập cookie: ${err.message}`, true);
    } finally {
      st.cookieBusy = "";
      st.cookieFor = "";
    }
    await refreshQueue();
  }

  function setQuick(kind) {
    const t = quickTime(kind);
    if (t === null) return;
    st.quick = kind;
    st.scheduleOn = kind !== "now";
    st.when = t;
    st.whenBad = false;
    st.cal = null;
    paint();
  }

  // Gõ tay ngày / giờ: hợp lệ thì hẹn giờ; trống cả hai thì về Ngay
  function typedWhen() {
    const d = $("#pbDate")?.value || "";
    const t = $("#pbTime")?.value || "";
    if (!d.trim() && !t.trim()) { st.scheduleOn = false; st.when = ""; st.whenBad = false; st.quick = "now"; return; }
    const v = parseVN(d, t || "09:00");
    Object.assign(st, { rawDate: d, rawTime: t });
    st.scheduleOn = true;
    st.quick = "";
    st.whenBad = !v;
    if (v) st.when = v;
  }

  async function publish() {
    const why = missing(st);
    if (why) return toast(why, true);
    const acc = chosenAccount();
    const e = selected();
    const at = st.scheduleOn && st.when ? `lúc ${vnTime(st.when)} ngày ${vnDate(st.when)}` : "ngay bây giờ";
    if (!window.confirm(`Đăng "${e.title || "video"}" lên ${PLATFORMS[acc.platform]} (${accountName(acc)}) ${at}?`)) return;
    st.busy = true;
    paintSubmit();
    try {
      await api(`${API}/jobs`, { method: "POST", body: jobBody({ source: st.source, account: acc, caption: st.caption,
        when: st.scheduleOn ? st.when : "", kids: st.kids, requestId: `pb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}` }) });
      toast(st.scheduleOn ? "Đã lên lịch đăng, xem ở tab Hàng đợi" : "Đã đưa vào hàng đợi đăng");
      st.caption = "";
      st.tab = "queue";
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

  // Cuộn gần đáy: nối thêm 1 trang ô (không vẽ lại các ô đã có)
  function moreTiles() {
    const grid = $("#pbGrid");
    const more = grid?.querySelector("[data-pb-more]");
    if (!more || grid.scrollTop + grid.clientHeight < grid.scrollHeight - 240) return;
    const list = filterVideos(itemsOf(st.srcTab), { q: st.q, sort: st.sort });
    const from = st.limit;
    st.limit += PAGE;
    grid.querySelector(".pb-tiles")?.insertAdjacentHTML("beforeend", list.slice(from, st.limit).map(tile).join(""));
    if (list.length <= st.limit) more.remove();
  }

  function bind() {
    const root = $("#publishBody");
    root.addEventListener("click", (ev) => {
      const t = ev.target;
      const item = t.closest("[data-pb-item]");
      if (item) {
        const key = item.dataset.pbItem;
        if (key.startsWith("lib:")) return pickLibrary(key.slice(4));
        return choose(key, key);
      }
      const tab = t.closest("[data-pb-tab]");
      if (tab) { st.tab = tab.dataset.pbTab; return paint(); }
      const src = t.closest("[data-pb-src]");
      if (src) { st.srcTab = src.dataset.pbSrc; st.limit = PAGE; return paint(); }
      const openStep = t.closest("[data-pb-open]");
      if (openStep) { st.open = openStep.dataset.pbOpen; return paint(); }
      const plat = t.closest("[data-pb-plat]");
      if (plat) { st.cookiePlatform = plat.dataset.pbPlat; return paint(); }
      const cookie = t.closest("[data-pb-cookie]");
      if (cookie) { ev.preventDefault(); st.cookieFor = cookie.dataset.pbCookie; return $("#pbCookieFile")?.click(); }
      if (t.closest("#pbCookiePick")) { ev.preventDefault(); st.cookieFor = ""; return $("#pbCookieFile")?.click(); }
      const login = t.closest("[data-pb-login]");
      if (login) { ev.preventDefault(); return connect(login.dataset.pbLogin); }
      const q = t.closest("[data-pb-quick]");
      if (q) return setQuick(q.dataset.pbQuick);
      if (t.closest("#pbCalBtn")) {
        ev.preventDefault();
        const base = st.when ? new Date(st.when) : new Date();
        st.cal = st.cal ? null : { y: base.getFullYear(), m: base.getMonth() };
        return paint();
      }
      const nav = t.closest("[data-pb-cal]");
      if (nav) {
        const d = new Date(st.cal.y, st.cal.m + Number(nav.dataset.pbCal), 1);
        st.cal = { y: d.getFullYear(), m: d.getMonth() };
        return paint();
      }
      const day = t.closest("[data-pb-day]");
      if (day) {
        const [y, m, d] = day.dataset.pbDay.split("-");
        const v = parseVN(`${d}/${m}/${y}`, vnTime(st.when) || "09:00");
        Object.assign(st, { when: v, scheduleOn: true, whenBad: !v, quick: "", cal: null });
        return paint();
      }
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
    root.addEventListener("keydown", (ev) => {
      const head = ev.target.closest?.("[data-pb-open]");
      if (head && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); st.open = head.dataset.pbOpen; paint(); }
    });
    root.addEventListener("change", (ev) => {
      const t = ev.target;
      if (t.name === "pbAccount") { st.account = t.value; st.open = ""; return paint(); } // tài khoản đã kết nối: bước thu gọn
      if (t.id === "pbSort") { st.sort = t.value; st.limit = PAGE; return paintGrid(); }
      if (t.id === "pbCookieFile") { const f = t.files?.[0]; t.value = ""; return importCookies(f); }
      if (t.id === "pbVideoFile") { const f = t.files?.[0]; t.value = ""; return uploadVideo(f); }
      if (t.id === "pbDate" || t.id === "pbTime") {
        typedWhen();
        if (!st.whenBad) return paint();
        t.closest(".pb-when")?.classList.add("is-bad"); // giữ nguyên chữ người dùng gõ để sửa
        return paintSubmit();
      }
    });
    root.addEventListener("input", (ev) => {
      const t = ev.target;
      if (t.id === "pbCaption") {
        st.caption = t.value;
        const cap = $("#pbPvCap");
        if (cap) { cap.textContent = st.caption || "Caption hiện ở đây"; cap.classList.toggle("is-empty", !st.caption); }
      }
      if (t.id === "pbSearch") { st.q = t.value; st.limit = PAGE; paintGrid(); }
      if (t.id === "pbAddLabel") st.addLabel = t.value;
      if (t.id === "pbDate" || t.id === "pbTime") {
        typedWhen();
        t.closest(".pb-when")?.classList.toggle("is-bad", st.whenBad);
        paintSubmit();
      }
    });
    root.addEventListener("scroll", (ev) => { if (ev.target.id === "pbGrid") moreTiles(); }, true);
    // Kéo thả: file cookie vào khung cookie, video .mp4 vào khung Máy
    root.addEventListener("dragover", (ev) => {
      const zone = ev.target.closest?.("[data-pb-drop]");
      if (!zone) return;
      ev.preventDefault();
      zone.classList.add("is-over");
    });
    root.addEventListener("dragleave", (ev) => ev.target.closest?.("[data-pb-drop]")?.classList.remove("is-over"));
    root.addEventListener("drop", (ev) => {
      const zone = ev.target.closest?.("[data-pb-drop]");
      if (!zone) return;
      ev.preventDefault();
      zone.classList.remove("is-over");
      const f = ev.dataTransfer?.files?.[0];
      if (zone.dataset.pbDrop === "cookie") { if (st.enabled) { st.cookieFor = ""; importCookies(f); } }
      else uploadVideo(f);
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
