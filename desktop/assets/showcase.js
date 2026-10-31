"use strict";
/* Sản xuất · Khoe đồ nhanh (#215): 1 bộ đồ ra 1 video khoe đồ 9:16 qua FlowFit /api/showcase (docs/PLAN-khoe-do-nhanh.md §5.1).
   Cột trái là các bước (ảnh vào, mẫu, bối cảnh, thời lượng, ảnh gốc, phân tích, tạo tất cả, lịch sử); bên phải ảnh gốc,
   video hoàn chỉnh và thẻ clip. Job tạo ở thao tác đầu (POST /jobs), id giữ trong localStorage để mở lại tab vẫn còn.
   Cập nhật qua SSE /jobs/<id>/stream, mất SSE thì hỏi lại GET job mỗi 3 giây. Client chịu được trường lạ / thiếu trường phụ. */
(() => {
  const DEFAULTS = {
    templates: [
      { id: "cam-may", name: "Cầm máy che mặt" },
      { id: "tao-dang", name: "Tạo dáng từng góc" },
    ],
    props: [
      { id: "phone", name: "Điện thoại" },
      { id: "camera", name: "Máy ảnh" },
    ],
    backgrounds: [
      { id: "keep", name: "Giữ bối cảnh của ảnh" },
      { id: "ref", name: "Ảnh nền tham chiếu…" },
    ],
    joins: [
      { id: "random", name: "Ngẫu nhiên" },
      { id: "fade", name: "Hòa tan" },
      { id: "fade-through", name: "Tối dần" },
      { id: "blur", name: "Nhòe" },
      { id: "flash", name: "Lóe sáng" },
      { id: "light-leak", name: "Vệt sáng" },
      { id: "cut", name: "Cắt thẳng" },
    ],
    engines: [
      { id: "agy", name: "AGY" },
      { id: "muse", name: "Muse" },
      { id: "aidancing", name: "AIDancing" },
      { id: "codex", name: "Codex" },
    ],
    limits: { clip_min: 5, clip_max: 10, clips_min: 2, clips_max: 8, total: 18, clip_sec: 6, total_min: 10, total_max: 40 },
  };

  // danh sách từ /options: chuỗi hoặc {id|k|value, name|label|nm}; thiếu thì dùng mặc định
  const normList = (raw, def) => {
    const list = (Array.isArray(raw) ? raw : [])
      .map((x) => (typeof x === "string" ? { id: x, name: (def.find((d) => d.id === x) || {}).name || x } : x && { ...x, id: String(x.id ?? x.k ?? x.value ?? ""), name: String(x.name ?? x.label ?? x.nm ?? x.id ?? "") }))
      .filter((x) => x && x.id);
    return list.length ? list : def;
  };

  function normOpts(raw) {
    raw = raw && typeof raw === "object" ? raw : {};
    const bgs = normList(raw.backgrounds, DEFAULTS.backgrounds);
    if (!bgs.some((b) => b.id === "keep")) bgs.unshift(DEFAULTS.backgrounds[0]);
    if (!bgs.some((b) => b.id === "ref")) bgs.push(DEFAULTS.backgrounds[1]);
    const keep = bgs.find((b) => b.id === "keep");
    return {
      templates: normList(raw.templates, DEFAULTS.templates),
      props: normList(raw.props, DEFAULTS.props),
      backgrounds: [keep, ...bgs.filter((b) => b.id !== "keep" && b.id !== "ref"), bgs.find((b) => b.id === "ref")],
      joins: normList(raw.joins || raw.transitions, DEFAULTS.joins),
      engines: normList(raw.engines, DEFAULTS.engines),
      limits: { ...DEFAULTS.limits, ...(raw.limits && typeof raw.limits === "object" ? raw.limits : {}) },
    };
  }

  // Số clip = ceil(tổng / mỗi clip), kẹp trong 2–8 (plan §2 bước 2)
  function clipCount(total, clipSec, lim = DEFAULTS.limits) {
    const n = Math.ceil((Number(total) || lim.total) / (Number(clipSec) || lim.clip_sec));
    return Math.min(lim.clips_max, Math.max(lim.clips_min, n));
  }

  // /files/.. của FlowFit qua /flowfit; tên file trần là video trong Thư viện (/v1/media)
  function fileUrl(p) {
    p = String(p || "");
    if (!p) return "";
    if (/^(https?:|data:|blob:)/.test(p)) return p;
    if (p.startsWith("/files/")) return `/flowfit${p}`;
    if (p.startsWith("/")) return p;
    return `/v1/media/${encodeURIComponent(p)}`;
  }

  const unwrap = (r) => (r && r.job && typeof r.job === "object" ? r.job : r);
  const isJob = (x) => Boolean(x && typeof x === "object" && x.id && (x.clips || x.master || x.inputs || x.template));

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { normOpts, clipCount, fileUrl, DEFAULTS };
    return;
  }

  // ==================== UI ====================
  const API = "/flowfit/api/showcase";
  const JOB_KEY = "embong_showcase_job";
  const SET_KEY = "embong_showcase_settings";
  const SET_V = 3; // #221: mặc định 18 s / 6 s / Ngẫu nhiên; 3: bỏ mẫu + thời lượng + chuyển cảnh bị ghi nhầm từ job cũ
  const $ = (sel) => document.querySelector(sel);
  const ic = (name, cls) => `<i data-lucide="${name}"${cls ? ` class="${cls}"` : ""}></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const toast = (msg, err) => ui()?.showToast(msg, err);
  const pad = (k) => String(k).padStart(2, "0");

  const saved = (() => {
    try {
      const s = JSON.parse(localStorage.getItem(SET_KEY) || "{}") || {};
      if (s.v !== SET_V) for (const k of ["template", "total", "clipSec", "join"]) delete s[k];
      return s;
    } catch {
      return {};
    }
  })();

  const st = {
    opts: normOpts(null),
    optsLoaded: false,
    job: null,
    // bản nháp trên máy: thành job khi có đủ ảnh vào; job mở lại thì lấy theo job
    inputs: { dressed: "", person: "", outfits: [] },
    set: {
      swap: Boolean(saved.swap),
      template: saved.template || "cam-may",
      prop: saved.prop || "phone",
      bg: saved.bg || "keep",
      bgRef: "",
      total: Number(saved.total) || DEFAULTS.limits.total,
      clipSec: Number(saved.clipSec) || DEFAULTS.limits.clip_sec,
      join: saved.join || "random",
      engine: saved.engine || "agy",
    },
    history: [],
    busy: {}, // việc đang gửi: create, check, mprompt, master, motion, run, clip<k>, motion<k>
    promptDirty: false, // ô prompt ảnh gốc đã sửa tay
    dirty: {}, // k → prompt clip đang sửa, chưa lưu
    saveT: {}, // k → hẹn lưu prompt clip
    seenRun: {}, // `${k}:${tries}` → mốc bắt đầu chạy (ms) khi job không có started
    es: null,
    poll: null,
    tick: null,
    refetchT: null,
    checkT: null,
    slot: "", // ô đang chờ ảnh từ máy
  };

  // cài đặt người dùng tự chọn (khác tùy chọn của job đang mở): Job mới quay về đây, mở job cũ không ghi đè
  let prefs = (({ bgRef, ...rest }) => (void bgRef, rest))(st.set);
  const saveSet = () => {
    const { bgRef, ...rest } = st.set;
    void bgRef;
    prefs = rest;
    localStorage.setItem(SET_KEY, JSON.stringify({ ...rest, v: SET_V }));
  };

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
      const e = data.error?.message || (typeof data.error === "string" ? data.error : "") || (typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg).join("; ") : "");
      const err = new Error(res.status === 503 ? "Cần dịch vụ FlowFit, hiện chưa chạy." : e || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }
  const jobUrl = (tail = "") => `${API}/jobs/${encodeURIComponent(st.job.id)}${tail}`;

  // ---------- dữ liệu từ job ----------
  const clipSec = () => Number(st.job?.clip_sec) || st.set.clipSec;
  const wantN = () => clipCount(st.set.total, st.set.clipSec, st.opts.limits);
  const clips = () => (Array.isArray(st.job?.clips) ? st.job.clips : []);
  const master = () => st.job?.master || {};
  const masterPath = () => {
    const m = master();
    if (m.path) return m.path;
    if (m.status === "skipped") return st.job?.inputs?.dressed || st.inputs.dressed;
    return "";
  };
  const inputsReady = () => (st.set.swap ? Boolean(st.inputs.person && st.inputs.outfits.length) : Boolean(st.inputs.dressed));
  const nameOf = (list, id) => (st.opts[list].find((x) => x.id === id) || {}).name || id || "";

  function settingsBody() {
    return {
      template: st.set.template,
      prop: st.set.template === "cam-may" ? st.set.prop : null,
      background: { id: st.set.bg, ...(st.set.bg === "ref" && st.set.bgRef ? { ref: st.set.bgRef } : {}) },
      total: st.set.total,
      clip_sec: st.set.clipSec,
      join: st.set.join,
    };
  }
  function inputsBody() {
    return st.set.swap ? { person: st.inputs.person, outfits: st.inputs.outfits.slice(0, 3) } : { dressed: st.inputs.dressed };
  }

  // job từ server → bản nháp trên máy (mẫu, bối cảnh, thời lượng, ảnh vào)
  function adoptJob(job) {
    const inp = job.inputs || {};
    st.inputs = { dressed: inp.dressed || "", person: inp.person || "", outfits: Array.isArray(inp.outfits) ? inp.outfits.filter(Boolean) : [] };
    st.set.swap = !inp.dressed && Boolean(inp.person);
    if (job.template) st.set.template = job.template;
    if (job.prop) st.set.prop = job.prop;
    const bg = job.background;
    if (bg) {
      st.set.bg = typeof bg === "string" ? bg : bg.id || "keep";
      st.set.bgRef = (typeof bg === "object" && bg.ref) || "";
    }
    if (Number(job.total)) st.set.total = Number(job.total);
    if (Number(job.clip_sec)) st.set.clipSec = Number(job.clip_sec);
    if (job.join) st.set.join = job.join;
    if (job.master?.engine) st.set.engine = job.master.engine;
  }

  function setJob(job, { adopt = false } = {}) {
    job = unwrap(job);
    if (!isJob(job)) return;
    const changed = st.job?.id !== job.id;
    st.job = job;
    if (changed) {
      st.dirty = {};
      st.promptDirty = false;
      localStorage.setItem(JOB_KEY, job.id);
      connect();
    }
    if (adopt || changed) adoptJob(job);
    if (!st.promptDirty) $("#scMasterPrompt").value = master().prompt || "";
    paint();
  }

  // ---------- trực tiếp: SSE, mất thì hỏi lại 3 giây ----------
  function stopLive() {
    st.es?.close();
    st.es = null;
    clearInterval(st.poll);
    st.poll = null;
  }
  function startPoll() {
    if (st.poll || !st.job) return;
    st.poll = setInterval(refetch, 3000);
  }
  async function refetch() {
    if (!st.job) return;
    const id = st.job.id;
    try {
      const j = unwrap(await api(jobUrl()));
      if (st.job?.id === id) setJob(j);
    } catch (err) {
      if (err.status === 404 && st.job?.id === id) {
        toast("Job này không còn trên FlowFit", true);
        newJob();
      }
    }
  }
  const refetchSoon = () => {
    clearTimeout(st.refetchT);
    st.refetchT = setTimeout(refetch, 150);
  };
  function onEvent(ev) {
    let d = null;
    try {
      d = JSON.parse(ev.data || "null");
    } catch {}
    clearInterval(st.poll); // SSE sống lại thì thôi hỏi lại
    st.poll = null;
    const j = unwrap(d);
    if (isJob(j) && j.id === st.job?.id) return setJob(j);
    if (d && typeof d === "object" && d.patch && typeof d.patch === "object" && st.job) return setJob({ ...st.job, ...d.patch });
    refetchSoon(); // sự kiện lẻ (clip, master, log…): lấy job đầy đủ
  }
  function connect() {
    stopLive();
    if (!st.job) return;
    if (typeof EventSource === "undefined") return startPoll();
    const id = st.job.id;
    const es = new EventSource(jobUrl("/stream"));
    st.es = es;
    es.onmessage = onEvent;
    ["job", "state", "update", "snapshot", "clip", "master", "assemble", "check", "motion", "done", "error"].forEach((n) =>
      es.addEventListener(n, (ev) => (ev.data ? onEvent(ev) : null))
    );
    es.onerror = () => {
      if (st.es !== es || st.job?.id !== id) return;
      startPoll();
      if (es.readyState === 2) st.es = null; // 404 / đóng hẳn: chỉ còn hỏi lại
    };
  }

  // ---------- tạo / mở job ----------
  async function ensureJob() {
    if (st.job) return st.job;
    if (!inputsReady()) throw new Error(st.set.swap ? "Thêm ảnh nhân vật và ít nhất 1 ảnh trang phục" : "Thêm ảnh đã mặc đồ trước");
    st.busy.create = true;
    paint();
    try {
      const j = unwrap(await api(`${API}/jobs`, { method: "POST", body: { inputs: inputsBody(), ...settingsBody() } }));
      if (!isJob(j)) throw new Error("FlowFit không trả job");
      setJob(j);
      loadHistory();
      return st.job;
    } finally {
      st.busy.create = false;
    }
  }

  async function openJob(id) {
    try {
      const j = unwrap(await api(`${API}/jobs/${encodeURIComponent(id)}`));
      stopLive();
      st.job = null;
      setJob(j, { adopt: true });
      paintSettings();
    } catch (err) {
      if (err.status === 404) {
        localStorage.removeItem(JOB_KEY);
        loadHistory();
      }
      toast(`Không mở được job: ${err.message}`, true);
    }
  }

  function newJob() {
    stopLive();
    st.job = null;
    st.dirty = {};
    st.promptDirty = false;
    st.inputs = { dressed: "", person: "", outfits: [] };
    Object.assign(st.set, prefs, { bg: "keep", bgRef: "" }); // job mới: cài đặt tự chọn, bối cảnh "Giữ bối cảnh của ảnh"
    $("#scMasterPrompt").value = "";
    localStorage.removeItem(JOB_KEY);
    paintSettings();
    paint();
  }

  // ---------- kiểm khớp mẫu (gửi kèm ảnh vào + tùy chọn đang chọn) ----------
  function queueCheck() {
    clearTimeout(st.checkT);
    st.checkT = setTimeout(check, 250);
  }
  async function check() {
    if (!inputsReady()) return paint();
    st.busy.check = true;
    paint();
    try {
      await ensureJob();
      const r = await api(jobUrl("/check"), { method: "POST", body: { inputs: inputsBody(), ...settingsBody() } });
      const j = unwrap(r);
      if (isJob(j)) setJob(j);
      else if (r && typeof r === "object" && ("ok" in r || "reason" in r)) setJob({ ...st.job, check: r });
    } catch (err) {
      toast(`Kiểm ảnh lỗi: ${err.message}`, true);
    } finally {
      st.busy.check = false;
      paint();
    }
  }

  // ---------- thao tác ----------
  async function act(key, fn) {
    if (st.busy[key]) return;
    st.busy[key] = true;
    paint();
    try {
      await ensureJob();
      const r = await fn();
      const j = unwrap(r);
      if (isJob(j)) setJob(j);
      else refetchSoon();
      return r;
    } catch (err) {
      toast(err.message, true);
    } finally {
      st.busy[key] = false;
      paint();
    }
  }

  const writeMasterPrompt = () =>
    act("mprompt", async () => {
      const r = await api(jobUrl("/master/prompt"), { method: "POST", body: { engine: st.set.engine, inputs: inputsBody(), ...settingsBody() } });
      const p = typeof r?.prompt === "string" ? r.prompt : unwrap(r)?.master?.prompt;
      if (typeof p === "string") {
        st.promptDirty = false;
        $("#scMasterPrompt").value = p;
      }
      return r;
    });

  const drawMaster = () =>
    act("master", () => api(jobUrl("/master"), { method: "POST", body: { engine: st.set.engine, prompt: $("#scMasterPrompt").value.trim() } }));

  const useMaster = (path) => act("master", () => api(jobUrl("/master"), { method: "PUT", body: { path } }));

  const motion = (k) => act(k ? `motion${k}` : "motion", () => api(jobUrl("/motion"), { method: "POST", body: { ...(k ? { k } : {}), ...settingsBody() } }));

  async function savePrompt(k) {
    if (!(k in st.dirty) || !st.job) return;
    const prompt = st.dirty[k];
    const c = clips().find((x) => Number(x.k) === k);
    if (c && c.prompt === prompt) return void delete st.dirty[k];
    try {
      const r = await api(jobUrl(`/clips/${k}`), { method: "PUT", body: { prompt } });
      if (st.dirty[k] === prompt) delete st.dirty[k];
      const j = unwrap(r);
      if (isJob(j)) setJob(j);
      else if (c) {
        c.prompt = prompt;
        paint();
      }
    } catch (err) {
      toast(`Lưu prompt clip ${pad(k)} lỗi: ${err.message}`, true);
    }
  }
  const saveAllPrompts = () => Promise.all(Object.keys(st.dirty).map((k) => savePrompt(Number(k))));

  const runClips = (k) =>
    act(k ? `clip${k}` : "run", async () => {
      await saveAllPrompts();
      return api(jobUrl("/clips"), { method: "POST", body: k ? { k } : {} });
    });

  const reassemble = () => act("assemble", () => api(jobUrl("/assemble"), { method: "POST", body: {} }));

  // ---------- ảnh: máy / Kho ảnh / Thư viện / KOL ----------
  async function uploadBlob(blob, name) {
    const fd = new FormData();
    fd.append("file", blob, name || "anh.png");
    const r = await api("/flowfit/api/uploads", { method: "POST", body: fd });
    return r.image || r.path || r.file || "";
  }

  async function setSlot(slot, path) {
    if (!path) return;
    if (slot === "master") return useMaster(path);
    if (slot === "bgref") st.set.bgRef = path;
    else if (slot === "dressed") st.inputs.dressed = path;
    else if (slot === "person") st.inputs.person = path;
    else if (slot === "outfit" && st.inputs.outfits.length < 3) st.inputs.outfits.push(path);
    paint();
    queueCheck();
  }

  async function fromFiles(slot, files) {
    try {
      for (const f of files) await setSlot(slot, await uploadBlob(f, f.name));
    } catch (err) {
      toast(`Tải ảnh lỗi: ${err.message}`, true);
    }
  }

  function pickSource(src, slot) {
    if (src === "pc") {
      st.slot = slot;
      const input = $("#scFileInput");
      input.multiple = slot === "outfit";
      return input.click();
    }
    const KP = window.KolPicker;
    if (!KP) return toast("Chưa nạp cửa sổ chọn ảnh", true);
    if (src === "kol") {
      return KP.open({
        hint: "Bấm một KOL để làm ảnh vào",
        onPick: async (kol, img) => {
          try {
            const blob = await (await fetch(img.dataUrl)).blob();
            await setSlot(slot, await uploadBlob(blob, img.name));
          } catch (err) {
            toast(`Tải ảnh KOL lỗi: ${err.message}`, true);
          }
        },
      });
    }
    KP.openImages({ src, multi: false, onPick: (files) => fromFiles(slot, files) });
  }

  const srcMenu = (slot, kol = true) => `<div class="menu" role="menu" style="min-width:170px">
      <button class="menu-item" type="button" data-sc-src="pc" data-slot="${slot}">${ic("upload")}<span>Từ máy</span></button>
      <button class="menu-item" type="button" data-sc-src="kho" data-slot="${slot}">${ic("images")}<span>Kho ảnh</span></button>
      <button class="menu-item" type="button" data-sc-src="lib" data-slot="${slot}">${ic("folder-open")}<span>Thư viện</span></button>
      ${kol ? `<button class="menu-item" type="button" data-sc-src="kol" data-slot="${slot}">${ic("contact-round")}<span>KOL</span></button>` : ""}
    </div>`;

  function slotHtml(slot, label, icon, path, idx) {
    if (path) {
      const rm = idx === undefined ? slot : `${slot}:${idx}`;
      return `<div class="showcase-slot is-filled" data-slot-name="${slot}"><img src="${esc(fileUrl(path))}" alt="" draggable="false" /><span class="showcase-slot-label">${esc(label)}</span><button class="chip-x" type="button" data-sc-rm="${rm}" title="Bỏ ảnh">${ic("x")}</button></div>`;
    }
    return `<div class="menu-wrap showcase-slot is-empty" data-slot-name="${slot}"><button class="showcase-add" type="button" data-menu-trigger title="Thêm ảnh từ máy, Kho ảnh, Thư viện hoặc KOL">${ic(icon)}<span>${esc(label)}</span><small>Thêm ảnh</small></button>${srcMenu(slot, slot !== "outfit" && slot !== "bgref")}</div>`;
  }

  // ---------- vẽ ----------
  function fillSelect(sel, list, value) {
    const el = $(sel);
    const html = list.map((x) => `<option value="${esc(x.id)}" ${x.id === value ? "selected" : ""}>${esc(x.name)}</option>`).join("");
    if (el.dataset.html !== html) {
      el.innerHTML = html;
      el.dataset.html = html;
    }
    if (list.some((x) => x.id === value)) el.value = value;
  }

  function paintSettings() {
    const o = st.opts;
    const lim = o.limits;
    $("#scSwap").checked = st.set.swap;
    document.querySelectorAll("[data-sc-tpl]").forEach((b) => b.classList.toggle("is-active", b.dataset.scTpl === st.set.template));
    const tplBtns = o.templates.map((t) => t.id);
    document.querySelectorAll("[data-sc-tpl]").forEach((b) => b.classList.toggle("hidden", !tplBtns.includes(b.dataset.scTpl)));
    fillSelect("#scProp", o.props, st.set.prop);
    fillSelect("#scBg", o.backgrounds, st.set.bg);
    const secs = [];
    for (let s = Number(lim.clip_min) || 5; s <= (Number(lim.clip_max) || 10); s++) secs.push({ id: String(s), name: `${s} giây` });
    fillSelect("#scClipSec", secs, String(st.set.clipSec));
    fillSelect("#scJoin", o.joins, st.set.join);
    fillSelect("#scEngine", o.engines, st.set.engine);
    const tot = $("#scTotal");
    tot.min = lim.total_min;
    tot.max = lim.total_max;
    if (document.activeElement !== tot) tot.value = st.set.total;
  }

  function paintInputs() {
    const i = st.inputs;
    setHtml($("#scInputs"), st.set.swap
      ? [
          slotHtml("person", "Nhân vật", "user-round", i.person),
          ...i.outfits.map((p, idx) => slotHtml("outfit", `Trang phục ${idx + 1}`, "shirt", p, idx)),
          ...(i.outfits.length < 3 ? [slotHtml("outfit", `Trang phục ${i.outfits.length + 1}`, "shirt", "")] : []),
        ].join("")
      : slotHtml("dressed", "Ảnh đã mặc đồ", "image", i.dressed));
    $("#scInputs").classList.toggle("swap", st.set.swap);
    $("#scPropField").classList.toggle("hidden", st.set.template !== "cam-may");
    const ref = $("#scBgRef");
    ref.classList.toggle("hidden", st.set.bg !== "ref");
    setHtml(ref, st.set.bg === "ref" ? slotHtml("bgref", "Ảnh nền tham chiếu", "image", st.set.bgRef) : "");
  }

  // lý do ở bước 5: ưu tiên lý do của FlowFit (check.reason), chưa kiểm thì tự đoán theo bảng quyết định
  function checkLine() {
    const m = master();
    if (!inputsReady()) return { cls: "", icon: "info", text: st.set.swap ? "Thêm ảnh nhân vật và trang phục để kiểm" : "Thêm ảnh đã mặc đồ để kiểm" };
    if (st.busy.check || st.busy.create) return { cls: "", icon: "loader-circle", spin: true, text: "Đang kiểm ảnh với mẫu…" };
    if (m.status === "writing") return { cls: "", icon: "loader-circle", spin: true, text: "AI đang viết prompt ảnh gốc…" };
    if (m.status === "drawing") return { cls: "", icon: "loader-circle", spin: true, text: `Đang tạo ảnh gốc bằng ${nameOf("engines", m.engine || st.set.engine)}…` };
    if (m.status === "error") return { cls: "bad", icon: "circle-alert", text: `Tạo ảnh gốc lỗi: ${m.error || "không rõ"}` };
    if (m.status === "done" && m.path) return { cls: "ok", icon: "circle-check", text: "Đã có ảnh gốc, xem bên phải" };
    const c = st.job?.check;
    if (c && (c.reason || typeof c.ok === "boolean")) {
      const ok = c.ok === true;
      return { cls: ok ? "ok" : "warn", icon: ok ? "circle-check" : "triangle-alert", text: c.reason || (ok ? "Ảnh đã khớp mẫu, dùng luôn" : "Ảnh chưa khớp mẫu, cần tạo ảnh gốc") };
    }
    const d = st.job?.decision; // chưa kiểm (vd đổi bối cảnh / ghép đồ): lý do theo bảng quyết định của FlowFit
    if (d && d.reason) return { cls: d.need ? "warn" : "ok", icon: d.need ? "triangle-alert" : "circle-check", text: d.reason };
    if (st.set.swap) return { cls: "warn", icon: "triangle-alert", text: "Ghép trang phục, cần tạo ảnh gốc" };
    if (st.set.bg !== "keep") return { cls: "warn", icon: "triangle-alert", text: "Đổi bối cảnh, cần tạo ảnh gốc" };
    return { cls: "", icon: "info", text: "Chưa kiểm ảnh" };
  }

  function clipState(c) {
    const s = c?.status || "idle";
    if (s === "running") {
      const key = `${c.k}:${c.tries || 0}`;
      const t0 = Number(c.started) ? Number(c.started) * (Number(c.started) < 1e12 ? 1000 : 1) : (st.seenRun[key] ||= Date.now());
      return { cls: "run", icon: "loader-circle", spin: true, text: `Đang tạo ${Math.max(0, Math.round((Date.now() - t0) / 1000))}s` };
    }
    if (s === "queued") return { cls: "run", icon: "clock", text: "Đang xếp hàng" };
    if (s === "done") return { cls: "ok", icon: "circle-check", text: "Xong" };
    if (s === "error") {
      // #222: Muse từ chối / giới hạn lượt: nguyên văn câu Muse + cách xử lý (server ghép sẵn), không thêm "Lỗi:"
      if (c.error_kind === "refused") return { cls: "bad refused", icon: "circle-x", text: c.error || "Muse từ chối" };
      if (c.error_kind === "limit") return { cls: "bad limit", icon: "timer", text: c.error || "Muse đang giới hạn lượt" };
      return { cls: "bad", icon: "circle-alert", text: `Lỗi: ${c.error || "không rõ"}` };
    }
    return { cls: "", icon: "clock", text: c?.prompt ? "Chờ" : "Chưa có prompt" };
  }

  const line = (x) => `${ic(x.icon, x.spin ? "spin" : "")}<span>${esc(x.text)}</span>`;
  const setHtml = (el, html) => {
    if (el.dataset.html !== html) {
      el.innerHTML = html;
      el.dataset.html = html;
    }
  };
  function setMedia(box, kind, url, empty) {
    const cur = box.querySelector(kind);
    if (url && cur && cur.getAttribute("src") === url) return;
    if (!url) return setHtml(box, `<div class="showcase-empty">${empty}</div>`);
    box.dataset.html = "";
    box.innerHTML =
      kind === "img"
        ? `<img src="${esc(url)}" alt="Ảnh gốc" draggable="false" />`
        : `<video src="${esc(url)}" muted loop autoplay playsinline ${box.id === "scFinalBox" ? "controls" : ""}></video>`;
  }

  function reasons() {
    const n = wantN();
    const cs = clips();
    const has = Boolean(masterPath());
    const motionWhy = !st.job || !inputsReady() ? "Cần ảnh vào trước" : !has ? "Cần ảnh gốc trước (bước 5)" : "";
    let runWhy = "";
    if (!has) runWhy = "Cần ảnh gốc trước";
    else if (!cs.length) runWhy = "Cần Phân tích chuyển động để có prompt";
    else if (cs.length !== n) runWhy = `Đã đổi thời lượng (${cs.length} → ${n} clip): bấm Phân tích lại`;
    else if (cs.some((c) => !String(st.dirty[c.k] ?? c.prompt ?? "").trim())) runWhy = "Còn clip chưa có prompt";
    else if (cs.every((c) => ["done", "running", "queued"].includes(c.status))) runWhy = cs.every((c) => c.status === "done") ? "Mọi clip đã xong · Thử lại từng clip nếu cần" : "Đang tạo clip";
    return { motionWhy, runWhy };
  }

  function paintClips() {
    const box = $("#scClips");
    const cs = clips();
    const n = cs.length || wantN();
    const sec = clipSec();
    const list = cs.length ? cs : Array.from({ length: n }, (_, i) => ({ k: i + 1, status: "idle", prompt: "" }));
    const keys = new Set(list.map((c) => String(c.k)));
    box.querySelectorAll(".showcase-clip").forEach((el) => !keys.has(el.dataset.k) && el.remove());
    list.forEach((c, i) => {
      const k = Number(c.k) || i + 1;
      let el = box.querySelector(`.showcase-clip[data-k="${k}"]`);
      if (!el) {
        el = document.createElement("div");
        el.className = "showcase-clip";
        el.dataset.k = k;
        el.innerHTML = `<div class="showcase-frame sm" data-v></div>
          <div class="showcase-clip-head"><b data-lbl></b><span class="grow"></span><span class="showcase-clip-title" data-title></span></div>
          <textarea class="textarea" rows="6" spellcheck="false" data-k="${k}"></textarea>
          <div class="showcase-clip-status" data-st></div>
          <div class="showcase-clip-acts" data-acts></div>`;
        box.appendChild(el);
      }
      if (box.children[i] !== el) box.insertBefore(el, box.children[i]);
      el.querySelector("[data-lbl]").textContent = `Clip ${pad(k)} · ${sec}s`;
      el.querySelector("[data-title]").textContent = c.title || "";
      const ta = el.querySelector("textarea");
      const editable = Boolean(cs.length);
      ta.disabled = !editable || ["running", "queued"].includes(c.status);
      ta.placeholder = editable ? "Motion prompt" : "Bấm Phân tích chuyển động để AI viết prompt";
      if (document.activeElement !== ta) ta.value = k in st.dirty ? st.dirty[k] : c.prompt || "";
      const s = clipState(c);
      const stEl = el.querySelector("[data-st]");
      stEl.className = `showcase-clip-status ${s.cls}`;
      setHtml(stEl, line(s));
      el.dataset.status = c.status || "idle";
      setMedia(el.querySelector("[data-v]"), "video", c.status === "done" ? fileUrl(c.url || c.file) : "", `${ic(c.status === "running" ? "loader-circle" : "video", c.status === "running" ? "spin" : "")}`);
      const busy = st.busy[`clip${k}`] || st.busy.run;
      const working = ["running", "queued"].includes(c.status);
      const hasPrompt = Boolean(String(st.dirty[k] ?? c.prompt ?? "").trim());
      const canRun = editable && hasPrompt && !working && Boolean(masterPath());
      const again = ["done", "error"].includes(c.status);
      setHtml(
        el.querySelector("[data-acts]"),
        `<button class="btn sm ${again ? "" : "btn-dark-soft"}" type="button" data-sc-clip="${k}" ${canRun && !busy ? "" : "disabled"} title="${again ? "Tạo lại clip này bằng Muse (tốn 1 lượt)" : "Tạo clip này bằng Muse"}">${ic(again ? "rotate-ccw" : "play")}<span>${again ? "Thử lại" : "Tạo clip"}</span></button>
         <button class="btn sm btn-ghost" type="button" data-sc-rewrite="${k}" ${editable && !working && !st.busy[`motion${k}`] ? "" : "disabled"} title="AI viết lại prompt clip này">${ic(st.busy[`motion${k}`] ? "loader-circle" : "pencil", st.busy[`motion${k}`] ? "spin" : "")}<span>Viết lại</span></button>`
      );
    });
  }

  function assembleView() {
    const a = st.job?.assemble || {};
    const s = a.status || "idle";
    const cs = clips();
    const done = cs.filter((c) => c.status === "done").length;
    const pct = Number(a.progress) > 0 ? ` ${Math.round(Number(a.progress) * (Number(a.progress) <= 1 ? 100 : 1))}%` : "";
    if (s === "waiting") return { badge: "Chờ lượt", cls: "run", icon: "clock", text: "Đang chờ lượt ghép" };
    if (s === "editing" || s === "rendering") return { badge: "Đang ghép", cls: "run", icon: "loader-circle", spin: true, text: `Đang ghép…${pct}` };
    if (s === "done") return { badge: "Xong", cls: "ok", icon: "circle-check", text: "Đã lưu vào Thư viện" };
    if (s === "error") return { badge: "Lỗi", cls: "bad", icon: "circle-alert", text: `Ghép lỗi: ${a.error || "không rõ"}` };
    return { badge: "Chưa ghép", cls: "", icon: "info", text: cs.length ? `Đủ clip là tự ghép · ${done}/${cs.length} clip xong` : "Đủ clip là tự ghép, không nhạc, không thoại" };
  }

  function paintStatusOnly() {
    // nhịp 1 giây: chỉ cập nhật giây đang chạy của thẻ clip
    clips().forEach((c) => {
      if (c.status !== "running") return;
      const el = document.querySelector(`#scClips .showcase-clip[data-k="${c.k}"] [data-st]`);
      if (el) setHtml(el, line(clipState(c)));
    });
  }

  function paint() {
    if (!$("#showcaseView")) return;
    paintInputs();
    const tot = Number(st.set.total) || DEFAULTS.limits.total;
    $("#scClipN").textContent = `→ ${wantN()} clip`;
    $("#scClipN").title = `${tot}s / ${st.set.clipSec}s mỗi clip, kẹp ${st.opts.limits.clips_min}–${st.opts.limits.clips_max} clip`;

    const cl = checkLine();
    const chk = $("#scCheck");
    chk.className = `showcase-check ${cl.cls}`;
    setHtml(chk, line(cl));

    const m = master();
    const mp = masterPath();
    const drawing = st.busy.master || m.status === "drawing";
    const go = $("#scMasterGo");
    go.disabled = !inputsReady() || drawing || st.busy.mprompt || !$("#scMasterPrompt").value.trim();
    go.title = !inputsReady() ? "Cần ảnh vào trước" : !$("#scMasterPrompt").value.trim() ? "Cần prompt ảnh gốc: bấm Viết prompt" : `Tạo ảnh gốc 9:16 bằng ${nameOf("engines", st.set.engine)}`;
    setHtml(go, `${ic(drawing ? "loader-circle" : mp ? "rotate-ccw" : "image-plus", drawing ? "spin" : "")}<span>${drawing ? "Đang tạo ảnh…" : mp ? "Tạo lại" : "Tạo ảnh gốc"}</span>`);
    const wr = $("#scMasterWrite");
    const writing = st.busy.mprompt || m.status === "writing";
    wr.disabled = !inputsReady() || writing;
    setHtml(wr, `${ic(writing ? "loader-circle" : "wand-sparkles", writing ? "spin" : "")}<span>${writing ? "Đang viết…" : "Viết prompt"}</span>`);
    $("#scMasterOther").disabled = !inputsReady();
    $("#scMasterOther").title = inputsReady() ? "Dùng ảnh khác làm ảnh gốc" : "Cần ảnh vào trước";

    const { motionWhy, runWhy } = reasons();
    const mo = $("#scMotion");
    const analysing = st.busy.motion;
    mo.disabled = Boolean(motionWhy) || analysing;
    setHtml(mo, `${ic(analysing ? "loader-circle" : "sparkles", analysing ? "spin" : "")}<span>${analysing ? "Đang phân tích…" : clips().length ? "Phân tích lại" : "Phân tích chuyển động"}</span>`);
    $("#scMotionWhy").textContent = motionWhy || (clips().length ? `${clips().length} prompt · sửa được trong từng thẻ clip` : `AI viết ${wantN()} prompt theo mẫu ${nameOf("templates", st.set.template)}`);
    $("#scMotionWhy").classList.toggle("warn", Boolean(motionWhy));
    const run = $("#scRunAll");
    run.disabled = Boolean(runWhy) || st.busy.run;
    $("#scRunWhy").textContent = runWhy || `Tạo ${clips().filter((c) => c.status !== "done").length} clip bằng Muse, đủ clip thì tự ghép`;
    $("#scRunWhy").classList.toggle("warn", Boolean(runWhy));

    // bên phải
    setMedia($("#scMasterBox"), "img", fileUrl(mp), drawing ? `${ic("loader-circle", "spin")}<span>Đang tạo ảnh gốc…</span>` : `${ic("image")}<span>Ảnh gốc 9:16 hiện ở đây</span>`);
    $("#scMasterBadge").textContent = mp ? (m.status === "skipped" ? "Dùng ảnh vào" : "Đã có") : drawing ? "Đang tạo" : "Chưa có";
    const av = assembleView();
    const a = st.job?.assemble || {};
    $("#scFinalBadge").textContent = av.badge;
    const fs = $("#scFinalStatus");
    fs.className = `showcase-final-status ${av.cls}`;
    setHtml(fs, line(av));
    setMedia($("#scFinalBox"), "video", a.status === "done" ? fileUrl(a.url || a.file) : "", `${ic("film")}<span>Video ghép xong hiện ở đây</span>`);
    $("#scOpenPost").disabled = !a.edit_id;
    $("#scOpenPost").title = a.edit_id ? "Mở bản dựng trong Hậu kỳ để sửa tiếp" : "Chưa có bản dựng";
    $("#scReassemble").classList.toggle("hidden", !(a.status === "error" || (a.status === "done" && clips().some((c) => c.status === "done"))));
    $("#scReassemble").disabled = Boolean(st.busy.assemble);
    $("#scJobLine").textContent = st.job ? `Job ${st.job.id} · ${nameOf("templates", st.set.template)} · ${wantN()} clip ${st.set.clipSec}s · ${nameOf("joins", st.set.join)}` : st.optsError || "1 bộ đồ ra 1 video khoe đồ dọc, không nhạc, không thoại";
    paintClips();
    paintHistory();

    const live = clips().some((c) => c.status === "running");
    if (live && !st.tick) st.tick = setInterval(paintStatusOnly, 1000);
    if (!live && st.tick) {
      clearInterval(st.tick);
      st.tick = null;
    }
  }

  // ---------- lịch sử ----------
  function jobStatus(j) {
    if (j.status && typeof j.status === "string" && !/^(idle|new)$/.test(j.status)) {
      const map = { done: "Đã xong", running: "Đang chạy", error: "Lỗi", assembling: "Đang ghép" };
      return map[j.status] || j.status;
    }
    const a = j.assemble?.status;
    if (a === "done") return "Đã xong";
    if (a === "error") return "Ghép lỗi";
    if (a && a !== "idle") return "Đang ghép";
    const cs = Array.isArray(j.clips) ? j.clips : [];
    if (cs.some((c) => ["running", "queued"].includes(c.status))) return `Đang tạo clip ${cs.filter((c) => c.status === "done").length}/${cs.length}`;
    if (cs.some((c) => c.status === "error")) return "Có clip lỗi";
    if (cs.length) return "Đã có prompt";
    if (j.master?.path || j.master?.status === "skipped") return "Có ảnh gốc";
    return "Mới tạo";
  }
  function timeText(t) {
    if (!t) return "";
    const d = new Date(typeof t === "number" ? (t < 1e12 ? t * 1000 : t) : t);
    if (Number.isNaN(d.getTime())) return "";
    const p2 = (n) => String(n).padStart(2, "0");
    const today = d.toDateString() === new Date().toDateString();
    return today ? `${p2(d.getHours())}:${p2(d.getMinutes())}` : `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  }
  function paintHistory() {
    const list = st.history.map((h) => (st.job && h.id === st.job.id ? { ...h, ...st.job } : h));
    const html = list.length
      ? list
          .slice(0, 50)
          .map((j) => {
            const th = j.thumb || j.master?.path || j.inputs?.dressed || j.inputs?.person || "";
            return `<button class="showcase-hist${st.job?.id === j.id ? " is-current" : ""}" type="button" data-sc-job="${esc(j.id)}" title="Mở lại job ${esc(j.id)}">
              <span class="sh-th">${th ? `<img src="${esc(fileUrl(th))}" alt="" loading="lazy" />` : ic("image")}</span>
              <span class="sh-tx"><b>${esc(nameOf("templates", j.template) || "Khoe đồ")}</b><small>${esc(jobStatus(j))}</small></span>
              <span class="sh-tm">${esc(timeText(j.created))}</span>
            </button>`;
          })
          .join("")
      : `<div class="showcase-empty sm">${ic("history")}<span>Chưa có job nào</span></div>`;
    setHtml($("#scHistory"), html);
  }
  async function loadHistory() {
    try {
      const r = await api(`${API}/jobs`);
      const list = Array.isArray(r) ? r : r.jobs || r.items || [];
      st.history = list.filter((j) => j && j.id);
    } catch {
      st.history = [];
    }
    paintHistory();
  }

  // ---------- tùy chọn ----------
  async function loadOptions() {
    try {
      st.opts = normOpts(await api(`${API}/options`));
      st.optsLoaded = true;
      st.optsError = "";
    } catch (err) {
      st.opts = normOpts(null);
      st.optsError = `FlowFit chưa có Khoe đồ nhanh (${err.message}), đang dùng tùy chọn mặc định`;
      // FlowFit còn đang bật cùng app: thử lại sau, có danh sách bối cảnh đầy đủ thì vẽ lại
      clearTimeout(st.optsRetry);
      st.optsRetry = setTimeout(loadOptions, 3000);
    }
    if (!st.opts.backgrounds.some((b) => b.id === st.set.bg)) st.set.bg = "keep";
    if (!st.opts.joins.some((b) => b.id === st.set.join)) st.set.join = st.opts.joins[0].id;
    if (!st.opts.engines.some((b) => b.id === st.set.engine)) st.set.engine = st.opts.engines[0].id;
    const lim = st.opts.limits;
    st.set.clipSec = Math.min(lim.clip_max, Math.max(lim.clip_min, st.set.clipSec));
    st.set.total = Math.min(lim.total_max, Math.max(lim.total_min, st.set.total));
    paintSettings();
    paint();
  }

  let started = false;
  async function show() {
    if (!started) {
      started = true;
      await loadOptions();
      const id = localStorage.getItem(JOB_KEY);
      if (id) await openJob(id);
      loadHistory();
      return;
    }
    if (!st.optsLoaded) loadOptions();
    if (st.job && !st.es && !st.poll) connect();
    loadHistory();
  }

  // đổi tùy chọn: lưu, vẽ, kiểm lại nếu đã có ảnh
  function changed() {
    saveSet();
    paint();
    if (inputsReady()) queueCheck();
  }

  function bind() {
    const view = $("#showcaseView");
    view.addEventListener("click", (e) => {
      const t = e.target;
      let el;
      if ((el = t.closest("[data-sc-src]"))) return pickSource(el.dataset.scSrc, el.dataset.slot);
      if ((el = t.closest("[data-sc-rm]"))) {
        const [slot, idx] = el.dataset.scRm.split(":");
        if (slot === "outfit") st.inputs.outfits.splice(Number(idx), 1);
        else if (slot === "bgref") st.set.bgRef = "";
        else st.inputs[slot] = "";
        paint();
        if (inputsReady()) queueCheck();
        return;
      }
      if ((el = t.closest("[data-sc-tpl]"))) {
        st.set.template = el.dataset.scTpl;
        paintSettings();
        return changed();
      }
      if ((el = t.closest("[data-sc-clip]"))) return runClips(Number(el.dataset.scClip));
      if ((el = t.closest("[data-sc-rewrite]"))) return motion(Number(el.dataset.scRewrite));
      if ((el = t.closest("[data-sc-job]"))) return el.dataset.scJob !== st.job?.id && openJob(el.dataset.scJob);
    });
    $("#scSwap").addEventListener("change", (e) => {
      st.set.swap = e.target.checked;
      changed();
    });
    $("#scProp").addEventListener("change", (e) => ((st.set.prop = e.target.value), changed()));
    $("#scBg").addEventListener("change", (e) => ((st.set.bg = e.target.value), changed()));
    $("#scClipSec").addEventListener("change", (e) => ((st.set.clipSec = Number(e.target.value)), changed()));
    $("#scJoin").addEventListener("change", (e) => ((st.set.join = e.target.value), changed()));
    $("#scEngine").addEventListener("change", (e) => {
      st.set.engine = e.target.value;
      saveSet();
      paint();
    });
    $("#scTotal").addEventListener("change", (e) => {
      const lim = st.opts.limits;
      st.set.total = Math.min(Number(lim.total_max) || 40, Math.max(Number(lim.total_min) || 10, Math.round(Number(e.target.value) || lim.total)));
      e.target.value = st.set.total;
      changed();
    });
    $("#scTotal").addEventListener("input", (e) => {
      const v = Number(e.target.value);
      if (v > 0) $("#scClipN").textContent = `→ ${clipCount(v, st.set.clipSec, st.opts.limits)} clip`;
    });
    $("#scMasterPrompt").addEventListener("input", () => {
      st.promptDirty = true;
      paint();
    });
    $("#scMasterWrite").addEventListener("click", writeMasterPrompt);
    $("#scMasterGo").addEventListener("click", drawMaster);
    $("#scMotion").addEventListener("click", () => motion());
    $("#scRunAll").addEventListener("click", () => runClips());
    $("#scReassemble").addEventListener("click", reassemble);
    $("#scNew").addEventListener("click", newJob);
    $("#scHistReload").addEventListener("click", loadHistory);
    $("#scOpenPost").addEventListener("click", () => {
      const id = st.job?.assemble?.edit_id;
      if (!id) return;
      ui()?.switchView("post");
      window.PostAgent?.openEdit?.(id, `Khoe đồ · ${st.job.id}`);
    });
    $("#scOpenFolder").addEventListener("click", async () => {
      if (window.embongDesktop?.openMediaFolder) await window.embongDesktop.openMediaFolder();
      else ui()?.switchView("media");
    });
    const clipsBox = $("#scClips");
    clipsBox.addEventListener("input", (e) => {
      const ta = e.target.closest("textarea[data-k]");
      if (!ta) return;
      const k = Number(ta.dataset.k);
      st.dirty[k] = ta.value;
      clearTimeout(st.saveT[k]);
      st.saveT[k] = setTimeout(() => savePrompt(k), 800); // gõ xong 0,8 giây là lưu, rời ô cũng lưu
      paint();
    });
    clipsBox.addEventListener("focusout", (e) => {
      const ta = e.target.closest("textarea[data-k]");
      if (!ta) return;
      clearTimeout(st.saveT[Number(ta.dataset.k)]);
      savePrompt(Number(ta.dataset.k));
    });
    $("#scFileInput").addEventListener("change", async (e) => {
      const files = [...e.target.files];
      e.target.value = "";
      if (st.slot === "outfit") await fromFiles("outfit", files.slice(0, 3 - st.inputs.outfits.length));
      else if (files[0]) await fromFiles(st.slot, [files[0]]);
    });
    // vào chế độ Khoe đồ nhanh (nút data-dir-mode do director.js lo hiện / ẩn)
    document.querySelectorAll('[data-dir-mode="showcase"]').forEach((b) => b.addEventListener("click", show));
  }

  function init() {
    if (!$("#showcaseView")) return;
    $("#scMasterMenu").outerHTML = srcMenu("master").replace('class="menu"', 'class="menu right" id="scMasterMenu"');
    bind();
    paintSettings();
    paint();
    if ($("#view-batch")?.classList.contains("is-showcase")) show();
  }

  document.addEventListener("DOMContentLoaded", init);
  window.ShowcaseView = { state: st, show, openJob, newJob, paint, refetch };
})();
