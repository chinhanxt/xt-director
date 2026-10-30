"use strict";
/* Tab Hậu kỳ · agent dựng (#86): chế độ Hiện / Nền, khung chat, tiến độ chạy nền ở mọi tab, bảng Xuất MP4.
   #108: mở clip (Nguồn ở post-library.js) là vào thẳng timeline, không chọn mẫu / phụ đề trước.
   API qua /flowfit: bản dựng + thao tác + stream SSE + jobs (#76), chat / cancel của agent (#81). Dựng tay vẫn là post.js. */
(() => {
  const toPath = (url, mediaDir) =>
    (typeof module !== "undefined" && module.exports ? require("./post.js") : window.PostView).sourcePath(url, mediaDir);

  // #108: mở clip là vào thẳng timeline; meta chỉ có tên + nguồn, không chọn mẫu / kiểu phụ đề trước
  function editBody(clips, opts, mediaDir) {
    return {
      clips: clips.map((c) => ({ src: toPath(c.url, mediaDir) })),
      meta: { title: opts.title || "", source: opts.source || "" },
    };
  }

  function chatBody(text, model) {
    const t = String(text || "").trim();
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

  // status: idle (mở clip, chưa nhờ agent) | running | done | cancelled | error
  function newJob(edit, status = "idle") {
    return {
      id: edit.id, title: edit.title || "", source: edit.source || "", clips: edit.clips || 0,
      lastId: 0, items: [], applied: 0, round: 0, status, analyzing: false,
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
    if (ev.event === "step" && job.analyzing) {
      // chép lời do chinhan bấm (thư viện): báo bằng toast, không thành bước của agent trong khung chat
    } else if (ev.event === "step") {
      finish(job);
      job.items.push({ kind: "step", text: d.text || "", at: now, ops: 0, state: "now" });
      const m = String(d.text || "").match(/vòng (\d+)\/(\d+)/);
      if (m) job.round = Number(m[1]);
      if (!d.job) job.status = "running"; // cảnh báo của render (có job) không phải agent chạy
    } else if (ev.event === "say") {
      job.items.push({ kind: "say", text: d.text || "", at: now });
    } else if (ev.event === "op" && d.by === "user") {
      // thao tác tay / thư viện: timeline tự vẽ, không tính vào bước của agent
    } else if (ev.event === "op" && d.item) {
      // việc agent làm bằng mục thư viện (#109): một dòng cho cả mục, dù mục mở thành mấy thao tác
      job.applied += 1;
      const last = job.items.at(-1);
      if (last && last.kind === "act" && last.item === d.item && last.use === d.use) last.ops += 1, last.revs.push(d.rev), last.list.push(d.op), (last.edit = d.edit);
      else job.items.push({ kind: "act", item: d.item, use: d.use, ops: 1, revs: [d.rev], list: [d.op], edit: d.edit, at: now, state: "done" });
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
      if (d.analysis) {
        finish(job);
        job.analyzing = false;
      } else if (d.agent) {
        finish(job);
        Object.assign(job, { status: "done", url: d.url || "", file: d.file || "", summary: d.summary || "" });
      } else if (d.job) {
        job.draft = `/flowfit${d.file}`;
        job.lastRender = { job: d.job, file: d.file };
        job.render = { job: d.job, progress: 1, stage: "Xong" };
      }
    } else if (ev.event === "error") {
      if (d.analysis) {
        finish(job);
        job.analyzing = false;
      } else if (d.agent) {
        finish(job);
        job.status = d.cancelled ? "cancelled" : "error";
        job.error = d.error || "";
      } else if (d.job) job.lastRender = { job: d.job, error: d.error || "lỗi" };
    }
    return true;
  }

  const undoable = (it) => (it.kind === "step" || it.kind === "act") && it.ops && it.state !== "undone";
  const percent = (job) => Math.round(((job && job.render && job.render.progress) || 0) * 100);
  const undoOps = (step) => Array.from({ length: step.ops || 0 }, () => ({ op: "undo" }));

  // Ký tự hiện được (grapheme): chữ có dấu tiếng Việt không bị tách dấu khi hiện dần.
  const SEG = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("vi", { granularity: "grapheme" }) : null;
  function glyphs(text) {
    const t = String(text || "").normalize("NFC");
    return SEG ? Array.from(SEG.segment(t), (g) => g.segment) : Array.from(t);
  }

  function modelLabel(model) {
    if (/claude/i.test(model || "")) return "Claude";
    if (/gemini/i.test(model || "")) return "Gemini";
    return model || "Antigravity";
  }

  // Bảng tiến độ Xuất MP4 (09e): khung đã render / tổng khung (24 khung/giây), thời gian còn lại ước theo tốc độ hiện tại.
  function exportNums(progress, seconds, elapsedMs) {
    const p = Math.max(0, Math.min(1, Number(progress) || 0));
    const all = Math.max(1, Math.round((Number(seconds) || 0) * 24));
    const left = p > 0.02 && elapsedMs > 0 ? Math.round(((elapsedMs / p) * (1 - p)) / 1000) : null;
    const leftText = left == null ? "Đang ước tính" : left >= 60 ? `${Math.floor(left / 60)} phút ${left % 60} giây` : `${left} giây`;
    return { pct: Math.round(p * 100), frames: `${Math.round(p * all)} / ${all}`, left: leftText };
  }

  // Toast hết lượt agent (#168): 1 lần mỗi lượt (khoá theo bản dựng + sự kiện kết thúc, job trùng không báo lại),
  // không báo khi đang xem chính bản này ở Hậu kỳ (khung chat đã hiện kết quả). Trả {text, error} hoặc null.
  function turnToast(job, before, ev, watching, seen) {
    if (before !== "running" || job.status === "running") return null;
    const key = `${job.id}:${ev.id || job.items.filter((i) => i.kind === "user").length}`;
    if (seen.has(key)) return null;
    seen.add(key);
    if (watching) return null;
    if (job.status === "done") return { text: `Đã dựng xong ${job.title || "bản dựng"}${job.url ? ", đã lưu vào Thư viện" : ""}`, error: false };
    return { text: `${job.title || "Bản dựng"}: ${job.error || "agent dừng"}`, error: job.status === "error" };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { editBody, chatBody, parseSse, newJob, reduce, steps, percent, undoOps, modelLabel, exportNums, glyphs, turnToast };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const pv = () => window.PostView;
  const lib = () => window.PostLibrary;
  const hhmmss = (t) => new Date(t).toTimeString().slice(0, 8);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ring = (p, r = 8) => {
    const c = 2 * Math.PI * r;
    return `<svg class="ring" viewBox="0 0 22 22"><circle class="bg" cx="11" cy="11" r="${r}"/><circle class="fg" cx="11" cy="11" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - p / 100)).toFixed(2)}"/></svg>`;
  };
  const slug = (s) =>
    String(s || "hau-ky").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "hau-ky";

  const st = {
    mode: "hien", // hien | nen | manual
    media: [],
    mediaDir: "",
    model: null,
    job: null,
    edits: {}, // id → {title} của các bản dựng mở trong phiên này
    jobs: [],
    exportJob: "",
    exp: null, // {id, at, name, seconds, progress, done, error}
    previewUrl: "",
    retryMs: 1000,
    revealMs: 25, // #141: câu agent hiện từng chữ ~25 ms một ký tự
    reconnects: 0,
    ctrl: null,
    waitAnalysis: null, // {resolve, reject} khi chờ chép lời cho thư viện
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
      const err = new Error(e || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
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
    $("#postAgent").dataset.mode = mode === "manual" ? "hien" : mode;
    if (mode === "nen") loadJobs();
    paint();
  }

  // ---------- mở clip: vào thẳng timeline (#108) ----------
  async function openClips(clips, opts = {}) {
    if (!clips.length) return;
    try {
      if (!st.mediaDir) st.mediaDir = (await api("/admin/status")).media_dir || "";
      const title = opts.title || clips[0].name || "Video mới";
      const source = opts.source || "";
      const edit = await api("/flowfit/api/post/edits", { method: "POST", body: editBody(clips, { title, source }, st.mediaDir) });
      const job = newJob({ id: edit.id, title, source, clips: clips.length });
      job.thumb = clips[0].url; // khung tạm ở chế độ Nền khi chưa có bản nháp
      st.edits[edit.id] = { title };
      openJob(job, edit);
      if (st.mode !== "hien") setMode("hien");
      else paint();
      lib()?.refresh();
    } catch (err) {
      ui()?.showToast(`Hậu kỳ: ${err.message}`, true);
    }
  }

  // Mở lại một bản dựng có sẵn theo id (Khoe đồ nhanh #215: "Mở trong Hậu kỳ")
  async function openEdit(id, title) {
    try {
      if (!st.mediaDir) st.mediaDir = (await api("/admin/status")).media_dir || "";
      const edit = await api(editUrl(id));
      const job = newJob({ id, title: title || edit.meta?.name || edit.title || "", source: edit.meta?.source || "", clips: (edit.clips || []).length });
      st.edits[id] = { title: job.title };
      openJob(job, edit);
      if (st.mode !== "hien") setMode("hien");
      else paint();
    } catch (err) {
      ui()?.showToast(`Hậu kỳ: ${err.message}`, true);
    }
  }

  // Dựng video mới: timeline trống, kéo clip từ Nguồn vào
  function blank() {
    if (st.ctrl) st.ctrl.abort();
    st.ctrl = null;
    st.job = null;
    asrSeq++;
    window.PostTimeline?.setGate(null);
    st.previewUrl = "";
    window.PostTimeline?.load(null, { url: "" });
    setMode("hien");
  }

  // Chép lời (Whisper) cho thư viện: có analysis.json thì xong ngay, chưa có thì POST /analyze rồi chờ stream báo xong.
  async function ensureAnalysis() {
    const job = st.job;
    if (!job) throw new Error("Chưa có bản dựng");
    try {
      await api(editUrl(job.id, "/analysis"));
      return;
    } catch (err) {
      if (err.status !== 404) throw err;
    }
    if (!st.waitAnalysis) {
      job.analyzing = true;
      const wait = new Promise((resolve, reject) => (st.waitAnalysis = { resolve, reject }));
      wait.catch(() => {}).finally(() => (st.waitAnalysis = null));
      st.waitAnalysis.promise = wait;
      try {
        await api(editUrl(job.id, "/analyze"), { method: "POST" });
      } catch (err) {
        job.analyzing = false;
        st.waitAnalysis.reject(err);
        return wait;
      }
      ui()?.showToast("Đang chép lời các clip…");
      paint();
    }
    return st.waitAnalysis.promise;
  }

  // ---------- #153: chọn video thì làm sẵn việc nặng trước, xong mới hiện video (kiểu CapCut) ----------
  // Hỏi server bản dựng đã chép đủ chưa: đủ (có cache) → hiện ngay; đang chép → loading ở khung xem trước, bước 1/2
  // "Đang chép lời…", bước 2/2 "Đang dựng xem trước…" (bản trộn tiếng, để bấm phát là chạy ngay), tới sự kiện done / audio.
  // Không có job phân tích (POST_AUTO_ANALYZE=0) → hiện video như cũ. Trong lúc hỏi (vài chục ms) video chưa nạp nhưng
  // chưa che; loading chỉ hiện khi còn việc sau ASR_GRACE ms. Cùng lúc: mở sẵn phiên agent (GET /chat → warm).
  const ASR_GRACE = 250;
  let asrSeq = 0;
  async function asrGate(job, opened = Date.now()) {
    const tl = window.PostTimeline;
    if (!tl || st.job !== job) return;
    if (job.asrSkip) return tl.setGate(null);
    const seq = ++asrSeq;
    let s = null;
    try {
      s = await api(editUrl(job.id, "/analysis/state"));
    } catch {
      s = null;
    }
    if (seq !== asrSeq || st.job !== job) return;
    const step = !s ? "" : s.running && !s.done ? "asr" : s.done && s.preview === false && job.asrWait ? "mix" : "";
    if (!step || job.asrSkip) {
      job.asrWait = false;
      return tl.setGate(null);
    }
    if (!job.asrWait) api(editUrl(job.id, "/chat")).catch(() => {}); // mở sẵn phiên agent trong lúc chờ
    job.asrWait = true;
    const clips = tl.state.edit?.clips || [];
    const secs = clips.reduce((a, c) => a + (Number(c.dur || c.out) || 0), 0) || 10;
    const show = () => seq === asrSeq && st.job === job && job.asrWait && !job.asrSkip &&
      tl.setGate({ name: job.title || "", clips: clips.length || job.clips || 1, step, eta: step === "asr" ? 4 + secs * 0.35 : 1 + secs * 0.1 });
    const wait = ASR_GRACE - (Date.now() - opened);
    wait > 0 ? setTimeout(show, wait) : show();
  }

  function skipAsr() {
    const job = st.job;
    if (!job) return;
    job.asrSkip = true;
    job.asrWait = false;
    asrSeq++;
    window.PostTimeline?.setGate(null);
  }

  // ---------- stream sống ở mức app ----------
  function openJob(job, edit) {
    if (st.ctrl) st.ctrl.abort();
    st.job = job;
    st.previewUrl = "";
    const tl = window.PostTimeline;
    tl?.setGate({ pending: true }); // chưa biết đã chép chưa: không nạp video trước rồi mới loading
    asrGate(job);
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

  const toasted = new Set(); // #168: lượt đã báo toast
  function onEvent(job, ev) {
    const before = job.status;
    if (!reduce(job, ev)) return;
    const d = ev.data || {};
    if (ev.event === "op") window.PostTimeline?.onOp(d), lib()?.refresh();
    if (ev.event === "audio") window.PostTimeline?.onAudio(d);
    if ((ev.event === "say" || ev.event === "step") && d.plan) window.PostTimeline?.setPlan(d.plan);
    if (ev.event === "say") reveal();
    if (ev.event === "render" || ev.event === "done") loadJobs();
    if (ev.event === "op" && d.op?.op === "clip.add" && st.job === job) (job.asrSkip = false), asrGate(job); // clip mới: chép trước
    if (d.analysis && st.job === job && (job.asrWait || window.PostTimeline?.state.gate)) {
      if (ev.event === "error") {
        job.asrWait = false;
        asrSeq++;
        window.PostTimeline?.setGate(null);
        ui()?.showToast(`Chép lời lỗi: ${d.error || "không rõ"}. Vẫn xem được video.`, true);
      } else asrGate(job, 0);
    }
    if (ev.event === "audio" && st.job === job && job.asrWait) asrGate(job, 0); // bản trộn xem trước xong: hết bước 2/2
    if (d.analysis && st.waitAnalysis && st.job === job) {
      ev.event === "done" ? st.waitAnalysis.resolve() : st.waitAnalysis.reject(new Error(d.error || "chép lời lỗi"));
    }
    if (st.exp && d.job === st.exp.id) {
      if (ev.event === "render") st.exp.progress = Number(d.progress) || 0;
      if (ev.event === "error") st.exp.error = d.error || "lỗi";
    }
    const r = job.lastRender;
    if (st.exportJob && r && r.job === st.exportJob) {
      st.exportJob = "";
      r.error ? ui()?.showToast(`Xuất MP4 lỗi: ${r.error}`, true) : saveToLibrary(`/flowfit${r.file}`);
    }
    if (before === "running" && job.status !== "running") {
      const watching = st.job === job && !document.hidden && Boolean($("#paTl")?.offsetParent); // đang mở chính bản này ở Hậu kỳ: khung chat đã báo, không che ô nhập
      const t = turnToast(job, before, ev, watching, toasted);
      if (t) notify(t.text, t.error);
    }
    paint();
  }

  // Câu agent hiện dần từng ký tự (#141, ~25 ms một ký tự theo đồng hồ, không theo số lần tick); chỉ là hiệu ứng,
  // nội dung đầy đủ đã có trong job.items. Giảm chuyển động: hiện ngay cả câu.
  let revealTimer = null;
  const reduced = () => Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function reveal() {
    if (revealTimer) return;
    revealTimer = setInterval(() => {
      const say = st.job?.items.find((i) => i.kind === "say" && (i.shown ?? 0) < glyphs(i.text).length);
      if (!say) {
        clearInterval(revealTimer);
        revealTimer = null;
        return;
      }
      const now = Date.now();
      say.t0 = say.t0 || now;
      say.shown = reduced() ? glyphs(say.text).length : Math.min(glyphs(say.text).length, 1 + Math.floor((now - say.t0) / st.revealMs));
      paintChat();
    }, Math.min(st.revealMs, 25));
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
    if (!text) return;
    if (!job) return ui()?.showToast("Thêm clip vào timeline trước (tab Nguồn)", true);
    job.items.push({ kind: "user", text });
    job.status = "running";
    job.render = null; // vòng mới: % tính lại từ lần render kế tiếp
    paint();
    try {
      const at = Math.round((window.PostTimeline?.state?.t || 0) * 1000) / 1000; // #154: mốc đang xem, agent đặt vị trí ở khung này
      await api(editUrl(job.id, "/chat"), { method: "POST", body: { ...chatBody(text, await model()), ...(at > 0 ? { at } : {}) } });
    } catch (err) {
      ui()?.showToast(`Gửi agent lỗi: ${err.message}`, true);
    }
  }

  async function undoStep(i) {
    const job = st.job;
    const step = job && job.items[i];
    const last = job ? job.items.findLastIndex(undoable) : -1;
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
    if (!st.job) return ui()?.showToast("Chưa có bản dựng để xuất", true);
    if (st.exp && !st.exp.done && !st.exp.error) return showExport(true);
    try {
      const r = await api(editUrl(st.job.id, "/render"), { method: "POST" });
      if (save) {
        st.exportJob = r.id;
        const d = new Date();
        const p2 = (n) => String(n).padStart(2, "0");
        st.exp = { id: r.id, at: Date.now(), name: `${slug(st.job.title)}_${p2(d.getMonth() + 1)}${p2(d.getDate())}.mp4`, seconds: window.PostTimeline?.total() || 0, progress: 0, done: false, error: "", open: true };
      }
      ui()?.showToast(save ? "Đang xuất MP4…" : "Đang dựng bản xem thử…");
      paint();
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
      if (st.exp) Object.assign(st.exp, { done: true, progress: 1, saved: saved.name });
      notify(`Đã xuất ${saved.name} vào Thư viện`, false);
      paint();
    } catch (err) {
      if (st.exp) st.exp.error = err.message;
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
    if (st.mode === "manual") return;
    paintTop();
    if (st.mode === "hien") paintHien();
    else paintNen();
  }

  const exporting = () => Boolean(st.exp && !st.exp.done && !st.exp.error);

  function paintNav() {
    const nav = document.querySelector('.nav-item[data-view="post"]');
    if (!nav) return;
    const job = st.job;
    const running = Boolean(job && (job.status === "running" || exporting()));
    nav.classList.toggle("has-job", running);
    let prog = nav.querySelector(".nav-prog");
    if (!running) return prog?.remove();
    if (!prog) nav.insertAdjacentHTML("beforeend", `<span class="nav-prog"></span>`), (prog = nav.querySelector(".nav-prog"));
    const p = exporting() ? Math.round(st.exp.progress * 100) : percent(job);
    prog.title = `${exporting() ? "Đang xuất MP4" : "Đang dựng"} · ${job.title} · ${stageText(job)}`;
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
    if (job.status === "idle") return "Dựng tay";
    return current(job)?.text || "Đang chờ agent";
  }

  function paintPeek() {
    const job = st.job;
    if (!job) return;
    $("#paPeekTitle").textContent = job.title || "Bản dựng";
    $("#paPeekStage").textContent = stageText(job);
    $("#paPeekBar").style.width = `${percent(job)}%`;
  }

  function sourceLabel(job) {
    const src = String(job.source || "");
    if (src.startsWith("row:")) {
      const hit = (pv()?.rowsWithClips() || []).find(({ r }) => `row:${r.id}` === src);
      if (hit) return `Luồng ${hit.i + 1}`;
    }
    return { media: "Thư viện", import: "Máy" }[src] || "";
  }

  function paintTop() {
    const job = st.job;
    $("#paModeSeg").querySelectorAll("[data-pa-mode]").forEach((b) => b.classList.toggle("is-active", b.dataset.paMode === st.mode));
    if (st.mode === "nen") {
      const n = (s) => st.jobs.filter((j) => j.status === s).length;
      $("#paTopInfo").innerHTML = `<span><strong>${n("running")}</strong> đang chạy</span><span><strong>${n("queued")}</strong> chờ</span><span class="is-done"><strong>${n("done")}</strong> xong</span>`;
    }
    const clips = (window.PostTimeline?.state.edit?.clips || []).length || job?.clips || 0;
    const from = job ? sourceLabel(job) : "";
    // #153: avatar = poster clip đầu của bản dựng (cùng cache ảnh với ô Nguồn), đổi theo clip đầu
    const first = window.PostTimeline?.state.edit?.clips?.[0]?.src || job?.thumb || "";
    const pst = first ? pv()?.posterUrl?.(first, st.mediaDir) || "" : "";
    const name = job
      ? `${pst ? `<img class="ph" src="${esc(pst)}" alt="" />` : `<span class="ph"></span>`}<b>${esc(job.title || "Bản dựng")}</b><span class="sub">${esc([from, clips ? `${clips} clip` : ""].filter(Boolean).join(" · "))}</span>`
      : `<span class="sub">Video mới · kéo clip từ Nguồn</span>`;
    const box = $("#paClipName");
    if (box.dataset.html !== name) (box.dataset.html = name), (box.innerHTML = name);
    $("#btnPaCancel").classList.toggle("hidden", !job || job.status !== "running");
    $("#btnPaCancel").disabled = !job || job.status !== "running";
    paintExport();
  }

  function paintExport() {
    const btn = $("#btnPaExport");
    const e = st.exp;
    const on = exporting();
    btn.classList.toggle("is-exporting", on);
    const html = on
      ? `${ic("loader-circle")}<span>Đang xuất ${Math.round(e.progress * 100)}%</span><span class="fill" style="width:${Math.round(e.progress * 100)}%"></span>`
      : `${ic("download")}<span>Xuất MP4</span>`;
    if (btn.dataset.html !== html) (btn.innerHTML = html), (btn.dataset.html = html);
    const pop = $("#paExpPop");
    pop.classList.toggle("hidden", !e || !e.open || st.mode !== "hien");
    if (!e) return;
    const n = exportNums(e.done ? 1 : e.progress, e.seconds, Date.now() - e.at);
    $("#paExpHead").textContent = e.error ? "Xuất MP4 lỗi" : e.done ? "Đã xuất MP4" : "Đang xuất MP4";
    pop.classList.toggle("is-done", e.done);
    pop.classList.toggle("is-fail", Boolean(e.error));
    $("#paExpName").textContent = e.saved || e.name;
    $("#paExpMeta").textContent = `1080×1920 · 24 khung/giây · ${window.PostTimeline?.fmt(e.seconds) || ""}`;
    $("#paExpBar").style.width = `${n.pct}%`;
    $("#paExpFrames").innerHTML = `Khung <b>${n.frames}</b>`;
    $("#paExpLeft").innerHTML = e.done || e.error ? "" : n.left === "Đang ước tính" ? "Đang ước tính thời gian…" : `Còn khoảng <b>${n.left}</b>`;
    $("#paExpPct").textContent = `${n.pct}%`;
    $("#paExpNote").textContent = e.error ? e.error : e.done ? "Đã lưu vào Thư viện." : "Vẫn sửa được timeline; bản đang xuất giữ đúng lúc bấm Xuất. Xong sẽ vào Thư viện.";
  }

  function stepsHtml(job) {
    return steps(job)
      .map((s) => `<span class="st ${s.state === "now" ? "now" : s.state === "done" ? "done" : ""}">${s.state === "now" ? ic("loader-circle") : s.state === "done" ? ic("check") : ""}${esc(s.text)}</span>`)
      .join("");
  }

  function paintHien() {
    const job = st.job;
    // một khung xem trước (#107): composition của bản dựng; MP4 mở từ hàng chờ, hoặc chưa có bản dựng thì phát file
    const tl = window.PostTimeline;
    tl?.showFile(st.previewUrl || (tl.hasEdit() ? "" : job?.url || job?.draft || ""));
    tl?.paint();
    const m = st.model || "";
    $("#paModel").innerHTML = `<span class="agent-dot"></span>${esc(modelLabel(m))}`;
    $("#paModel").title = `Antigravity${m ? ` · ${m}` : ""}`;
    paintChat();
  }

  const HELLO = `<div class="m-agent"><div class="who">${ic("bot")}Agent</div>Bạn tự kéo thả như CapCut. Cần mình làm hộ thì nói, mình bấm đúng các nút trên màn này.</div>`;
  const EXAMPLES = `<div class="empty-hint"><b>Ví dụ</b>"Thêm hook 2 giây đầu" · "Phụ đề karaoke" · "Nhạc nhẹ hơn" · "Cắt khoảng lặng clip 2"</div>`;

  function paintChat() {
    const job = st.job;
    if (st.mode !== "hien") return;
    const all = job ? steps(job) : [];
    const done = all.filter((s) => s.state !== "now").length;
    $("#paActing").classList.toggle("hidden", !job || job.status !== "running");
    $("#paStepsSum").classList.toggle("hidden", !all.length);
    $("#paStepsSum").innerHTML = job ? `${ic("list-checks")}<b>${done}/${all.length}</b> bước<span class="bar-s"><i style="width:${all.length ? (done / all.length) * 100 : 0}%"></i></span><span>Đã áp <b>${job.applied}</b> thao tác</span>` : "";
    let html = HELLO;
    let open = false;
    // undo của server lùi thao tác mới nhất trước: chỉ bước cuối còn thao tác mới hoàn tác đúng được
    const items = job ? job.items : [];
    const last = items.findLastIndex(undoable);
    const rev = window.PostTimeline?.state.rev ?? Infinity;
    items.forEach((it, i) => {
      if (it.kind === "step" && it.state === "done" && !it.ops) return; // bước xong không áp gì: không thành dòng (#109)
      if (it.kind !== "step" && it.kind !== "act" && open) (html += `</div>`), (open = false);
      if (it.kind === "user") html += `<div class="m-user">${esc(it.text)}</div>`;
      else if (it.kind === "say") {
        const g = glyphs(it.text);
        const n = reduced() ? g.length : it.shown ?? 0;
        const typing = n < g.length;
        html += `<div class="m-agent${typing ? " typing" : ""}"><div class="who">${ic("bot")}Agent</div><span class="say">${esc(typing ? g.slice(0, n).join("") : it.text)}</span>${typing ? `<span class="caret"></span>` : ""}</div>`;
      } else if (it.kind === "act") {
        if (!open) (html += `<div class="ops">`), (open = true);
        const lib = window.PostLibrary;
        const item = lib?.byId(it.item) || { id: it.item, tab: "nhanh", name: it.item };
        const now = it.state !== "undone" && rev < it.revs[0]; // con trỏ chưa thả xong
        const a = lib ? lib.actLine(item, it.list, it.edit, now) : { text: it.item, detail: "" };
        const undo = i === last && !now ? `<button class="icon-btn xs" data-pa-undo="${i}" title="Hoàn tác thao tác này (${it.ops} thao tác)">${ic("undo-2")}</button>` : "";
        const state = now ? "now" : it.state;
        // dòng "Đã … · x s" hiện mờ dần (#141): khung chat vẽ lại liên tục nên lùi animation theo tuổi của dòng
        const age = Date.now() - it.at;
        const fresh = age < 400 ? ` fresh" style="animation-delay:-${Math.max(0, age)}ms` : "";
        html += `<div class="op act ${state}${fresh}">${now ? ic("loader-circle") : it.state === "undone" ? ic("undo-2") : ic("check")}<span class="t">${esc(a.text)}${a.detail ? ` <span class="k sec">· ${esc(a.detail)}</span>` : ""}</span>${undo}</div>`;
      } else {
        if (!open) (html += `<div class="ops">`), (open = true);
        const undo = i === last ? `<button class="icon-btn xs" data-pa-undo="${i}" title="Hoàn tác bước này (${it.ops} thao tác)">${ic("undo-2")}</button>` : "";
        const k = it.ops ? `<span class="k">${it.state === "undone" ? "đã hoàn tác" : `${it.ops} thao tác`}</span>` : "";
        html += `<div class="op ${it.state}">${it.state === "now" ? ic("loader-circle") : it.state === "undone" ? ic("undo-2") : ic("check")}<span class="t">${esc(it.text)}</span>${k}${undo}</div>`;
      }
    });
    if (open) html += `</div>`;
    if (job && job.status === "done") html += `<div class="applied">${ic("circle-check")}Xong · đã áp <b>${job.applied}</b> thao tác${job.url ? " · bản cuối trong Thư viện" : ""}</div>`;
    else if (job && (job.status === "error" || job.status === "cancelled")) html += `<div class="applied is-fail">${ic("circle-alert")}${esc(job.error || "Agent dừng")}</div>`;
    if (!items.some((it) => it.kind === "user")) html += EXAMPLES;
    const box = $("#paMsgs");
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    if (box.dataset.html === html) return;
    box.dataset.html = html;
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
    $("#paJobTitle").innerHTML = `${esc(job.title)}${sourceLabel(job) ? ` <span class="badge badge-idle">${esc(sourceLabel(job))}</span>` : ""}`;
    const rendering = job.render && job.render.progress < 1;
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
    paint();
    try {
      const [status, media] = await Promise.all([api("/admin/status"), api("/admin/media")]);
      st.mediaDir = status.media_dir || "";
      st.media = media.media || [];
    } catch {
      // vẫn mở màn; báo lỗi khi thêm clip
    }
    lib()?.show();
    model().then(() => st.mode === "hien" && paintHien());
  }

  // ---------- sự kiện ----------
  function bind() {
    if (window.PostTimeline) window.PostTimeline.onApplied = () => st.mode === "hien" && paintChat(); // dòng "Đang kéo…" thành "Đã…" khi thả
    $("#btnPostAgent").addEventListener("click", () => {
      setMode("hien");
      show();
    });
    $("#btnPaAsrSkip")?.addEventListener("click", skipAsr);
    $("#btnPaNew").addEventListener("click", () => {
      blank();
      show();
    });
    $("#paModeSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-mode]");
      if (b) setMode(b.dataset.paMode);
    });
    $("#btnPaExport").addEventListener("click", () => render(true));
    $("#btnPaExpHide").addEventListener("click", () => {
      if (st.exp) st.exp.open = false;
      paintExport();
    });
    $("#btnPaCancel").addEventListener("click", cancel);
    $("#btnPaStop").addEventListener("click", cancel);
    $("#btnPaOpenHien").addEventListener("click", () => setMode("hien"));
    $("#btnPaLibrary").addEventListener("click", () => ui()?.switchView("media"));
    $("#paMsgs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pa-undo]");
      if (b) undoStep(Number(b.dataset.paUndo));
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
        setMode("hien");
      }
    });
    setInterval(() => exporting() && paintExport(), 1000); // "Còn khoảng" chạy theo giờ kể cả khi chưa có sự kiện mới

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

  window.PostAgent = { show, state: st, setMode, manual: () => setMode("manual"), openClips, openEdit, ensureAnalysis, blank, sendChat, skipAsr };
  document.addEventListener("DOMContentLoaded", () => {
    if (!$("#postAgent")) return;
    bind();
    paint();
  });
})();
