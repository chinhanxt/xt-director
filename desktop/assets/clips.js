"use strict";
/* Sản xuất · dòng luồng mở rộng (#27): luồng có nhiều clip mở ra danh sách clip, mỗi clip có chip QC (FlowFit /api/qc),
   Làm lại (redo trong cùng cuộc chat Muse, /admin/generate + redo), Góp ý, Xem, Tải. Dòng ghép / chưa có clip giữ như cũ. */
(() => {
  const PASS = 7; // QC dưới 7/10 là chưa đạt
  const AUTO_TRIES = 2; // Tự làm lại tối đa 2 lần mỗi clip

  const hasClips = (row) => Array.isArray(row?.clips) && row.clips.length > 1;

  const image = (img, role) => (img && img.b64 ? { b64: img.b64, mime: img.mime || "image/png", name: img.name || `${role}.png`, role } : null);

  // Body /admin/generate làm lại clip k (đếm từ 0 trong bảng); engine.redoClip đếm clipIndex từ 1.
  function redoBody(row, k, { note = "", audioMode = "" } = {}) {
    return {
      async: true,
      rowId: row.id,
      mode: "video",
      aspectRatio: row.aspectRatio || "9:16",
      duration: row.duration || "20s",
      quality: row.quality || "4K",
      accountId: row.accountId || "",
      audioMode,
      characterImage: image(row.characterImage, "character"),
      productImage: image(row.productImage, "product"),
      referenceImages: [image(row.referenceImage, "reference")].filter(Boolean),
      redo: {
        clipIndex: k + 1,
        threadUrl: row.threadUrl || "",
        prompt: String(row.clipPlan?.[k]?.prompt || "").trim(),
        note: String(note || "").trim(),
        clips: row.clips.map((c) => ({ url: c.url, filename: c.filename })),
      },
    };
  }

  // Không đạt = một tiêu chí sai (pass false, vd. đổi mặt dù 8 điểm) hoặc điểm dưới 7.
  const needsRedo = (qc) => Boolean(qc) && (qc.pass === false || Number(qc.score) < PASS);

  function qcView(qc) {
    const score = Number(qc.score) || 0;
    const issues = String(qc.issues || "").trim();
    const fix = String(qc.fix || "").trim();
    const heard = String(qc.transcript || "").trim();
    const ok = !needsRedo(qc);
    const short = issues.split(/[,.;:\n]/)[0].trim().slice(0, 18);
    const title = issues ? `QC: ${issues}${fix ? `\nCâu sửa: ${fix}` : ""}` : "QC: đạt";
    return {
      ok,
      text: ok || !short ? `${score}/10` : `${score}/10 · ${short}`,
      title: heard ? `${title}\nNghe được: «${heard}»` : title,
    };
  }

  // Clip nào còn đúng file cũ thì giữ điểm QC; clip vừa làm lại chưa có điểm.
  function mergeClips(old, fresh) {
    return fresh.map((c) => {
      const prev = (old || []).find((o) => o.filename === c.filename);
      return prev?.qc ? { ...c, qc: prev.qc } : { ...c };
    });
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { hasClips, redoBody, qcView, needsRedo, mergeClips };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ui = () => window.EmBongUI;
  const toast = (msg, err) => ui()?.showToast(msg, err);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const st = {
    open: new Set(), // luồng đang mở; mặc định mọi dòng đóng
    fb: new Set(), // ô góp ý đang mở: `${rowId}:${k}`
    notes: new Map(), // chữ đang gõ trong ô góp ý, giữ qua mỗi lần vẽ lại bảng
    busy: new Map(), // `${rowId}:${k}` → "qc" | "redo"
    uploads: new Map(), // dataUrl ảnh → đường dẫn trên FlowFit
    mediaDir: "",
  };
  const key = (row, k) => `${row.id}:${k}`;
  const getRow = (id) => (ui()?.getRows() || []).find((r) => r.id === id);
  const refresh = () => ui()?.renderRows();
  const save = () => ui()?.saveRows();

  async function api(url, body) {
    const res = await fetch(url, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const d = data.detail;
      throw new Error(data.error?.message || data.error || (typeof d === "string" ? d : "") || `HTTP ${res.status}`);
    }
    return data;
  }

  // ---------- HTML cho renderer ----------
  function toggleCell(row) {
    if (!hasClips(row)) return "";
    const open = st.open.has(row.id);
    return `<button class="xp-toggle" data-xp="${esc(row.id)}" title="${open ? "Đóng" : "Clip, QC, làm lại"}">${ic("chevron-right")}</button>`;
  }

  function qcChip(row, k) {
    const busy = st.busy.get(key(row, k));
    if (busy) return `<span class="badge badge-running">${ic("loader")}${busy === "qc" ? "Đang chấm" : "Đang làm lại"}</span>`;
    const qc = row.clips[k].qc;
    if (!qc) return `<button class="badge badge-idle qc-chip" data-xp-act="qc" data-id="${esc(row.id)}" data-k="${k}" title="Chấm QC clip này: AI xem 6 khung hình, so với ảnh KOL / sản phẩm">QC</button>`;
    const v = qcView(qc);
    return `<span class="badge ${v.ok ? "badge-ok" : "badge-fail"}" title="${esc(v.title)}">${ic(v.ok ? "check" : "x")}${esc(v.text)}</span>`;
  }

  function panel(row) {
    if (!hasClips(row) || !st.open.has(row.id)) return "";
    const id = esc(row.id);
    const locked = row.status === "running";
    const rowBusy = [...st.busy.keys()].some((x) => x.startsWith(`${row.id}:`));
    const clipRows = row.clips
      .map((c, k) => {
        const busy = st.busy.has(key(row, k)) || locked;
        const purpose = row.clipPlan?.[k]?.prompt ? ` · ${row.clipPlan[k].prompt}` : "";
        const fbOpen = st.fb.has(key(row, k));
        return `
        <div class="xp-clip">
          <video class="xp-thumb" src="${esc(c.url)}#t=0.1" muted preload="metadata" data-row-action="preview-clip" data-clip="${k}" data-id="${id}" title="Xem clip ${k + 1}"></video>
          <span class="xp-name" title="${esc(`${c.filename}${purpose}`)}">Clip ${k + 1}</span>
          ${qcChip(row, k)}
          <span class="grow"></span>
          <button class="btn xs" data-xp-act="redo" data-id="${id}" data-k="${k}" ${busy ? "disabled" : ""} title="Tạo lại clip ${k + 1} trong cuộc chat cũ">${ic("rotate-ccw")}<span>Làm lại</span></button>
          <div class="menu-wrap">
            <button class="icon-btn sm" data-menu-trigger title="Thêm">${ic("ellipsis")}</button>
            <div class="menu right" role="menu">
              <button class="menu-item" data-xp-act="fb" data-id="${id}" data-k="${k}">${ic("message-square-plus")}<span>Góp ý…</span></button>
              <button class="menu-item" data-row-action="preview-clip" data-clip="${k}" data-id="${id}">${ic("circle-play")}<span>Xem clip</span></button>
              <a class="menu-item" href="${esc(c.url)}" download="${esc(c.filename || "")}">${ic("download")}<span>Tải clip</span></a>
            </div>
          </div>
        </div>
        ${
          fbOpen
            ? `<div class="xp-fb">
          <input class="input" data-xp-note="${k}" data-id="${id}" value="${esc(st.notes.get(key(row, k)) || "")}" placeholder="Clip này bị…" title="Góp ý gửi kèm khi làm lại clip ${k + 1}" />
          <button class="btn btn-primary xs" data-xp-act="redo-note" data-id="${id}" data-k="${k}" ${busy ? "disabled" : ""} title="Làm lại clip ${k + 1} theo góp ý">${ic("wand-sparkles")}<span>Làm lại</span></button>
          <button class="icon-btn sm" data-xp-act="fb" data-id="${id}" data-k="${k}" title="Đóng">${ic("x")}</button>
        </div>`
            : ""
        }`;
      })
      .join("");
    return `
      <tr class="xp-row" data-xp-row="${id}"><td colspan="11">
        <div class="xp">
          ${clipRows}
          <div class="xp-foot">
            ${row.clipPlan?.length ? `<button class="btn btn-ghost xs" data-xp-act="storyboard" data-id="${id}" title="Xem / sửa storyboard Đạo diễn AI">${ic("file-text")}<span>Storyboard</span></button>` : ""}
            <button class="btn btn-ghost xs" data-row-action="run" data-id="${id}" ${locked || rowBusy ? "disabled" : ""} title="Chat mới, tạo lại cả ${row.clips.length} clip">${ic("refresh-cw")}<span>Làm lại tất cả</span></button>
            <span class="grow"></span>
            <button class="btn btn-primary xs" data-row-action="post" data-id="${id}" title="Mở Hậu kỳ với các clip của luồng này">${ic("scissors")}<span>Hậu kỳ</span></button>
          </div>
        </div>
      </td></tr>`;
  }

  // ---------- QC ----------
  async function upload(img) {
    if (!img?.dataUrl && !img?.b64) return null;
    const src = img.dataUrl || `data:${img.mime || "image/png"};base64,${img.b64}`;
    if (st.uploads.has(src)) return st.uploads.get(src);
    const fd = new FormData();
    fd.append("file", await (await fetch(src)).blob(), img.name || "anh.jpg");
    const res = await fetch("/flowfit/api/uploads", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message || data.detail || `HTTP ${res.status}`);
    st.uploads.set(src, data.image);
    return data.image;
  }

  async function runQc(row, k) {
    const id = key(row, k);
    if (st.busy.has(id)) return null;
    st.busy.set(id, "qc");
    refresh();
    try {
      if (!st.mediaDir) st.mediaDir = (await api("/admin/status")).media_dir || "";
      const sourcePath = window.PostView?.sourcePath;
      const [kol, product] = await Promise.all([upload(row.characterImage), upload(row.productImage)]);
      const qc = await api("/flowfit/api/qc", {
        clip: sourcePath(row.clips[k].url, st.mediaDir),
        kol_image: kol,
        product_images: product ? [product] : [],
        prompt: String(row.clipPlan?.[k]?.prompt || row.prompt || ""),
        // Không có storyboard (luồng Prompt): null = thoại tự do, QC không bắt im lặng.
        dialogue: row.clipPlan?.length ? String(row.clipPlan[k]?.dialogue || "").trim() : null,
        audio_mode: $("#bulkAudioSelect")?.value || "on",
        model: $("#setAiModel")?.value || null,
      });
      const clip = row.clips[k];
      clip.qc = { score: qc.score, pass: qc.pass, issues: qc.issues || "", fix: qc.fix || "", transcript: qc.transcript || "" };
      save();
      return clip.qc;
    } catch (err) {
      toast(`QC clip ${k + 1} lỗi: ${err.message}`, true);
      return null;
    } finally {
      st.busy.delete(id);
      refresh();
    }
  }

  // ---------- làm lại ----------
  async function redo(row, k, note) {
    const id = key(row, k);
    if (st.busy.has(id) || row.status === "running") return false;
    st.busy.set(id, "redo");
    refresh();
    try {
      const body = redoBody(row, k, { note, audioMode: $("#bulkAudioSelect")?.value || "on" });
      const start = await api("/admin/generate", body);
      let res = start;
      if (start.async && start.jobId) {
        res = null;
        const t0 = Date.now();
        while (!res && Date.now() - t0 < 60 * 60 * 1000) {
          await sleep(1500);
          const job = await api(`/admin/generate/job/${encodeURIComponent(start.jobId)}`).catch((err) => {
            if (/Job not found|404/i.test(err.message)) throw new Error("Tiến trình làm lại clip trên máy chủ đã bị ngắt");
            return null;
          });
          if (job?.status === "done") res = job.result;
          else if (job?.status === "error") throw new Error(job.error || "Lỗi làm lại clip");
        }
        if (!res) throw new Error("Quá thời gian chờ làm lại clip");
      }
      // Luồng đã chạy lại cả lượt trong lúc chờ: bỏ kết quả làm lại cũ.
      if (row.status === "running" || !hasClips(row)) return false;
      if (!Array.isArray(res.clips) || res.clips.length !== row.clips.length) throw new Error("Muse chưa trả đủ clip");
      row.clips = mergeClips(row.clips, res.clips);
      row.threadUrl = res.threadUrl || row.threadUrl || "";
      row.mediaUrl = res.mediaUrl || row.mediaUrl;
      row.filename = res.filename || row.filename;
      st.fb.delete(id);
      st.notes.delete(id);
      save();
      toast(`Đã làm lại clip ${k + 1}`);
      return true;
    } catch (err) {
      toast(`Làm lại clip ${k + 1} lỗi: ${err.message}`, true);
      return false;
    } finally {
      st.busy.delete(id);
      refresh();
    }
  }

  // Tự làm lại clip chưa đạt (Nâng cao): chấm QC từng clip, trượt tiêu chí hoặc dưới 7/10 thì làm lại theo câu sửa của QC, tối đa 2 lần.
  async function afterRun(row) {
    if (!hasClips(row) || !$("#bulkAutoRedoCheck")?.checked) return;
    for (let k = 0; k < row.clips.length; k++) {
      let qc = await runQc(row, k);
      for (let n = 0; n < AUTO_TRIES && needsRedo(qc); n++) {
        if (!(await redo(row, k, qc.fix || qc.issues))) break;
        qc = await runQc(row, k);
      }
    }
  }

  function bind() {
    const auto = $("#bulkAutoRedoCheck");
    auto.checked = localStorage.getItem("embong_auto_redo") === "1";
    auto.addEventListener("change", () => localStorage.setItem("embong_auto_redo", auto.checked ? "1" : "0"));

    $("#batchTableBody").addEventListener("click", (e) => {
      const tog = e.target.closest("[data-xp]");
      if (tog) {
        const rid = tog.dataset.xp;
        st.open.has(rid) ? st.open.delete(rid) : st.open.add(rid);
        return refresh();
      }
      const b = e.target.closest("[data-xp-act]");
      if (!b) return;
      const row = getRow(b.dataset.id);
      if (!row || !hasClips(row)) return;
      const k = Number(b.dataset.k);
      const act = b.dataset.xpAct;
      if (act === "qc") runQc(row, k);
      else if (act === "redo") redo(row, k, "");
      else if (act === "fb") {
        const id = key(row, k);
        st.fb.has(id) ? st.fb.delete(id) : st.fb.add(id);
        refresh();
        if (st.fb.has(id)) document.querySelector(`[data-xp-note="${k}"][data-id="${CSS.escape(row.id)}"]`)?.focus();
      } else if (act === "redo-note") {
        const note = document.querySelector(`[data-xp-note="${k}"][data-id="${CSS.escape(row.id)}"]`)?.value || "";
        if (!note.trim()) return toast("Nhập góp ý trước khi làm lại", true);
        redo(row, k, note);
      } else if (act === "storyboard") {
        document.querySelector('[data-dir-mode="director"]')?.click();
        const sb = $("#dirStoryboard");
        if (sb) {
          sb.open = true;
          sb.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    });
    $("#batchTableBody").addEventListener("input", (e) => {
      const input = e.target.closest("[data-xp-note]");
      if (input) st.notes.set(`${input.dataset.id}:${input.dataset.xpNote}`, input.value);
    });
    $("#batchTableBody").addEventListener("keydown", (e) => {
      const input = e.target.closest("[data-xp-note]");
      if (input && e.key === "Enter") document.querySelector(`[data-xp-act="redo-note"][data-k="${input.dataset.xpNote}"][data-id="${CSS.escape(input.dataset.id)}"]`)?.click();
    });
  }

  document.addEventListener("DOMContentLoaded", bind);
  window.ClipsView = { state: st, toggleCell, panel, afterRun, runQc, redo };
})();
