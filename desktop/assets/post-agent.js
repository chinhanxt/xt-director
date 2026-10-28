"use strict";
/* Tab Hậu kỳ · agent dựng (#86): màn bắt đầu, chế độ Hiện / Nền, khung chat, tiến độ chạy nền ở mọi tab.
   API qua /flowfit: bản dựng + thao tác + stream SSE + jobs (#76), chat / cancel của agent (#81). Dựng tay vẫn là post.js. */
(() => {
  const TEMPLATES = [
    ["thu-do", "Thử đồ", "18–30s"],
    ["doi-do-chop-mat", "Chớp mắt đổi đồ", "12–22s"],
    ["lookbook", "Lookbook điện ảnh", "12–25s"],
    ["truoc-sau", "Trước / sau", "12–22s"],
    ["sale-chot-don", "Sale chốt đơn", "12–25s"],
    ["nhieu-san-pham", "Nhiều món", "15–40s"],
    ["chi-tiet-phu-kien", "Chi tiết phụ kiện", "15–25s"],
    ["my-pham", "Mỹ phẩm", "15–30s"],
    ["koc-noi", "KOC nói", "20–45s"],
    ["unbox", "Unbox", "15–30s"],
    ["gia-dung-demo", "Gia dụng demo", "15–28s"],
    ["giau-mat", "Giấu mặt", "12–22s"],
    ["giai-thich", "Giải thích", "20–45s"],
  ].map(([id, name, dur]) => ({ id, name, dur }));

  // Mẫu chữ từng kiểu: ước lượng để nhận diện, không phải bản render thật.
  const CAPTIONS = [
    ["K01", "Karaoke", `<span class="cs k01">vải <b>rủ</b> mát</span>`],
    ["K02", "Viền đậm", `<span class="cs k02">giỏ hàng</span>`],
    ["K03", "Từ khoá", `<span class="cs k03">che <b>bụng</b></span>`],
    ["K04", "Gọn 2 dòng", `<span class="cs k04">đi làm đi chơi<br/>đều hợp nha</span>`],
    ["K05", "Một chữ đập", `<span class="cs k05">XINH</span>`],
    ["K06", "Bật nảy", `<span class="cs k06"><span>váy</span> <span>lụa</span></span>`],
    ["K07", "Đánh máy", `<span class="cs k07">POV: đi làm<i></i></span>`],
    ["K08", "Hộp nền", `<span class="cs k08"><span>size S tới XL</span></span>`],
    ["K09", "Quét lộ chữ", `<span class="cs k09">mát lắm nè</span>`],
    ["K10", "Đổi độ đậm", `<span class="cs k10">rất <b>gọn</b> eo</span>`],
    ["K11", "Nhãn sticker", `<span class="cs k11">vải lụa</span>`],
    ["K12", "Song ngữ", `<span class="cs k12">mát lắm<small>so breezy</small></span>`],
    ["K13", "Viết tay", `<span class="cs k13">xinh xỉu</span>`],
    ["K14", "Vệt đỏ", `<span class="cs k14"><span>giảm giá</span></span>`],
    ["K15", "Đảo màu", `<span class="cs k15">tự đảo</span>`],
    ["K16", "Sau lưng người", `<span class="cs">chờ H6</span>`, true],
  ].map(([id, name, html, off]) => ({ id, name, html, off: Boolean(off) }));

  const AUTO = "auto"; // ô "Agent chọn": agent tự chọn mẫu theo skill Đạo diễn của luồng
  const tplName = (id) => TEMPLATES.find((t) => t.id === id)?.name || id;
  const capName = (id) => CAPTIONS.find((c) => c.id === id)?.name || "";

  const toPath = (url, mediaDir) =>
    (typeof module !== "undefined" && module.exports ? require("./post.js") : window.PostView).sourcePath(url, mediaDir);

  function editBody(clips, opts, mediaDir) {
    return {
      clips: clips.filter((c) => c.on).map((c) => ({ src: toPath(c.url, mediaDir) })),
      meta: {
        title: opts.title || "",
        template: opts.template === AUTO ? "" : opts.template || "",
        caption_style: opts.caption || "",
        source: opts.source || "",
      },
    };
  }

  // Tin đầu kèm một dòng mẫu + kiểu phụ đề để agent đọc trong hội thoại (meta của edit.json cũng có).
  function chatBody(text, pick, model) {
    let t = String(text || "").trim();
    if (pick) {
      const tpl = pick.template === AUTO ? "agent chọn" : `${tplName(pick.template)} (${pick.template})`;
      t += `\n\nMẫu dựng: ${tpl} · Kiểu phụ đề: ${pick.caption} ${capName(pick.caption)}`.trimEnd();
    }
    return model ? { text: t, model } : { text: t };
  }

  function parseSse(buf) {
    const events = [];
    const parts = buf.replace(/\r\n/g, "\n").split("\n\n");
    const rest = parts.pop();
    for (const part of parts) {
      const ev = {};
      const data = [];
      for (const line of part.split("\n")) {
        if (!line || line.startsWith(":")) continue;
        const at = line.indexOf(":");
        const k = at < 0 ? line : line.slice(0, at);
        const v = at < 0 ? "" : line.slice(at + 1).replace(/^ /, "");
        if (k === "id") ev.id = Number(v);
        else if (k === "event") ev.event = v;
        else if (k === "data") data.push(v);
      }
      if (!ev.event) continue;
      try {
        ev.data = data.length ? JSON.parse(data.join("\n")) : {};
      } catch {
        ev.data = { text: data.join("\n") };
      }
      events.push(ev);
    }
    return { events, rest };
  }

  function newJob(edit) {
    return {
      id: edit.id, title: edit.title || "", template: edit.template || AUTO, caption: edit.caption || "",
      source: edit.source || "", lastId: 0, items: [], applied: 0, round: 0, status: "running",
      render: null, frame: "", draft: "", url: "", file: "", summary: "", error: "", lastRender: null,
    };
  }

  const steps = (job) => job.items.filter((i) => i.kind === "step");
  const current = (job) => steps(job).filter((s) => s.state === "now").pop();
  const finish = (job) => steps(job).forEach((s) => s.state === "now" && (s.state = "done"));

  // Áp một sự kiện stream vào job; trả false khi sự kiện đã thấy (nối lại bằng Last-Event-ID không bị trùng).
  function reduce(job, ev, now = Date.now()) {
    if (ev.id && ev.id <= job.lastId) return false;
    if (ev.id) job.lastId = ev.id;
    const d = ev.data || {};
    if (ev.event === "step") {
      finish(job);
      job.items.push({ kind: "step", text: d.text || "", at: now, ops: 0, state: "now" });
      const m = String(d.text || "").match(/vòng (\d+)\/(\d+)/);
      if (m) job.round = Number(m[1]);
      job.status = "running";
    } else if (ev.event === "say") {
      job.items.push({ kind: "say", text: d.text || "", at: now });
    } else if (ev.event === "op") {
      if (d.op?.op === "undo") job.applied = Math.max(0, job.applied - 1);
      else {
        job.applied += 1;
        let s = current(job);
        if (!s) job.items.push((s = { kind: "step", text: "Áp thao tác", at: now, ops: 0, state: "now" }));
        s.ops += 1;
      }
    } else if (ev.event === "render") {
      job.render = { job: d.job, progress: Number(d.progress) || 0, stage: d.stage || "" };
      if (d.frame) job.frame = d.frame;
    } else if (ev.event === "done") {
      if (d.agent) {
        finish(job);
        Object.assign(job, { status: "done", url: d.url || "", file: d.file || "", summary: d.summary || "" });
      } else if (d.job) {
        job.draft = `/flowfit${d.file}`;
        job.lastRender = { job: d.job, file: d.file };
        job.render = { job: d.job, progress: 1, stage: "Xong" };
      }
    } else if (ev.event === "error") {
      if (d.agent) {
        finish(job);
        job.status = d.cancelled ? "cancelled" : "error";
        job.error = d.error || "";
      } else if (d.job) job.lastRender = { job: d.job, error: d.error || "lỗi" };
    }
    return true;
  }

  const percent = (job) => Math.round(((job && job.render && job.render.progress) || 0) * 100);
  const undoOps = (step) => Array.from({ length: step.ops || 0 }, () => ({ op: "undo" }));

  function modelLabel(model) {
    if (/claude/i.test(model || "")) return "Claude";
    if (/gemini/i.test(model || "")) return "Gemini";
    return model || "Antigravity";
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { TEMPLATES, CAPTIONS, editBody, chatBody, parseSse, newJob, reduce, steps, percent, undoOps, modelLabel };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const pv = () => window.PostView;
  const hhmmss = (t) => new Date(t).toTimeString().slice(0, 8);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ring = (p, r = 8) => {
    const c = 2 * Math.PI * r;
    return `<svg class="ring" viewBox="0 0 22 22"><circle class="bg" cx="11" cy="11" r="${r}"/><circle class="fg" cx="11" cy="11" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - p / 100)).toFixed(2)}"/></svg>`;
  };

  const st = {
    mode: "start", // start | hien | nen | manual
    src: "row",
    rowId: "",
    clips: [], // {url, name, on}
    media: [],
    mediaDir: "",
    template: AUTO,
    caption: "K01",
    run: "hien",
    model: null,
    job: null,
    edits: {}, // id → {title, template, caption} của các bản dựng mở trong phiên này
    jobs: [],
    exportJob: "",
    previewUrl: "",
    view: "live", // live = nháp sống từ bản dựng (post-timeline.js) · render = file MP4 đã render
    retryMs: 1000,
    revealMs: 35,
    reconnects: 0,
    ctrl: null,
  };

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      method: opts.method || "GET",
      headers: opts.body !== undefined ? { "Content-Type": "application/json" } : {},
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = data.error?.message || (typeof data.detail === "string" ? data.detail : "") || data.error;
      throw new Error(e || `HTTP ${res.status}`);
    }
    return data;
  }
  const editUrl = (id, tail = "") => `/flowfit/api/post/edits/${encodeURIComponent(id)}${tail}`;

  async function model() {
    if (st.model === null) {
      try {
        st.model = (await api("/admin/settings")).settings?.aiModel || "";
      } catch {
        st.model = "";
      }
    }
    return st.model;
  }

  // ---------- chế độ ----------
  function setMode(mode) {
    st.mode = mode;
    $("#postAgent").classList.toggle("hidden", mode === "manual");
    $("#postManual").classList.toggle("hidden", mode !== "manual");
    $("#postAgent").dataset.mode = mode === "manual" ? "start" : mode;
    if (mode === "nen") loadJobs();
    paint();
  }

  // ---------- màn bắt đầu ----------
  function renderSource() {
    $("#paSrcSeg").querySelectorAll("[data-pa-src]").forEach((b) => b.classList.toggle("is-active", b.dataset.paSrc === st.src));
    const sel = $("#paSrcSelect");
    sel.classList.toggle("hidden", st.src === "import");
    if (st.src === "row") {
      const rows = pv()?.rowsWithClips() || [];
      sel.innerHTML = rows.length
        ? `<option value="">Chọn luồng…</option>` +
          rows.map(({ r, i }) => `<option value="${esc(r.id)}" ${r.id === st.rowId ? "selected" : ""}>${esc(pv().rowLabel(r, i))}</option>`).join("")
        : `<option value="">Chưa có luồng nào có clip</option>`;
    } else if (st.src === "media") {
      const vids = st.media.filter((m) => m.type === "video");
      sel.innerHTML = vids.length
        ? `<option value="">Thêm video từ Thư viện…</option>` + vids.map((m) => `<option value="${esc(m.url)}">${esc(m.name)}</option>`).join("")
        : `<option value="">Thư viện chưa có video</option>`;
    }
  }

  function renderClips() {
    const on = st.clips.filter((c) => c.on).length;
    $("#paClipChip").textContent = st.clips.length ? `${on}/${st.clips.length} clip` : "Chưa có clip";
    $("#paClips").innerHTML = st.clips.length
      ? st.clips
          .map(
            (c, i) => `<button class="cpk${c.on ? " on" : " off"}" data-pa-clip="${i}" title="${esc(c.name)} · bấm để chọn / bỏ">
              <video src="${esc(c.url)}#t=0.5" muted preload="metadata"></video><span class="ck">${ic("check")}</span>Clip ${i + 1}</button>`
          )
          .join("")
      : `<span class="hint-txt">Chọn luồng, thêm video từ Thư viện hoặc Nhập MP4.</span>`;
  }

  function renderPicks() {
    $("#paTplGrid").innerHTML =
      `<button class="tpl auto${st.template === AUTO ? " on" : ""}" data-pa-tpl="${AUTO}" title="Agent chọn theo skill Đạo diễn của luồng"><b>${ic("wand-sparkles")} Agent chọn</b><span>theo luồng</span></button>` +
      TEMPLATES.map((t) => `<button class="tpl${st.template === t.id ? " on" : ""}" data-pa-tpl="${t.id}" title="${esc(t.name)}"><b>${esc(t.name)}</b><span>${t.dur}</span></button>`).join("");
    $("#paTplChip").textContent = st.template === AUTO ? "Agent chọn" : tplName(st.template);
    $("#paCapGrid").innerHTML = CAPTIONS.map(
      (c) =>
        `<button class="capk${st.caption === c.id ? " on" : ""}${c.off ? " off" : ""}" data-pa-cap="${c.id}" title="${c.id} · ${esc(c.name)}${c.off ? " · chờ GĐ H6" : ""}" ${c.off ? "disabled" : ""}>
          <span class="tile${c.id === "K15" ? " k15-tile" : ""}">${c.html}</span><span class="nm"><b>${c.id}</b>${esc(c.name)}</span></button>`
    ).join("");
    $("#paCapChip").textContent = `${st.caption} ${capName(st.caption)}`;
    $("#paRunSeg").querySelectorAll("[data-pa-run]").forEach((b) => b.classList.toggle("is-active", b.dataset.paRun === st.run));
  }

  function pickRow(id) {
    const row = (ui()?.getRows() || []).find((r) => r.id === id);
    st.rowId = id || "";
    st.clips = row ? pv().rowClips(row).map((c) => ({ url: c.url, name: c.name, on: true })) : [];
    renderClips();
  }

  function title() {
    const rows = pv()?.rowsWithClips() || [];
    const hit = st.src === "row" && rows.find(({ r }) => r.id === st.rowId);
    if (hit) return hit.r.productTitle || pv().rowLabel(hit.r, hit.i);
    return st.clips.find((c) => c.on)?.name || "Video mới";
  }

  async function startEdit() {
    const btn = $("#btnPaStart");
    if (btn.disabled) return;
    if (!st.clips.some((c) => c.on)) return ui()?.showToast("Chưa chọn clip nào", true);
    const text = $("#paText").value.trim() || "Dựng video này theo mẫu và kiểu phụ đề đã chọn.";
    btn.disabled = true;
    try {
      if (!st.mediaDir) st.mediaDir = (await api("/admin/status")).media_dir || "";
      const pick = { template: st.template, caption: st.caption };
      const name = title();
      const source = st.src === "row" && st.rowId ? `row:${st.rowId}` : st.src;
      const edit = await api("/flowfit/api/post/edits", { method: "POST", body: editBody(st.clips, { ...pick, title: name, source }, st.mediaDir) });
      const job = newJob({ id: edit.id, title: name, source, ...pick });
      job.thumb = st.clips.find((c) => c.on).url; // khung tạm ở chế độ Nền khi chưa có bản nháp
      st.edits[edit.id] = { title: name, template: pick.template, caption: pick.caption };
      job.items.push({ kind: "user", text });
      openJob(job, edit);
      await api(editUrl(edit.id, "/chat"), { method: "POST", body: chatBody(text, pick, await model()) });
      $("#paText").value = "";
      setMode(st.run);
    } catch (err) {
      ui()?.showToast(`Hậu kỳ: ${err.message}`, true);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- stream sống ở mức app ----------
  function openJob(job, edit) {
    if (st.ctrl) st.ctrl.abort();
    st.job = job;
    st.previewUrl = "";
    st.view = "live";
    const tl = window.PostTimeline;
    if (tl) {
      tl.load(edit && edit.clips ? edit : null, { url: editUrl(job.id), mediaDir: st.mediaDir });
      if (!edit || !edit.clips) api(editUrl(job.id)).then((e) => st.job === job && !tl.hasEdit() && tl.load(e)).catch(() => {});
    }
    connect(job);
  }

  async function connect(job) {
    const ctrl = new AbortController();
    st.ctrl = ctrl;
    while (!ctrl.signal.aborted) {
      try {
        const res = await fetch(editUrl(job.id, "/stream"), {
          headers: job.lastId ? { "Last-Event-ID": String(job.lastId) } : {},
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const p = parseSse((buf += dec.decode(value, { stream: true })));
          buf = p.rest;
          p.events.forEach((ev) => onEvent(job, ev));
        }
      } catch {
        // mất kết nối: nối lại bên dưới, server phát tiếp từ Last-Event-ID
      }
      if (ctrl.signal.aborted) return;
      st.reconnects += 1;
      await sleep(st.retryMs);
    }
  }

  function onEvent(job, ev) {
    const before = job.status;
    if (!reduce(job, ev)) return;
    if (ev.event === "op") window.PostTimeline?.onOp(ev.data);
    if ((ev.event === "say" || ev.event === "step") && ev.data?.plan) window.PostTimeline?.setPlan(ev.data.plan);
    if (ev.event === "say") reveal();
    if (ev.event === "render" || ev.event === "done") loadJobs();
    const r = job.lastRender;
    if (st.exportJob && r && r.job === st.exportJob) {
      st.exportJob = "";
      r.error ? ui()?.showToast(`Xuất MP4 lỗi: ${r.error}`, true) : saveToLibrary(`/flowfit${r.file}`);
    }
    if (before === "running" && job.status !== "running") {
      if (job.status === "done") notify(`Đã dựng xong ${job.title || "bản dựng"}${job.url ? ", đã lưu vào Thư viện" : ""}`, false);
      else notify(`${job.title || "Bản dựng"}: ${job.error || "agent dừng"}`, job.status === "error");
    }
    paint();
  }

  // Câu agent hiện dần từng chữ; chỉ là hiệu ứng, nội dung đầy đủ đã có trong job.items.
  let revealTimer = null;
  function reveal() {
    if (revealTimer) return;
    revealTimer = setInterval(() => {
      const say = st.job?.items.find((i) => i.kind === "say" && (i.shown ?? 0) < i.text.split(" ").length);
      if (!say) {
        clearInterval(revealTimer);
        revealTimer = null;
        return;
      }
      say.shown = (say.shown ?? 0) + 1;
      paintChat();
    }, st.revealMs);
  }

  async function loadJobs() {
    if (loadJobs.busy) return;
    loadJobs.busy = true;
    try {
      st.jobs = (await api("/flowfit/api/post/jobs")).jobs || [];
    } catch {
      st.jobs = [];
    } finally {
      loadJobs.busy = false;
    }
    if (st.mode === "nen") paintTop();
    paintQueue();
  }

  // ---------- thao tác ----------
  async function sendChat(text) {
    const job = st.job;
    text = String(text || "").trim();
    if (!job || !text) return;
    job.items.push({ kind: "user", text });
    job.status = "running";
    job.render = null; // vòng mới: % tính lại từ lần render kế tiếp
    paint();
    try {
      await api(editUrl(job.id, "/chat"), { method: "POST", body: chatBody(text, null, await model()) });
    } catch (err) {
      ui()?.showToast(`Gửi agent lỗi: ${err.message}`, true);
    }
  }

  async function undoStep(i) {
    const job = st.job;
    const step = job && job.items[i];
    const last = job ? job.items.findLastIndex((it) => it.kind === "step" && it.ops && it.state !== "undone") : -1;
    if (!step || i !== last) return;
    try {
      await api(editUrl(job.id, "/ops"), { method: "POST", body: { ops: undoOps(step), by: "user" } });
      step.state = "undone";
      paint();
    } catch (err) {
      ui()?.showToast(`Hoàn tác lỗi: ${err.message}`, true);
    }
  }

  async function cancel() {
    if (!st.job) return;
    try {
      await api(editUrl(st.job.id, "/cancel"), { method: "POST" });
    } catch (err) {
      ui()?.showToast(`Dừng agent lỗi: ${err.message}`, true);
    }
  }

  async function render(save) {
    if (!st.job) return;
    try {
      const r = await api(editUrl(st.job.id, "/render"), { method: "POST" });
      if (save) st.exportJob = r.id;
      ui()?.showToast(save ? "Đang xuất MP4…" : "Đang dựng bản xem thử…");
    } catch (err) {
      ui()?.showToast(`Hậu kỳ: ${err.message}`, true);
    }
  }

  async function saveToLibrary(url) {
    try {
      const blob = await (await fetch(url)).blob();
      const d = new Date();
      const p2 = (n) => String(n).padStart(2, "0");
      const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
      const res = await fetch(`/admin/media/upload?name=${encodeURIComponent(`hau-ky-${stamp}.mp4`)}`, { method: "POST", body: blob });
      const saved = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(saved.error?.message || `HTTP ${res.status}`);
      st.job.url = saved.url;
      notify(`Đã xuất ${saved.name} vào Thư viện`, false);
    } catch (err) {
      ui()?.showToast(`Lưu vào Thư viện lỗi: ${err.message}`, true);
    }
  }

  // Toast có nút Mở (toast chung của app không có nút).
  function notify(text, error) {
    const box = $("#toastContainer");
    if (!box) return;
    const el = document.createElement("div");
    el.className = `toast pa-toast${error ? " error" : ""}`;
    el.innerHTML = `${ic(error ? "circle-alert" : "circle-check")}<span></span><button class="btn" data-pa-toast-open title="Mở bản dựng">Mở</button><button class="icon-btn xs x" title="Đóng">${ic("x")}</button>`;
    el.querySelector("span").textContent = text;
    el.querySelector("[data-pa-toast-open]").addEventListener("click", () => {
      el.remove();
      ui()?.switchView("post");
      setMode(error ? "nen" : "hien");
    });
    el.querySelector(".x").addEventListener("click", () => el.remove());
    box.appendChild(el);
    setTimeout(() => el.remove(), 10000);
  }

  // ---------- vẽ ----------
  function paint() {
    paintNav();
    if (st.mode === "start" || st.mode === "manual") return;
    paintTop();
    if (st.mode === "hien") paintHien();
    else paintNen();
  }

  function paintNav() {
    const nav = document.querySelector('.nav-item[data-view="post"]');
    if (!nav) return;
    const job = st.job;
    const running = Boolean(job && job.status === "running");
    nav.classList.toggle("has-job", running);
    let prog = nav.querySelector(".nav-prog");
    if (!running) return prog?.remove();
    if (!prog) nav.insertAdjacentHTML("beforeend", `<span class="nav-prog"></span>`), (prog = nav.querySelector(".nav-prog"));
    const p = percent(job);
    prog.title = `Đang dựng · ${job.title} · ${stageText(job)}`;
    prog.innerHTML = `${ring(p)}<span>${p}%</span>`;
    const peek = $("#paPeek");
    if (!peek.classList.contains("hidden")) paintPeek();
  }

  function stageText(job) {
    if (!job) return "";
    if (job.status === "done") return "Xong";
    if (job.status === "cancelled") return "Đã dừng";
    if (job.status === "error") return "Lỗi";
    if (job.render && job.render.progress < 1) return `Render ${percent(job)}%`;
    return current(job)?.text || "Đang chờ agent";
  }

  function paintPeek() {
    const job = st.job;
    if (!job) return;
    $("#paPeekTitle").textContent = job.title || "Bản dựng";
    $("#paPeekStage").textContent = stageText(job);
    $("#paPeekBar").style.width = `${percent(job)}%`;
  }

  function paintTop() {
    const job = st.job;
    $("#paModeSeg").querySelectorAll("[data-pa-mode]").forEach((b) => b.classList.toggle("is-active", b.dataset.paMode === st.mode));
    if (st.mode === "nen") {
      const n = (s) => st.jobs.filter((j) => j.status === s).length;
      $("#paTopInfo").innerHTML = `<span><strong>${n("running")}</strong> đang chạy</span><span><strong>${n("queued")}</strong> chờ</span><span class="is-done"><strong>${n("done")}</strong> xong</span>`;
    } else $("#paTopInfo").innerHTML = job ? `<span><strong>${esc(job.title)}</strong></span>` : "";
    $("#paTplLabel").textContent = job ? (job.template === AUTO ? "Agent chọn" : tplName(job.template)) : "—";
    $("#paCapLabel").textContent = job ? `${job.caption} ${capName(job.caption)}` : "—";
    $("#btnPaCancel").disabled = !job || job.status !== "running";
  }

  function stepsHtml(job) {
    return steps(job)
      .map((s) => `<span class="st ${s.state === "now" ? "now" : s.state === "done" ? "done" : ""}">${s.state === "now" ? ic("loader-circle") : s.state === "done" ? ic("check") : ""}${esc(s.text)}</span>`)
      .join("");
  }

  function paintHien() {
    const job = st.job;
    const url = st.previewUrl || job?.url || job?.draft || "";
    const v = $("#paPlayer");
    if ((v.getAttribute("src") || "") !== url) url ? v.setAttribute("src", url) : v.removeAttribute("src");
    $("#paPlayerEmpty").classList.toggle("hidden", Boolean(url));
    const live = st.view === "live" && window.PostTimeline?.hasEdit();
    $("#paPlayerCard").dataset.view = live ? "live" : "render";
    $("#paViewSeg").querySelectorAll("[data-pa-view]").forEach((b) => b.classList.toggle("is-active", b.dataset.paView === (live ? "live" : "render")));
    window.PostTimeline?.paint();
    const m = st.model || "";
    $("#paModel").innerHTML = `<span class="agent-dot"></span>${esc(modelLabel(m))}`;
    $("#paModel").title = `Antigravity${m ? ` · ${m}` : ""}`;
    paintChat();
  }

  function paintChat() {
    const job = st.job;
    if (!job || st.mode !== "hien") return;
    const all = steps(job);
    const done = all.filter((s) => s.state !== "now").length;
    $("#paStepsSum").innerHTML = `${ic("list-checks")}<b>${done}/${all.length}</b> bước<span class="bar-s"><i style="width:${all.length ? (done / all.length) * 100 : 0}%"></i></span><span>Đã áp <b>${job.applied}</b> thao tác</span>`;
    let html = "";
    let open = false;
    // undo của server lùi thao tác mới nhất trước: chỉ bước cuối còn thao tác mới hoàn tác đúng được
    const last = job.items.findLastIndex((it) => it.kind === "step" && it.ops && it.state !== "undone");
    job.items.forEach((it, i) => {
      if (it.kind !== "step" && open) (html += `</div>`), (open = false);
      if (it.kind === "user") html += `<div class="m-user">${esc(it.text)}</div>`;
      else if (it.kind === "say") {
        const words = it.text.split(" ");
        const n = it.shown ?? 0;
        const typing = n < words.length;
        html += `<div class="m-agent"><div class="who">${ic("bot")}Agent</div>${esc(typing ? words.slice(0, n).join(" ") : it.text)}${typing ? `<span class="caret"></span>` : ""}</div>`;
      } else {
        if (!open) (html += `<div class="ops">`), (open = true);
        const undo = i === last ? `<button class="icon-btn xs" data-pa-undo="${i}" title="Hoàn tác bước này (${it.ops} thao tác)">${ic("undo-2")}</button>` : "";
        const k = it.ops ? `<span class="k">${it.state === "undone" ? "đã hoàn tác" : `${it.ops} thao tác`}</span>` : "";
        html += `<div class="op ${it.state}">${it.state === "now" ? ic("loader-circle") : it.state === "undone" ? ic("undo-2") : ic("check")}<span class="t">${esc(it.text)}</span>${k}${undo}</div>`;
      }
    });
    if (open) html += `</div>`;
    if (job.status === "done") html += `<div class="applied">${ic("circle-check")}Xong · đã áp <b>${job.applied}</b> thao tác${job.url ? " · bản cuối trong Thư viện" : ""}</div>`;
    else if (job.status !== "running") html += `<div class="applied is-fail">${ic("circle-alert")}${esc(job.error || "Agent dừng")}</div>`;
    const box = $("#paMsgs");
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.innerHTML = html;
    if (atEnd) box.scrollTop = box.scrollHeight;
  }

  function paintNen() {
    const job = st.job;
    $("#paNenJob").classList.toggle("hidden", !job);
    $("#paNenEmpty").classList.toggle("hidden", Boolean(job));
    paintQueue();
    if (!job) return;
    const frame = job.frame ? `<img src="${esc(job.frame.startsWith("/files/") ? `/flowfit${job.frame}` : job.frame)}" alt="" />` : job.draft || job.thumb ? `<video src="${esc(job.draft || job.thumb)}#t=1" muted preload="metadata"></video>` : "";
    const fr = $("#paJobFrame");
    if (fr.dataset.src !== frame) (fr.innerHTML = `${frame}<span class="v-live"><i></i>Khung mới nhất</span>`), (fr.dataset.src = frame);
    $("#paJobTitle").innerHTML = `${esc(job.title)} <span class="badge badge-idle">${esc(job.template === AUTO ? "Agent chọn" : tplName(job.template))}</span><span class="badge badge-idle">${esc(job.caption)}</span>`;
    const rendering = job.render && job.render.progress < 1 && job.status === "running";
    $("#paJobStage").innerHTML = rendering ? `Render ${percent(job)}% <small>· ${esc(job.render.stage)}</small>` : esc(stageText(job));
    $("#paJobBar").style.width = `${job.status === "done" ? 100 : percent(job)}%`;
    $("#paJobMeta").innerHTML = `<span>Tự xem lại <b>vòng ${job.round || 0}/3</b></span><span>Đã áp <b>${job.applied}</b> thao tác</span>`;
    $("#paJobSteps").innerHTML = stepsHtml(job);
    $("#btnPaStop").disabled = job.status !== "running";
    $("#paLog").innerHTML = steps(job)
      .map((s) => `<div class="${s.state === "now" ? "now" : ""}"><time>${hhmmss(s.at)}</time>${s.state === "now" ? ic("loader-circle") : ic("check")}<span>${esc(s.text)}</span></div>`)
      .join("");
  }

  function paintQueue() {
    const box = $("#paQueue");
    if (!box || st.mode !== "nen") return;
    const name = (j) => st.edits[j.edit]?.title || `Bản dựng ${j.edit}`;
    const kind = (j) => (j.quality === "final" ? "bản cuối" : "bản nháp");
    const group = (label, list, row) => (list.length ? `<div class="q-group">${label}</div>` + list.map(row).join("") : "");
    const running = st.jobs.filter((j) => j.status === "running");
    const queued = st.jobs.filter((j) => j.status === "queued");
    const done = st.jobs.filter((j) => j.status === "done").slice(0, 6);
    box.innerHTML =
      group("Đang chạy", running, (j) => {
        const p = Math.round((j.progress || 0) * 100);
        return `<div class="q-item on"><div class="nm"><b>${esc(name(j))}</b><span>Render ${p}% · ${kind(j)}</span></div>${ring(p)}<button class="icon-btn sm danger" data-pa-q-stop="${esc(j.edit)}" title="Dừng agent của bản dựng này">${ic("circle-stop")}</button></div>`;
      }) +
      group("Chờ", queued, (j) => `<div class="q-item"><div class="nm"><b>${esc(name(j))}</b><span>Chờ · ${kind(j)}</span></div></div>`) +
      group("Xong", done, (j) => {
        const t = j.finished ? new Date(j.finished * 1000).toTimeString().slice(0, 5) : "";
        return `<div class="q-item"><div class="nm"><b>${esc(name(j))}</b><span>${kind(j)}${t ? ` · ${t}` : ""}</span></div><button class="btn btn-ghost sm" data-pa-q-open="${esc(j.file || "")}" title="Mở ở chế độ Hiện">${ic("monitor-play")}<span>Mở</span></button></div>`;
      }) || `<div class="hint-txt">Chưa có job nào.</div>`;
  }

  // ---------- mở tab ----------
  async function show() {
    if (st.mode === "manual") return;
    if (st.mode !== "start") return paint();
    try {
      const [status, media] = await Promise.all([api("/admin/status"), api("/admin/media")]);
      st.mediaDir = status.media_dir || "";
      st.media = media.media || [];
    } catch {
      // vẫn mở màn; báo lỗi khi bấm Bắt đầu dựng
    }
    if (st.src === "row" && !st.rowId && !st.clips.length) {
      const first = pv()?.rowsWithClips()[0];
      if (first) pickRow(first.r.id);
    }
    renderSource();
    renderClips();
    renderPicks();
    model();
  }

  // ---------- sự kiện ----------
  function bind() {
    $("#paSrcSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-src]");
      if (!b) return;
      if (b.dataset.paSrc === "import") return $("#paImportInput").click();
      st.src = b.dataset.paSrc;
      renderSource();
    });
    $("#paSrcSelect").addEventListener("change", (e) => {
      const v = e.target.value;
      if (!v) return;
      if (st.src === "row") pickRow(v);
      else {
        const m = st.media.find((x) => x.url === v);
        if (st.rowId) (st.rowId = ""), (st.clips = []);
        st.clips.push({ url: v, name: m ? m.name : v, on: true });
        e.target.value = "";
        renderClips();
      }
    });
    $("#paImportInput").addEventListener("change", async (e) => {
      for (const f of [...e.target.files]) {
        try {
          const saved = await pv().upload(f);
          if (st.rowId) (st.rowId = ""), (st.clips = []);
          st.clips.push({ url: saved.url, name: saved.name, on: true });
        } catch (err) {
          ui()?.showToast(`Không nhập được ${f.name}: ${err.message}`, true);
        }
      }
      e.target.value = "";
      renderClips();
    });
    $("#paClips").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-clip]");
      if (!b) return;
      const c = st.clips[Number(b.dataset.paClip)];
      c.on = !c.on;
      renderClips();
    });
    $("#paTplGrid").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-tpl]");
      if (b) (st.template = b.dataset.paTpl), renderPicks();
    });
    $("#paCapGrid").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-cap]:not([disabled])");
      if (b) (st.caption = b.dataset.paCap), renderPicks();
    });
    $("#paRunSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-run]");
      if (b) (st.run = b.dataset.paRun), renderPicks();
    });
    $("#paQuick").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (!c) return;
      const t = $("#paText");
      t.value = [t.value.trim(), c.textContent.trim().toLowerCase()].filter(Boolean).join(", ");
      t.focus();
    });
    $("#btnPaStart").addEventListener("click", startEdit);
    $("#btnPaManual").addEventListener("click", () => setMode("manual"));
    $("#btnPostAgent").addEventListener("click", () => {
      setMode(st.job ? "hien" : "start");
      show();
    });
    $("#btnPaNew").addEventListener("click", () => {
      setMode("start");
      show();
    });
    $("#paModeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-mode]");
      if (b && st.job) setMode(b.dataset.paMode);
    });
    $("#paViewSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-view]");
      if (b) (st.view = b.dataset.paView), paint();
    });
    $("#btnPaPreview").addEventListener("click", () => render(false));
    $("#btnPaExport").addEventListener("click", () => render(true));
    $("#btnPaCancel").addEventListener("click", cancel);
    $("#btnPaStop").addEventListener("click", cancel);
    $("#btnPaOpenHien").addEventListener("click", () => setMode("hien"));
    $("#btnPaLibrary").addEventListener("click", () => ui()?.switchView("media"));
    $("#paMsgs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-undo]");
      if (b) undoStep(Number(b.dataset.paUndo));
    });
    $("#paQuickHien").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (c) sendChat(c.textContent);
    });
    const composer = (input, btn) => {
      const go = () => {
        sendChat($(input).value);
        $(input).value = "";
      };
      $(btn).addEventListener("click", go);
      $(input).addEventListener("keydown", (e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), go()));
    };
    composer("#paInput", "#btnPaSend");
    composer("#paNenInput", "#btnPaNenSend");
    $("#paQueue").addEventListener("click", (e) => {
      const stop = e.target.closest("[data-pa-q-stop]");
      const open = e.target.closest("[data-pa-q-open]");
      if (stop) api(editUrl(stop.dataset.paQStop, "/cancel"), { method: "POST" }).catch((err) => ui()?.showToast(err.message, true));
      if (open && open.dataset.paQOpen) {
        st.previewUrl = `/flowfit${open.dataset.paQOpen}`;
        st.view = "render";
        setMode("hien");
      }
    });

    // sidebar: rê chuột lên Hậu kỳ khi có job → thẻ job nhỏ; bấm thẻ mở chế độ Nền
    const nav = document.querySelector('.nav-item[data-view="post"]');
    const peek = $("#paPeek");
    let hideT = null;
    const hide = () => (hideT = setTimeout(() => peek.classList.add("hidden"), 150));
    nav.addEventListener("mouseenter", () => {
      if (!st.job || st.job.status !== "running") return;
      clearTimeout(hideT);
      const r = nav.getBoundingClientRect();
      peek.style.left = `${r.right + 6}px`;
      peek.style.top = `${r.top - 14}px`;
      paintPeek();
      peek.classList.remove("hidden");
    });
    nav.addEventListener("mouseleave", hide);
    peek.addEventListener("mouseenter", () => clearTimeout(hideT));
    peek.addEventListener("mouseleave", hide);
    peek.addEventListener("click", () => {
      peek.classList.add("hidden");
      ui()?.switchView("post");
      setMode("nen");
    });
  }

  window.PostAgent = { show, state: st, setMode, manual: () => setMode("manual") };
  document.addEventListener("DOMContentLoaded", () => {
    if (!$("#postAgent")) return;
    bind();
    renderPicks();
  });
})();
