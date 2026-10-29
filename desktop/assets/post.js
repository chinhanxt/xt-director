"use strict";
/* Tab Hậu kỳ (#29): ghép clip từ Luồng / Thư viện / file nhập qua FlowFit /api/post/render, bản xuất vào Thư viện. */
(() => {
  const XFADE = 0.25; // mối Hòa chồng 0,25 s (post_render.XFADE)
  const MIN_KEEP = 0.2; // mỗi clip sau khi cắt còn ít nhất 0,2 s (post_render.MIN_KEEP)
  const JOINS = [
    ["trim", "link", "Liền: nối liền, cắt khung trùng"],
    ["cut", "square-split-horizontal", "Cắt: cắt thẳng"],
    ["fade", "blend", "Hòa: mờ chồng 0,25 giây"],
  ];

  const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

  // /v1/media/<tên> → đường dẫn tuyệt đối trong thư mục Thư viện; /flowfit/files/… → /files/… của FlowFit
  function sourcePath(url, mediaDir) {
    const clean = String(url).split("?")[0];
    if (clean.startsWith("/flowfit/files/")) return clean.slice("/flowfit".length);
    const name = decodeURIComponent(clean.replace(/^\/v1\/media\//, ""));
    return `${String(mediaDir).replace(/\/$/, "")}/${name}`;
  }

  // #153: ảnh jpg cache (FlowFit /api/post/poster) cho ô Nguồn, avatar bản dựng; nhận URL /v1/media, /flowfit/files hoặc
  // src của bản dựng (đường dẫn tuyệt đối, /files/…). "" khi không đổi được ra file trên máy.
  function posterUrl(url, mediaDir) {
    const u = String(url || "").split("?")[0];
    let src = "";
    if (u.startsWith("/v1/media/")) src = mediaDir ? sourcePath(u, mediaDir) : "";
    else if (u.startsWith("/flowfit/files/")) src = sourcePath(u, mediaDir);
    else if (u.startsWith("/") && !u.startsWith("//")) src = u;
    return src ? `/flowfit/api/post/poster?src=${encodeURIComponent(src)}` : "";
  }

  function payload(clips, audio, mediaDir) {
    return {
      clips: clips.map((c, i) => ({
        path: sourcePath(c.url, mediaDir),
        trim_start: round(c.trimStart || 0),
        trim_end: round(c.trimEnd || 0),
        join: i === 0 ? "cut" : c.join || "cut",
      })),
      audio: {
        music: audio.musicOn ? audio.music || "" : "",
        volume_db: round(((audio.volume ?? 50) - 50) * 0.4, 1), // 0..100% → −20..+20 dB, 50% = mức chuẩn
        duck: Boolean(audio.duck),
        whoosh: Boolean(audio.whoosh),
        chime: Boolean(audio.chime),
        voice_lock: Boolean(audio.voiceLock),
        voice: audio.voiceLock ? audio.voice || "" : "",
      },
    };
  }

  const keep = (c) => Math.max(0, (c.duration || 0) - (c.trimStart || 0) - (c.trimEnd || 0));

  function totalSeconds(clips) {
    return round(clips.reduce((sum, c, i) => sum + keep(c) - (i > 0 && c.join === "fade" ? XFADE : 0), 0));
  }

  function clock(s) {
    const t = Math.max(0, Math.round(s || 0));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { payload, totalSeconds, clock, sourcePath, posterUrl };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const sec = (n) => `${round(n, 1).toFixed(1).replace(".", ",")}s`;
  const baseName = (s) => String(s || "").replace(/\.[^.]+$/, "");
  const toast = (msg, err) => window.EmBongUI?.showToast(msg, err);

  const st = {
    src: "row",
    rowId: "",
    clips: [],
    openTrim: new Set(),
    mediaDir: "",
    media: [],
    options: null,
    pending: null,
    busy: false,
    previewUrl: "",
    dragFrom: -1,
    pollMs: 1000,
  };
  let seq = 0;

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

  const newClip = (url, name) => ({ key: ++seq, url, name: baseName(name), duration: null, trimStart: 0, trimEnd: 0, join: "cut" });

  function rowsWithClips() {
    const rows = window.EmBongUI?.getRows() || [];
    return rows
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => (Array.isArray(r.clips) && r.clips.length > 1) || /\.(mp4|webm)$/i.test(r.mediaUrl || ""));
  }

  function rowClips(row) {
    if (Array.isArray(row.clips) && row.clips.length > 1) return row.clips.map((c) => newClip(c.url, c.filename));
    return [newClip(row.mediaUrl, row.filename || "video")];
  }

  function rowLabel(r, i) {
    const name = r.productTitle || r.streamLabel || r.productImage?.name || r.filename || "";
    return `Luồng ${i + 1}${name ? ` · ${name}` : ""}`;
  }

  // ---------- nguồn ----------
  function renderSource() {
    $("#postSrcSeg").querySelectorAll("[data-post-src]").forEach((b) => b.classList.toggle("is-active", b.dataset.postSrc === st.src));
    const sel = $("#postSrcSelect");
    if (st.src === "row") {
      const rows = rowsWithClips();
      sel.title = "Chọn luồng";
      sel.innerHTML = rows.length
        ? `<option value="">Chọn luồng…</option>` +
          rows.map(({ r, i }) => `<option value="${esc(r.id)}" ${r.id === st.rowId ? "selected" : ""}>${esc(rowLabel(r, i))}</option>`).join("")
        : `<option value="">Chưa có luồng nào có clip</option>`;
    } else {
      const vids = st.media.filter((m) => m.type === "video");
      sel.title = "Thêm video từ Thư viện";
      sel.innerHTML = vids.length
        ? `<option value="">Thêm video từ Thư viện…</option>` +
          vids.map((m) => `<option value="${esc(m.url)}">${esc(m.name)}</option>`).join("")
        : `<option value="">Thư viện chưa có video</option>`;
    }
  }

  function pickRow(id) {
    const row = (window.EmBongUI?.getRows() || []).find((r) => r.id === id);
    st.rowId = id || "";
    if (!row) return;
    st.clips = rowClips(row);
    st.openTrim.clear();
    st.previewUrl = "";
    renderAll();
  }

  function addMedia(url, name) {
    st.clips.push(newClip(url, name));
    renderAll();
  }

  // ---------- danh sách clip ----------
  function renderClips() {
    const box = $("#postClipRows");
    if (!st.clips.length) {
      box.innerHTML = `<div class="empty sm">${ic("film")}<span>Chọn luồng, thêm video từ Thư viện hoặc Nhập clip MP4.</span></div>`;
      return;
    }
    box.innerHTML = st.clips
      .map((c, i) => {
        const d = c.duration || 0;
        const open = st.openTrim.has(c.key);
        const pct = (v) => (d ? round((v / d) * 100, 2) : 0);
        const item = `
          <div class="pk-item" data-idx="${i}">
            <div class="pk-clip">
              <span class="grip" draggable="true" data-grip="${i}" title="Kéo để đổi thứ tự">${ic("grip-vertical")}</span>
              <video class="pk-thumb" src="${esc(c.url)}#t=0.5" muted preload="metadata" data-thumb="${i}"></video>
              <span class="pk-name" data-clip-play="${i}" title="${esc(c.name)} · bấm để xem">Clip ${i + 1} · ${esc(c.name)}</span>
              <span class="pk-dur" title="Còn lại sau khi cắt">${c.duration ? sec(keep(c)) : "—"}</span>
              <button class="icon-btn sm${open ? " is-on" : ""}" data-trim-toggle="${i}" title="Cắt đầu / đuôi">${ic("scissors")}</button>
              <button class="icon-btn sm danger" data-clip-remove="${i}" title="Bỏ khỏi bản dựng (không xóa file)">${ic("x")}</button>
            </div>
            <div class="trim${open ? "" : " hidden"}" data-trim-box="${i}">
              <div class="trim-bar">
                <span class="keep" style="left: ${pct(c.trimStart)}%; right: ${pct(c.trimEnd)}%"></span>
                <input type="range" min="0" max="${d}" step="0.1" value="${c.trimStart}" data-trim-start="${i}" title="Cắt đầu" ${d ? "" : "disabled"} />
                <input type="range" min="0" max="${d}" step="0.1" value="${round(d - c.trimEnd)}" data-trim-end="${i}" title="Cắt đuôi" ${d ? "" : "disabled"} />
              </div>
              <div class="trim-nums"><span>Đầu <b>${sec(c.trimStart)}</b></span><span>Đuôi <b>${sec(c.trimEnd)}</b></span></div>
            </div>
          </div>`;
        const next = st.clips[i + 1];
        const joint = next
          ? `<div class="joint"><div class="seg" role="group" title="Kiểu nối clip ${i + 1}–${i + 2}">${JOINS.map(
              ([kind, icon, t]) =>
                `<button class="seg-btn${next.join === kind ? " is-active" : ""}" data-join="${i + 1}" data-kind="${kind}" title="${t}">${ic(icon)}</button>`
            ).join("")}</div></div>`
          : "";
        return item + joint;
      })
      .join("");
  }

  function renderStats() {
    $("#postStatClips").textContent = String(st.clips.length);
    $("#postStatTime").textContent = clock(totalSeconds(st.clips));
  }

  function renderAudioChips() {
    const a = audioState();
    const music = st.options?.music.find((m) => m.id === a.music);
    const chips = [];
    if (a.musicOn && music) chips.push(`<span class="chip" title="Nhạc nền CC0">${ic("music")}${esc(music.name)}</span>`);
    if (a.whoosh || a.chime) chips.push(`<span class="chip" title="Whoosh ở mối nối · Chime ở CTA">SFX</span>`);
    if (a.voiceLock) chips.push(`<span class="chip" title="Khóa giọng OmniVoice">${ic("lock")}${esc(a.voice || "Giọng clip đầu")}</span>`);
    if ((a.musicOn && music) || a.whoosh || a.chime) chips.push(`<span class="chip" title="Chuẩn hóa độ to">−14 LUFS</span>`);
    $("#postAudioChips").innerHTML = chips.join("");
  }

  function renderAll() {
    renderClips();
    renderStats();
    if (!st.previewUrl && st.clips[0]) setPlayer(st.clips[0].url);
    if (!st.clips.length && !st.previewUrl) setPlayer("");
  }

  // ---------- âm thanh ----------
  function audioState() {
    return {
      musicOn: $("#postMusicOn").checked,
      music: $("#postMusic").value,
      volume: Number($("#postVolume").value),
      duck: $("#postDuck").checked,
      whoosh: $("#postWhoosh").checked,
      chime: $("#postChime").checked,
      voiceLock: $("#postVoiceLock").checked,
      voice: $("#postVoice").value,
    };
  }

  async function loadOptions() {
    if (st.options) return;
    try {
      st.options = await api("/flowfit/api/post/options");
    } catch (err) {
      $("#postMusic").innerHTML = `<option value="">${esc(err.message)}</option>`;
      $("#postVoice").innerHTML = `<option value="">—</option>`;
      return;
    }
    const music = st.options.music || [];
    const first = (music.find((m) => m.id === "music-funky-house") || music[0] || {}).id;
    $("#postMusic").innerHTML = music
      .map((m) => `<option value="${esc(m.id)}" ${m.id === first ? "selected" : ""}>${esc(m.name)} · ${clock(m.duration)}</option>`)
      .join("");
    $("#postVoice").innerHTML =
      `<option value="">Giọng clip đầu</option>` + (st.options.voices || []).map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
    renderAudioChips();
  }

  let listen = null;
  function playSample(url, btn) {
    const same = listen && listen.dataset.url === url && !listen.paused;
    if (listen) listen.pause();
    document.querySelectorAll("#postAudio .icon-btn.is-on").forEach((b) => b.classList.remove("is-on"));
    if (same || !url) return;
    listen = new Audio(url);
    listen.dataset.url = url;
    btn.classList.add("is-on");
    listen.addEventListener("ended", () => btn.classList.remove("is-on"));
    listen.play().catch((err) => toast(`Không phát được: ${err.message}`, true));
  }

  // ---------- xem trước ----------
  function setPlayer(url) {
    const v = $("#postPlayer");
    if ((v.getAttribute("src") || "") === url) return;
    v.pause();
    if (url) v.setAttribute("src", url);
    else v.removeAttribute("src");
    v.load();
    $("#postPlayerNow").textContent = "0:00";
    $("#postPlayerBar").style.width = "0%";
  }

  function showJob(text, progress, fail = false) {
    const box = $("#postJob");
    box.classList.remove("hidden");
    box.classList.toggle("is-fail", fail);
    $("#postJobText").textContent = text;
    $("#postJobBar").style.width = `${Math.round((progress || 0) * 100)}%`;
  }

  function setBusy(busy) {
    st.busy = busy;
    for (const id of ["#btnPostPreview", "#btnPostExport"]) {
      $(id).disabled = busy;
      $(id).classList.toggle("is-busy", busy);
    }
  }

  // ---------- dựng ----------
  async function render(save) {
    if (st.busy) return;
    if (!st.clips.length) return toast("Chưa có clip để ghép", true);
    if (st.clips.some((c) => !c.duration)) return toast("Đang đọc thời lượng clip, thử lại sau giây lát", true);
    setBusy(true);
    showJob("Gửi job dựng…", 0);
    try {
      if (!st.mediaDir) st.mediaDir = (await api("/admin/status")).media_dir || "";
      const body = payload(st.clips, audioState(), st.mediaDir);
      const { id } = await api("/flowfit/api/post/render", { method: "POST", body });
      let job = { status: "queued", stage: "Chờ", progress: 0 };
      while (!["done", "failed"].includes(job.status)) {
        await new Promise((r) => setTimeout(r, st.pollMs));
        job = await api(`/flowfit/api/post/render/${encodeURIComponent(id)}`);
        showJob(`${job.stage || "Đang dựng"} · ${Math.round((job.progress || 0) * 100)}%`, job.progress);
      }
      if (job.status === "failed") throw new Error(job.error || "Dựng video lỗi");
      const url = `/flowfit${job.file}`;
      st.previewUrl = url;
      setPlayer(url);
      if (!save) {
        showJob("Bản xem thử xong · chưa lưu", 1);
        return;
      }
      showJob("Lưu vào Thư viện…", 1);
      const blob = await (await fetch(url)).blob();
      const d = new Date();
      const p2 = (n) => String(n).padStart(2, "0");
      const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
      const res = await fetch(`/admin/media/upload?name=${encodeURIComponent(`hau-ky-${stamp}.mp4`)}`, { method: "POST", body: blob });
      const saved = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(saved.error?.message || `HTTP ${res.status}`);
      showJob(`Đã lưu vào Thư viện: ${saved.name}`, 1);
      toast(`Đã xuất ${saved.name} vào Thư viện`);
    } catch (err) {
      showJob(err.message, 0, true);
      toast(`Hậu kỳ: ${err.message}`, true);
    } finally {
      setBusy(false);
    }
  }

  async function upload(f) {
    const res = await fetch(`/admin/media/upload?name=${encodeURIComponent(f.name)}`, { method: "POST", body: f });
    const saved = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(saved.error?.message || `HTTP ${res.status}`);
    return saved;
  }

  async function importFiles(files) {
    for (const f of files) {
      try {
        const saved = await upload(f);
        addMedia(saved.url, saved.name);
      } catch (err) {
        toast(`Không nhập được ${f.name}: ${err.message}`, true);
      }
    }
  }

  // ---------- mở tab ----------
  async function show() {
    try {
      const [status, media] = await Promise.all([api("/admin/status"), api("/admin/media")]);
      st.mediaDir = status.media_dir || "";
      st.media = media.media || [];
    } catch {
      // vẫn mở tab; báo lỗi khi bấm Xuất
    }
    const p = st.pending;
    st.pending = null;
    if (p?.rowId) {
      st.src = "row";
      pickRow(p.rowId);
    } else if (p?.media) {
      st.src = "media";
      addMedia(p.media.url, p.media.name);
    } else if (st.src === "row" && !st.rowId && !st.clips.length) {
      const first = rowsWithClips()[0];
      if (first) pickRow(first.r.id);
    }
    renderSource();
    renderAll();
    loadOptions();
  }

  function open(source) {
    st.pending = source;
    window.PostAgent?.manual(); // Sản xuất / Thư viện gửi clip sang: mở giao diện dựng tay như trước
  }

  // ---------- sự kiện ----------
  function bind() {
    $("#postSrcSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-post-src]");
      if (!b) return;
      st.src = b.dataset.postSrc;
      renderSource();
    });
    $("#postSrcSelect").addEventListener("change", (e) => {
      const v = e.target.value;
      if (!v) return;
      if (st.src === "row") pickRow(v);
      else {
        const m = st.media.find((x) => x.url === v);
        addMedia(v, m ? m.name : v);
        e.target.value = "";
      }
    });
    $("#btnPostImport").addEventListener("click", () => $("#postImportInput").click());
    $("#postImportInput").addEventListener("change", async (e) => {
      await importFiles([...e.target.files]);
      e.target.value = "";
    });

    const box = $("#postClipRows");
    box.addEventListener("click", (e) => {
      const t = e.target;
      const trim = t.closest("[data-trim-toggle]");
      const rm = t.closest("[data-clip-remove]");
      const join = t.closest("[data-join]");
      const play = t.closest("[data-clip-play]");
      if (trim) {
        const c = st.clips[Number(trim.dataset.trimToggle)];
        st.openTrim.has(c.key) ? st.openTrim.delete(c.key) : st.openTrim.add(c.key);
        renderClips();
      } else if (rm) {
        st.clips.splice(Number(rm.dataset.clipRemove), 1);
        renderAll();
      } else if (join) {
        st.clips[Number(join.dataset.join)].join = join.dataset.kind;
        renderClips();
        renderStats();
      } else if (play) {
        st.previewUrl = "";
        setPlayer(st.clips[Number(play.dataset.clipPlay)].url);
      }
    });
    box.addEventListener("input", (e) => {
      const t = e.target;
      const i = Number(t.dataset.trimStart ?? t.dataset.trimEnd);
      const c = st.clips[i];
      if (!c || !c.duration) return;
      const v = Number(t.value);
      if (t.dataset.trimStart !== undefined) c.trimStart = round(Math.min(v, c.duration - c.trimEnd - MIN_KEEP), 1);
      else c.trimEnd = round(Math.min(c.duration - v, c.duration - c.trimStart - MIN_KEEP), 1);
      c.trimStart = Math.max(0, c.trimStart);
      c.trimEnd = Math.max(0, c.trimEnd);
      const item = t.closest(".pk-item");
      if (t.dataset.trimStart !== undefined) t.value = c.trimStart;
      else t.value = round(c.duration - c.trimEnd);
      const k = item.querySelector(".keep");
      k.style.left = `${round((c.trimStart / c.duration) * 100, 2)}%`;
      k.style.right = `${round((c.trimEnd / c.duration) * 100, 2)}%`;
      const nums = item.querySelectorAll(".trim-nums b");
      nums[0].textContent = sec(c.trimStart);
      nums[1].textContent = sec(c.trimEnd);
      item.querySelector(".pk-dur").textContent = sec(keep(c));
      renderStats();
    });
    // loadedmetadata không nổi bọt: bắt ở pha capture
    box.addEventListener(
      "loadedmetadata",
      (e) => {
        const i = e.target.dataset?.thumb;
        const c = i !== undefined && st.clips[Number(i)];
        if (!c || c.duration || !Number.isFinite(e.target.duration)) return;
        c.duration = round(e.target.duration, 2);
        renderClips();
        renderStats();
      },
      true
    );
    box.addEventListener("dragstart", (e) => {
      const g = e.target.closest?.("[data-grip]");
      if (!g) return;
      st.dragFrom = Number(g.dataset.grip);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(st.dragFrom));
      g.closest(".pk-item").classList.add("is-drag");
    });
    box.addEventListener("dragover", (e) => {
      const item = e.target.closest?.(".pk-item");
      if (!item || st.dragFrom < 0) return;
      e.preventDefault();
      box.querySelectorAll(".is-over").forEach((x) => x.classList.remove("is-over"));
      item.classList.add("is-over");
    });
    box.addEventListener("drop", (e) => {
      const item = e.target.closest?.(".pk-item");
      if (!item || st.dragFrom < 0) return;
      e.preventDefault();
      const to = Number(item.dataset.idx);
      const [moved] = st.clips.splice(st.dragFrom, 1);
      st.clips.splice(to, 0, moved);
      st.dragFrom = -1;
      renderAll();
    });
    box.addEventListener("dragend", () => {
      st.dragFrom = -1;
      box.querySelectorAll(".is-drag, .is-over").forEach((x) => x.classList.remove("is-drag", "is-over"));
    });

    $("#postAudio").addEventListener("change", renderAudioChips);
    $("#postVolume").addEventListener("input", (e) => ($("#postVolumeText").textContent = `${e.target.value}%`));
    $("#btnPostMusicPlay").addEventListener("click", (e) => {
      const id = $("#postMusic").value;
      playSample(id ? `/flowfit/api/post/music/${encodeURIComponent(id)}` : "", e.currentTarget);
    });
    $("#btnPostVoicePlay").addEventListener("click", (e) => {
      const v = $("#postVoice").value;
      if (!v) return toast("Giọng clip đầu: nghe trong clip 1");
      playSample(`/flowfit/api/post/voice/${encodeURIComponent(v)}`, e.currentTarget);
    });

    const player = $("#postPlayer");
    $("#btnPostPlay").addEventListener("click", () => {
      if (!player.getAttribute("src")) return;
      player.paused ? player.play().catch(() => {}) : player.pause();
    });
    player.addEventListener("click", () => player.pause());
    player.addEventListener("play", () => player.parentElement.classList.add("is-playing"));
    player.addEventListener("pause", () => player.parentElement.classList.remove("is-playing"));
    player.addEventListener("loadedmetadata", () => ($("#postPlayerEnd").textContent = clock(player.duration)));
    player.addEventListener("timeupdate", () => {
      $("#postPlayerNow").textContent = clock(player.currentTime);
      $("#postPlayerBar").style.width = player.duration ? `${(player.currentTime / player.duration) * 100}%` : "0%";
    });

    $("#btnPostPreview").addEventListener("click", () => render(false));
    $("#btnPostExport").addEventListener("click", () => render(true));
  }

  // post-agent.js (màn agent dựng) dùng chung cách lấy nguồn: luồng, clip của luồng, nhập file.
  window.PostView = { show, open, state: st, sourcePath, posterUrl, rowsWithClips, rowClips, rowLabel, upload };
  document.addEventListener("DOMContentLoaded", () => {
    if (!$("#view-post") || !$("#postClipRows")) return;
    bind();
    renderAll();
  });
})();
