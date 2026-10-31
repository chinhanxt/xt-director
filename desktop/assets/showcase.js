"use strict";
/* Sản xuất · Khoe đồ nhanh (#215, #227): 1 bộ đồ ra 1 video khoe đồ 9:16 qua FlowFit /api/showcase (docs/PLAN-khoe-do-nhanh.md §5.1).
   #227: thanh 4 bước + Lịch sử bật ra; cột trái Thiết lập gọn (ảnh, công cụ + ghi chú ghép, mẫu dạng thẻ, chip thời lượng);
   bên phải "Việc tiếp theo" một nút chính theo trạng thái job (ảnh gốc viết prompt + tạo một lần bấm, tự Phân tích
   chuyển động khi có ảnh gốc, "Tạo video" là bước duyệt, không tự chạy Muse), dưới là hàng Ảnh gốc · thẻ clip · Video.
   Job tạo ở thao tác đầu (POST /jobs), id giữ trong localStorage để mở lại tab vẫn còn.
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
      { id: "random", name: "Ngẫu nhiên (nhanh)" },
      { id: "random-hf", name: "Ngẫu nhiên (nâng cao)", hint: "Đẹp hơn nhưng ghép lâu hơn, ~10 phút (cần HyperFrames)" },
      { id: "fade", name: "Hòa tan" },
      { id: "dissolve", name: "Tan điểm" },
      { id: "fadeblack", name: "Mờ qua đen" },
      { id: "slideleft", name: "Trượt ngang" },
      { id: "smoothleft", name: "Lướt mượt" },
      { id: "circleopen", name: "Mở vòng" },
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
  const TOTAL_CHIPS = [15, 18, 20, 30]; // #227: Thời lượng chọn nhanh
  const SEC_CHIPS = [5, 6, 8];
  const CLEANED = "Đã dọn clip của job này, tạo job mới để làm lại";
  const $ = (sel) => document.querySelector(sel);
  const ic = (name, cls) => `<i data-lucide="${name}"${cls ? ` class="${cls}"` : ""}></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const toast = (msg, err) => ui()?.showToast(msg, err);
  const pad = (k) => String(k).padStart(2, "0");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
      note: "", // #227: Ghi chú ghép, theo job
    },
    history: [],
    busy: {}, // việc đang gửi: create, check, mprompt, master, make, motion, run, clip<k>, motion<k>, assemble
    checkQueued: false,
    promptDirty: false, // ô prompt ảnh gốc đã sửa tay
    dirty: {}, // k → prompt clip đang sửa, chưa lưu
    saveT: {}, // k → hẹn lưu prompt clip
    seenRun: {}, // `${k}:${tries}` → mốc bắt đầu chạy (ms) khi job không có started
    autoMotion: {}, // `${job}|${ảnh gốc}` → đã tự Phân tích chuyển động một lần (#227)
    next: { kind: "add" },
    es: null,
    poll: null,
    tick: null,
    refetchT: null,
    checkT: null,
    slot: "", // ô đang chờ ảnh từ máy
  };

  // cài đặt người dùng tự chọn (khác tùy chọn của job đang mở): Job mới quay về đây, mở job cũ không ghi đè
  const prefsOf = ({ bgRef, note, ...rest }) => (void bgRef, void note, rest);
  let prefs = prefsOf(st.set);
  const saveSet = () => {
    prefs = prefsOf(st.set);
    localStorage.setItem(SET_KEY, JSON.stringify({ ...prefs, v: SET_V }));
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
  const promptOf = (c) => String(st.dirty[c.k] ?? c.prompt ?? "").trim();

  function settingsBody() {
    return {
      template: st.set.template,
      prop: st.set.template === "cam-may" ? st.set.prop : null,
      background: { id: st.set.bg, ...(st.set.bg === "ref" && st.set.bgRef ? { ref: st.set.bgRef } : {}) },
      total: st.set.total,
      clip_sec: st.set.clipSec,
      join: st.set.join,
      engine: st.set.engine,
      note: st.set.swap ? st.set.note.trim() : "", // #227: AI viết prompt ảnh gốc làm theo ghi chú ghép
    };
  }
  function inputsBody() {
    return st.set.swap ? { person: st.inputs.person, outfits: st.inputs.outfits.slice(0, 3) } : { dressed: st.inputs.dressed };
  }

  // job từ server → bản nháp trên máy (mẫu, bối cảnh, thời lượng, ảnh vào, công cụ, ghi chú)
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
    const eng = job.master?.engine || job.engine;
    if (eng) st.set.engine = eng;
    st.set.note = String(job.master_note ?? job.note ?? "");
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
      paint();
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
    Object.assign(st.set, prefs, { bg: "keep", bgRef: "", note: "" }); // job mới: cài đặt tự chọn, bối cảnh "Giữ bối cảnh của ảnh"
    $("#scMasterPrompt").value = "";
    localStorage.removeItem(JOB_KEY);
    paintSettings();
    paint();
  }

  // ---------- kiểm khớp mẫu (gửi kèm ảnh vào + tùy chọn đang chọn) ----------
  function queueCheck() {
    clearTimeout(st.checkT);
    st.checkQueued = true;
    st.checkT = setTimeout(check, 250);
  }
  async function check() {
    st.checkQueued = false;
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
      if (!err.quiet) toast(err.message, true);
      return { error: err };
    } finally {
      st.busy[key] = false;
      paint();
    }
  }

  const askMasterPrompt = () => api(jobUrl("/master/prompt"), { method: "POST", body: { inputs: inputsBody(), ...settingsBody() } });
  const takePrompt = (r) => {
    const p = typeof r?.prompt === "string" ? r.prompt : "";
    if (p) {
      st.promptDirty = false;
      $("#scMasterPrompt").value = p;
    }
    return p;
  };

  const writeMasterPrompt = () => act("mprompt", async () => (takePrompt(await askMasterPrompt()), {}));

  // FlowFit viết prompt ảnh gốc ngầm (master.status writing → idle + prompt): chờ qua SSE, hỏi lại mỗi 1,5 giây
  async function waitMasterPrompt(jid, ms = 180000) {
    const t0 = Date.now();
    for (let n = 1; Date.now() - t0 < ms; n++) {
      if (st.job?.id !== jid) throw Object.assign(new Error("Đã chuyển sang job khác"), { quiet: true });
      const m = master();
      if (m.status === "error") throw new Error(m.error || "AI viết prompt ảnh gốc lỗi");
      if (m.status !== "writing" && String(m.prompt || "").trim()) return String(m.prompt).trim();
      await sleep(300);
      if (n % 5 === 0) await refetch();
    }
    throw new Error("AI viết prompt ảnh gốc quá lâu, bấm Tạo ảnh gốc lại");
  }

  const drawWith = (prompt) => api(jobUrl("/master"), { method: "POST", body: { engine: st.set.engine, prompt } });

  // #227: một nút "Tạo ảnh gốc": chưa có prompt thì AI viết rồi tạo luôn; prompt vẫn xem / sửa được trong ô gấp
  const makeMaster = () =>
    act("make", async () => {
      const jid = st.job.id; // đổi job giữa chừng (Job mới / Lịch sử) thì dừng, không tạo nhầm sang job khác
      let prompt = $("#scMasterPrompt").value.trim();
      if (!prompt) {
        const r = await askMasterPrompt();
        const j = unwrap(r);
        if (isJob(j)) setJob(j);
        prompt = takePrompt(r) || (await waitMasterPrompt(jid));
        if (st.job?.id !== jid) return {};
        st.promptDirty = false;
        $("#scMasterPrompt").value = prompt;
      }
      if (st.job?.id !== jid) return {};
      return drawWith(prompt);
    });

  const drawMaster = () => act("master", () => drawWith($("#scMasterPrompt").value.trim()));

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
    queueCheck(); // trước paint: nút chính hiện "Đang kiểm ảnh…" ngay, không nháy lý do đoán
    paint();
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

  const srcItems = (slot, kol = true) => `<button class="menu-item" type="button" data-sc-src="pc" data-slot="${slot}">${ic("upload")}<span>Từ máy</span></button>
      <button class="menu-item" type="button" data-sc-src="kho" data-slot="${slot}">${ic("images")}<span>Kho ảnh</span></button>
      <button class="menu-item" type="button" data-sc-src="lib" data-slot="${slot}">${ic("folder-open")}<span>Thư viện</span></button>
      ${kol ? `<button class="menu-item" type="button" data-sc-src="kol" data-slot="${slot}">${ic("contact-round")}<span>KOL</span></button>` : ""}`;
  const srcMenu = (slot, kol = true) => `<div class="menu" role="menu" style="min-width:170px">${srcItems(slot, kol)}</div>`;

  function slotHtml(slot, label, icon, path, idx) {
    if (path) {
      const rm = idx === undefined ? slot : `${slot}:${idx}`;
      return `<div class="showcase-slot is-filled" data-slot-name="${slot}"><img src="${esc(fileUrl(path))}" alt="" draggable="false" /><span class="showcase-slot-label">${esc(label)}</span><button class="chip-x" type="button" data-sc-rm="${rm}" title="Bỏ ảnh">${ic("x")}</button></div>`;
    }
    return `<div class="menu-wrap showcase-slot is-empty" data-slot-name="${slot}"><button class="showcase-add" type="button" data-menu-trigger title="Thêm ảnh từ máy, Kho ảnh, Thư viện hoặc KOL">${ic(icon)}<span>${esc(label)}</span><small>Thêm ảnh</small></button>${srcMenu(slot, slot !== "outfit" && slot !== "bgref")}</div>`;
  }

  // ---------- vẽ ----------
  const setHtml = (el, html) => {
    if (el.dataset.html !== html) {
      el.innerHTML = html;
      el.dataset.html = html;
    }
  };
  function fillSelect(sel, list, value) {
    const el = $(sel);
    setHtml(el, list.map((x) => `<option value="${esc(x.id)}" ${x.id === value ? "selected" : ""}>${esc(x.name)}</option>`).join(""));
    if (list.some((x) => x.id === value)) el.value = value;
  }
  const chips = (attr, list, value) =>
    list.map((x) => `<button class="sc-chip${String(x.id) === String(value) ? " is-active" : ""}" type="button" ${attr}="${esc(x.id)}" aria-pressed="${String(x.id) === String(value)}">${esc(x.name)}</button>`).join("");

  function paintSettings() {
    const o = st.opts;
    const lim = o.limits;
    $("#scSwap").checked = st.set.swap;
    const tplIds = o.templates.map((t) => t.id);
    document.querySelectorAll("[data-sc-tpl]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.scTpl === st.set.template);
      b.setAttribute("aria-pressed", String(b.dataset.scTpl === st.set.template));
      b.classList.toggle("hidden", !tplIds.includes(b.dataset.scTpl));
    });
    setHtml($("#scPropChips"), chips("data-sc-prop", o.props, st.set.prop));
    fillSelect("#scBg", o.backgrounds, st.set.bg);
    // chip thời lượng: bộ chọn nhanh trong giới hạn; job cũ có số khác thì thêm chip số đó
    const inLim = (v, a, b) => v >= (Number(a) || 0) && v <= (Number(b) || 99);
    const tots = [...new Set([...TOTAL_CHIPS, st.set.total])].filter((v) => inLim(v, lim.total_min, lim.total_max)).sort((a, b) => a - b);
    setHtml($("#scTotalChips"), chips("data-sc-total", tots.map((v) => ({ id: v, name: `${v}s` })), st.set.total));
    const secs = [...new Set([...SEC_CHIPS, st.set.clipSec])].filter((v) => inLim(v, lim.clip_min, lim.clip_max)).sort((a, b) => a - b);
    setHtml($("#scSecChips"), chips("data-sc-sec", secs.map((v) => ({ id: v, name: `${v}s` })), st.set.clipSec));
    fillSelect("#scJoin", o.joins, st.set.join);
    // #229: Ngẫu nhiên (nâng cao) ghép lâu hơn: gợi ý ngay dưới ô chọn
    const jh = (o.joins.find((x) => x.id === st.set.join) || {}).hint || "";
    $("#scJoinHint").textContent = jh;
    $("#scJoinHint").classList.toggle("hidden", !jh);
    fillSelect("#scEngine", o.engines, st.set.engine);
    fillSelect("#scSwapEngine", o.engines, st.set.engine);
    const note = $("#scNote");
    if (document.activeElement !== note) note.value = st.set.note;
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
    $("#scSwapOpts").classList.toggle("hidden", !st.set.swap);
    $("#scPropField").classList.toggle("hidden", st.set.template !== "cam-may");
    const ref = $("#scBgRef");
    ref.classList.toggle("hidden", st.set.bg !== "ref");
    setHtml(ref, st.set.bg === "ref" ? slotHtml("bgref", "Ảnh nền tham chiếu", "image", st.set.bgRef) : "");
  }

  // lý do cần / không cần ảnh gốc: ưu tiên lý do của FlowFit (check.reason), chưa kiểm thì theo bảng quyết định
  function checkLine() {
    const m = master();
    if (m.status === "error") return { cls: "bad", icon: "circle-alert", text: `Tạo ảnh gốc lỗi: ${m.error || "không rõ"}` };
    const c = st.job?.check;
    if (c && c.status !== "running" && c.status !== "idle" && (c.reason || typeof c.ok === "boolean")) {
      const ok = c.ok === true;
      return { cls: ok ? "ok" : "warn", icon: ok ? "circle-check" : "triangle-alert", text: c.reason || (ok ? "Ảnh đã khớp mẫu, dùng luôn" : "Ảnh chưa khớp mẫu, cần tạo ảnh gốc") };
    }
    const d = st.job?.decision; // chưa kiểm (vd đổi bối cảnh / ghép đồ): lý do theo bảng quyết định của FlowFit
    if (d && d.reason && d.need !== null && d.need !== undefined) return { cls: d.need ? "warn" : "ok", icon: d.need ? "triangle-alert" : "circle-check", text: d.reason };
    if (st.set.swap) return { cls: "warn", icon: "triangle-alert", text: "Ghép trang phục, cần tạo ảnh gốc" };
    if (st.set.bg !== "keep") return { cls: "warn", icon: "triangle-alert", text: "Đổi bối cảnh, cần tạo ảnh gốc" };
    return { cls: "warn", icon: "triangle-alert", text: "Chưa kiểm được ảnh, cần tạo ảnh gốc" };
  }

  const assembling = () => ["waiting", "editing", "rendering"].includes(st.job?.assemble?.status);
  const motionWriting = () => Boolean(st.busy.motion || (st.job?.motion?.status === "writing" && !st.job.motion.k));
  const checking = () => Boolean(st.checkQueued || st.busy.check || st.busy.create || st.job?.check?.status === "running");

  // #227: Việc tiếp theo: MỘT nút chính theo trạng thái job (kind: add · wait · master · motion · run · assemble · done)
  function nextAction() {
    const sw = st.set.swap;
    if (!inputsReady())
      return { kind: "add", icon: "image-plus", label: "Thêm ảnh để bắt đầu", why: { cls: "", icon: "info", text: sw ? "Thêm ảnh nhân vật và ít nhất 1 ảnh trang phục" : "Thêm ảnh đã mặc đồ: từ máy, Kho ảnh, Thư viện hoặc KOL" } };
    const m = master();
    const mp = masterPath();
    const spin = (label, text) => ({ kind: "wait", icon: "loader-circle", spin: true, label, why: { cls: "", icon: "info", text } });
    if (!mp) {
      if (checking()) return spin("Đang kiểm ảnh với mẫu…", "AI xem ảnh có khớp mẫu đã chọn không");
      if (st.busy.make && m.status !== "drawing") return spin("AI đang viết prompt ảnh gốc…", "Viết xong là tự tạo ảnh gốc");
      if (m.status === "writing" || st.busy.mprompt) return spin("AI đang viết prompt ảnh gốc…", "Prompt hiện trong ô Xem / sửa prompt ảnh gốc");
      if (m.status === "drawing" || st.busy.master) return spin("Đang tạo ảnh gốc…", `Tạo ảnh gốc 9:16 bằng ${nameOf("engines", m.engine || st.set.engine)}`);
      return { kind: "master", icon: "image-plus", label: "Tạo ảnh gốc", why: checkLine(), engine: !sw };
    }
    if (m.status === "drawing" || st.busy.master || st.busy.make) return spin("Đang tạo ảnh gốc…", `Tạo lại ảnh gốc bằng ${nameOf("engines", m.engine || st.set.engine)}`);
    const cs = clips();
    const n = wantN();
    const ready = cs.length === n && cs.every((c) => promptOf(c));
    const a = st.job?.assemble || {};
    const done = cs.filter((c) => c.status === "done").length;
    if (motionWriting()) return spin("AI đang viết chuyển động…", `AI nhìn ảnh gốc, viết ${n} prompt chuyển động theo mẫu ${nameOf("templates", st.set.template)}`);
    if (cs.some((c) => ["queued", "running"].includes(c.status)) || st.busy.run)
      return spin(`${done}/${cs.length} clip xong · đang tạo…`, "Muse đang tạo clip, đủ clip là tự ghép");
    if (assembling()) {
      const pct = Number(a.progress) > 0 ? ` ${Math.round(Number(a.progress) * (Number(a.progress) <= 1 ? 100 : 1))}%` : "";
      return spin(`${a.status === "waiting" ? "Đang chờ lượt ghép" : "Đang ghép video"}…${pct}`, `${done}/${cs.length} clip xong · ghép trong Hậu kỳ, không nhạc, không thoại`);
    }
    if (!ready) {
      const err = st.job?.motion?.status === "error" ? st.job.motion.error : "";
      const key = `${st.job?.id}|${mp}`;
      if (!err && !st.autoMotion[key] && cs.every((c) => !promptOf(c))) return { ...spin("AI đang viết chuyển động…", "Ảnh gốc đã sẵn sàng, AI tự phân tích chuyển động"), kind: "auto", key };
      const why = err
        ? { cls: "bad", icon: "circle-alert", text: err }
        : cs.length && cs.length !== n
          ? { cls: "warn", icon: "triangle-alert", text: `Đã đổi thời lượng (${cs.length} → ${n} clip): bấm Phân tích lại` }
          : { cls: "warn", icon: "triangle-alert", text: "Còn clip chưa có prompt chuyển động" };
      return { kind: "motion", icon: "sparkles", label: cs.some((c) => promptOf(c)) ? "Phân tích lại" : "Phân tích chuyển động", why };
    }
    if (a.status === "done" && done === cs.length)
      return { kind: "done", icon: "circle-play", label: "Xem video", why: { cls: "ok", icon: "circle-check", text: st.job?.cleaned ? "Đã dọn clip, chỉ giữ video hoàn chỉnh trong Thư viện" : "Đã ghép xong, video lưu trong Thư viện" } };
    if (a.status === "error" && done === cs.length) return { kind: "assemble", icon: "refresh-cw", label: "Ghép lại", why: { cls: "bad", icon: "circle-alert", text: `Ghép lỗi: ${a.error || "không rõ"}` } };
    if (done === cs.length) return spin("Đang chờ ghép…", "Đủ clip, FlowFit tự ghép");
    const todo = cs.length - done;
    const errs = cs.filter((c) => c.status === "error").length;
    const text = errs
      ? `${errs} clip lỗi, xem thẻ clip · bấm để tạo lại ${todo} clip chưa xong (tốn ${todo} lượt Muse)`
      : done
        ? `${done}/${cs.length} clip đã xong · tạo nốt ${todo} clip bằng Muse`
        : `Xem / sửa prompt từng clip rồi bấm: tạo ${todo} clip bằng Muse (tốn ${todo} lượt), đủ clip là tự ghép`;
    return { kind: "run", icon: "play", label: `Tạo video (${todo} clip)`, why: { cls: errs ? "warn" : "", icon: errs ? "triangle-alert" : "info", text } };
  }

  // trạng thái 4 bước: idle chưa · run đang · done xong · skip bỏ qua · error lỗi; is-current = bước của nút chính
  const STEP_TEXT = { idle: "chưa", run: "đang", done: "xong", skip: "bỏ qua", error: "lỗi" };
  function stepStates(nx) {
    const m = master();
    const cs = clips();
    const a = st.job?.assemble || {};
    const mp = masterPath();
    const s = { setup: inputsReady() ? "done" : "idle" };
    if (!inputsReady()) s.master = "idle";
    else if (m.status === "error" && !mp) s.master = "error";
    else if (["writing", "drawing"].includes(m.status) || st.busy.make || st.busy.master || st.busy.mprompt || (!mp && checking())) s.master = "run";
    else if (mp) s.master = m.status === "skipped" ? "skip" : "done";
    else s.master = "idle";
    const ready = cs.length === wantN() && cs.length && cs.every((c) => promptOf(c));
    if (!mp) s.motion = "idle";
    else if (motionWriting() || nx.kind === "auto") s.motion = "run";
    else if (ready) s.motion = "done";
    else s.motion = st.job?.motion?.status === "error" ? "error" : "idle";
    if (!ready) s.video = "idle";
    else if (a.status === "done" && cs.every((c) => c.status === "done")) s.video = "done";
    else if (a.status === "error" || cs.some((c) => c.status === "error")) s.video = "error";
    else if (cs.some((c) => ["queued", "running"].includes(c.status)) || assembling() || st.busy.run || cs.every((c) => c.status === "done")) s.video = "run";
    else s.video = "idle";
    const cur = !inputsReady() ? "setup" : !mp ? "master" : !ready ? "motion" : "video";
    return { s, cur };
  }
  function paintStepper(nx) {
    const { s, cur } = stepStates(nx);
    document.querySelectorAll("#scStepper [data-step]").forEach((li) => {
      const v = s[li.dataset.step];
      li.dataset.state = v;
      li.classList.toggle("is-current", li.dataset.step === cur);
      li.querySelector("[data-s]").textContent = STEP_TEXT[v];
    });
  }

  function clipState(c) {
    const s = c?.status || "idle";
    if (s === "running") {
      const key = `${c.k}:${c.tries || 0}`;
      const t0 = Number(c.started) ? Number(c.started) * (Number(c.started) < 1e12 ? 1000 : 1) : (st.seenRun[key] ||= Date.now());
      return { cls: "run", icon: "loader-circle", spin: true, text: `Đang tạo ${Math.max(0, Math.round((Date.now() - t0) / 1000))}s` };
    }
    if (s === "queued") return { cls: "run", icon: "clock", text: "Đang xếp hàng" };
    if (c.cleaned) return { cls: "", icon: "eraser", text: "Đã dọn" }; // #229: file clip đã xoá, chỉ giữ video
    if (s === "done") return { cls: "ok", icon: "circle-check", text: "Xong" };
    if (s === "error") {
      // #222: Muse từ chối / giới hạn lượt: nguyên văn câu Muse + cách xử lý (server ghép sẵn), không thêm "Lỗi:"
      if (c.error_kind === "refused") return { cls: "bad refused", icon: "circle-x", text: c.error || "Muse từ chối" };
      if (c.error_kind === "limit") return { cls: "bad limit", icon: "timer", text: c.error || "Muse đang giới hạn lượt" };
      return { cls: "bad", icon: "circle-alert", text: `Lỗi: ${c.error || "không rõ"}` };
    }
    return { cls: "", icon: "clock", text: c?.prompt ? "Chờ duyệt" : "Chưa có prompt" };
  }

  const line = (x) => `${ic(x.icon, x.spin ? "spin" : "")}<span>${esc(x.text)}</span>`;
  function setMedia(box, kind, url, empty) {
    const cur = box.querySelector(kind);
    if (url && cur && cur.getAttribute("src") === url) return;
    if (url && box.dataset.missing === url) return; // đã biết file không còn: không nạp lại mỗi lần vẽ
    delete box.dataset.missing;
    if (!url) return setHtml(box, `<div class="showcase-empty">${empty}</div>`);
    box.dataset.html = "";
    box.innerHTML =
      kind === "img"
        ? `<img src="${esc(url)}" alt="Ảnh gốc" draggable="false" />`
        : `<video src="${esc(url)}" muted loop autoplay playsinline ${box.id === "scFinalBox" ? "controls" : ""}></video>`;
    // #229: file đã xoá khỏi Thư viện (dọn tay / dọn clip): báo không còn file thay vì khung phát hỏng
    box.querySelector(kind).addEventListener("error", () => {
      if (box.querySelector(kind)?.getAttribute("src") !== url) return;
      box.dataset.html = "";
      box.dataset.missing = url;
      box.innerHTML = `<div class="showcase-empty">${ic("circle-alert")}<span>${kind === "img" ? "Không còn file ảnh" : "Không còn file video"}</span></div>`;
    });
  }

  function paintClips() {
    const box = $("#scClips");
    const cs = clips();
    const n = cs.length || wantN();
    const sec = clipSec();
    const list = cs.length ? cs : Array.from({ length: n }, (_, i) => ({ k: i + 1, status: "idle", prompt: "" }));
    const keys = new Set(list.map((c) => String(c.k)));
    box.querySelectorAll(".showcase-clip").forEach((el) => !keys.has(el.dataset.k) && el.remove());
    const hasMaster = Boolean(masterPath());
    list.forEach((c, i) => {
      const k = Number(c.k) || i + 1;
      let el = box.querySelector(`.showcase-clip[data-k="${k}"]`);
      if (!el) {
        el = document.createElement("div");
        el.className = "sc-card showcase-clip";
        el.dataset.k = k;
        el.innerHTML = `<div class="sc-card-head"><b data-lbl></b></div>
          <div class="showcase-frame sm" data-v></div>
          <div class="showcase-clip-title" data-title></div>
          <div class="showcase-clip-status" data-st></div>
          <details class="sc-fold sm" data-fold><summary>${ic("chevron-right", "chev")}<span>Sửa prompt</span></summary>
            <textarea class="textarea" rows="7" spellcheck="false" data-k="${k}"></textarea></details>
          <div class="showcase-clip-acts" data-acts></div>`;
        box.appendChild(el);
      }
      if (box.children[i] !== el) box.insertBefore(el, box.children[i]);
      el.querySelector("[data-lbl]").textContent = `Clip ${pad(k)} · ${sec}s`;
      const title = el.querySelector("[data-title]");
      title.textContent = c.title || "";
      title.title = c.title || "";
      const ta = el.querySelector("textarea");
      const editable = Boolean(cs.length);
      ta.disabled = !editable || ["running", "queued"].includes(c.status);
      ta.placeholder = editable ? "Motion prompt (tiếng Anh)" : "AI viết prompt sau khi có ảnh gốc";
      if (document.activeElement !== ta) ta.value = k in st.dirty ? st.dirty[k] : c.prompt || "";
      el.querySelector("[data-fold]").classList.toggle("hidden", !editable);
      const s = clipState(c);
      const stEl = el.querySelector("[data-st]");
      stEl.className = `showcase-clip-status ${s.cls}`;
      setHtml(stEl, line(s));
      el.dataset.status = c.status || "idle";
      setMedia(el.querySelector("[data-v]"), "video", c.status === "done" && !c.cleaned ? fileUrl(c.url || c.file) : "", c.cleaned ? `${ic("eraser")}<span>Đã dọn</span>` : `${ic(c.status === "running" ? "loader-circle" : "video", c.status === "running" ? "spin" : "")}`);
      const working = ["running", "queued"].includes(c.status);
      const again = ["done", "error"].includes(c.status);
      const busy = st.busy[`clip${k}`] || st.busy.run;
      const cleaned = Boolean(st.job?.cleaned);
      const canRun = editable && Boolean(promptOf(c)) && !working && hasMaster && !busy && !cleaned;
      const rw = st.busy[`motion${k}`];
      setHtml(
        el.querySelector("[data-acts]"),
        `${again ? `<button class="btn sm" type="button" data-sc-clip="${k}" ${canRun ? "" : "disabled"} title="${cleaned ? CLEANED : "Tạo lại clip này bằng Muse (tốn 1 lượt)"}">${ic("rotate-ccw")}<span>Thử lại</span></button>` : ""}
         <button class="btn sm btn-ghost" type="button" data-sc-rewrite="${k}" ${editable && !working && !rw && !motionWriting() ? "" : "disabled"} title="AI viết lại prompt clip này">${ic(rw ? "loader-circle" : "pencil", rw ? "spin" : "")}<span>Viết lại</span></button>`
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
    return { badge: "Chưa ghép", cls: "", icon: "info", text: cs.length ? `Đủ clip là tự ghép · ${done}/${cs.length} xong` : "Đủ clip là tự ghép" };
  }

  function paintStatusOnly() {
    // nhịp 1 giây: chỉ cập nhật giây đang chạy của thẻ clip
    clips().forEach((c) => {
      if (c.status !== "running") return;
      const el = document.querySelector(`#scClips .showcase-clip[data-k="${c.k}"] [data-st]`);
      if (el) setHtml(el, line(clipState(c)));
    });
  }

  function addSlot() {
    if (!st.set.swap) return "dressed";
    return st.inputs.person ? "outfit" : "person";
  }

  function paintNext() {
    const nx = nextAction();
    st.next = nx;
    const why = $("#scNextWhy");
    why.className = `sc-next-why ${nx.why.cls}`;
    setHtml(why, line(nx.why));
    const btn = $("#scPrimary");
    btn.dataset.kind = nx.kind;
    btn.disabled = nx.kind === "wait" || nx.kind === "auto";
    setHtml(btn, `${ic(nx.icon, nx.spin ? "spin" : "")}<span>${esc(nx.label)}</span>`);
    // "Thêm ảnh để bắt đầu" mở menu nguồn ảnh của ô còn trống
    const menu = $("#scPrimaryMenu");
    if (nx.kind === "add") {
      btn.setAttribute("data-menu-trigger", "");
      setHtml(menu, srcItems(addSlot(), addSlot() !== "outfit"));
    } else {
      btn.removeAttribute("data-menu-trigger");
      $("#scPrimaryWrap").classList.remove("open");
      setHtml(menu, "");
    }
    btn.title = nx.kind === "run" ? "Bước duyệt: bấm mới gửi clip sang Muse (tốn lượt)" : nx.kind === "master" ? `Tạo ảnh gốc 9:16 bằng ${nameOf("engines", st.set.engine)}` : "";
    $("#scEngineWrap").classList.toggle("hidden", !nx.engine);
    const a = st.job?.assemble || {};
    $("#scNextPost").classList.toggle("hidden", nx.kind !== "done" || !a.edit_id); // #229: bản dựng đã dọn thì ẩn
    $("#scNextClean").classList.toggle("hidden", nx.kind !== "done" || Boolean(st.job?.cleaned));
    $("#scNextClean").disabled = Boolean(st.busy.clean);
    $("#scNextNew").classList.toggle("hidden", nx.kind !== "done");

    // phụ: Dùng ảnh khác làm ảnh gốc · Phân tích lại · Ghép lại
    const cs = clips();
    const working = cs.some((c) => ["queued", "running"].includes(c.status));
    $("#scMasterOtherWrap").classList.toggle("hidden", !inputsReady());
    $("#scMasterOther").disabled = working || st.busy.master;
    $("#scMotion").classList.toggle("hidden", !(masterPath() && cs.some((c) => promptOf(c)) && nx.kind !== "motion"));
    $("#scMotion").disabled = working || motionWriting();
    $("#scReassemble").classList.toggle("hidden", !(a.status === "done" && cs.length && cs.every((c) => c.status === "done")) || Boolean(st.job?.cleaned));
    $("#scReassemble").disabled = Boolean(st.busy.assemble) || assembling();

    // ô gấp prompt ảnh gốc: khi phải tạo ảnh hoặc đã có prompt
    const m = master();
    const showFold = inputsReady() && !(m.status === "skipped" && !m.prompt);
    $("#scMasterFold").classList.toggle("hidden", !showFold);
    const hasPrompt = Boolean($("#scMasterPrompt").value.trim());
    const busyM = ["writing", "drawing"].includes(m.status) || st.busy.make || st.busy.master || st.busy.mprompt;
    const wr = $("#scMasterWrite");
    wr.disabled = busyM;
    setHtml(wr, `${ic(st.busy.mprompt || m.status === "writing" ? "loader-circle" : "wand-sparkles", st.busy.mprompt || m.status === "writing" ? "spin" : "")}<span>${hasPrompt ? "Viết lại prompt" : "Viết prompt"}</span>`);
    const go = $("#scMasterGo");
    go.disabled = busyM || !hasPrompt;
    go.title = hasPrompt ? `Tạo ảnh gốc với prompt này bằng ${nameOf("engines", st.set.engine)}` : "Cần prompt ảnh gốc";
    setHtml(go, `${ic(masterPath() && m.status !== "skipped" ? "rotate-ccw" : "image-plus")}<span>${masterPath() && m.status !== "skipped" ? "Tạo lại" : "Tạo với prompt này"}</span>`);
    return nx;
  }

  function paint() {
    if (!$("#showcaseView")) return;
    paintInputs();
    const tot = Number(st.set.total) || DEFAULTS.limits.total;
    $("#scClipN").textContent = `→ ${wantN()} clip`;
    $("#scClipN").title = `${tot}s / ${st.set.clipSec}s mỗi clip, kẹp ${st.opts.limits.clips_min}–${st.opts.limits.clips_max} clip`;

    const nx = paintNext();
    paintStepper(nx);

    const m = master();
    const mp = masterPath();
    const drawing = st.busy.master || st.busy.make || m.status === "drawing";
    setMedia($("#scMasterBox"), "img", fileUrl(mp), drawing ? `${ic("loader-circle", "spin")}<span>Đang tạo ảnh gốc…</span>` : `${ic("image")}<span>Ảnh gốc 9:16</span>`);
    $("#scMasterBadge").textContent = mp ? (m.status === "skipped" ? "Ảnh vào" : "Đã có") : drawing ? "Đang tạo" : "Chưa có";
    const av = assembleView();
    const a = st.job?.assemble || {};
    $("#scFinalBadge").textContent = av.badge;
    const fs = $("#scFinalStatus");
    fs.className = `showcase-final-status ${av.cls}`;
    setHtml(fs, line(av));
    setMedia($("#scFinalBox"), "video", a.status === "done" ? fileUrl(a.url || a.file) : "", `${ic("film")}<span>Video ghép xong</span>`);
    $("#scOpenPost").disabled = !a.edit_id;
    $("#scOpenPost").classList.toggle("hidden", Boolean(st.job?.cleaned));
    $("#scOpenPost").title = a.edit_id ? "Mở bản dựng trong Hậu kỳ để sửa tiếp" : "Chưa có bản dựng";
    $("#scJobLine").textContent = st.job ? `Job ${st.job.id} · ${nameOf("templates", st.set.template)} · ${wantN()} clip ${st.set.clipSec}s · ${nameOf("joins", st.set.join)}` : st.optsError || "1 bộ đồ ra 1 video khoe đồ dọc, không nhạc, không thoại";
    paintClips();
    paintHistory();

    const live = clips().some((c) => c.status === "running");
    if (live && !st.tick) st.tick = setInterval(paintStatusOnly, 1000);
    if (!live && st.tick) {
      clearInterval(st.tick);
      st.tick = null;
    }
    // #227: ảnh gốc xong (tạo hoặc bỏ qua) mà chưa có prompt: tự Phân tích chuyển động MỘT lần; lỗi thì hiện nút
    if (nx.kind === "auto") {
      st.autoMotion[nx.key] = true;
      setTimeout(() => motion(), 0);
    }
  }

  // ---------- lịch sử (ô bật ra từ nút Lịch sử) ----------
  function jobStatus(j) {
    if (j.status && typeof j.status === "string" && !/^(idle|new|draft)$/.test(j.status)) {
      const map = { done: j.cleaned ? "Đã xong · đã dọn clip" : "Đã xong", running: "Đang chạy", error: "Lỗi", assembling: "Đang ghép" };
      return map[j.status] || j.status;
    }
    const a = j.assemble?.status;
    if (a === "done") return j.cleaned ? "Đã xong · đã dọn clip" : "Đã xong";
    if (a === "error") return "Ghép lỗi";
    if (a && a !== "idle") return "Đang ghép";
    const cs = Array.isArray(j.clips) ? j.clips : [];
    if (cs.some((c) => ["running", "queued"].includes(c.status))) return `Đang tạo clip ${cs.filter((c) => c.status === "done").length}/${cs.length}`;
    if (cs.some((c) => c.status === "error")) return "Có clip lỗi";
    if (cs.some((c) => c.prompt)) return "Đã có prompt";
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
    paintSettings();
    paint();
    if (inputsReady()) queueCheck();
  }

  function primary() {
    const k = st.next.kind;
    if (k === "master") return makeMaster();
    if (k === "motion") return motion();
    if (k === "run") return runClips();
    if (k === "assemble") return reassemble();
    if (k === "done") {
      const card = $("#scFinalBox");
      card.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
      const v = card.querySelector("video");
      if (v) {
        v.currentTime = 0;
        v.play().catch(() => {});
      }
    }
  }

  async function openPost() {
    const id = st.job?.assemble?.edit_id;
    if (!id) return;
    // #229: bản dựng có thể đã bị xoá (dọn tay): báo thay vì mở Hậu kỳ rỗng
    const r = await fetch(`/flowfit/api/post/edits/${encodeURIComponent(id)}`).catch(() => null);
    if (r && r.status === 404) return toast("Bản dựng Hậu kỳ của job này không còn", true);
    ui()?.switchView("post");
    window.PostAgent?.openEdit?.(id, `Khoe đồ · ${st.job.id}`);
  }

  // #229: Dọn clip, chỉ giữ video: xoá mọi clip (mọi lần thử) + bản dựng Hậu kỳ + video ghép cũ của job
  async function cleanup() {
    const a = st.job?.assemble || {};
    if (!st.job || a.status !== "done" || st.job.cleaned) return;
    const n = clips().length;
    const msg = `Xóa ${n} clip (mọi lần thử) khỏi Thư viện, bản dựng Hậu kỳ và video ghép cũ của job này?\n\nChỉ giữ video hoàn chỉnh "${a.file || ""}" và ảnh gốc. Không hoàn tác được.`;
    if (!window.confirm(msg)) return;
    const r = await act("clean", () => api(jobUrl("/cleanup"), { method: "POST", body: {} }));
    if (r && !r.error) toast(`Đã dọn clip, chỉ giữ video ${a.file || ""}`);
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
      if ((el = t.closest("[data-sc-tpl]"))) return el.dataset.scTpl !== st.set.template && ((st.set.template = el.dataset.scTpl), changed());
      if ((el = t.closest("[data-sc-prop]"))) return el.dataset.scProp !== st.set.prop && ((st.set.prop = el.dataset.scProp), changed());
      if ((el = t.closest("[data-sc-total]"))) return ((st.set.total = Number(el.dataset.scTotal)), changed());
      if ((el = t.closest("[data-sc-sec]"))) return ((st.set.clipSec = Number(el.dataset.scSec)), changed());
      if ((el = t.closest("[data-sc-clip]"))) return runClips(Number(el.dataset.scClip));
      if ((el = t.closest("[data-sc-rewrite]"))) return motion(Number(el.dataset.scRewrite));
      if ((el = t.closest("[data-sc-job]"))) {
        $("#scHistWrap").classList.remove("open");
        return el.dataset.scJob !== st.job?.id && openJob(el.dataset.scJob);
      }
    });
    $("#scSwap").addEventListener("change", (e) => {
      st.set.swap = e.target.checked;
      changed();
    });
    $("#scBg").addEventListener("change", (e) => ((st.set.bg = e.target.value), changed()));
    $("#scJoin").addEventListener("change", (e) => ((st.set.join = e.target.value), changed()));
    for (const sel of ["#scEngine", "#scSwapEngine"])
      $(sel).addEventListener("change", (e) => {
        st.set.engine = e.target.value;
        saveSet();
        paintSettings();
        paint();
      });
    $("#scNote").addEventListener("input", (e) => (st.set.note = e.target.value));
    $("#scNote").addEventListener("change", (e) => {
      st.set.note = e.target.value;
      if (inputsReady()) queueCheck(); // lưu ghi chú vào job (bảng quyết định ghép đồ: không gọi agy)
    });
    $("#scMasterPrompt").addEventListener("input", () => {
      st.promptDirty = true;
      paint();
    });
    $("#scPrimary").addEventListener("click", primary);
    $("#scMasterWrite").addEventListener("click", writeMasterPrompt);
    $("#scMasterGo").addEventListener("click", drawMaster);
    $("#scMotion").addEventListener("click", () => motion());
    $("#scReassemble").addEventListener("click", reassemble);
    $("#scNew").addEventListener("click", newJob);
    $("#scNextNew").addEventListener("click", newJob);
    $("#scNextClean").addEventListener("click", cleanup);
    $("#scHistBtn").addEventListener("click", loadHistory);
    $("#scHistReload").addEventListener("click", loadHistory);
    $("#scOpenPost").addEventListener("click", openPost);
    $("#scNextPost").addEventListener("click", openPost);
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
    $("#scMasterMenu").innerHTML = srcItems("master");
    bind();
    paintSettings();
    paint();
    if ($("#view-batch")?.classList.contains("is-showcase")) show();
  }

  document.addEventListener("DOMContentLoaded", init);
  window.ShowcaseView = { state: st, show, openJob, newJob, paint, refetch };
})();
