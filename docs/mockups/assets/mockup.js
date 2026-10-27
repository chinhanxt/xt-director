"use strict";
/* Mockup GĐ2–5 (bản gọn): dữ liệu mẫu + chuyển màn + ẩn/hiện. Không dùng trong app. */
(() => {
  const PAGES = {
    sidebar: "media",
    "tai-khoan": "accounts",
    "cai-dat": "api",
    "dao-dien": "batch",
    "luong-mo-rong": "batch",
    "kich-ban": "chat",
    "hau-ky": "post",
  };
  const NAV_TO_PAGE = { media: "sidebar", accounts: "tai-khoan", api: "cai-dat", batch: "dao-dien", chat: "kich-ban", post: "hau-ky" };
  const LATER = { kol: "KOL", ref: "Video mẫu", publish: "Đăng bài", tasks: "Nhật ký" };
  const ic = (n) => `<i data-lucide="${n}"></i>`;
  const $ = (id) => document.getElementById(id);

  // ---------- 1 · Thư viện ----------
  const media = [
    ["son-kem-li-velvet-05.mp4", "Video · 18 420 KB", "5 phút trước", ""],
    ["kem-chong-nang-spf50.mp4", "Video · 21 006 KB", "1 giờ trước", "b"],
    ["tai-nghe-unbox-clip3.mp4", "Video · 9 870 KB", "3 giờ trước", "d"],
    ["dam-maxi-thu-do.mp4", "Video · 24 512 KB", "hôm qua", "c"],
    ["giay-sneaker-trang.mp4", "Video · 15 300 KB", "hôm qua", "e"],
    ["kol-linh-chan-dung.png", "Ảnh · 1 204 KB", "2 ngày trước", ""],
  ];
  $("mediaGridDemo").innerHTML = media
    .map(
      ([name, sub, ago, ph], i) => `
      <div class="media-item">
        <div class="media-preview ph ${ph}"></div>
        <div class="media-meta">
          <div class="media-name" title="${name}">${name}</div>
          <div class="media-sub"><span>${sub}</span><span>${ago}</span></div>
          <div class="media-actions">
            <button class="btn sm grow">${ic("play")}<span>Xem</span></button>
            <div class="menu-wrap nw" ${i === 0 ? 'data-mo="mo"' : ""}><button class="icon-btn sm" data-menu-trigger title="Gửi sang Hậu kỳ / Đăng bài">${ic("send")}</button>
              <div class="menu" role="menu" style="min-width: 170px">
                <button class="menu-item">${ic("scissors")}<span>Hậu kỳ</span></button>
                <button class="menu-item">${ic("send")}<span>Đăng bài</span></button>
              </div></div>
            <a class="icon-btn sm" title="Tải về">${ic("download")}</a>
            <button class="icon-btn sm danger" title="Xóa file">${ic("trash-2")}</button>
          </div>
        </div>
      </div>`
    )
    .join("");

  // ---------- 2 · Tài khoản Muse (như cũ) ----------
  const muse = [
    ["acc_01", 9225, "Muse 01", "linhtran.muse@gmail.com", "41h", "62%", "38 lượt / 1 lỗi", "12 phút trước"],
    ["acc_02", 9226, "Muse 02", "phamvy.studio@gmail.com", "29h", "48%", "25 lượt / 0 lỗi", "12 phút trước"],
    ["acc_03", 9227, "Muse 03", "nguyenha.clip@gmail.com", "9h", "81%", "51 lượt / 3 lỗi", "13 phút trước"],
  ];
  $("museAccBody").innerHTML = muse
    .map(
      ([id, port, name, email, exp, quota, use, ago]) => `
      <tr>
        <td><code>${id}</code><div style="font-size:10.5px;color:var(--accent-strong);margin-top:2px">:${port}</div></td>
        <td><strong>${name}</strong><div style="font-size:11px;color:var(--muted)">${email}</div></td>
        <td><span class="badge badge-ok">LIVE</span></td>
        <td>14 <span class="ok-mark" title="Có hatch_sess">${ic("check")}</span></td>
        <td><span class="badge ${parseInt(exp) < 12 ? "badge-warn" : "badge-ok"}">Còn ${exp}</span></td>
        <td><span class="badge badge-idle">${quota}</span></td>
        <td>${use}</td>
        <td>${ago}</td>
        <td><div class="row-btns">
          <button class="icon-btn sm" title="Mở Chrome riêng (cổng :${port})">${ic("globe")}</button>
          <button class="icon-btn sm" title="Kiểm tra LIVE / DIE, gia hạn 48h">${ic("shield-check")}</button>
          <button class="icon-btn sm" title="Kiểm tra quota">${ic("gauge")}</button>
          <button class="icon-btn sm" title="Tạm dừng">${ic("pause")}</button>
          <button class="icon-btn sm danger" title="Xóa tài khoản">${ic("trash-2")}</button>
        </div></td>
      </tr>`
    )
    .join("");

  // ---------- 2 · Tài khoản AI ----------
  // [email, status, g5h, gWeek, c5h, cWeek, use, fail, last, extra]
  const ai = [
    ["ngocanh.studio@gmail.com", "live", 82, 64, 30, 51, 12, 0, "2 phút trước"],
    ["minhkhoa.edit@gmail.com", "rest", 95, 90, 0, 12, 4, 1, "18 phút trước", "16:20"],
    ["thuha.video@gmail.com", "live", 71, 58, 66, 70, 9, 0, "6 phút trước"],
    ["quanglinh.ai@gmail.com", "live", 12, 40, 45, 62, 21, 2, "1 phút trước"],
    ["duchuy.studio@gmail.com", "rest", 88, 77, 0, 9, 7, 1, "40 phút trước", "18:05"],
    ["maianh.content@gmail.com", "live", 90, 85, 74, 80, 3, 0, "1 giờ trước"],
    ["hoangyen.mkt@gmail.com", "paused", 100, 100, 100, 100, 0, 0, "3 ngày trước"],
    ["baotran.kol@gmail.com", "die", null, null, null, null, 0, 5, "hôm qua", "Refresh token hỏng: invalid_grant"],
  ];
  const qb = (a, b, name) => {
    if (a == null) return `<span class="qb off"><span class="bar"></span><span class="v">—</span></span>`;
    const v = Math.min(a, b);
    const cls = v === 0 ? "zero" : v < 20 ? "low" : "";
    return `<span class="qb" title="${name} còn: 5 giờ ${a}% · tuần ${b}%"><span class="bar"><i class="${cls}" style="width:${v}%"></i></span><span class="v ${cls}">${v}%</span></span>`;
  };
  $("aiAccBody").innerHTML = ai
    .map(([email, st, g5, gw, c5, cw, use, fail, last, extra], i) => {
      const badge = {
        live: `<span class="badge badge-ok">LIVE</span>`,
        rest: `<span class="badge badge-warn" title="Hết quota Claude, hồi lúc ${extra} · Gemini vẫn dùng được">Nghỉ Claude</span>`,
        paused: `<span class="badge badge-idle">Tạm dừng</span>`,
        die: `<span class="badge badge-fail" title="${extra}">DIE</span>`,
      }[st];
      const fmt = (a, b) => (a == null ? "—" : `5h <b>${a}%</b> · tuần <b>${b}%</b>`);
      const detail = `
        <div class="kv-line">
          <span>Gemini ${fmt(g5, gw)}</span>
          <span>Claude ${fmt(c5, cw)}</span>
          ${st === "rest" ? `<span>Hồi Claude <b>${extra}</b></span>` : ""}
          <span><b>${use}</b> lượt · <b>${fail}</b> lỗi</span>
          <span>Dùng ${last}</span>
          ${st === "die" ? `<span class="err">${extra}</span>` : ""}
        </div>`;
      return `
      <tr class="ai-row" data-ai="${i}" title="Bấm để xem chi tiết">
        <td><span class="xp-ic">${ic("chevron-right")}</span></td>
        <td><strong>${email}</strong></td>
        <td>${badge}</td>
        <td>${qb(g5, gw, "Gemini")}</td>
        <td>${qb(c5, cw, "Claude")}</td>
        <td>
          <div class="menu-wrap row-menu" ${i === 3 ? 'data-mo="mo"' : ""}>
            <button class="icon-btn sm" data-menu-trigger title="Thao tác">${ic("ellipsis")}</button>
            <div class="menu right" role="menu">
              <button class="menu-item">${ic("gauge")}<span>Kiểm tra quota</span></button>
              <button class="menu-item">${ic(st === "paused" ? "play" : "pause")}<span>${st === "paused" ? "Bật lại" : "Tạm dừng"}</span></button>
              <div class="menu-sep"></div>
              <button class="menu-item danger">${ic("trash-2")}<span>Xóa</span></button>
            </div>
          </div>
        </td>
      </tr>
      <tr class="ai-detail hidden" data-ai-detail="${i}" ${i === 1 ? 'data-mo="mo"' : ""}><td colspan="6">${detail}</td></tr>`;
    })
    .join("");

  // ---------- 5 · Bảng luồng ----------
  const rows = [
    { n: "SP (son-05.jpg)", p: "Đạo diễn AI · KOC review · Son kem lì Velvet 05", ph: "c", st: "done", clips: 3, open: true, acc: "Muse 01" },
    { n: "SP (kcn-spf50)", p: "Đạo diễn AI · Review · Kem chống nắng SPF50", ph: "b", st: "running", pct: 46, txt: "Clip 2/3 · 46%", acc: "Muse 02" },
    { n: "SP (tai-nghe)", p: "Người mẫu cầm sản phẩm, giới thiệu ngắn gọn, ánh sáng tự nhiên, quay dọc kiểu TikTok.", ph: "d", st: "done", clips: 2, acc: "Muse 03" },
    { n: "SP (dam-maxi)", p: "Người mẫu cầm sản phẩm, giới thiệu ngắn gọn, ánh sáng tự nhiên, quay dọc kiểu TikTok.", ph: "e", st: "idle", acc: "Tự động" },
  ];
  const qcClips = [
    { k: 1, purpose: "Hook · 0–10s", ph: "", qc: 8, ok: true, note: "Mặt, son, ánh sáng đúng storyboard" },
    { k: 2, purpose: "Thử màu · 10–20s", ph: "b", qc: 5, ok: false, label: "tay méo", note: "Ngón tay trái dính nhau giây 4–6. Câu sửa: bàn tay khép tự nhiên, cầm son bằng 3 ngón" },
    { k: 3, purpose: "CTA · 20–30s", ph: "c", qc: 9, ok: true, note: "Nối mượt từ clip 2" },
  ];
  const xpHtml = `
    <div class="xp nw">
      ${qcClips
        .map(
          (c) => `
        <div class="xp-clip">
          <div class="xp-thumb ph ${c.ph}" title="Xem clip ${c.k} · ${c.purpose}"></div>
          <span class="xp-name" title="${c.purpose}">Clip ${c.k}</span>
          ${
            c.ok
              ? `<span class="badge badge-ok" title="QC (agy): ${c.note}">${ic("check")}${c.qc}/10</span>`
              : `<span class="badge badge-fail" title="QC (agy): ${c.note}">${ic("x")}${c.qc}/10 · ${c.label}</span>`
          }
          <span class="grow"></span>
          <button class="btn xs" title="Tạo lại clip ${c.k} trong cuộc chat cũ">${ic("rotate-ccw")}<span>Làm lại</span></button>
          <div class="menu-wrap" ${c.k === 2 ? 'data-mo="mo"' : ""}>
            <button class="icon-btn sm" data-menu-trigger title="Thêm">${ic("ellipsis")}</button>
            <div class="menu right" role="menu" style="min-width: 180px">
              <button class="menu-item" data-fb="${c.k}">${ic("message-square-plus")}<span>Góp ý…</span></button>
              <button class="menu-item">${ic("circle-play")}<span>Xem clip</span></button>
              <button class="menu-item">${ic("download")}<span>Tải clip</span></button>
            </div>
          </div>
        </div>
        <div class="xp-fb hidden" data-fb-box="${c.k}" ${c.k === 2 ? 'data-mo="mo2"' : ""}>
          <input class="input" value="${c.k === 2 ? "Tay trái bị méo lúc cầm son" : ""}" placeholder="Clip này bị…" />
          <button class="btn btn-primary xs" title="AI xem clip + góp ý, viết lại prompt rồi làm lại clip">${ic("wand-sparkles")}<span>Làm lại</span></button>
          <button class="icon-btn sm" data-fb="${c.k}" title="Đóng">${ic("x")}</button>
        </div>`
        )
        .join("")}
      <div class="xp-foot">
        <button class="btn btn-ghost xs" title="Xem / sửa storyboard của luồng">${ic("file-text")}<span>Storyboard</span></button>
        <button class="btn btn-ghost xs" title="Chat mới, tạo lại cả 3 clip">${ic("refresh-cw")}<span>Làm lại tất cả</span></button>
        <span class="grow"></span>
        <button class="btn btn-primary xs" title="Mở Hậu kỳ với các clip của luồng này">${ic("scissors")}<span>Hậu kỳ</span></button>
      </div>
    </div>`;
  const fmt = `
    <div class="fmt-group">
      <select class="select row-aspect-select"><option>9:16</option></select>
      <select class="select row-duration-select"><option>30s+</option></select>
      <select class="select row-quality-select"><option>4K</option></select>
    </div>`;
  $("batchBody").innerHTML = rows
    .map((r, i) => {
      let status = `<span class="badge badge-idle">Chờ</span>`;
      if (r.st === "done") status = `<span class="badge badge-ok">${ic("check")}Xong</span>`;
      if (r.st === "running")
        status = `<div class="compact-status-wrap"><span class="badge badge-running">${r.txt}</span><div class="mini-progress-track"><div class="mini-progress-fill" style="width:${r.pct}%"></div></div></div>`;
      let result = `<span class="faint">—</span>`;
      if (r.clips)
        result = `<div class="clip-list">${Array.from({ length: r.clips }, (_, k) => `<button class="clip-chip">${k + 1}</button>`).join("")}<button class="icon-btn xs" title="Tải clip">${ic("download")}</button></div>`;
      const main = `
        <tr class="${r.open ? "is-open" : ""}" data-row="${i}">
          <td>${r.st !== "idle" ? `<button class="xp-toggle" data-xp="${i}" title="Clip, QC, làm lại">${ic("chevron-right")}</button>` : ""}</td>
          <td><input type="checkbox" checked /></td>
          <td><strong>${i + 1}</strong></td>
          <td><span class="stream-badge">${r.n}</span></td>
          <td><textarea class="cell-prompt-textarea" spellcheck="false">${r.p}</textarea></td>
          <td><div class="ref-box">
            <div class="ref-filled"><div class="ref-thumb ph"></div></div>
            <div class="ref-filled"><div class="ref-thumb ph ${r.ph} sp"></div></div>
            <button class="slot-btn sm" title="Thêm ảnh khung đầu / bối cảnh">${ic("image-plus")}</button>
          </div></td>
          <td>${fmt}</td>
          <td><span class="acc-tag">${r.acc}</span></td>
          <td>${status}</td>
          <td>${result}</td>
          <td class="sticky-action-col"><div class="row-btns">
            <button class="icon-btn sm solid" title="Chạy luồng này">${ic("play")}</button>
            <button class="icon-btn sm danger" title="Xóa luồng">${ic("trash-2")}</button>
          </div></td>
        </tr>`;
      return main + (r.open ? `<tr class="xp-row" data-xp-row="${i}"><td colspan="11">${xpHtml}</td></tr>` : "");
    })
    .join("");

  // ---------- 7 · Hậu kỳ: danh sách clip ----------
  const pk = [
    { n: "Clip 1 · Hook", d: "9,6s", ph: "", trim: [0, 4], t: ["0,0", "0,4"] },
    { n: "Clip 2 · Thử màu", d: "9,4s", ph: "b", trim: [3, 3], t: ["0,3", "0,3"], mo: true },
    { n: "Clip 3 · CTA", d: "9,2s", ph: "c", trim: [0, 8], t: ["0,0", "0,8"] },
  ];
  const joints = [1, 2]; // 0 Liền · 1 Cắt · 2 Hòa (mặc định mẫu)
  const JOINT = [
    ["link", "Liền: nối liền, cắt khung trùng"],
    ["square-split-horizontal", "Cắt: cắt thẳng"],
    ["blend", "Hòa: mờ chồng 0,25 giây"],
  ];
  $("clipRows").innerHTML = pk
    .map((c, i) => {
      const item = `
        <div class="pk-item">
          <div class="pk-clip">
            <span class="grip" title="Kéo để đổi thứ tự">${ic("grip-vertical")}</span>
            <div class="pk-thumb ph ${c.ph}"></div>
            <span class="pk-name">${c.n}</span>
            <span class="pk-dur">${c.d}</span>
            <button class="icon-btn sm" data-trim="${i}" ${c.mo ? 'data-mo="mo"' : ""} title="Cắt đầu / đuôi">${ic("scissors")}</button>
            <button class="icon-btn sm danger" title="Bỏ khỏi bản dựng (không xóa file)">${ic("x")}</button>
          </div>
          <div class="trim hidden" data-trim-box="${i}" ${c.mo ? 'data-mo="mo"' : ""}>
            <div class="trim-bar"><span class="keep" style="left: ${c.trim[0]}%; right: ${c.trim[1]}%"></span></div>
            <div class="trim-nums"><span>Đầu <b>${c.t[0]}s</b></span><span>Đuôi <b>${c.t[1]}s</b></span></div>
          </div>
        </div>`;
      const j =
        i < pk.length - 1
          ? `<div class="joint"><div class="seg" role="group" data-pick title="Kiểu nối clip ${i + 1}–${i + 2}">${JOINT.map(
              ([icon, t], k) => `<button class="seg-btn ${joints[i] === k ? "is-active" : ""}" title="${t}">${ic(icon)}</button>`
            ).join("")}</div></div>`
          : "";
      return item + j;
    })
    .join("");

  // ---------- tương tác ----------
  function openMo(el) {
    if (el.tagName === "DETAILS") el.open = true;
    else if (el.classList.contains("menu-wrap")) el.classList.add("open");
    else if (el.dataset.trim !== undefined) el.classList.add("is-on");
    else el.classList.remove("hidden");
    if (el.matches("tr.ai-detail")) el.previousElementSibling.classList.add("is-open");
  }

  document.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("summary [data-stop]")) {
      e.preventDefault();
      const m = t.closest("[data-open-modal]");
      if (m) $(m.dataset.openModal).classList.remove("hidden");
      if (t.closest(".switch")) {
        const cb = $("proxySwitch");
        cb.checked = !cb.checked;
        $("proxyState").textContent = cb.checked ? "Proxy bật" : "Proxy tắt";
      }
      return;
    }
    const aiRow = t.closest("tr.ai-row");
    if (aiRow && !t.closest(".menu-wrap")) {
      const d = document.querySelector(`[data-ai-detail="${aiRow.dataset.ai}"]`);
      d.classList.toggle("hidden");
      aiRow.classList.toggle("is-open", !d.classList.contains("hidden"));
      return;
    }
    const xp = t.closest("[data-xp]");
    if (xp) {
      const i = xp.dataset.xp;
      const tr = document.querySelector(`tr[data-row="${i}"]`);
      const row = document.querySelector(`tr[data-xp-row="${i}"]`);
      if (row) {
        row.remove();
        tr.classList.remove("is-open");
      } else {
        const nr = document.createElement("tr");
        nr.className = "xp-row";
        nr.dataset.xpRow = i;
        nr.innerHTML = `<td colspan="11">${xpHtml}</td>`;
        tr.after(nr);
        tr.classList.add("is-open");
      }
      return;
    }
    const fb = t.closest("[data-fb]");
    if (fb) {
      fb.closest(".xp").querySelector(`[data-fb-box="${fb.dataset.fb}"]`).classList.toggle("hidden");
      return;
    }
    const trim = t.closest("[data-trim]");
    if (trim) {
      trim.classList.toggle("is-on");
      document.querySelector(`[data-trim-box="${trim.dataset.trim}"]`).classList.toggle("hidden");
      return;
    }
    const mode = t.closest("[data-mode]");
    if (mode) {
      mode.parentElement.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-active", b === mode));
      $("pg-dao-dien").classList.toggle("is-director", mode.dataset.mode === "director");
      return;
    }
    const tab = t.closest("[data-tab]");
    if (tab) {
      const box = tab.closest(".chat-box");
      tab.parentElement.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-active", b === tab));
      box.querySelectorAll(".tab-muse").forEach((el) => (el.style.display = tab.dataset.tab === "muse" ? "" : "none"));
      box.querySelectorAll(".tab-brief").forEach((el) => (el.style.display = tab.dataset.tab === "brief" ? "" : "none"));
      return;
    }
    const pick = t.closest("[data-pick] .seg-btn");
    if (pick) {
      pick.parentElement.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-active", b === pick));
      return;
    }
    if (t.closest("[data-close-modal]") || t.classList.contains("mk-modal")) {
      document.querySelectorAll(".mk-modal").forEach((m) => m.classList.add("hidden"));
      return;
    }
    const nav = t.closest("[data-nav]");
    if (nav) {
      const key = nav.dataset.nav;
      if (NAV_TO_PAGE[key]) location.hash = NAV_TO_PAGE[key];
      else {
        $("laterTitle").textContent = LATER[key] || key;
        show("later", key);
      }
    }
  });

  function show(page, navKey) {
    document.querySelectorAll(".view-panel").forEach((p) => p.classList.toggle("active", p.id === `pg-${page}`));
    const nk = navKey || PAGES[page];
    document.querySelectorAll("[data-nav]").forEach((n) => n.classList.toggle("active", n.dataset.nav === nk));
    document.querySelectorAll(".mk-bar a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === `#${page}`));
  }

  // #trang · #trang+mo (mở các khối gập) · #trang+mo2 · #tai-khoan+them-ai (hộp thêm)
  function route() {
    const [page, extra = ""] = (location.hash.slice(1) || "sidebar").split("+");
    const pg = PAGES[page] ? page : "sidebar";
    show(pg);
    document.querySelectorAll(".mk-modal").forEach((m) => m.classList.toggle("hidden", extra !== "them-ai"));
    if (extra && extra !== "them-ai") {
      const sec = $(`pg-${pg}`);
      if (extra === "mo2") sec.querySelectorAll('[data-mo~="mo"]').forEach(openMo);
      sec.querySelectorAll(`[data-mo~="${extra}"]`).forEach(openMo);
      if (extra === "mo2") sec.querySelectorAll(".menu-wrap.open").forEach((m) => m.classList.remove("open"));
    }
  }

  if (new URLSearchParams(location.search).has("shot")) document.body.classList.add("shot");
  window.addEventListener("hashchange", route);
  route();
})();
