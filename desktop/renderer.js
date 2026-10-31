"use strict";

(() => {
  const state = {
    status: null,
    accounts: [],
    batchRows: [],
    media: [],
    tasks: [],
    logs: [],
    zoom: Number(localStorage.getItem("embong_zoom") || 100),
    theme: localStorage.getItem("embong_theme") || "light",
    pendingImageRowId: null,
    pendingCharacterTarget: null, // "bulk" | "script" | rowId
    pendingProductTarget: null, // "bulk" | "script" | rowId
    bulkCharacterImage: null,
    bulkProductImage: null,
    bulkProductImages: [],
    scriptCharacterImage: null,
    scriptProductImage: null,
    scriptProductImages: [],
    batchRunning: false,
  };

  const DURATION_OPTIONS = ["5s", "6s", "8s", "10s", "15s", "20s", "30s", "40s", "50s", "60s"];
  const QUALITY_OPTIONS = ["1K", "2K", "4K"];

  const DEFAULT_FIXED_VIDEO_PROMPT =
    "Khung hình dọc 9:16. Nhà xưởng công nghiệp rộng, trần cao, mái và tường tôn xám, dầm thép tối màu, sàn bê tông. Chuyển động camera mượt mà quay cận cảnh và xoay quanh sản phẩm trong không gian nhà xưởng công nghiệp sáng rõ, giữ nguyên thiết kế và chi tiết sản phẩm mẫu đính kèm, chất lượng 4K sắc nét.";

  function $(sel) {
    return document.querySelector(sel);
  }

  function $all(sel) {
    return Array.from(document.querySelectorAll(sel));
  }

  const ic = (name, cls = "") => `<i data-lucide="${name}"${cls ? ` class="${cls}"` : ""}></i>`;

  function setBtnText(btn, text) {
    if (!btn) return;
    const lbl = btn.querySelector(".lbl");
    if (lbl) lbl.textContent = text;
    else if (btn.querySelector("svg, i.lucide, i[data-lucide]")) btn.title = text;
    else btn.textContent = text;
    btn.classList.toggle("is-busy", Boolean(btn.disabled));
  }

  function showToast(msg, isError = false) {
    const container = $("#toastContainer");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `toast${isError ? " error" : ""}`;
    el.innerHTML = `${ic(isError ? "circle-alert" : "circle-check")}<span></span>`;
    el.querySelector("span").textContent = String(msg)
      .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{20E3}]/gu, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3800);
  }

  async function api(url, options = {}) {
    const opts = {
      method: options.method || "GET",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    };
    if (options.body !== undefined) {
      opts.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    }
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error?.message || data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function uid() {
    return "row_" + Math.random().toString(36).slice(2, 10);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatTimeAgo(tsSec) {
    if (!tsSec) return "Chưa từng";
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(tsSec));
    if (diff < 60) return `${diff}s trước`;
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    return `${Math.floor(diff / 86400)} ngày trước`;
  }

  function getFixedVideoPrompt() {
    const el = $("#bulkVideoPromptsInput");
    return String(el ? el.value : localStorage.getItem("embong_fixed_video_prompt") || "").trim();
  }

  function initAudioControls() {
    const sel = $("#bulkAudioSelect");
    const input = $("#bulkDialogueInput");
    if (!sel || !input) return;
    const savedMode = localStorage.getItem("embong_audio_mode");
    sel.value = ["on", "nodialogue", "off"].includes(savedMode) ? savedMode : "on";
    input.value = localStorage.getItem("embong_dialogue") || "";
    const apply = () => sel.closest(".audio-row")?.classList.toggle("is-off", sel.value !== "on");
    apply();
    const stitch = $("#bulkMuseStitchCheck");
    if (stitch) {
      stitch.checked = localStorage.getItem("embong_muse_stitch") !== "0";
      stitch.addEventListener("change", () => localStorage.setItem("embong_muse_stitch", stitch.checked ? "1" : "0"));
    }
    sel.addEventListener("change", () => {
      localStorage.setItem("embong_audio_mode", sel.value);
      apply();
    });
    input.addEventListener("input", () => localStorage.setItem("embong_dialogue", input.value));
  }

  function initFixedPrompts() {
    const savedVid = localStorage.getItem("embong_fixed_video_prompt");
    const vidPrompt = savedVid && savedVid.trim() ? savedVid : DEFAULT_FIXED_VIDEO_PROMPT;

    if ($("#bulkVideoPromptsInput")) {
      $("#bulkVideoPromptsInput").value = vidPrompt;
    }
    if (!savedVid) {
      localStorage.setItem("embong_fixed_video_prompt", vidPrompt);
    }
  }

  const activeClientRowIds = new Set();

  function syncProductChipsFromRows() {
    const prodList = [];
    state.batchRows.forEach((r, idx) => {
      r.streamIndex = idx + 1;
      if (!r.streamId) r.streamId = `stream_${r.id}`;
      const shortName = r.productImage?.name
        ? r.productImage.name.replace(/\.[^.]+$/, "").slice(0, 14)
        : "";
      r.streamLabel = r.productImage
        ? `Luồng SP #${idx + 1}${shortName ? ` (${shortName})` : ""}`
        : `Luồng Video #${idx + 1}`;
      if (r.productImage && (r.productImage.b64 || r.productImage.dataUrl)) {
        prodList.push({
          ...r.productImage,
          id: r.streamId,
          rowId: r.id,
          streamIndex: idx + 1,
        });
      }
    });
    state.bulkProductImages = prodList;
    state.bulkProductImage = prodList[0] || null;
  }

  function renderProductChips() {
    syncProductChipsFromRows();
    const bulkBox = $("#bulkProductListBox");
    const bulkClearBtn = $("#btnClearBulkProduct");
    const badge = $("#bulkProductCountBadge");
    const bulkList = state.bulkProductImages || [];
    const totalRows = state.batchRows.length;

    if (badge) {
      const spCount = bulkList.length;
      badge.textContent = `${spCount} SP · ${totalRows || spCount} luồng`;
    }
    if (bulkClearBtn) {
      bulkClearBtn.style.display = bulkList.length > 0 || totalRows > 0 ? "inline-flex" : "none";
    }
    if (bulkBox) {
      bulkBox.innerHTML = bulkList
        .map(
          (p, i) => `
          <span class="product-chip" title="Luồng SP #${p.streamIndex || i + 1}: ${escapeHtml(p.name)}">
            <img src="${p.dataUrl}" alt="" />
            <span>SP#${p.streamIndex || i + 1}</span>
            <button type="button" class="product-chip-remove" data-remove-bulk-row="${escapeHtml(p.rowId || "")}" data-remove-bulk-prod="${i}" title="Bỏ luồng SP #${p.streamIndex || i + 1}">${ic("x")}</button>
          </span>`
        )
        .join("");
    }

    const scriptBox = $("#scriptProductListBox");
    const scriptClearBtn = $("#btnClearScriptProduct");
    const scriptList = state.scriptProductImages || [];
    state.scriptProductImage = scriptList[0] || null;

    if (scriptClearBtn) {
      scriptClearBtn.style.display = scriptList.length > 0 ? "inline-flex" : "none";
    }
    if (scriptBox) {
      scriptBox.innerHTML = scriptList
        .map(
          (p, i) => `
          <span class="product-chip" title="Luồng SP #${i + 1}: ${escapeHtml(p.name)}">
            <img src="${p.dataUrl}" alt="" />
            <span>SP#${i + 1}</span>
            <button type="button" class="product-chip-remove" data-remove-script-prod="${i}" title="Bỏ SP #${i + 1}">${ic("x")}</button>
          </span>`
        )
        .join("");
    }
  }

  /**
   * Updates non-running rows in place when bulk settings (Prompt, Aspect Ratio, Duration, Quality, Account, Character) change,
   * WITHOUT ever deleting or overwriting existing streams in `state.batchRows`.
   */
  function syncStreamsFromProducts({ preserveFinished = true, clearIfEmpty = false } = {}) {
    const fixedVidPrompt = getFixedVideoPrompt() || DEFAULT_FIXED_VIDEO_PROMPT;
    const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
    const duration = $("#bulkDurationSelect")?.value || "20s";
    const quality = $("#bulkQualitySelect")?.value || "4K";
    const accountId = $("#bulkAccountSelect")?.value || "";
    const accObj = state.accounts.find((a) => a.id === accountId);
    const accountName = accObj ? accObj.name : "";
    const charImg = state.bulkCharacterImage;

    if (clearIfEmpty && state.batchRows.length === 0) {
      scheduleSaveBatchRows();
      renderBatchTable();
      return;
    }

    for (const r of state.batchRows) {
      const isBusyOrDone =
        r.status === "running" ||
        activeClientRowIds.has(r.id) ||
        (preserveFinished && r.status === "done");
      if (!isBusyOrDone) {
        r.prompt = fixedVidPrompt;
        delete r.clipPlan; // prompt cố định thay storyboard cũ
        delete r.sensitive;
        r.aspectRatio = aspectRatio;
        r.duration = duration;
        r.quality = quality;
        if (accountId !== undefined) {
          r.accountId = accountId;
          if (accountName) r.accountName = accountName;
        }
        if (charImg) {
          r.characterImage = { ...charImg };
        }
      }
    }

    const totalStreams = state.batchRows.length;
    if (totalStreams > 0) {
      const concSel = $("#bulkConcurrencySelect");
      if (concSel) {
        const targetConc = String(Math.min(8, Math.max(1, totalStreams)));
        if (Array.from(concSel.options).some((o) => o.value === targetConc)) {
          concSel.value = targetConc;
        }
      }
      if ($("#promptStreamCountInput")) {
        $("#promptStreamCountInput").value = String(totalStreams);
      }
    }

    renderProductChips();
    scheduleSaveBatchRows();
    renderBatchTable();
  }

  function createStreamsFromPrompt(requestedCount) {
    const fixedVidPrompt = getFixedVideoPrompt() || DEFAULT_FIXED_VIDEO_PROMPT;
    if (!fixedVidPrompt.trim()) {
      showToast("Vui lòng nhập nội dung Prompt Tạo Video trước khi tạo luồng!", true);
      $("#bulkVideoPromptsInput")?.focus();
      return;
    }

    const countInputVal = Number($("#promptStreamCountInput")?.value || 3);
    const targetCount = Math.max(
      1,
      Math.min(20, Number(requestedCount || countInputVal || 3))
    );
    const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
    const duration = $("#bulkDurationSelect")?.value || "20s";
    const quality = $("#bulkQualitySelect")?.value || "4K";
    const accountId = $("#bulkAccountSelect")?.value || "";
    const charImg = state.bulkCharacterImage;

    // Keep all existing rows intact; if fewer than targetCount, append additional rows to reach targetCount
    // (or if existing rows exist and user explicitly clicks "+ Tạo Luồng từ Prompt", update idle rows' prompt and add up to targetCount)
    for (const r of state.batchRows) {
      if (r.status !== "running" && !activeClientRowIds.has(r.id) && r.status !== "done") {
        r.prompt = fixedVidPrompt;
        delete r.clipPlan; // prompt cố định thay storyboard cũ
        delete r.sensitive;
        r.aspectRatio = aspectRatio;
        r.duration = duration;
        r.quality = quality;
        if (charImg) r.characterImage = { ...charImg };
        if (accountId) r.accountId = accountId;
      }
    }

    const needed =
      state.batchRows.length === 0
        ? targetCount
        : Math.max(0, targetCount - state.batchRows.length);
    const toAdd = needed > 0 ? needed : requestedCount ? Number(requestedCount) : 0;

    for (let i = 0; i < toAdd; i += 1) {
      const streamIndex = state.batchRows.length + 1;
      const rowId = uid();
      const streamId = `stream_vid_${streamIndex}_${rowId}`;
      state.batchRows.push({
        id: rowId,
        selected: true,
        mode: "video",
        stepOrder: 1,
        streamIndex,
        streamId,
        streamLabel: `Luồng Video #${streamIndex}`,
        prompt: fixedVidPrompt,
        aspectRatio,
        duration,
        quality,
        characterImage: charImg ? { ...charImg } : null,
        productImage: null,
        referenceImage: null,
        accountId,
        accountName: "",
        status: "idle",
        error: "",
        mediaUrl: "",
        filename: "",
      });
    }

    const totalStreams = state.batchRows.length;
    const concSel = $("#bulkConcurrencySelect");
    if (concSel) {
      const targetConc = String(Math.min(8, Math.max(1, totalStreams)));
      if (Array.from(concSel.options).some((o) => o.value === targetConc)) {
        concSel.value = targetConc;
      }
    }
    if ($("#promptStreamCountInput")) {
      $("#promptStreamCountInput").value = String(totalStreams);
    }

    renderProductChips();
    saveBatchRows();
    renderBatchTable();
    showToast(
      `🎬 Đã sẵn sàng ${totalStreams} Luồng Video từ Prompt cố định!`
    );
  }

  // Một luồng video mới theo Thiết lập hiện tại (Tỉ lệ, Thời lượng, Chất lượng, Tài khoản, Nhân vật).
  function pushStreamRow(prompt) {
    const charImg = state.bulkCharacterImage;
    const streamIndex = state.batchRows.length + 1;
    const rowId = uid();
    const row = {
      id: rowId,
      selected: true,
      mode: "video",
      stepOrder: 1,
      streamIndex,
      streamId: `stream_vid_${streamIndex}_${rowId}`,
      streamLabel: `Luồng Video #${streamIndex}`,
      prompt,
      aspectRatio: $("#bulkAspectSelect")?.value || "9:16",
      duration: $("#bulkDurationSelect")?.value || "20s",
      quality: $("#bulkQualitySelect")?.value || "4K",
      characterImage: charImg ? { ...charImg } : null,
      productImage: null,
      referenceImage: null,
      accountId: $("#bulkAccountSelect")?.value || "",
      accountName: "",
      status: "idle",
      error: "",
      mediaUrl: "",
      filename: "",
    };
    state.batchRows.push(row);
    return row;
  }

  function addOneStreamFromPrompt() {
    const fixedVidPrompt = getFixedVideoPrompt() || DEFAULT_FIXED_VIDEO_PROMPT;
    const { streamIndex } = pushStreamRow(fixedVidPrompt);

    const concSel = $("#bulkConcurrencySelect");
    if (concSel) {
      const targetConc = String(Math.min(8, Math.max(1, state.batchRows.length)));
      if (Array.from(concSel.options).some((o) => o.value === targetConc)) {
        concSel.value = targetConc;
      }
    }
    if ($("#promptStreamCountInput")) {
      $("#promptStreamCountInput").value = String(state.batchRows.length);
    }

    renderProductChips();
    saveBatchRows();
    renderBatchTable();
    showToast(`➕ Đã thêm Luồng Video #${streamIndex} vào bảng!`);
  }

  // Đạo diễn AI: chạy 1 luồng theo storyboard. Dùng lại luồng của ảnh SP đã viết storyboard nếu còn rảnh,
  // không thì thêm luồng mới mang ảnh SP đó, rồi gửi clipPlan (mỗi clip một prompt + thoại).
  function runPlannedRow({ prompt, clipPlan, duration, productRowId, sensitive }) {
    const free = (r) => r.status !== "running" && r.status !== "done" && !activeClientRowIds.has(r.id);
    const source = state.batchRows.find((r) => r.id === productRowId);
    let row = source && free(source) ? source : null;
    if (!row) {
      row = pushStreamRow(prompt);
      if (source?.productImage) row.productImage = { ...source.productImage };
    }
    Object.assign(row, {
      prompt,
      clipPlan,
      selected: true,
      aspectRatio: $("#bulkAspectSelect")?.value || "9:16",
      duration: duration || $("#bulkDurationSelect")?.value || "20s",
      quality: $("#bulkQualitySelect")?.value || "4K",
      accountId: $("#bulkAccountSelect")?.value || "",
    });
    if (sensitive) row.sensitive = true; // Chế độ nhạy cảm (#122) lúc viết storyboard, lưu theo luồng
    else delete row.sensitive;
    if (state.bulkCharacterImage) row.characterImage = { ...state.bulkCharacterImage };
    renderProductChips();
    saveBatchRows();
    renderBatchTable();
    showToast(`Chạy ${row.streamLabel} theo storyboard ${clipPlan.length} clip`);
    return runSingleRow(row);
  }

  // Trợ lý · Tạo luồng (assets/script-ai.js): ảnh KOL + SP của phiên vào ô ảnh Sản xuất.
  // SP đã có dòng (cùng ảnh) thì dùng lại dòng đó; trả id dòng theo thứ tự SP.
  function addSessionImages({ character, products = [] }) {
    if (character) {
      state.bulkCharacterImage = { ...character };
      if ($("#bulkCharacterThumb")) $("#bulkCharacterThumb").src = character.dataUrl;
      if ($("#bulkCharacterName")) $("#bulkCharacterName").textContent = character.name;
      if ($("#bulkCharacterPreviewBox")) $("#bulkCharacterPreviewBox").style.display = "inline-flex";
    }
    const ids = products.map((p) => {
      const same = state.batchRows.find((r) => r.productImage?.dataUrl === p.dataUrl);
      if (same) return same.id;
      const row = pushStreamRow(getFixedVideoPrompt() || DEFAULT_FIXED_VIDEO_PROMPT);
      row.productImage = { ...p, id: row.streamId };
      return row.id;
    });
    renderProductChips();
    saveBatchRows();
    renderBatchTable();
    return ids;
  }

  // Tạo ảnh (assets/image-gen.js) · Dùng cho Sản xuất: ảnh Kho gắn vào ô `slot` (characterImage / productImage /
  // referenceImage) của luồng đang chọn chưa chạy, mỗi ảnh một luồng theo thứ tự; thiếu luồng thì thêm luồng mới.
  function attachImages(images, slot) {
    const free = state.batchRows.filter((r) => r.selected && r.status !== "running" && !activeClientRowIds.has(r.id));
    const rows = images.map((img, i) => {
      const row = free[i] || pushStreamRow(getFixedVideoPrompt() || DEFAULT_FIXED_VIDEO_PROMPT);
      row[slot] = slot === "productImage" ? { ...img, id: row.streamId } : { ...img };
      return row;
    });
    renderProductChips();
    saveBatchRows();
    renderBatchTable();
    switchView("batch");
    return rows.map((r) => r.streamLabel);
  }

  // Ảnh Nhân vật cố định cho mọi luồng chưa chạy: tải từ máy, hoặc chọn KOL từ thư viện (assets/kol.js, #157)
  function setBulkCharacter(imgObj, label) {
    state.bulkCharacterImage = imgObj;
    if ($("#bulkCharacterThumb")) $("#bulkCharacterThumb").src = imgObj.dataUrl;
    if ($("#bulkCharacterName")) $("#bulkCharacterName").textContent = label || imgObj.name;
    if ($("#bulkCharacterPreviewBox")) $("#bulkCharacterPreviewBox").style.display = "inline-flex";
    for (const r of state.batchRows) {
      if (r.status !== "running" && r.status !== "done") {
        r.characterImage = { ...imgObj };
      }
    }
    saveBatchRows();
    renderBatchTable();
    showToast(`Đã gắn ảnh Nhân vật cố định [${label || imgObj.name}] cho mọi Luồng Video`);
  }

  function sortBatchRowsByStream() {
    state.batchRows = state.batchRows.filter((r) => r.mode !== "image");
    state.batchRows.forEach((r, idx) => {
      r.mode = "video";
      r.stepOrder = 1;
      r.streamIndex = idx + 1;
      if (!r.streamId) r.streamId = `stream_${r.id}`;
      const shortName = r.productImage?.name
        ? r.productImage.name.replace(/\.[^.]+$/, "").slice(0, 14)
        : "";
      r.streamLabel = r.productImage
        ? `Luồng SP #${idx + 1}${shortName ? ` (${shortName})` : ""}`
        : `Luồng Video #${idx + 1}`;
    });
  }

  // ==================== THEME & ZOOM ====================
  function applyTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem("embong_theme", state.theme);
    const icon = $("#themeIcon");
    const label = $("#themeLabel");
    if (state.theme === "dark") {
      if (icon) icon.innerHTML = ic("sun");
      if (label) label.textContent = "Chuyển giao diện Sáng";
    } else {
      if (icon) icon.innerHTML = ic("moon");
      if (label) label.textContent = "Chuyển giao diện Tối";
    }
  }

  function applyZoom(zoomVal) {
    state.zoom = Math.min(140, Math.max(65, Math.round(Number(zoomVal) || 100)));
    localStorage.setItem("embong_zoom", String(state.zoom));
    const factor = state.zoom / 100;

    if (window.embongDesktop && typeof window.embongDesktop.setZoomFactor === "function") {
      // Native Electron full-window zoom: scales 100vw & 100vh edge-to-edge without gaps or clipping
      document.body.style.zoom = "";
      document.documentElement.style.setProperty("--app-zoom", "1");
      window.embongDesktop.setZoomFactor(factor);
    } else {
      // Browser fallback: scale both body zoom and inverse viewport calc(--app-zoom)
      document.documentElement.style.setProperty("--app-zoom", String(factor));
      document.body.style.zoom = `${state.zoom}%`;
    }

    const txt = $("#zoomValueText");
    if (txt) txt.textContent = `${state.zoom}%`;
  }

  function updateChromeVisibilityButtons(isVisible) {
    const hidden = isVisible === false;
    [
      ["#btnShowChromeWindow", !hidden],
      ["#btnSideShowChrome", !hidden],
      ["#btnHideChromeWindow", hidden],
      ["#btnSideHideChrome", hidden],
    ].forEach(([sel, active]) => {
      const el = $(sel);
      if (!el) return;
      el.classList.toggle("is-active", active);
      el.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function buildCompactRunningBadgeParts(row) {
    const pct = Math.min(99, Math.max(5, Number(row.progressPct) || 15));
    const rawTxt = String(row.progressText || "Đang xử lý trên Chrome...");
    const secMatch = rawTxt.match(/\((\d+s)\)/);
    const elapsedPart = secMatch ? ` (${secMatch[1]})` : "";

    let shortLabel = "Đang tạo";
    if (/mở cửa sổ|nạp cookie|kết nối/i.test(rawTxt)) shortLabel = "Mở Chrome";
    else if (/tải.*ảnh|tham chiếu|upload/i.test(rawTxt)) shortLabel = "Nạp ảnh";
    else if (/gửi lệnh|nhập prompt/i.test(rawTxt)) shortLabel = "Gửi lệnh";
    else if (/ghép|stitch|ffmpeg|nối/i.test(rawTxt)) shortLabel = "Ghép video";
    else if (/tải file|lưu|hoàn chỉnh về máy/i.test(rawTxt)) shortLabel = "Tải MP4";
    else if (/phân cảnh|render|tạo video/i.test(rawTxt)) shortLabel = "Tạo cảnh";

    return {
      pct,
      shortText: `${pct}% · ${shortLabel}${elapsedPart}`,
      fullTitle: `${pct}% — ${rawTxt}`,
    };
  }

  // ==================== NAVIGATION ====================
  function switchView(viewName) {
    $all(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    $all(".view-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `view-${viewName}`);
    });
    if (viewName === "media") loadMedia();
    if (viewName === "tasks") loadTasksAndLogs();
    if (viewName === "accounts") {
      loadAccounts();
      loadAiAccounts();
      window.CodexProfiles?.show(); // #205: hồ sơ Codex tạo ảnh
    }
    if (viewName === "api") loadAiModels();
    if (viewName === "post") {
      window.PostAgent?.show();
      window.PostView?.show();
    }
    if (viewName === "image") window.ImageGen?.show();
    if (viewName === "kol") window.KolView?.show();
    if (viewName === "skills") window.SkillsView?.show();
    if (viewName === "publish" || viewName === "api") window.PublishView?.show();
  }

  // Dòng "AI agy" ở khối Hệ thống: chỉ hiện khi server có /admin/ai/proxy.
  async function loadAgyLine() {
    const line = $("#sideAgyLine");
    if (!line) return;
    try {
      const [proxy, acc] = await Promise.all([
        api("/admin/ai/proxy"),
        api("/admin/ai/accounts").catch(() => ({ accounts: [] })),
      ]);
      const ready = proxy.ready || {};
      const total = (acc.accounts || []).length;
      $("#sideAgyDot").classList.toggle("on", Boolean(proxy.on));
      $("#sideAgyReady").textContent = `${ready.gemini || 0}/${total}`;
      line.title = `Antigravity · proxy ${proxy.on ? "bật" : "tắt"} · sẵn sàng Gemini ${ready.gemini || 0}/${total} · Claude ${ready.claude || 0}/${total}`;
      line.classList.remove("hidden");
    } catch {
      line.classList.add("hidden");
    }
  }

  // ==================== TÀI KHOẢN AI AGY ====================
  const aiOpenRows = new Set();
  let aiProxyOn = false;

  // Mức còn lại thấp hơn của 5h / tuần đã biết; null khi Google không trả nhóm / khung nào.
  // Gemini và Claude cùng dạng nhóm (server đọc dữ liệu Gemini cũ thành nhóm).
  function aiQuotaMin(q) {
    if (!q) return null;
    const vals = ["5h", "weekly"].map((w) => q[w] && q[w].remaining).filter((v) => v != null);
    return vals.length ? Math.min(...vals) : null;
  }

  function aiTime(iso) {
    const d = new Date(iso || "");
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }

  function aiResetAt(q) {
    const slot = q && ["5h", "weekly"].map((w) => q[w]).find((x) => x && x.remaining === 0 && x.reset);
    return slot ? aiTime(slot.reset) : "";
  }

  function aiQuotaBar(q, name, models) {
    const v = aiQuotaMin(q);
    if (v == null) {
      return `<span class="qb off" title="${name}: không giới hạn / chưa rõ"><span class="bar"></span><span class="v">—</span></span>`;
    }
    const pct = (w) => (q[w] && q[w].remaining != null ? `${q[w].remaining}%` : "—");
    const cls = v === 0 ? "zero" : v < 20 ? "low" : "";
    const tip = q.source === "models"
      ? `${name} còn: ${Object.entries(models || {}).filter(([m]) => /^gemini-/i.test(m)).map(([m, p]) => `${m} ${p}%`).join(" · ") || `${v}%`}`
      : `${name} còn: 5 giờ ${pct("5h")} · tuần ${pct("weekly")}`;
    return `<span class="qb" title="${escapeHtml(tip)}"><span class="bar"><i class="${cls}" style="width:${v}%"></i></span><span class="v ${cls}">${Math.round(v)}%</span></span>`;
  }

  function aiBadge(acc) {
    const q = acc.quota || {};
    const err = escapeHtml(acc.lastError || "");
    const badges = {
      LIVE: `<span class="badge badge-ok">LIVE</span>`,
      PAUSED: `<span class="badge badge-idle">Tạm dừng</span>`,
      DIE: `<span class="badge badge-fail" title="${err}">DIE</span>`,
      NO_LICENSE: `<span class="badge badge-fail" title="${err}">Hết license</span>`,
    };
    if (acc.status === "LIVE") {
      for (const [g, label, other] of [["claude", "Claude", "Gemini"], ["gemini", "Gemini", "Claude"]]) {
        if (aiQuotaMin(q[g]) === 0) {
          const at = aiResetAt(q[g]);
          return `<span class="badge badge-warn" title="Hết quota ${label}${at ? `, hồi lúc ${at}` : ""} · ${other} vẫn dùng được">Nghỉ ${label}</span>`;
        }
      }
    }
    return badges[acc.status] || `<span class="badge badge-idle">${escapeHtml(acc.status || "?")}</span>`;
  }

  // Dòng mở: 4 ô hạn mức (desktop/assets/ai-quota.js) + một dòng nhỏ lượt dùng / quota đọc lúc nào / lỗi.
  function aiDetail(acc) {
    const q = acc.quota || {};
    return `${window.AiQuota.groups(q)}
    <div class="kv-line">
      <span><b>${acc.uses || 0}</b> lượt</span>
      <span>Dùng ${acc.lastUsedAt ? formatTimeAgo(Math.floor(acc.lastUsedAt / 1000)) : "chưa từng"}</span>
      ${q.checkedAt ? `<span>Quota đọc ${formatTimeAgo(Math.floor(q.checkedAt / 1000))}</span>` : ""}
      ${acc.lastError ? `<span class="err">${escapeHtml(acc.lastError)}</span>` : ""}
    </div>`;
  }

  // Thời gian còn lại tự đếm lùi mỗi phút trên dòng đang mở (vẽ lại từ dữ liệu đã có, không gọi Google).
  let aiAccountsCache = [];
  setInterval(() => {
    for (const acc of aiAccountsCache) {
      if (!aiOpenRows.has(acc.id)) continue;
      const td = document.querySelector(`tr[data-ai-detail="${CSS.escape(acc.id)}"] > td`);
      if (td) td.innerHTML = aiDetail(acc);
    }
  }, 60000);

  function renderAiAccounts(accounts, proxy) {
    aiAccountsCache = accounts;
    const total = accounts.length;
    const ready = proxy.ready || {};
    aiProxyOn = Boolean(proxy.on);
    $("#proxySwitch").checked = aiProxyOn;
    $("#proxyState").textContent = proxy.on ? "Proxy bật" : "Proxy tắt";
    $("#aiSumGemini").textContent = `${ready.gemini || 0}/${total}`;
    $("#aiSumClaude").textContent = `${ready.claude || 0}/${total}`;
    const body = $("#aiAccBody");
    if (!total) {
      body.innerHTML = `<tr><td colspan="6" class="muted" style="text-align:center;padding:18px">Chưa có tài khoản AI · bấm Thêm để đăng nhập Google</td></tr>`;
      return;
    }
    body.innerHTML = accounts
      .map((acc) => {
        const id = escapeHtml(acc.id);
        const open = aiOpenRows.has(acc.id);
        const paused = acc.status === "PAUSED";
        return `
      <tr class="ai-row${open ? " is-open" : ""}" data-ai-id="${id}" title="Bấm để xem chi tiết">
        <td><span class="xp-ic">${ic("chevron-right")}</span></td>
        <td><strong>${escapeHtml(acc.email)}</strong></td>
        <td>${aiBadge(acc)}</td>
        <td>${aiQuotaBar((acc.quota || {}).gemini, "Gemini", (acc.quota || {}).models)}</td>
        <td>${aiQuotaBar((acc.quota || {}).claude, "Claude")}</td>
        <td>
          <div class="menu-wrap">
            <button class="icon-btn sm" data-menu-trigger title="Thao tác">${ic("ellipsis")}</button>
            <div class="menu right" role="menu">
              <button class="menu-item" data-ai-action="quota" data-id="${id}">${ic("gauge")}<span>Kiểm tra quota</span></button>
              <button class="menu-item" data-ai-action="toggle" data-id="${id}">${ic(paused ? "play" : "pause")}<span>${paused ? "Bật lại" : "Tạm dừng"}</span></button>
              <div class="menu-sep"></div>
              <button class="menu-item danger" data-ai-action="delete" data-id="${id}" data-email="${escapeHtml(acc.email)}">${ic("trash-2")}<span>Xóa</span></button>
            </div>
          </div>
        </td>
      </tr>
      <tr class="ai-detail${open ? "" : " hidden"}" data-ai-detail="${id}"><td colspan="6">${aiDetail(acc)}</td></tr>`;
      })
      .join("");
  }

  // Ẩn cả khối khi server không có /admin/ai (bản cũ): màn Tài khoản giữ y như trước.
  async function loadAiAccounts() {
    const block = $("#aiAccBlock");
    if (!block) return;
    try {
      const [proxy, acc] = await Promise.all([api("/admin/ai/proxy"), api("/admin/ai/accounts")]);
      renderAiAccounts(acc.accounts || [], proxy);
      block.classList.remove("hidden");
    } catch {
      block.classList.add("hidden");
    }
  }

  async function refreshAi() {
    await loadAiAccounts();
    loadAgyLine();
  }

  function setAiModelValue(value) {
    const sel = $("#setAiModel");
    if (!sel || !value) return;
    if (![...sel.options].some((o) => o.value === value)) sel.add(new Option(value, value));
    sel.value = value;
  }

  async function loadAiModels() {
    const sel = $("#setAiModel");
    if (!sel) return;
    const cur = sel.value;
    try {
      const { models = [] } = await api("/admin/ai/models");
      sel.innerHTML = `<option value="">Chưa chọn</option>`;
      for (const m of models) sel.add(new Option(m, m));
    } catch (err) {
      sel.title = `Không đọc được danh sách model Antigravity: ${err.message}`;
    }
    setAiModelValue(cur);
  }

  async function aiAction(action, id, email) {
    if (action === "quota") {
      const r = await api(`/admin/ai/accounts/${encodeURIComponent(id)}/quota`, { method: "POST" });
      showToast(r.account?.lastError ? `${r.account.email}: ${r.account.lastError}` : `Đã đọc quota ${r.account?.email || ""}`, Boolean(r.account?.lastError));
    } else if (action === "toggle") {
      await api(`/admin/ai/accounts/${encodeURIComponent(id)}/toggle`, { method: "POST" });
    } else if (action === "delete") {
      if (!confirm(`Xóa tài khoản AI ${email}?`)) return;
      await api(`/admin/ai/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
      showToast(`Đã xóa tài khoản AI ${email}`);
    }
  }

  function bindAiAccounts() {
    const block = $("#aiAccBlock");
    if (!block) return;
    const modal = $("#aiAddModal");

    block.querySelector("summary").addEventListener("click", async (e) => {
      const stop = e.target.closest("[data-stop]");
      if (!stop) return;
      e.preventDefault();
      try {
        if (stop.classList.contains("switch")) {
          const on = !aiProxyOn;
          const r = await api("/admin/ai/proxy", { method: "POST", body: { on } });
          showToast(r.on ? `Proxy AI bật :${r.port}` : "Proxy AI tắt");
        } else if (stop.id === "btnAiCheckAll") {
          stop.disabled = true;
          const { accounts = [] } = await api("/admin/ai/accounts");
          let fail = 0;
          for (const a of accounts) {
            const r = await api(`/admin/ai/accounts/${encodeURIComponent(a.id)}/quota`, { method: "POST" }).catch(() => null);
            if (!r || r.account?.lastError) fail++;
          }
          showToast(`Đã kiểm tra ${accounts.length} tài khoản AI${fail ? ` · ${fail} lỗi` : ""}`, fail > 0);
        } else if (stop.id === "btnAiAdd") {
          $("#aiCallbackInput").value = "";
          modal.classList.remove("hidden");
          return;
        }
      } catch (err) {
        showToast(err.message, true);
      } finally {
        stop.disabled = false;
      }
      refreshAi();
    });

    $("#aiAccBody").addEventListener("click", async (e) => {
      const item = e.target.closest("[data-ai-action]");
      if (item) {
        try {
          await aiAction(item.dataset.aiAction, item.dataset.id, item.dataset.email);
        } catch (err) {
          showToast(err.message, true);
        }
        refreshAi();
        return;
      }
      const row = e.target.closest("tr.ai-row");
      if (!row || e.target.closest(".menu-wrap")) return;
      const id = row.dataset.aiId;
      const detail = row.nextElementSibling;
      const open = detail.classList.toggle("hidden") === false;
      row.classList.toggle("is-open", open);
      if (open) aiOpenRows.add(id);
      else aiOpenRows.delete(id);
    });

    modal.addEventListener("click", (e) => {
      if (e.target === modal || e.target.closest("[data-close-ai-modal]")) modal.classList.add("hidden");
    });

    $("#btnAiLoginOpen").addEventListener("click", async () => {
      try {
        const { url } = await api("/admin/ai/login/start", { method: "POST" });
        if (window.embongDesktop?.openExternal) await window.embongDesktop.openExternal(url);
        else window.open(url, "_blank");
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $("#btnAiPaste").addEventListener("click", async () => {
      try {
        $("#aiCallbackInput").value = (await navigator.clipboard.readText()).trim();
      } catch {
        showToast("Không đọc được clipboard · dán bằng Ctrl+V", true);
      }
    });

    $("#btnAiLoginSave").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const callback = $("#aiCallbackInput").value.trim();
      if (!callback) return showToast("Dán URL callback sau khi đăng nhập Google", true);
      btn.disabled = true;
      try {
        const { account } = await api("/admin/ai/login/finish", { method: "POST", body: { callback } });
        await api(`/admin/ai/accounts/${encodeURIComponent(account.id)}/quota`, { method: "POST" }).catch(() => null);
        modal.classList.add("hidden");
        showToast(`Đã thêm tài khoản AI ${account.email}`);
        refreshAi();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });

    $("#setAiModel")?.addEventListener("change", (e) => {
      e.target.dataset.dirty = "1";
    });
  }

  // ==================== STATUS & ACCOUNTS ====================
  async function loadStatus() {
    try {
      const data = await api("/admin/status");
      state.status = data;

      const baseUrlV1 = `${data.base_url}/v1`;
      if ($("#sideBaseUrlText")) $("#sideBaseUrlText").textContent = baseUrlV1;
      if ($("#apiBaseUrlInput")) $("#apiBaseUrlInput").value = baseUrlV1;
      if ($("#apiKeyInput")) $("#apiKeyInput").value = data.api_key || "";

      const cdpEl = $("#sideCdpStatus");
      if (cdpEl) {
        const isHidden = data.settings && data.settings.showChromeWindow === false;
        if (data.chrome_alive) {
          cdpEl.innerHTML = `<span class="status-dot"></span>${isHidden ? "Chạy ngầm" : "Đang mở"} (:${data.cdp_port})`;
        } else if (data.chrome_installed) {
          cdpEl.innerHTML = `<span class="status-dot"></span>Tự bật khi chạy`;
        } else {
          cdpEl.innerHTML = `<span class="status-dot warn"></span>Chưa thấy Chrome`;
        }
      }

      if (data.settings) {
        updateChromeVisibilityButtons(data.settings.showChromeWindow !== false);
      }

      const ffLine = $("#setFlowfitLine");
      const ff = data.flowfit || {};
      const ffKey = ff.running ? `on:${ff.port}` : "off";
      if (ffLine && ffLine.dataset.state !== ffKey) {
        ffLine.dataset.state = ffKey;
        ffLine.title = ff.running ? `FlowFit 127.0.0.1:${ff.port}` : "FlowFit chưa chạy (cần flowfit/.venv)";
        ffLine.innerHTML = ff.running
          ? `<span class="status-dot"></span><strong>Đang chạy</strong><span class="mono">:${ff.port}</span>`
          : `<span class="status-dot warn"></span><strong>Chưa chạy</strong>`;
      }

      if ($("#sideActiveAccounts")) {
        $("#sideActiveAccounts").textContent = `${data.stats.accounts.live ?? data.stats.accounts.active} / ${data.stats.accounts.total} tài khoản`;
      }
      if ($("#sideRunningTasks")) {
        $("#sideRunningTasks").textContent = `${data.active_tasks || 0} luồng`;
      }
      if ($("#navBadgeAccounts")) {
        $("#navBadgeAccounts").textContent = String(
          data.stats.accounts.live ?? data.stats.accounts.active
        );
      }
      if ($("#navBadgeMedia")) {
        $("#navBadgeMedia").textContent = String(data.stats.media_count || 0);
      }
      if ($("#navBadgeTasks")) {
        $("#navBadgeTasks").textContent = String(data.stats.tasks.total || 0);
      }

      if (data.stats && data.stats.accounts) {
        const localLive = state.accounts.filter(
          (a) => a.status === "live" || a.status === "active"
        ).length;
        if (
          data.stats.accounts.total !== state.accounts.length ||
          data.stats.accounts.active !== localLive
        ) {
          loadAccounts();
        }
      }

      // Update live progress for each running batch row (matched accurately by row_id!)
      if (Array.isArray(data.running_tasks) && data.running_tasks.length > 0) {
        let changed = false;
        const usedRowIds = new Set();
        for (const rt of data.running_tasks) {
          let matchingRow = null;
          if (rt.row_id) {
            matchingRow = state.batchRows.find((r) => r.id === rt.row_id);
          }
          if (!matchingRow) {
            matchingRow = state.batchRows.find(
              (r) =>
                r.status === "running" &&
                !usedRowIds.has(r.id) &&
                r.prompt &&
                rt.prompt &&
                rt.prompt.includes(r.prompt.trim().slice(0, 25))
            );
          }
          if (matchingRow) {
            usedRowIds.add(matchingRow.id);
            matchingRow.progressPct = rt.progress || 15;
            matchingRow.progressText = rt.progress_text || "Đang xử lý trên Chrome...";
            changed = true;
          }
        }
        if (changed) {
          updateRunningRowBadgesInDom();
        }
      } else if (Number(data.active_tasks || 0) === 0) {
        // Recover any stale "running" row that is no longer active on client or server
        let recovered = false;
        for (const r of state.batchRows) {
          if (r.status === "running" && !activeClientRowIds.has(r.id)) {
            r.status = r.mediaUrl ? "done" : "idle";
            recovered = true;
          }
        }
        if (recovered) {
          saveBatchRows();
          renderBatchTable();
        }
      }

      if (data.settings) {
        if ($("#setMaxConcurrency") && document.activeElement !== $("#setMaxConcurrency"))
          $("#setMaxConcurrency").value = data.settings.maxConcurrency || 3;
        if ($("#setKeepaliveMin") && document.activeElement !== $("#setKeepaliveMin"))
          $("#setKeepaliveMin").value = data.settings.keepaliveIntervalMinutes || 360;
        if ($("#setGenTimeout") && document.activeElement !== $("#setGenTimeout"))
          $("#setGenTimeout").value = data.settings.genTimeout || 180;
        if ($("#setVideoTimeout") && document.activeElement !== $("#setVideoTimeout"))
          $("#setVideoTimeout").value = data.settings.videoTimeout || 600;
        if (
          data.settings.geminiApiKey &&
          $("#scriptGeminiKeyInput") &&
          !$("#scriptGeminiKeyInput").value &&
          document.activeElement !== $("#scriptGeminiKeyInput")
        ) {
          $("#scriptGeminiKeyInput").value = data.settings.geminiApiKey;
        }
        if (
          data.settings.geminiApiKey &&
          $("#setGeminiApiKey") &&
          !$("#setGeminiApiKey").value &&
          document.activeElement !== $("#setGeminiApiKey")
        ) {
          $("#setGeminiApiKey").value = data.settings.geminiApiKey;
        }
        if (
          data.settings.geminiModel &&
          $("#scriptGeminiModelSelect") &&
          document.activeElement !== $("#scriptGeminiModelSelect")
        ) {
          $("#scriptGeminiModelSelect").value = data.settings.geminiModel;
        }
        if (!$("#setAiModel")?.dataset.dirty) setAiModelValue(data.settings.aiModel);
      }

      renderApiExamples(baseUrlV1, data.api_key);
    } catch (_err) {
      // ignore
    }
  }

  function updateRunningRowBadgesInDom() {
    for (const row of state.batchRows) {
      if (row.status === "running") {
        const wrapEl = document.querySelector(`[data-row-status-id="${row.id}"]`);
        if (wrapEl) {
          const { pct, shortText, fullTitle } = buildCompactRunningBadgeParts(row);
          wrapEl.title = fullTitle;
          const badgeSpan = wrapEl.querySelector(".badge-running");
          if (badgeSpan) badgeSpan.textContent = shortText;
          const barFill = wrapEl.querySelector(".mini-progress-fill");
          if (barFill) barFill.style.width = `${pct}%`;
        }
      }
    }
  }

  function renderApiExamples(baseUrlV1, apiKey) {
    const box = $("#apiCodeExamplesBox");
    if (!box) return;
    box.textContent = `# 1. Chat / Viết code với Muse-Spark (Chuẩn OpenAI SDK)
curl ${baseUrlV1}/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiKey}" \\
  -d '{
    "model": "muse-spark",
    "messages": [{"role": "user", "content": "Viết kịch bản 5 cảnh TikTok về cà phê Việt Nam"}],
    "stream": true
  }'

# 2. Tạo Ảnh AI (muse-image / dall-e-3) hỗ trợ 1K / 2K / 4K
curl ${baseUrlV1}/images/generations \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiKey}" \\
  -d '{
    "model": "muse-image",
    "prompt": "Poster trà sữa kem cheese ánh sáng studio 4K",
    "aspect_ratio": "9:16",
    "quality": "4K"
  }'

# 3. Tạo Video AI (muse-video / sora / veo-3) hỗ trợ 20s / 30s / 40s / 50s & 1K/2K/4K
curl ${baseUrlV1}/videos \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiKey}" \\
  -d '{
    "model": "muse-video",
    "prompt": "Flycam ruộng bậc thang Mù Cang Chải mùa lúa chín vàng óng",
    "aspect_ratio": "9:16",
    "duration": "20s",
    "quality": "4K"
  }'`;
  }

  async function loadAccounts() {
    try {
      const data = await api("/admin/accounts");
      state.accounts = data.accounts || [];
      renderAccountsTable();
      populateAccountSelects();
    } catch (err) {
      showToast(`Lỗi tải danh sách tài khoản: ${err.message}`, true);
    }
  }

  function populateAccountSelects() {
    const sel = $("#bulkAccountSelect");
    if (!sel) return;
    const cur = sel.value;
    const opts = [`<option value="">Xoay vòng tài khoản LIVE</option>`];
    for (const acc of state.accounts) {
      if (acc.status === "live" || acc.status === "active") {
        const tag = acc.status === "live" ? "●" : "○";
        opts.push(
          `<option value="${escapeHtml(acc.id)}">${tag} ${escapeHtml(acc.name)} (${acc.use_count || 0})</option>`
        );
      }
    }
    sel.innerHTML = opts.join("");
    sel.value = cur;
  }

  function renderAccountsTable() {
    const tbody = $("#accountsTableBody");
    if (!tbody) return;

    const liveCount = state.accounts.filter(
      (a) => a.status === "live" || a.status === "active"
    ).length;
    const dieCount = state.accounts.filter(
      (a) => a.status === "die" || a.status === "invalid"
    ).length;
    if ($("#accStatActive")) $("#accStatActive").textContent = String(liveCount);
    if ($("#accStatTotal")) $("#accStatTotal").textContent = String(state.accounts.length);
    if ($("#accStatInvalid")) $("#accStatInvalid").textContent = String(dieCount);
    if ($("#navBadgeAccounts")) $("#navBadgeAccounts").textContent = String(liveCount);

    if (!state.accounts.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="9">
            <div class="empty">
              ${ic("users")}
              <strong>Chưa có tài khoản</strong>
              <span>Bấm <b>Đăng nhập mới</b> ở góc trên hoặc nhập cookie thủ công.</span>
            </div>
          </td>
        </tr>`;
      return;
    }

    tbody.innerHTML = state.accounts
      .map((acc) => {
        let statusBadge = `<span class="badge badge-warn">Chưa kiểm tra</span>`;
        if (acc.status === "live") {
          statusBadge = `<span class="badge badge-ok">LIVE</span>`;
        } else if (acc.status === "disabled") {
          statusBadge = `<span class="badge badge-idle">Tạm dừng</span>`;
        } else if (acc.status === "die" || acc.status === "invalid") {
          statusBadge = `<span class="badge badge-fail" title="${escapeHtml(acc.last_error)}">DIE</span>`;
        }

        let expHtml = `<span class="badge badge-idle">Không rõ</span>`;
        if (acc.expires_in_hours !== null && acc.expires_in_hours !== undefined) {
          if (acc.expires_in_hours <= 0) {
            expHtml = `<span class="badge badge-fail">Đã hết hạn</span>`;
          } else if (acc.expires_in_hours < 12) {
            expHtml = `<span class="badge badge-warn">Còn ${acc.expires_in_hours}h</span>`;
          } else {
            expHtml = `<span class="badge badge-ok">Còn ${acc.expires_in_hours}h</span>`;
          }
        }

        const quotaPct = acc.quota?.used_percent || "Chưa đo";
        const errLine =
          (acc.status === "die" || acc.status === "invalid" || acc.last_error) && acc.last_error
            ? `<div style="font-size:11px; color:var(--danger); margin-top:3px; max-width:260px">${escapeHtml(acc.last_error)}</div>`
            : acc.vm_state
            ? `<div style="font-size:11px; color:var(--accent-strong); margin-top:2px">VM: ${escapeHtml(acc.vm_state)}</div>`
            : "";

        const portNum = acc.cdp_port || 9225;
        return `
          <tr>
            <td>
              <code>${escapeHtml(acc.id)}</code>
              <div style="font-size:10.5px; color:var(--accent-strong); margin-top:2px" title="Profile Chrome riêng (cổng CDP :${portNum})">:${portNum}</div>
            </td>
            <td>
              <strong>${escapeHtml(acc.name)}</strong>
              ${acc.email ? `<div style="font-size:11px;color:var(--muted)">${escapeHtml(acc.email)}</div>` : ""}
            </td>
            <td>
              ${statusBadge}
              ${errLine}
            </td>
            <td>${acc.cookie_count} ${acc.has_session ? `<span class="ok-mark" title="Có hatch_sess">${ic("check")}</span>` : `<span class="badge badge-warn">Thiếu hatch_sess</span>`}</td>
            <td>${expHtml}</td>
            <td><span class="badge badge-idle">${escapeHtml(quotaPct)}</span></td>
            <td>${acc.use_count || 0} lượt / ${acc.fail_count || 0} lỗi</td>
            <td>${formatTimeAgo(acc.last_keepalive)}</td>
            <td>
              <div class="row-btns">
                <button class="icon-btn sm" data-acc-action="open-chrome" data-id="${escapeHtml(acc.id)}" title="Mở Chrome riêng của tài khoản này (cổng :${portNum})">${ic("globe")}</button>
                <button class="icon-btn sm" data-acc-action="renew" data-id="${escapeHtml(acc.id)}" title="Kiểm tra LIVE / DIE, gia hạn 48h">${ic("shield-check")}</button>
                <button class="icon-btn sm" data-acc-action="quota" data-id="${escapeHtml(acc.id)}" title="Kiểm tra quota">${ic("gauge")}</button>
                <button class="icon-btn sm" data-acc-action="toggle" data-id="${escapeHtml(acc.id)}" title="${acc.status === "disabled" ? "Bật lại" : "Tạm dừng"}">${ic(acc.status === "disabled" ? "play" : "pause")}</button>
                <button class="icon-btn sm danger" data-acc-action="delete" data-id="${escapeHtml(acc.id)}" title="Xóa tài khoản">${ic("trash-2")}</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // ==================== BATCH PRODUCTION TABLE ====================
  async function loadBatchRows() {
    try {
      const data = await api("/admin/batch-rows");
      const savedRows = Array.isArray(data.rows) ? data.rows : [];
      // Keep all video rows (including prompt-created streams and product-attached streams)
      const videoRows = savedRows.filter((r) => r.mode !== "image");

      if (videoRows.length > 0) {
        let hadInvalidStatus = false;
        state.batchRows = videoRows.map((r) => {
          const isStaleStillSending =
            r.status === "error" && /still sending/i.test(String(r.error || ""));
          const isFakeDone = r.status === "done" && !r.mediaUrl;
          if (isFakeDone || isStaleStillSending) {
            hadInvalidStatus = true;
          }
          const recoveredStatus =
            (r.status === "running" && !activeClientRowIds.has(r.id)) ||
            isStaleStillSending ||
            isFakeDone
              ? r.mediaUrl
                ? "done"
                : "idle"
              : r.status || "idle";
          return {
            quality: "4K",
            duration: "20s",
            characterImage: null,
            productImage: null,
            referenceImage: null,
            ...r,
            status: recoveredStatus,
            error: isStaleStillSending ? "" : r.error || "",
            mode: "video",
            stepOrder: 1,
          };
        });
        if (hadInvalidStatus) {
          saveBatchRows();
        }

        for (const r of state.batchRows) {
          if (!state.bulkCharacterImage && r.characterImage && r.characterImage.dataUrl) {
            state.bulkCharacterImage = { ...r.characterImage };
            if ($("#bulkCharacterThumb")) $("#bulkCharacterThumb").src = r.characterImage.dataUrl;
            if ($("#bulkCharacterName"))
              $("#bulkCharacterName").textContent = r.characterImage.name || "NV";
            if ($("#bulkCharacterPreviewBox"))
              $("#bulkCharacterPreviewBox").style.display = "inline-flex";
            break;
          }
        }

        sortBatchRowsByStream();
        renderProductChips();
      } else {
        state.batchRows = [];
        renderProductChips();
        await saveBatchRows();
      }
      renderBatchTable();
    } catch (_err) {
      renderBatchTable();
    }
  }

  let saveTimer = null;
  function scheduleSaveBatchRows() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveBatchRows();
    }, 450);
  }

  async function saveBatchRows() {
    try {
      const slimRows = state.batchRows.map((r) => ({
        ...r,
        status: r.status === "running" ? "idle" : r.status,
      }));
      await api("/admin/batch-rows", {
        method: "POST",
        body: { rows: slimRows },
      });
    } catch (_err) {
      // ignore
    }
  }

  function updateBatchStats() {
    const total = state.batchRows.length;
    const selected = state.batchRows.filter((r) => r.selected).length;
    const running = state.batchRows.filter((r) => r.status === "running").length;
    const done = state.batchRows.filter((r) => r.status === "done").length;

    if ($("#batchStatTotal")) $("#batchStatTotal").textContent = String(total);
    if ($("#batchStatSelected")) $("#batchStatSelected").textContent = String(selected);
    if ($("#batchStatRunning")) $("#batchStatRunning").textContent = String(running);
    if ($("#batchStatDone")) $("#batchStatDone").textContent = String(done);
    if ($("#navBadgeBatch")) $("#navBadgeBatch").textContent = String(total);
  }

  // #192: danh sách luồng dài: tìm không dấu (tên luồng, prompt, sản phẩm), lọc trạng thái, sắp xếp, đếm, tải dần
  const batchLk = { q: "", sort: "", kind: "all", limit: 0, chunk: 4 };
  const BATCH_KINDS = [["all", "Mọi trạng thái"], ["idle", "Chờ"], ["running", "Đang tạo"], ["done", "Xong"], ["error", "Lỗi"]];
  const BATCH_SORTS = [["", "Thứ tự luồng"], ["new", "Mới thêm trước"], ["name", "Tên A–Z"]];
  const batchKind = (row) => (["running", "done", "error"].includes(row.status) ? row.status : "idle");
  function renderBatchTable() {
    updateBatchStats();
    const tbody = $("#batchTableBody");
    if (!tbody) return;
    const kit = window.ListKit;
    const lkBox = $("#batchLk");
    if (kit && lkBox && !lkBox.firstChild) {
      lkBox.innerHTML = kit.bar("batch", batchLk, { placeholder: "Tìm luồng, prompt, sản phẩm", kinds: BATCH_KINDS, sorts: BATCH_SORTS });
      kit.register("batch", batchLk, renderBatchTable);
    }
    const indexed = state.batchRows.map((row, idx) => ({ row, idx }));
    const label = ({ row, idx }) => row.streamLabel || `Luồng #${row.streamIndex || idx + 1}`;
    const res = kit
      ? kit.query(indexed, batchLk, {
          name: label,
          text: (x) => `${label(x)} ${x.row.prompt || ""} ${x.row.productTitle || ""} ${x.row.productImage?.name || ""} ${x.row.filename || ""}`,
          kind: (x) => batchKind(x.row),
          time: (x) => x.idx,
        })
      : { list: indexed, total: indexed.length, matched: indexed.length };
    kit?.count("batch", res);
    const batchFoot = kit ? kit.foot("batch", res, { none: "Không có luồng khớp" }) : "";

    if (!state.batchRows.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="11">
            <div class="empty">
              ${ic("clapperboard")}
              <strong>Chưa có luồng nào</strong>
              <span>Tạo từ prompt cố định, hoặc thả ảnh sản phẩm vào đây (mỗi SP = 1 luồng).</span>
              <div class="empty-actions">
                <button type="button" class="btn btn-primary" data-empty-create-from-prompt="1">${ic("list-plus")}<span>Tạo luồng từ prompt</span></button>
                <button type="button" class="btn" data-empty-upload-products="1">${ic("package-plus")}<span>Chọn ảnh sản phẩm</span></button>
              </div>
            </div>
          </td>
        </tr>`;
      return;
    }

    const rowHtml = ({ row, idx }) => {
        const rowDuration = row.duration || "20s";
        const rowQuality = row.quality || "4K";
        const streamText =
          row.streamLabel ||
          (row.productImage?.name
            ? `SP (${row.productImage.name.slice(0, 9)})`
            : `Luồng #${row.streamIndex || idx + 1}`);

        let statusBadge = `<span class="badge badge-idle">Chờ</span>`;
        if (row.status === "running") {
          const { pct, shortText, fullTitle } = buildCompactRunningBadgeParts(row);
          statusBadge = `
            <div class="compact-status-wrap" data-row-status-id="${row.id}" title="${escapeHtml(fullTitle)}">
              <span class="badge badge-running">${escapeHtml(shortText)}</span>
              <div class="mini-progress-track">
                <div class="mini-progress-fill" style="width:${pct}%"></div>
              </div>
            </div>`;
        } else if (row.status === "done") {
          statusBadge = `<span class="badge badge-ok">${ic("check")}Xong</span>`;
        } else if (row.status === "error") {
          statusBadge = `<span class="badge badge-fail" title="${escapeHtml(row.error)}">${ic("x")}Lỗi</span>`;
        }

        // Character Reference Image Slot (Compact)
        let charSlotHtml = `
          <button class="slot-btn sm" data-row-action="upload-character" data-id="${row.id}" title="Thêm ảnh nhân vật">${ic("user-plus")}</button>`;
        if (row.characterImage && row.characterImage.dataUrl) {
          charSlotHtml = `
            <div class="ref-filled">
              <img src="${row.characterImage.dataUrl}" class="ref-thumb" data-row-action="preview-character" data-id="${row.id}" title="Ảnh Nhân vật: ${escapeHtml(row.characterImage.name || "NV")}" />
              <button class="chip-x" data-row-action="clear-character" data-id="${row.id}" title="Bỏ ảnh">${ic("x")}</button>
            </div>`;
        }

        // Product Reference Image Slot (Compact)
        let prodSlotHtml = `
          <button class="slot-btn sm" data-row-action="upload-product" data-id="${row.id}" title="Thêm ảnh sản phẩm">${ic("package-plus")}</button>`;
        if (row.productImage && row.productImage.dataUrl) {
          prodSlotHtml = `
            <div class="ref-filled">
              <img src="${row.productImage.dataUrl}" class="ref-thumb" data-row-action="preview-product" data-id="${row.id}" title="Ảnh Sản phẩm: ${escapeHtml(row.productImage.name || "SP")}" />
              <button class="chip-x" data-row-action="clear-product" data-id="${row.id}" title="Bỏ ảnh">${ic("x")}</button>
            </div>`;
        }

        // First-Frame / Scene Reference Image Slot (Compact)
        let refSlotHtml = `
          <button class="slot-btn sm" data-row-action="upload-ref" data-id="${row.id}" title="Thêm ảnh khung đầu / bối cảnh">${ic("image-plus")}</button>`;
        if (row.referenceImage && row.referenceImage.dataUrl) {
          refSlotHtml = `
            <div class="ref-filled">
              <img src="${row.referenceImage.dataUrl}" class="ref-thumb" data-row-action="preview-ref" data-id="${row.id}" title="Ảnh khung đầu: ${escapeHtml(row.referenceImage.name || "Ref")}" />
              <button class="chip-x" data-row-action="clear-ref" data-id="${row.id}" title="Bỏ ảnh">${ic("x")}</button>
            </div>`;
        }

        const refHtml = `
          <div class="ref-box">
            ${charSlotHtml}
            ${prodSlotHtml}
            ${refSlotHtml}
          </div>`;

        let resultHtml = `<span class="faint">—</span>`;
        if (Array.isArray(row.clips) && row.clips.length > 1) {
          resultHtml = `
            <div class="clip-list" title="${row.clips.length} clip, không ghép. Bấm số để xem clip">
              ${row.clips
                .map(
                  (c, i) =>
                    `<button class="clip-chip" data-row-action="preview-clip" data-clip="${i}" data-id="${row.id}" title="Xem: ${escapeHtml(c.filename)}">${i + 1}</button>`
                )
                .join("")}
              <button class="icon-btn xs" data-row-action="download-clips" data-id="${row.id}" title="Tải ${row.clips.length} clip">${ic("download")}</button>
              <button class="icon-btn xs" data-row-action="post" data-id="${row.id}" title="Ghép ${row.clips.length} clip ở Hậu kỳ">${ic("scissors")}</button>
            </div>`;
        } else if (row.mediaUrl) {
          const isVid =
            row.mode === "video" ||
            row.mediaUrl.toLowerCase().endsWith(".mp4") ||
            row.mediaUrl.toLowerCase().endsWith(".webm");
          const fileTitle = row.filename || row.productTitle || "Video";
          resultHtml = `
            <div class="result-thumb-wrap" title="Tên file: ${escapeHtml(fileTitle)}">
              ${
                isVid
                  ? `<video src="${escapeHtml(row.mediaUrl)}" class="result-thumb" muted loop onmouseover="this.play()" onmouseout="this.pause()" data-row-action="preview-media" data-id="${row.id}"></video>`
                  : `<img src="${escapeHtml(row.mediaUrl)}" class="result-thumb" data-row-action="preview-media" data-id="${row.id}" />`
              }
              <div class="row-btns">
                <button class="icon-btn xs" data-row-action="preview-media" data-id="${row.id}" title="Xem: ${escapeHtml(fileTitle)}">${ic("maximize-2")}</button>
                <a class="icon-btn xs" href="${escapeHtml(row.mediaUrl)}" download="${escapeHtml(row.filename || "")}" title="Tải về: ${escapeHtml(fileTitle)}">${ic("download")}</a>
              </div>
            </div>`;
        } else if (row.status === "error" && row.error) {
          resultHtml = `<span class="err-text" title="${escapeHtml(row.error)}">${escapeHtml(row.error)}</span>`;
        }

        const durationOptsHtml = DURATION_OPTIONS.map((d) => {
          const sec = parseInt(d, 10) || 5;
          const label = sec > 10 ? `${d}+` : d;
          return `<option value="${d}" ${rowDuration === d ? "selected" : ""}>${label}</option>`;
        }).join("");
        const qualityOptsHtml = QUALITY_OPTIONS.map(
          (q) => `<option value="${q}" ${rowQuality === q ? "selected" : ""}>${q}</option>`
        ).join("");

        return `
          <tr class="${row.selected ? "row-selected" : ""}${window.ClipsView?.state.open.has(row.id) ? " is-open" : ""}" data-row-id="${row.id}">
            <td>${window.ClipsView?.toggleCell(row) || ""}</td>
            <td>
              <input type="checkbox" class="row-check" data-id="${row.id}" ${row.selected ? "checked" : ""} />
            </td>
            <td><strong>${idx + 1}</strong></td>
            <td>
              <span class="stream-badge" title="${escapeHtml(row.productTitle || row.filename || streamText)}">${escapeHtml(streamText)}</span>
            </td>
            <td>
              <textarea class="cell-prompt-textarea row-prompt-input" spellcheck="false" data-id="${row.id}" title="${escapeHtml(row.prompt)}" placeholder="Prompt Tạo Video...">${escapeHtml(row.prompt)}</textarea>
            </td>
            <td>${refHtml}</td>
            <td>
              <div class="fmt-group">
                <select class="select row-aspect-select" data-id="${row.id}" title="Tỉ lệ khung hình">
                  <option value="9:16" ${row.aspectRatio === "9:16" ? "selected" : ""}>9:16</option>
                  <option value="16:9" ${row.aspectRatio === "16:9" ? "selected" : ""}>16:9</option>
                  <option value="1:1" ${row.aspectRatio === "1:1" ? "selected" : ""}>1:1</option>
                  <option value="4:3" ${row.aspectRatio === "4:3" ? "selected" : ""}>4:3</option>
                  <option value="3:4" ${row.aspectRatio === "3:4" ? "selected" : ""}>3:4</option>
                </select>
                <select class="select row-duration-select" data-id="${row.id}" title="Thời lượng (trên 10s tự ghép)">
                  ${durationOptsHtml}
                </select>
                <select class="select row-quality-select" data-id="${row.id}" title="Chất lượng 1K / 2K / 4K">
                  ${qualityOptsHtml}
                </select>
              </div>
            </td>
            <td>
              <span class="acc-tag" title="${escapeHtml(row.accountName || "Tự động LRU")}">${escapeHtml((row.accountName || "Tự động").slice(0, 10))}</span>
            </td>
            <td>${statusBadge}</td>
            <td>${resultHtml}</td>
            <td class="sticky-action-col">
              <div class="row-btns">
                <button class="icon-btn sm solid" data-row-action="run" data-id="${row.id}" title="Chạy luồng này">${ic("play")}</button>
                <button class="icon-btn sm danger" data-row-action="delete" data-id="${row.id}" title="Xóa luồng">${ic("trash-2")}</button>
              </div>
            </td>
          </tr>
          ${window.ClipsView?.panel(row) || ""}
        `;
      };
    const footRow = batchFoot ? `<tr class="lk-row"><td colspan="11" class="lk-cell">${batchFoot}</td></tr>` : "";
    if (kit?.append(tbody, "batch", batchLk, res, "tr[data-row-id]", rowHtml, footRow)) return;
    tbody.innerHTML = res.list.map(rowHtml).join("") + footRow;
  }

  async function runSingleRow(row, options = {}) {
    if (!row || !row.prompt.trim()) {
      showToast("Prompt không được để trống!", true);
      return;
    }
    if (activeClientRowIds.has(row.id)) {
      return;
    }
    activeClientRowIds.add(row.id);
    row.mode = "video";
    row.status = "running";
    row.error = "";
    row.mediaUrl = "";
    row.filename = "";
    row.clips = [];
    row.threadUrl = "";
    row.progressPct = 5;
    row.progressText = "Đang khởi tạo trên Chrome...";
    renderBatchTable();

    try {
      const refImgs = [];
      let charImgPayload = null;
      let prodImgPayload = null;
      if (row.characterImage && row.characterImage.b64) {
        charImgPayload = {
          b64: row.characterImage.b64,
          mime: row.characterImage.mime || "image/png",
          name: row.characterImage.name || "character.png",
          role: "character",
        };
      }
      if (row.productImage && row.productImage.b64) {
        prodImgPayload = {
          b64: row.productImage.b64,
          mime: row.productImage.mime || "image/png",
          name: row.productImage.name || "product.png",
          role: "product",
        };
      }
      if (row.referenceImage && row.referenceImage.b64) {
        refImgs.push({
          b64: row.referenceImage.b64,
          mime: row.referenceImage.mime || "image/png",
          name: row.referenceImage.name || "ref.png",
          role: "reference",
        });
      }

      const plan = Array.isArray(row.clipPlan) && row.clipPlan.length ? row.clipPlan : null;
      const startRes = await api("/admin/generate", {
        method: "POST",
        body: {
          async: true,
          rowId: row.id,
          mode: "video",
          prompt: row.prompt,
          aspectRatio: row.aspectRatio || "9:16",
          duration: row.duration || "20s",
          quality: row.quality || "4K",
          characterImage: charImgPayload,
          productImage: prodImgPayload,
          referenceImages: refImgs,
          linkedImageFilename: row.referenceImage?.linkedFilename || "",
          accountId: row.accountId || "",
          // Luồng có storyboard: luôn tạo từng clip; ô "Muse ghép clip" của Đạo diễn AI nhờ Muse ghép thêm. Thoại nằm trong từng clip.
          museStitch: plan ? Boolean($("#dirMuseStitchCheck")?.checked) : $("#bulkMuseStitchCheck") ? $("#bulkMuseStitchCheck").checked : true,
          audioMode: $("#bulkAudioSelect")?.value || "on",
          dialogue: plan ? "" : ($("#bulkDialogueInput")?.value || "").trim(),
          ...(plan ? { clips: plan } : {}),
        },
      });

      let res = null;
      if (startRes.async && startRes.jobId) {
        const pollStartedAt = Date.now();
        const maxPollMs = 120 * 60 * 1000; // Wait up to 120 minutes for multi-stream / long video stitching
        while (Date.now() - pollStartedAt < maxPollMs) {
          await new Promise((r) => setTimeout(r, 1500));
          let jobRes = null;
          try {
            jobRes = await api(`/admin/generate/job/${encodeURIComponent(startRes.jobId)}`);
          } catch (pollErr) {
            if (/Job not found|404/i.test(String(pollErr.message || ""))) {
              throw new Error("Tiến trình tạo video trên máy chủ đã bị ngắt hoặc hết hạn");
            }
            continue;
          }
          if (typeof jobRes.progress === "number" && jobRes.progress > 0) {
            row.progressPct = jobRes.progress;
          }
          if (jobRes.progress_text) {
            row.progressText = jobRes.progress_text;
          }
          if (jobRes.status === "done" && jobRes.result) {
            res = jobRes.result;
            break;
          }
          if (jobRes.status === "error") {
            throw new Error(jobRes.error || "Lỗi tạo video trên Chrome");
          }
        }
        if (!res) {
          throw new Error("Quá thời gian chờ Chrome tạo & ghép video hoàn tất");
        }
      } else {
        res = startRes;
      }

      if (!res || !res.mediaUrl) {
        throw new Error("Chrome chưa xuất xong file Video hoàn chỉnh");
      }

      row.status = "done";
      row.progressPct = 100;
      row.progressText = "Hoàn tất 100%";
      row.mediaUrl = res.mediaUrl || "";
      row.filename = res.filename || "";
      row.clips = Array.isArray(res.clips) && res.clips.length > 1 ? res.clips : [];
      row.threadUrl = res.threadUrl || ""; // cuộc chat Muse giữ snapshot các clip, để làm lại từng clip
      if (res.productTitle) {
        row.productTitle = res.productTitle;
      }
      row.accountName = res.accountName || row.accountName || "Muse OK";
      saveBatchRows();
      renderBatchTable();
      loadStatus();
      window.ClipsView?.afterRun(row);
    } catch (err) {
      row.status = "error";
      row.error = err.message;
      saveBatchRows();
      renderBatchTable();
      showToast(`Lỗi dòng [${row.prompt.slice(0, 28)}...]: ${err.message}`, true);
    } finally {
      activeClientRowIds.delete(row.id);
      if (!options.fromBatch && activeClientRowIds.size === 0 && !state.batchRunning) {
        await api("/admin/chrome/close", { method: "POST" }).catch(() => {});
        loadStatus();
      }
    }
  }

  async function runSelectedBatch() {
    sortBatchRowsByStream();
    renderProductChips();

    // Recover any stale "running" status or empty "done" status on rows that aren't actively managed by this client
    for (const r of state.batchRows) {
      if (
        (r.status === "running" && !activeClientRowIds.has(r.id)) ||
        (r.status === "done" && !r.mediaUrl)
      ) {
        r.status = r.mediaUrl ? "done" : "idle";
      }
    }

    const runnableRows = state.batchRows.filter(
      (r) => !activeClientRowIds.has(r.id) && r.prompt && r.prompt.trim()
    );

    // 1. Check explicitly selected rows
    const selectedRows = runnableRows.filter((r) => r.selected);
    const selectedPending = selectedRows.filter((r) => r.status !== "done");

    let targets = [];
    if (selectedPending.length > 0) {
      targets = selectedPending;
    } else if (selectedRows.length > 0) {
      // Only "done" rows were selected -> user wants to re-run them
      targets = selectedRows;
    } else {
      // Nothing was checked -> auto-select all pending (non-done) rows and run them!
      const allPending = runnableRows.filter((r) => r.status !== "done");
      if (allPending.length > 0) {
        allPending.forEach((r) => {
          r.selected = true;
        });
        targets = allPending;
      }
    }

    saveBatchRows();
    renderBatchTable();

    if (!targets.length) {
      if (activeClientRowIds.size > 0) {
        showToast(`⏳ Đang có ${activeClientRowIds.size} luồng đang chạy trên Chrome!`, false);
      } else {
        showToast("Vui lòng tích chọn ít nhất 1 luồng (hoặc thêm sản phẩm mới) để chạy!", true);
      }
      return;
    }

    state.batchRunning = true;
    const configuredConcurrency = Math.max(1, Number($("#bulkConcurrencySelect")?.value || 2));
    const streamConcurrency =
      targets.length > 1
        ? Math.min(8, Math.max(configuredConcurrency, targets.length))
        : configuredConcurrency;

    showToast(
      `🚀 Bắt đầu chạy song song ${targets.length} Luồng Video (Mở ${targets.length} cửa sổ Chrome riêng biệt)...`
    );

    const queue = [...targets];
    const workers = Array.from(
      { length: Math.min(streamConcurrency, queue.length) },
      async () => {
        while (queue.length > 0) {
          const item = queue.shift();
          if (item) await runSingleRow(item, { fromBatch: true });
        }
      }
    );
    await Promise.all(workers);

    if (activeClientRowIds.size === 0) {
      state.batchRunning = false;
      await api("/admin/chrome/close", { method: "POST" }).catch(() => {});
      loadStatus();
      const doneCount = targets.filter((r) => r.status === "done" && r.mediaUrl).length;
      const errCount = targets.filter((r) => r.status === "error").length;
      if (errCount === 0) {
        showToast(
          `✅ Đã hoàn tất toàn bộ ${doneCount}/${targets.length} Luồng sản xuất Video & tự động đóng Chrome!`
        );
      } else {
        showToast(
          `⚠️ Đã xử lý xong: Hoàn tất ${doneCount}/${targets.length} luồng, lỗi ${errCount} luồng.`,
          errCount === targets.length
        );
      }
    }
  }

  async function downloadSelectedBatch() {
    const readyRows = state.batchRows.filter((r) => r.selected && r.mediaUrl && r.filename);
    if (!readyRows.length) {
      showToast("Chưa có dòng nào được chọn có sẵn file Video/Ảnh hoàn tất!", true);
      return;
    }

    if (window.embongDesktop && window.embongDesktop.chooseDownloadFolder) {
      const folderRes = await window.embongDesktop.chooseDownloadFolder();
      if (folderRes.canceled || !folderRes.folderPath) return;
      const filenames = readyRows.flatMap((r) =>
        Array.isArray(r.clips) && r.clips.length > 1 ? r.clips.map((c) => c.filename) : [r.filename]
      );
      const out = await window.embongDesktop.exportMediaFiles({
        filenames,
        targetDir: folderRes.folderPath,
      });
      if (out.ok) {
        showToast(`Đã xuất ${out.copied} file vào thư mục: ${folderRes.folderPath}`);
      }
      return;
    }

    const files = readyRows.flatMap((r) =>
      Array.isArray(r.clips) && r.clips.length > 1
        ? r.clips.map((c) => ({ url: c.url, filename: c.filename }))
        : [{ url: r.mediaUrl, filename: r.filename }]
    );
    for (const r of files) {
      const a = document.createElement("a");
      a.href = r.url;
      a.download = r.filename || "muse_media";
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    showToast(`Đang tải xuống ${readyRows.length} file...`);
  }

  // ==================== MEDIA GALLERY ====================
  async function loadMedia() {
    try {
      const data = await api("/admin/media");
      state.media = data.media || [];
      renderMediaGallery();
    } catch (_err) {
      // ignore
    }
  }

  // #192: tìm không dấu, sắp xếp, đếm "x / tổng", tải dần 60 mục (ListKit); video hiện ảnh bìa lười tải (FlowFit
  // /api/post/poster), rê chuột mới nạp <video>; không có ảnh bìa thì <video preload="none"> như cũ khi rê chuột.
  const mediaLk = { q: "", sort: "new", limit: 0 };
  function mediaPoster(url) {
    const dir = state.status?.media_dir || window.PostAgent?.state.mediaDir || "";
    return dir && window.PostView?.posterUrl ? window.PostView.posterUrl(url, dir) : "";
  }
  function hoverVideo(node) {
    const v = document.createElement("video");
    for (const k of ["mediaPreview", "mediaType", "mediaName"]) v.dataset[k] = node.dataset[k];
    Object.assign(v, { src: node.dataset.video, muted: true, loop: true, className: "media-preview" });
    v.addEventListener("mouseover", () => v.play().catch(() => {}));
    v.addEventListener("mouseout", () => v.pause());
    node.replaceWith(v);
    return v;
  }

  function renderMediaGallery() {
    const grid = $("#mediaGalleryGrid");
    if (!grid) return;
    const kit = window.ListKit;
    const bar = $("#mediaLk");
    if (kit && bar && !bar.firstChild) {
      bar.innerHTML = kit.bar("media", mediaLk, { placeholder: "Tìm theo tên file" });
      kit.register("media", mediaLk, renderMediaGallery);
    }
    const filter = $("#mediaFilterSelect")?.value || "all";
    const all = state.media.filter((m) => filter === "all" || m.type === filter);
    const res = kit ? kit.query(all, mediaLk, { time: (m) => m.created_at }) : { list: all, total: all.length, matched: all.length };
    const items = res.list;
    kit?.count("media", res);

    if ($("#mediaStatTotal")) $("#mediaStatTotal").textContent = String(all.length);

    if (!all.length) {
      grid.innerHTML = `<div class="empty card" style="grid-column: 1 / -1">${ic("images")}<strong>Thư viện trống</strong><span>Video và ảnh tạo xong sẽ hiện ở đây.</span></div>`;
      return;
    }

    const itemHtml = (item) => {
        const kb = Math.round((item.size || 0) / 1024);
        const poster = item.type === "video" ? mediaPoster(item.url) : "";
        const data = `data-media-preview="${escapeHtml(item.url)}" data-media-type="${item.type}" data-media-name="${escapeHtml(item.name)}"`;
        return `
          <div class="media-item">
            ${
              item.type === "video"
                ? poster
                  ? `<img src="${escapeHtml(poster)}" class="media-preview is-poster" loading="lazy" decoding="async" alt="" data-video="${escapeHtml(item.url)}" ${data} />`
                  : `<video src="${escapeHtml(item.url)}" class="media-preview" preload="none" muted loop onmouseover="this.play()" onmouseout="this.pause()" ${data}></video>`
                : `<img src="${escapeHtml(item.url)}" class="media-preview" loading="lazy" decoding="async" alt="" ${data} />`
            }
            <div class="media-meta">
              <div class="media-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
              <div class="media-sub">
                <span>${item.type === "video" ? "Video" : "Ảnh"} · ${kb} KB</span>
                <span>${formatTimeAgo(item.created_at)}</span>
              </div>
              <div class="media-actions">
                <button class="btn sm grow" data-media-preview="${escapeHtml(item.url)}" data-media-type="${item.type}" data-media-name="${escapeHtml(item.name)}">${ic("play")}<span>Xem</span></button>
                <div class="menu-wrap"><button class="icon-btn sm" data-menu-trigger title="Gửi sang Hậu kỳ / Đăng bài">${ic("send")}</button>
                  <div class="menu" role="menu" style="min-width: 170px">
                    <button class="menu-item" data-goto-view="post" ${item.type === "video" ? `data-post-url="${escapeHtml(item.url)}" data-post-name="${escapeHtml(item.name)}"` : ""}>${ic("scissors")}<span>Hậu kỳ</span></button>
                    <button class="menu-item" data-goto-view="publish" ${item.type === "video" ? `data-publish-url="${escapeHtml(item.url)}" data-publish-name="${escapeHtml(item.name)}"` : ""}>${ic("send")}<span>Đăng bài</span></button>
                  </div>
                </div>
                <a class="icon-btn sm" href="${escapeHtml(item.url)}" download="${escapeHtml(item.name)}" title="Tải về">${ic("download")}</a>
                <button class="icon-btn sm danger" data-media-delete="${escapeHtml(item.name)}" title="Xóa file">${ic("trash-2")}</button>
              </div>
            </div>
          </div>
        `;
      };
    const foot = kit ? kit.foot("media", res, { none: "Không có file khớp" }) : "";
    if (kit?.append(grid, "media", mediaLk, res, ".media-item", itemHtml, foot)) return;
    grid.innerHTML = items.map(itemHtml).join("") + foot;
  }

  // ==================== TASKS & LOGS ====================
  async function loadTasksAndLogs() {
    try {
      const [tData, lData] = await Promise.all([api("/admin/tasks"), api("/admin/logs")]);
      state.tasks = tData.tasks || [];
      state.logs = lData.logs || [];

      const tbody = $("#tasksTableBody");
      if (tbody) {
        if (!state.tasks.length) {
          tbody.innerHTML = `<tr><td colspan="5"><div class="empty sm">${ic("activity")}<span>Chưa có tiến trình nào.</span></div></td></tr>`;
        } else {
          tbody.innerHTML = state.tasks
            .map((t) => {
              let badge = `<span class="badge badge-running">Đang chạy</span>`;
              if (t.status === "succeeded") badge = `<span class="badge badge-ok">Thành công</span>`;
              if (t.status === "failed")
                badge = `<span class="badge badge-fail" title="${escapeHtml(t.error)}">Lỗi</span>`;
              const sec = t.duration_ms ? `${(t.duration_ms / 1000).toFixed(1)}s` : "—";
              return `
                <tr>
                  <td><code>${escapeHtml(t.id)}</code></td>
                  <td><strong>${escapeHtml(t.type)}</strong> · ${escapeHtml(t.model)}</td>
                  <td title="${escapeHtml(t.prompt)}">${escapeHtml(String(t.prompt || "").slice(0, 70))}</td>
                  <td>${badge}</td>
                  <td>${sec}</td>
                </tr>`;
            })
            .join("");
        }
      }

      const logBox = $("#engineLogsBox");
      if (logBox) {
        logBox.textContent = state.logs.length
          ? state.logs.map((l) => `[${l.time}] [${l.level.toUpperCase()}] ${l.message}`).join("\n")
          : "Chưa có nhật ký hoạt động.";
      }
    } catch (_err) {
      // ignore
    }
  }

  // ==================== MODAL PREVIEW ====================
  function openMediaPreview(url, type, title) {
    const modal = $("#mediaPreviewModal");
    const body = $("#modalMediaBody");
    const titleEl = $("#modalMediaTitle");
    const dlBtn = $("#modalDownloadBtn");
    if (!modal || !body) return;

    titleEl.textContent = title || "Xem trước Media";
    dlBtn.href = url;
    dlBtn.download = title || "muse_media";

    if (type === "video" || url.endsWith(".mp4") || url.endsWith(".webm")) {
      body.innerHTML = `<video src="${escapeHtml(url)}" controls autoplay style="max-width:100%; max-height:72vh; border-radius:10px; background:#000"></video>`;
    } else {
      body.innerHTML = `<img src="${escapeHtml(url)}" style="max-width:100%; max-height:72vh; border-radius:10px" />`;
    }
    modal.classList.remove("hidden");
  }

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    $all(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    $("#themeToggleBtn")?.addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });

    $("#zoomOutBtn")?.addEventListener("click", () => applyZoom(state.zoom - 5));
    $("#zoomInBtn")?.addEventListener("click", () => applyZoom(state.zoom + 5));
    $("#zoomValueText")?.addEventListener("click", () => {
      applyZoom(100);
      showToast("Đã đặt lại tỉ lệ thu phóng 100%");
    });

    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          applyZoom(state.zoom + 5);
        } else if (e.key === "-") {
          e.preventDefault();
          applyZoom(state.zoom - 5);
        } else if (e.key === "0") {
          e.preventDefault();
          applyZoom(100);
        }
      }
    });

    window.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          applyZoom(state.zoom + (e.deltaY < 0 ? 5 : -5));
        }
      },
      { passive: false }
    );

    $("#copyEndpointBox")?.addEventListener("click", () => {
      const txt = $("#sideBaseUrlText")?.textContent || "";
      navigator.clipboard.writeText(txt);
      showToast(`Đã sao chép Base URL: ${txt}`);
    });

    $("#btnToggleBulkDrawer")?.addEventListener("click", () => {
      $("#bulkSetupDrawer")?.classList.toggle("hidden");
    });

    $("#btnQuickAiPrompts")?.addEventListener("click", () => {
      switchView("chat");
      $("#scriptTopicInput")?.focus();
    });

    // Fixed Video Prompt: Auto-save to localStorage & live-sync to Product Video Streams
    $("#bulkVideoPromptsInput")?.addEventListener("input", (e) => {
      const val = String(e.target.value || "");
      localStorage.setItem("embong_fixed_video_prompt", val);
      const cleanVal = val.trim();
      if (!cleanVal) return;
      for (const r of state.batchRows) {
        if (r.status !== "running" && r.status !== "done") {
          r.prompt = cleanVal;
          delete r.clipPlan;
          const cellEl = document.querySelector(`.row-prompt-input[data-id="${r.id}"]`);
          if (cellEl && document.activeElement !== cellEl) {
            cellEl.value = cleanVal;
          }
        }
      }
      scheduleSaveBatchRows();
    });

    $("#btnResetDefaultPrompts")?.addEventListener("click", () => {
      if ($("#bulkVideoPromptsInput")) {
        $("#bulkVideoPromptsInput").value = DEFAULT_FIXED_VIDEO_PROMPT;
      }
      localStorage.setItem("embong_fixed_video_prompt", DEFAULT_FIXED_VIDEO_PROMPT);
      syncStreamsFromProducts({ preserveFinished: false });
      showToast("↺ Đã khôi phục Prompt Tạo Video cố định mặc định!");
    });

    // Prompt Stream Creation Controls inside the Fixed Video Prompt panel
    $("#btnCreateStreamsFromPrompt")?.addEventListener("click", () => {
      createStreamsFromPrompt();
    });

    $("#btnAddOneStream")?.addEventListener("click", () => {
      addOneStreamFromPrompt();
    });

    // Auto-sync Product Streams when Aspect Ratio, Duration, Quality, or Account changes
    const onBulkConfigChange = () => {
      if (state.batchRows.length > 0) {
        syncStreamsFromProducts({ preserveFinished: true });
      }
    };
    $("#bulkAspectSelect")?.addEventListener("change", onBulkConfigChange);
    $("#bulkDurationSelect")?.addEventListener("change", onBulkConfigChange);
    $("#bulkQualitySelect")?.addEventListener("change", onBulkConfigChange);
    $("#bulkAccountSelect")?.addEventListener("change", onBulkConfigChange);

    const triggerBulkProductUpload = () => {
      state.pendingProductTarget = "bulk";
      const input = $("#hiddenProductImageInput");
      if (input) {
        input.multiple = true;
        input.click();
      }
    };

    $("#btnUploadBulkProduct")?.addEventListener("click", (e) => openSrcMenu(e.currentTarget, "product", "bulk"));
    $("#btnUploadBulkProductTop")?.addEventListener("click", triggerBulkProductUpload);
    $("#btnPromptUploadProducts")?.addEventListener("click", triggerBulkProductUpload);

    $("#btnLoadAndRunBulk")?.addEventListener("click", async () => {
      // Chế độ Đạo diễn AI: "Chạy các luồng" chạy storyboard (như nút "4 Chạy"), không tạo luồng từ Prompt cố định
      const dir = window.DirectorView;
      // Khoe đồ nhanh (#215): không tạo / chạy luồng cũ, dùng nút Tạo video của chế độ này
      if (dir && dir.state.mode === "showcase") return showToast("Chế độ Khoe đồ nhanh: dùng nút Tạo video ở ô Việc tiếp theo.", true);
      if (dir && dir.state.mode === "director") {
        if (!dir.state.sb) return showToast("Chế độ Đạo diễn AI: bấm Viết storyboard trước, rồi Chạy.", true);
        return dir.runStoryboard();
      }
      if (state.batchRows.length === 0) {
        createStreamsFromPrompt();
      } else {
        syncStreamsFromProducts({ preserveFinished: true });
      }
      await runSelectedBatch();
    });

    // Bulk & Script Character Image Uploaders
    $("#btnUploadBulkCharacter")?.addEventListener("click", (e) => openSrcMenu(e.currentTarget, "character", "bulk"));
    $("#btnClearBulkCharacter")?.addEventListener("click", () => {
      state.bulkCharacterImage = null;
      if ($("#bulkCharacterPreviewBox")) $("#bulkCharacterPreviewBox").style.display = "none";
      for (const r of state.batchRows) {
        if (r.status !== "running") r.characterImage = null;
      }
      saveBatchRows();
      renderBatchTable();
      showToast("Đã bỏ ảnh nhân vật cố định.");
    });

    $("#btnUploadScriptCharacter")?.addEventListener("click", () => {
      state.pendingCharacterTarget = "script";
      $("#hiddenCharacterImageInput")?.click();
    });
    $("#btnClearScriptCharacter")?.addEventListener("click", () => {
      state.scriptCharacterImage = null;
      if ($("#scriptCharacterPreviewBox")) $("#scriptCharacterPreviewBox").style.display = "none";
      showToast("Đã bỏ ảnh nhân vật trong mục tạo kịch bản.");
    });

    $("#hiddenCharacterImageInput")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file || !state.pendingCharacterTarget) return;
      applyCharacterFile(file, state.pendingCharacterTarget);
    });

    // Ảnh Nhân vật (tải từ máy hoặc chọn từ Kho ảnh / Thư viện #200) → ô `target`: "bulk" | "script" | id hàng
    function applyCharacterFile(file, target) {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const comma = dataUrl.indexOf(",");
        const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
        const imgObj = {
          name: file.name,
          mime: file.type || "image/png",
          dataUrl,
          b64,
          role: "character",
        };

        if (target === "bulk") {
          setBulkCharacter(imgObj, file.name);
        } else if (target === "script") {
          state.scriptCharacterImage = imgObj;
          if ($("#scriptCharacterThumb")) $("#scriptCharacterThumb").src = dataUrl;
          if ($("#scriptCharacterName")) $("#scriptCharacterName").textContent = file.name;
          if ($("#scriptCharacterPreviewBox"))
            $("#scriptCharacterPreviewBox").style.display = "inline-flex";
          showToast(
            `Đã đính kèm ảnh Nhân vật [${file.name}] cho AI viết kịch bản & gắn vào bảng!`
          );
        } else {
          const row = state.batchRows.find((r) => r.id === target);
          if (row) {
            row.characterImage = imgObj;
            saveBatchRows();
            renderBatchTable();
            showToast(`Đã gắn ảnh Nhân vật [${file.name}] vào dòng!`);
          }
        }
      };
      reader.readAsDataURL(file);
    }

    const readFilesAsProductObjs = (files) =>
      Promise.all(
        files
          .filter((f) => f && (!f.type || f.type.startsWith("image/")))
          .map(
            (file) =>
              new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = () => {
                  const dataUrl = String(reader.result || "");
                  const comma = dataUrl.indexOf(",");
                  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
                  resolve({
                    id: "prod_" + Math.random().toString(36).slice(2, 9),
                    name: file.name,
                    mime: file.type || "image/png",
                    dataUrl,
                    b64,
                    role: "product",
                  });
                };
                reader.readAsDataURL(file);
              })
          )
      );

    const addBulkProductsAndCreateStreams = async (files) => {
      const loadedObjs = await readFilesAsProductObjs(files);
      if (!loadedObjs.length) return;

      const fixedPrompt =
        ($("#bulkVideoPromptsInput")?.value || "").trim() || DEFAULT_FIXED_VIDEO_PROMPT;
      const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
      const duration = $("#bulkDurationSelect")?.value || "20s";
      const quality = $("#bulkQualitySelect")?.value || "4K";
      const accountId = $("#bulkAccountSelect")?.value || "";
      const accObj = state.accounts.find((a) => a.id === accountId);
      const accountName = accObj ? accObj.name : "Tự động LRU";

      // Uncheck already-completed rows so newly added product streams are the active target
      for (const r of state.batchRows) {
        if (r.status === "done") {
          r.selected = false;
        }
      }

      // Append a new stream row for each uploaded product image (never overwrite/delete existing rows)
      for (const prodImg of loadedObjs) {
        const nextIdx = state.batchRows.length + 1;
        const streamId = prodImg.id || `stream_sp_${Date.now()}_${nextIdx}`;
        const shortName = (prodImg.name || `SP ${nextIdx}`).replace(/\.[^.]+$/, "").slice(0, 18);
        state.batchRows.push({
          id: uid(),
          selected: true,
          streamId,
          streamIndex: nextIdx,
          streamLabel: `Luồng SP #${nextIdx} (${shortName})`,
          stepOrder: 1,
          mode: "video",
          prompt: fixedPrompt,
          aspectRatio,
          duration,
          quality,
          characterImage: state.bulkCharacterImage ? { ...state.bulkCharacterImage } : null,
          productImage: { ...prodImg, id: streamId },
          referenceImage: null,
          linkedImageRowId: "",
          accountId,
          accountName,
          status: "idle",
          mediaUrl: "",
          filename: "",
          error: "",
        });
      }

      sortBatchRowsByStream();
      renderProductChips();
      saveBatchRows();
      renderBatchTable();
      showToast(
        `📦 Đã thêm ${loadedObjs.length} sản phẩm mới (Giữ nguyên toàn bộ luồng cũ · Tổng: ${state.batchRows.length} Luồng)!`
      );
    };

    // Drag & Drop Product Images anywhere onto the Batch View / Product Dropzone
    const batchViewEl = $("#view-batch");
    if (batchViewEl) {
      batchViewEl.addEventListener("dragover", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      });
      batchViewEl.addEventListener("drop", async (e) => {
        const files = Array.from(e.dataTransfer?.files || []).filter(
          (f) => f.type && f.type.startsWith("image/")
        );
        if (!files.length) return;
        e.preventDefault();
        await addBulkProductsAndCreateStreams(files);
      });
    }

    $("#btnClearBulkProduct")?.addEventListener("click", () => {
      state.bulkProductImages = [];
      state.bulkProductImage = null;
      state.batchRows = [];
      renderProductChips();
      saveBatchRows();
      renderBatchTable();
      showToast("Đã xóa toàn bộ danh sách sản phẩm & luồng.");
    });

    $("#bulkProductListBox")?.addEventListener("click", (e) => {
      const rmBtn = e.target.closest("[data-remove-bulk-prod]");
      if (!rmBtn) return;
      const rowId = rmBtn.dataset.removeBulkRow;
      if (rowId) {
        state.batchRows = state.batchRows.filter((r) => r.id !== rowId);
      } else {
        const idx = Number(rmBtn.dataset.removeBulkProd);
        if (!Number.isNaN(idx) && state.bulkProductImages[idx]) {
          const targetProdId = state.bulkProductImages[idx].id;
          state.batchRows = state.batchRows.filter(
            (r) => r.streamId !== targetProdId && r.productImage?.id !== targetProdId
          );
        }
      }
      sortBatchRowsByStream();
      renderProductChips();
      saveBatchRows();
      renderBatchTable();
    });

    $("#btnUploadScriptProduct")?.addEventListener("click", () => {
      state.pendingProductTarget = "script";
      const input = $("#hiddenProductImageInput");
      if (input) {
        input.multiple = true;
        input.click();
      }
    });
    $("#btnClearScriptProduct")?.addEventListener("click", () => {
      state.scriptProductImages = [];
      state.scriptProductImage = null;
      renderProductChips();
      showToast("Đã xóa toàn bộ sản phẩm trong mục tạo kịch bản.");
    });

    $("#scriptProductListBox")?.addEventListener("click", (e) => {
      const rmBtn = e.target.closest("[data-remove-script-prod]");
      if (!rmBtn) return;
      const idx = Number(rmBtn.dataset.removeScriptProd);
      if (!Number.isNaN(idx)) {
        state.scriptProductImages.splice(idx, 1);
        renderProductChips();
      }
    });

    $("#hiddenProductImageInput")?.addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = "";
      if (!files.length || !state.pendingProductTarget) return;
      await applyProductFiles(files, state.pendingProductTarget);
    });

    // Ảnh Sản phẩm (từ máy hoặc Kho ảnh / Thư viện #200) → `target`: "bulk" (mỗi ảnh 1 luồng) | "script" | id hàng
    async function applyProductFiles(files, target) {
      if (target === "bulk") {
        await addBulkProductsAndCreateStreams(files);
      } else if (target === "script") {
        const loadedObjs = await readFilesAsProductObjs(files);
        state.scriptProductImages.push(...loadedObjs);
        renderProductChips();
        const totalSp = state.scriptProductImages.length;
        showToast(
          `📦 Đã đính kèm ${loadedObjs.length} sản phẩm (Tổng: ${totalSp} Luồng SP) cho AI viết kịch bản!`
        );
      } else {
        const loadedObjs = await readFilesAsProductObjs(files);
        const row = state.batchRows.find((r) => r.id === target);
        if (row && loadedObjs[0]) {
          row.productImage = loadedObjs[0];
          sortBatchRowsByStream();
          renderProductChips();
          saveBatchRows();
          renderBatchTable();
          showToast(`Đã gắn ảnh Sản phẩm [${loadedObjs[0].name}] vào dòng!`);
        }
      }
    }

    $("#selectAllBatch")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      state.batchRows.forEach((r) => {
        r.selected = checked;
      });
      renderBatchTable();
    });

    $("#btnDeleteSelectedBatch")?.addEventListener("click", () => {
      const before = state.batchRows.length;
      state.batchRows = state.batchRows.filter((r) => !r.selected);
      sortBatchRowsByStream();
      renderProductChips();
      saveBatchRows();
      renderBatchTable();
      showToast(`Đã xóa ${before - state.batchRows.length} mục đã chọn.`);
    });

    $("#btnRunSelectedBatch")?.addEventListener("click", async () => {
      if (state.batchRows.length === 0) {
        createStreamsFromPrompt();
      }
      await runSelectedBatch();
    });
    $("#btnDownloadSelectedBatch")?.addEventListener("click", () => downloadSelectedBatch());

    const openFolderHandler = async () => {
      if (window.embongDesktop && window.embongDesktop.openMediaFolder) {
        await window.embongDesktop.openMediaFolder();
      } else {
        switchView("media");
      }
    };
    $("#btnOpenMediaFolder")?.addEventListener("click", openFolderHandler);
    $("#btnOpenMediaFolderGallery")?.addEventListener("click", openFolderHandler);

    // Table delegations
    $("#batchTableBody")?.addEventListener("input", (e) => {
      const t = e.target;
      const id = t.dataset.id;
      const row = state.batchRows.find((r) => r.id === id);
      if (!row) return;
      if (t.classList.contains("row-prompt-input")) {
        row.prompt = t.value;
        delete row.clipPlan; // sửa prompt tay thì bỏ storyboard
        scheduleSaveBatchRows();
      }
    });

    $("#batchTableBody")?.addEventListener("change", (e) => {
      const t = e.target;
      const id = t.dataset.id;
      const row = state.batchRows.find((r) => r.id === id);
      if (!row) return;

      if (t.classList.contains("row-check")) {
        row.selected = t.checked;
        renderBatchTable();
      } else if (t.classList.contains("row-mode-select")) {
        row.mode = t.value;
        row.stepOrder = row.mode === "image" ? 1 : 2;
        saveBatchRows();
        renderBatchTable();
      } else if (t.classList.contains("row-aspect-select")) {
        row.aspectRatio = t.value;
        saveBatchRows();
      } else if (t.classList.contains("row-duration-select")) {
        row.duration = t.value;
        saveBatchRows();
      } else if (t.classList.contains("row-quality-select")) {
        row.quality = t.value;
        saveBatchRows();
      }
    });

    $("#batchTableBody")?.addEventListener("click", (e) => {
      if (e.target.closest("[data-empty-create-from-prompt]")) {
        createStreamsFromPrompt();
        return;
      }
      if (e.target.closest("[data-empty-upload-products]")) {
        triggerBulkProductUpload();
        return;
      }
      const btn = e.target.closest("[data-row-action]");
      if (!btn) return;
      const action = btn.dataset.rowAction;
      const id = btn.dataset.id;
      const row = state.batchRows.find((r) => r.id === id);
      if (!row) return;

      if (action === "run") {
        runSingleRow(row);
      } else if (action === "delete") {
        state.batchRows = state.batchRows.filter((r) => r.id !== id);
        sortBatchRowsByStream();
        renderProductChips();
        saveBatchRows();
        renderBatchTable();
      } else if (action === "upload-character") {
        openSrcMenu(btn, "character", id);
      } else if (action === "clear-character") {
        row.characterImage = null;
        saveBatchRows();
        renderBatchTable();
      } else if (action === "preview-character" && row.characterImage?.dataUrl) {
        openMediaPreview(
          row.characterImage.dataUrl,
          "image",
          `Ảnh Nhân vật: ${row.characterImage.name || "Character"}`
        );
      } else if (action === "upload-product") {
        openSrcMenu(btn, "product", id);
      } else if (action === "clear-product") {
        row.productImage = null;
        sortBatchRowsByStream();
        renderProductChips();
        saveBatchRows();
        renderBatchTable();
      } else if (action === "preview-product" && row.productImage?.dataUrl) {
        openMediaPreview(
          row.productImage.dataUrl,
          "image",
          `Ảnh Sản phẩm: ${row.productImage.name || "Product"}`
        );
      } else if (action === "upload-ref") {
        openSrcMenu(btn, "ref", id);
      } else if (action === "clear-ref") {
        row.referenceImage = null;
        row.linkedImageRowId = "";
        saveBatchRows();
        renderBatchTable();
      } else if (action === "preview-ref" && row.referenceImage?.dataUrl) {
        openMediaPreview(row.referenceImage.dataUrl, "image", row.referenceImage.name || "Ảnh mẫu");
      } else if (action === "preview-media" && row.mediaUrl) {
        openMediaPreview(row.mediaUrl, row.mode, row.filename || "Kết quả Media");
      } else if (action === "preview-clip" && Array.isArray(row.clips)) {
        const clip = row.clips[Number(btn.dataset.clip || 0)];
        if (clip) openMediaPreview(clip.url, "video", clip.filename);
      } else if (action === "post") {
        window.PostView?.open({ rowId: row.id });
        switchView("post");
      } else if (action === "download-clips" && Array.isArray(row.clips)) {
        for (const c of row.clips) {
          const a = document.createElement("a");
          a.href = c.url;
          a.download = c.filename || "muse_clip.mp4";
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      }
    });

    $("#hiddenRowImageInput")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file || !state.pendingImageRowId) return;
      applyRefFile(file, state.pendingImageRowId);
    });

    // Ảnh khung đầu (từ máy hoặc Kho ảnh / Thư viện #200) → hàng `rowId`
    function applyRefFile(file, rowId) {
      const row = state.batchRows.find((r) => r.id === rowId);
      if (!row) return;

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const comma = dataUrl.indexOf(",");
        const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
        row.referenceImage = {
          name: file.name,
          mime: file.type || "image/png",
          dataUrl,
          b64,
        };
        saveBatchRows();
        renderBatchTable();
        showToast(`Đã gắn ảnh khung đầu [${file.name}] vào dòng!`);
      };
      reader.readAsDataURL(file);
    }

    // #200 Menu nguồn ảnh cho nút thêm ảnh ở Sản xuất (Thiết lập + cột Ảnh từng hàng): Từ máy / Kho ảnh / KOL / Thư viện.
    // Ảnh Kho / Thư viện về dạng File rồi đi đúng đường của ảnh tải từ máy (applyCharacterFile / applyProductFiles / applyRefFile).
    const SRC_ITEMS = [
      ["pc", "upload", "Từ máy"],
      ["kho", "images", "Kho ảnh"],
      ["kol", "contact-round", "KOL"],
      ["lib", "folder-open", "Thư viện"],
    ];
    let srcPop = null;
    function openSrcMenu(anchor, slot, target) {
      if (!srcPop) {
        srcPop = document.createElement("div");
        srcPop.className = "menu-wrap src-pop";
        srcPop.addEventListener("click", (e) => {
          const it = e.target.closest("[data-src]");
          if (it) pickFromSource(it.dataset.src, srcPop.dataset.slot, srcPop.dataset.target);
        });
        document.body.appendChild(srcPop);
      }
      const wasOpen = srcPop.classList.contains("open") && srcPop.anchor === anchor;
      srcPop.anchor = anchor;
      srcPop.dataset.slot = slot;
      srcPop.dataset.target = target;
      srcPop.innerHTML = `<div class="menu" role="menu">${SRC_ITEMS.filter(([k]) => k !== "kol" || slot === "character")
        .map(([k, icon, label]) => `<button class="menu-item" data-src="${k}">${ic(icon)}<span>${label}</span></button>`)
        .join("")}</div>`;
      const r = anchor.getBoundingClientRect();
      srcPop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 196))}px`;
      srcPop.style.top = `${r.top}px`;
      srcPop.style.height = `${r.height}px`;
      srcPop.classList.toggle("up", r.bottom + 200 > window.innerHeight);
      // ui.js đóng mọi menu ở cú bấm này (nút không phải data-menu-trigger) → mở ở nhịp sau
      setTimeout(() => srcPop.classList.toggle("open", !wasOpen));
    }

    function pickFromSource(src, slot, target) {
      const many = slot === "product" && target === "bulk";
      if (src === "pc") {
        if (slot === "character") {
          state.pendingCharacterTarget = target;
          return $("#hiddenCharacterImageInput")?.click();
        }
        if (slot === "ref") {
          state.pendingImageRowId = target;
          return $("#hiddenRowImageInput")?.click();
        }
        if (many) return triggerBulkProductUpload();
        state.pendingProductTarget = target;
        const input = $("#hiddenProductImageInput");
        if (input) {
          input.multiple = false;
          input.click();
        }
        return;
      }
      if (src === "kol") {
        return window.KolPicker?.open({
          hint: target === "bulk" ? "Bấm một KOL để làm ảnh Nhân vật cố định cho mọi luồng" : "Bấm một KOL để gắn vào ô Nhân vật của luồng",
          onPick: (kol, img) => {
            if (target === "bulk") return setBulkCharacter(img, kol.name);
            const row = state.batchRows.find((r) => r.id === target);
            if (!row) return;
            row.characterImage = img;
            saveBatchRows();
            renderBatchTable();
            showToast(`Đã gắn KOL [${kol.name}] vào ô Nhân vật của dòng!`);
          },
        });
      }
      window.KolPicker?.openImages({
        src,
        multi: many,
        hint: many ? "Bấm ảnh để chọn (mỗi ảnh = 1 luồng SP), rồi bấm Thêm" : undefined,
        onPick: (files) => {
          if (slot === "character") return applyCharacterFile(files[0], target);
          if (slot === "ref") return applyRefFile(files[0], target);
          return applyProductFiles(many ? files : files.slice(0, 1), target);
        },
      });
    }

    // Show & Hide Chrome Window buttons
    const showChromeHandler = async () => {
      try {
        showToast("👁 Đang sắp xếp gọn & hiển thị các cửa sổ Chrome trên màn hình...");
        await api("/admin/chrome/show", { method: "POST" });
        updateChromeVisibilityButtons(true);
        await loadStatus();
        showToast("👁 Đã xếp gọn và hiển thị các cửa sổ Chrome dạng lưới nhỏ!");
      } catch (err) {
        showToast(`Lỗi hiện Chrome: ${err.message}`, true);
      }
    };
    const hideChromeHandler = async () => {
      try {
        await api("/admin/chrome/hide", { method: "POST" });
        updateChromeVisibilityButtons(false);
        await loadStatus();
        showToast("🙈 Đã ẩn hoàn toàn cửa sổ Chrome khỏi màn hình (Vẫn chạy ngầm 100% tốc độ)!");
      } catch (err) {
        showToast(`Lỗi ẩn Chrome: ${err.message}`, true);
      }
    };
    $("#btnShowChromeWindow")?.addEventListener("click", showChromeHandler);
    $("#btnSideShowChrome")?.addEventListener("click", showChromeHandler);
    $("#btnHideChromeWindow")?.addEventListener("click", hideChromeHandler);
    $("#btnSideHideChrome")?.addEventListener("click", hideChromeHandler);

    // Accounts Actions
    // Nhập cookie từ file (JSON Cookie-Editor / chuỗi cookie): đọc file → điền ô Cookie → Lưu & kiểm tra luôn.
    // Kéo thả file vào ô Cookie cũng vậy.
    const importCookieFile = async (file) => {
      if (!file) return;
      try {
        const text = (await file.text()).trim();
        if (!text) return showToast("File cookie trống", true);
        $("#accCookieInput").value = text;
        $("#btnAddAccountManual")?.click();
      } catch (err) {
        showToast(`Không đọc được file: ${err.message}`, true);
      }
    };
    $("#btnAccCookieFile")?.addEventListener("click", () => $("#accCookieFile")?.click());
    $("#accCookieFile")?.addEventListener("change", (e) => {
      importCookieFile(e.target.files?.[0]);
      e.target.value = "";
    });
    $("#accCookieInput")?.addEventListener("dragover", (e) => e.preventDefault());
    $("#accCookieInput")?.addEventListener("drop", (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      e.preventDefault();
      importCookieFile(file);
    });

    $("#btnAddAccountManual")?.addEventListener("click", async () => {
      const name = $("#accNameInput")?.value.trim() || "";
      const cookies = $("#accCookieInput")?.value.trim() || "";
      if (!cookies) {
        showToast("Vui lòng dán dữ liệu Cookie Muse.ai!", true);
        return;
      }
      const btn = $("#btnAddAccountManual");
      if (btn) {
        btn.disabled = true;
        setBtnText(btn, "Đang kiểm tra...");
      }
      try {
        const res = await api("/admin/accounts", {
          method: "POST",
          body: { name, cookies, autoCheck: true },
        });
        $("#accNameInput").value = "";
        $("#accCookieInput").value = "";
        if (res.check && !res.check.ok) {
          showToast(
            `🔴 Tài khoản [${res.account.name}] báo DIE (Không dùng được): ${res.check.error}`,
            true
          );
        } else {
          showToast(
            `🟢 Tài khoản [${res.account.name}] đang LIVE (Dùng được)! (${res.account.cookie_count} cookies)`
          );
        }
        await loadAccounts();
        await loadStatus();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        if (btn) {
          btn.disabled = false;
          setBtnText(btn, "Lưu & kiểm tra");
        }
      }
    });

    let pendingBrowserLogins = 0;
    const updateBrowserLoginButtonLabel = () => {
      const btn = $("#btnBrowserLoginCookie");
      if (!btn) return;
      if (pendingBrowserLogins > 0) {
        setBtnText(btn, `Đang chờ ${pendingBrowserLogins} cửa sổ…`);
      } else {
        setBtnText(btn, "Đăng nhập mới");
      }
    };

    $("#btnBrowserLoginCookie")?.addEventListener("click", async () => {
      const baseName = $("#accNameInput")?.value.trim() || "";
      const count = Math.max(1, Math.min(8, Number($("#multiLoginCountSelect")?.value || 1)));

      showToast(
        count > 1
          ? `🌐 Đang mở ${count} cửa sổ Chrome độc lập (Profile riêng) để bạn đăng nhập ${count} tài khoản Muse cùng lúc!`
          : "🌐 Đang mở cửa sổ Chrome độc lập! Hãy đăng nhập tài khoản Muse.ai, tool sẽ tự bắt Cookie & thêm tài khoản mới..."
      );

      for (let i = 0; i < count; i += 1) {
        if (i > 0) {
          await new Promise((r) => setTimeout(r, 700));
        }
        const winName = baseName && count > 1 ? `${baseName} #${i + 1}` : baseName;
        pendingBrowserLogins += 1;
        updateBrowserLoginButtonLabel();

        api("/admin/accounts/browser-login", {
          method: "POST",
          body: {
            name: winName,
            forceNewProfile: true,
            slotOffset: i,
            timeoutSec: 240,
          },
        })
          .then(async (res) => {
            showToast(
              `🟢 Đã lưu [${res.account.name}] LIVE (Profile :${res.cdp_port || res.account.cdp_port || 9225}) — ${res.cookie_count} cookies!`
            );
            await loadAccounts();
            await loadStatus();
          })
          .catch((err) => {
            showToast(`Lỗi lấy Cookie từ Chrome: ${err.message}`, true);
          })
          .finally(() => {
            pendingBrowserLogins = Math.max(0, pendingBrowserLogins - 1);
            updateBrowserLoginButtonLabel();
          });
      }
    });

    $("#btnRenewAllAccounts")?.addEventListener("click", async () => {
      const btn = $("#btnRenewAllAccounts");
      if (btn) {
        btn.disabled = true;
        setBtnText(btn, "Đang kiểm tra...");
      }
      showToast("Đang mở Chrome kiểm tra LIVE / DIE và gia hạn 48h cho toàn bộ tài khoản...");
      try {
        const res = await api("/admin/accounts/renew-all", { method: "POST" });
        const results = res.results || [];
        const liveCount = results.filter((r) => r.ok).length;
        const dieCount = results.length - liveCount;
        showToast(
          `Kiểm tra hoàn tất: 🟢 ${liveCount} tài khoản LIVE · 🔴 ${dieCount} tài khoản DIE!`,
          dieCount > 0 && liveCount === 0
        );
        await loadAccounts();
        await loadStatus();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        if (btn) {
          btn.disabled = false;
          setBtnText(btn, "Kiểm tra tất cả");
        }
      }
    });

    $("#accountsTableBody")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-acc-action]");
      if (!btn) return;
      const action = btn.dataset.accAction;
      const id = btn.dataset.id;

      try {
        if (action === "delete") {
          await api(`/admin/accounts/${id}`, { method: "DELETE" });
          showToast("Đã xóa tài khoản.");
        } else if (action === "toggle") {
          await api(`/admin/accounts/${id}/toggle`, { method: "POST" });
        } else if (action === "open-chrome") {
          btn.disabled = true;
          setBtnText(btn, "Đang mở...");
          showToast("🌐 Đang mở cửa sổ Chrome riêng của tài khoản này...");
          const r = await api(`/admin/accounts/${id}/open-chrome`, { method: "POST" });
          if (r.ok) {
            showToast(
              `🟢 Đã mở & đồng bộ [${r.account?.name || id}] LIVE trên Chrome (:${r.cdp_port || 9225})!`
            );
          }
        } else if (action === "renew") {
          btn.disabled = true;
          setBtnText(btn, "Đang kiểm tra...");
          const r = await api(`/admin/accounts/${id}/renew`, { method: "POST" });
          if (r.ok) {
            showToast(
              `🟢 Tài khoản LIVE (Dùng được)! VM: ${r.vm_state || "RUNNING"}, hạn Cookie: ${r.expires_in_hours || 48}h`
            );
          } else {
            showToast(`🔴 Tài khoản DIE (Không dùng được): ${r.error}`, true);
          }
        } else if (action === "quota") {
          btn.disabled = true;
          setBtnText(btn, "Đang đo quota...");
          const r = await api(`/admin/accounts/${id}/quota`, { method: "POST" });
          if (r.ok) {
            showToast(`Quota đã dùng: ${r.quota.used_percent}`);
          } else {
            showToast(`Lỗi kiểm tra Quota: ${r.error}`, true);
          }
        }
        await loadAccounts();
        await loadStatus();
      } catch (err) {
        showToast(err.message, true);
        await loadAccounts();
      }
    });

    // Chat & Script Generator
    const sendChatHandler = async () => {
      if ($("#chatBox")?.dataset.tab === "agent") return; // tab Trợ lý: assets/script-ai.js
      const input = $("#chatPromptInput");
      const box = $("#chatMessagesBox");
      const prompt = input?.value.trim() || "";
      if (!prompt || !box) return;
      input.value = "";

      const userDiv = document.createElement("div");
      userDiv.className = "chat-msg user";
      userDiv.textContent = prompt;
      box.appendChild(userDiv);

      const botDiv = document.createElement("div");
      botDiv.className = "chat-msg assistant";
      botDiv.textContent = "Muse-Spark đang trả lời…";
      box.appendChild(botDiv);
      box.scrollTop = box.scrollHeight;

      const model = $("#chatModelSelect")?.value || "muse-spark";
      try {
        const res = await fetch("/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [{ role: "user", content: prompt }],
            stream: true,
          }),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error?.message || `HTTP ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let fullText = "";
        botDiv.textContent = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunkStr = decoder.decode(value, { stream: true });
          for (const line of chunkStr.split("\n")) {
            if (line.startsWith("data: ") && line !== "data: [DONE]") {
              try {
                const payload = JSON.parse(line.slice(6));
                const delta = payload.choices?.[0]?.delta?.content || "";
                if (delta) {
                  fullText += delta;
                  botDiv.textContent = fullText;
                  box.scrollTop = box.scrollHeight;
                }
              } catch (_err) {
                // ignore
              }
            }
          }
        }
        if (!fullText) botDiv.textContent = "(Không có nội dung trả về)";
      } catch (err) {
        botDiv.textContent = `Lỗi: ${err.message}`;
      }
    };

    $("#btnSendChat")?.addEventListener("click", sendChatHandler);
    $("#chatPromptInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") sendChatHandler();
    });
    $("#btnClearChat")?.addEventListener("click", () => {
      if ($("#chatBox")?.dataset.tab === "agent") return;
      const box = $("#chatMessagesBox");
      if (box) box.innerHTML = "";
    });

    $("#scriptProviderSelect")?.addEventListener("change", (e) => {
      const isGemini = e.target.value === "gemini";
      const isAgy = e.target.value === "agy";
      if ($("#geminiKeyConfigBox")) {
        $("#geminiKeyConfigBox").style.display = isGemini ? "flex" : "none";
      }
      if ($("#scriptGeminiModelSelect")) {
        $("#scriptGeminiModelSelect").disabled = !isGemini;
        $("#scriptGeminiModelSelect").style.display = isAgy ? "none" : "";
      }
      if ($("#scriptAgyModelSelect")) $("#scriptAgyModelSelect").style.display = isAgy ? "" : "none";
    });

    $("#btnTestGeminiKey")?.addEventListener("click", async () => {
      const apiKey = $("#scriptGeminiKeyInput")?.value.trim() || "";
      const model = $("#scriptGeminiModelSelect")?.value || "gemini-2.5-flash";
      if (!apiKey) {
        showToast("Vui lòng nhập Google Gemini API Key (AIzaSy...)!", true);
        return;
      }
      const btn = $("#btnTestGeminiKey");
      if (btn) {
        btn.disabled = true;
        setBtnText(btn, "Đang kiểm tra...");
      }
      try {
        const res = await api("/admin/ai/test-gemini", {
          method: "POST",
          body: { apiKey, model },
        });
        if ($("#setGeminiApiKey")) $("#setGeminiApiKey").value = apiKey;
        showToast(`🟢 Gemini API Key hoạt động tốt (${res.model})! Đã lưu tự động.`);
      } catch (err) {
        showToast(`🔴 Lỗi Gemini API Key: ${err.message}`, true);
      } finally {
        if (btn) {
          btn.disabled = false;
          setBtnText(btn, "Kiểm tra");
        }
      }
    });

    $("#btnGenerateScriptPrompts")?.addEventListener("click", async () => {
      const topic = $("#scriptTopicInput")?.value.trim() || "";
      if (!topic) {
        showToast("Vui lòng nhập chủ đề kịch bản!", true);
        return;
      }
      const provider = $("#scriptProviderSelect")?.value || "gemini";
      const apiKey =
        $("#scriptGeminiKeyInput")?.value.trim() ||
        $("#setGeminiApiKey")?.value.trim() ||
        "";
      const model =
        provider === "agy"
          ? $("#scriptAgyModelSelect")?.value || ""
          : $("#scriptGeminiModelSelect")?.value || "gemini-2.5-flash";
      const skillId = $("#scriptSkillSelect")?.value || "";
      const count = Number($("#scriptCountSelect")?.value || 3);
      const mode = "video";
      const duration = $("#scriptDurationSelect")?.value || "20s";
      const quality = $("#scriptQualitySelect")?.value || "4K";

      if (provider === "gemini" && !apiKey) {
        showToast(
          "Vui lòng dán Google Gemini API Key vào ô phía trên (hoặc đổi sang nguồn Muse-Spark)!",
          true
        );
        if ($("#scriptOptions")) $("#scriptOptions").open = true;
        $("#scriptGeminiKeyInput")?.focus();
        return;
      }

      const btn = $("#btnGenerateScriptPrompts");
      const outBox = $("#scriptResultOutput");
      if (btn) {
        btn.disabled = true;
        setBtnText(
          btn,
          provider === "gemini"
            ? `Gemini (${model}) đang viết…`
            : provider === "agy"
            ? `Antigravity đang viết…`
            : provider === "claude"
            ? `Claude đang viết…`
            : `Muse-Spark đang viết…`
        );
      }

      // agy phải chờ lệnh khác (Đạo diễn AI / QC) thì báo đang xếp hàng thay vì treo im (#48).
      let agyQueuePoll = null;
      if (provider === "agy" && btn) {
        agyQueuePoll = setInterval(async () => {
          try {
            const q = await api("/admin/ai/agy-queue");
            if (agyQueuePoll)
              setBtnText(btn, q.waiting ? "AI đang bận việc khác, đang xếp hàng…" : "Antigravity đang viết…");
          } catch (_err) {
            // giữ chữ cũ
          }
        }, 2000);
      }

      try {
        const prodList =
          state.scriptProductImages.length > 0
            ? state.scriptProductImages
            : state.bulkProductImages;
        const res = await api("/admin/ai/generate-script", {
          method: "POST",
          body: {
            provider,
            apiKey,
            model,
            skillId,
            topic,
            count,
            mode,
            duration,
            quality,
            characterImage: state.scriptCharacterImage
              ? {
                  b64: state.scriptCharacterImage.b64,
                  mime: state.scriptCharacterImage.mime,
                  name: state.scriptCharacterImage.name,
                }
              : null,
            productImages: prodList.map((p) => ({
              b64: p.b64,
              mime: p.mime,
              name: p.name,
            })),
          },
        });
        if (outBox) {
          outBox.value = Array.isArray(res.prompts)
            ? res.prompts.join("\n")
            : res.text || "";
        }
        const vidLines =
          Array.isArray(res.videoPrompts) && res.videoPrompts.length
            ? res.videoPrompts
            : Array.isArray(res.prompts)
            ? res.prompts
            : [];
        if (vidLines.length && $("#bulkVideoPromptsInput")) {
          const joinedVid = vidLines.join(" ");
          $("#bulkVideoPromptsInput").value = joinedVid;
          localStorage.setItem("embong_fixed_video_prompt", joinedVid);
        }
        if (apiKey && $("#setGeminiApiKey")) {
          $("#setGeminiApiKey").value = apiKey;
        }
        showToast(
          `✨ Đã tạo xong kịch bản Video bằng ${
            res.provider === "gemini"
              ? `Google Gemini (${res.model})`
              : res.provider === "agy"
              ? `Antigravity (${res.model})`
              : res.provider === "claude"
              ? "Claude"
              : "Muse-Spark"
          } và tự nạp vào Prompt Video Cố Định!`
        );
      } catch (err) {
        showToast(`Lỗi tạo kịch bản AI: ${err.message}`, true);
      } finally {
        clearInterval(agyQueuePoll);
        agyQueuePoll = null;
        if (btn) {
          btn.disabled = false;
          setBtnText(btn, "Viết kịch bản");
        }
      }
    });

    const pushScriptToBatchTable = () => {
      const lines = String($("#scriptResultOutput")?.value || "")
        .split("\n")
        .map((l) => l.replace(/^\[(IMAGE|ANH|ẢNH|VIDEO|VID)\]\s*:?\s*/i, "").trim())
        .filter(Boolean);
      if (!lines.length) {
        showToast("Chưa có nội dung Prompt Video nào để đẩy sang bảng!", true);
        return false;
      }
      const duration = $("#scriptDurationSelect")?.value || "20s";
      const quality = $("#scriptQualitySelect")?.value || "4K";

      if ($("#bulkVideoPromptsInput")) {
        const fixedVid = lines.join(" ");
        $("#bulkVideoPromptsInput").value = fixedVid;
        localStorage.setItem("embong_fixed_video_prompt", fixedVid);
      }

      if ($("#bulkDurationSelect")) $("#bulkDurationSelect").value = duration;
      if ($("#bulkQualitySelect")) $("#bulkQualitySelect").value = quality;

      if (state.scriptCharacterImage) {
        state.bulkCharacterImage = { ...state.scriptCharacterImage };
        if ($("#bulkCharacterThumb")) $("#bulkCharacterThumb").src = state.bulkCharacterImage.dataUrl;
        if ($("#bulkCharacterName")) $("#bulkCharacterName").textContent = state.bulkCharacterImage.name;
        if ($("#bulkCharacterPreviewBox")) $("#bulkCharacterPreviewBox").style.display = "inline-flex";
      }

      if (state.scriptProductImages.length > 0) {
        const fixedVidPrompt =
          ($("#bulkVideoPromptsInput")?.value || "").trim() || DEFAULT_FIXED_VIDEO_PROMPT;
        const aspectRatio = $("#bulkAspectSelect")?.value || "9:16";
        const accountId = $("#bulkAccountSelect")?.value || "";
        const accObj = state.accounts.find((a) => a.id === accountId);
        const accountName = accObj ? accObj.name : "Tự động LRU";

        for (const r of state.batchRows) {
          if (r.status === "done") r.selected = false;
        }

        for (const prodImg of state.scriptProductImages) {
          const nextIdx = state.batchRows.length + 1;
          const streamId = prodImg.id || `stream_sp_${Date.now()}_${nextIdx}`;
          const shortName = (prodImg.name || `SP ${nextIdx}`).replace(/\.[^.]+$/, "").slice(0, 18);
          state.batchRows.push({
            id: uid(),
            selected: true,
            streamId,
            streamIndex: nextIdx,
            streamLabel: `Luồng SP #${nextIdx} (${shortName})`,
            stepOrder: 1,
            mode: "video",
            prompt: fixedVidPrompt,
            aspectRatio,
            duration,
            quality,
            characterImage: state.bulkCharacterImage ? { ...state.bulkCharacterImage } : null,
            productImage: { ...prodImg, id: streamId },
            referenceImage: null,
            linkedImageRowId: "",
            accountId,
            accountName,
            status: "idle",
            mediaUrl: "",
            filename: "",
            error: "",
          });
        }
      }

      syncStreamsFromProducts({ preserveFinished: true });
      switchView("batch");
      const spCount = state.batchRows.length;
      if (spCount > 0) {
        showToast(
          `📥 Đã cập nhật Prompt Video Cố Định & sẵn sàng ${spCount} Luồng tạo Video!`
        );
      } else {
        showToast(
          `📥 Đã lưu vào Prompt Video Cố Định! Hãy ném Ảnh Sản phẩm vào để tạo Luồng Video chạy ngay.`
        );
      }
      return spCount > 0;
    };

    $("#btnPushScriptToBatch")?.addEventListener("click", () => {
      pushScriptToBatchTable();
    });

    $("#btnPushAndRunScriptBatch")?.addEventListener("click", async () => {
      const ok = pushScriptToBatchTable();
      if (ok) {
        await runSelectedBatch();
      }
    });

    // Media Gallery
    $("#mediaFilterSelect")?.addEventListener("change", () => ((mediaLk.limit = 0), renderMediaGallery()));
    const mg = $("#mediaGalleryGrid");
    mg?.addEventListener("mouseover", (e) => {
      const img = e.target.closest?.("img.is-poster[data-video]");
      if (img) hoverVideo(img).play().catch(() => {});
    });
    mg?.addEventListener("error", (e) => e.target.matches?.("img.is-poster[data-video]") && hoverVideo(e.target), true); // FlowFit tắt: về <video> như cũ
    $("#btnRefreshMedia")?.addEventListener("click", () => loadMedia());
    $("#mediaGalleryGrid")?.addEventListener("click", async (e) => {
      const go = e.target.closest("[data-goto-view]");
      if (go) {
        if (go.dataset.postUrl) window.PostView?.open({ media: { url: go.dataset.postUrl, name: go.dataset.postName } });
        switchView(go.dataset.gotoView);
        if (go.dataset.publishUrl) window.PublishView?.open({ url: go.dataset.publishUrl, name: go.dataset.publishName });
        return;
      }
      const prev = e.target.closest("[data-media-preview]");
      if (prev) {
        openMediaPreview(
          prev.dataset.mediaPreview,
          prev.dataset.mediaType,
          prev.dataset.mediaName
        );
        return;
      }
      const del = e.target.closest("[data-media-delete]");
      if (del) {
        const name = del.dataset.mediaDelete;
        await api(`/admin/media/${encodeURIComponent(name)}`, { method: "DELETE" });
        showToast(`Đã xóa ${name}`);
        loadMedia();
        loadStatus();
      }
    });

    // Tasks & Logs
    $("#btnRefreshTasks")?.addEventListener("click", () => loadTasksAndLogs());
    $("#btnClearTasks")?.addEventListener("click", async () => {
      await api("/admin/tasks", { method: "DELETE" });
      showToast("Đã xóa lịch sử tiến trình.");
      loadTasksAndLogs();
      loadStatus();
    });

    // API & Settings
    $("#btnCopyBaseUrl")?.addEventListener("click", () => {
      navigator.clipboard.writeText($("#apiBaseUrlInput")?.value || "");
      showToast("Đã sao chép OpenAI Base URL!");
    });
    $("#btnCopyApiKey")?.addEventListener("click", () => {
      navigator.clipboard.writeText($("#apiKeyInput")?.value || "");
      showToast("Đã sao chép API Key!");
    });
    $("#btnRotateApiKey")?.addEventListener("click", async () => {
      const res = await api("/admin/apikey/rotate", { method: "POST" });
      if ($("#apiKeyInput")) $("#apiKeyInput").value = res.api_key;
      await loadStatus();
      showToast("Đã tạo API Key mới!");
    });
    $("#btnSaveSettings")?.addEventListener("click", async () => {
      const geminiKey =
        $("#setGeminiApiKey")?.value.trim() ||
        $("#scriptGeminiKeyInput")?.value.trim() ||
        "";
      await api("/admin/settings", {
        method: "POST",
        body: {
          maxConcurrency: Number($("#setMaxConcurrency")?.value || 3),
          keepaliveIntervalMinutes: Number($("#setKeepaliveMin")?.value || 360),
          genTimeout: Number($("#setGenTimeout")?.value || 180),
          videoTimeout: Number($("#setVideoTimeout")?.value || 600),
          geminiApiKey: geminiKey,
          geminiModel: $("#scriptGeminiModelSelect")?.value || "gemini-2.5-flash",
          aiModel: $("#setAiModel")?.value || "",
        },
      });
      if ($("#setAiModel")) delete $("#setAiModel").dataset.dirty;
      if (geminiKey && $("#scriptGeminiKeyInput")) {
        $("#scriptGeminiKeyInput").value = geminiKey;
      }
      showToast("Đã lưu cấu hình hệ thống & Gemini API Key!");
      loadStatus();
    });

    // Modal close
    $("#modalCloseBtn")?.addEventListener("click", () => {
      $("#mediaPreviewModal")?.classList.add("hidden");
      if ($("#modalMediaBody")) $("#modalMediaBody").innerHTML = "";
    });
    $("#mediaPreviewModal")?.addEventListener("click", (e) => {
      if (e.target.id === "mediaPreviewModal") {
        $("#mediaPreviewModal")?.classList.add("hidden");
        if ($("#modalMediaBody")) $("#modalMediaBody").innerHTML = "";
      }
    });
  }

  // ==================== INIT ====================
  async function init() {
    $all("textarea, input[type='text']").forEach((el) => {
      el.setAttribute("spellcheck", "false");
    });
    initFixedPrompts();
    initAudioControls();
    applyTheme(state.theme);
    applyZoom(state.zoom);
    bindEvents();
    bindAiAccounts();
    await Promise.all([loadStatus(), loadAccounts(), loadBatchRows()]);
    setInterval(() => {
      loadStatus();
    }, 2000);
    loadAgyLine();
    setInterval(loadAgyLine, 15000);
  }

  // Cho tab Hậu kỳ (assets/post.js) dùng chung toast, điều hướng và bảng luồng.
  // Đạo diễn AI (assets/director.js) đọc ảnh Nhân vật / SP và chạy luồng theo storyboard.
  // Dòng luồng mở rộng (assets/clips.js) vẽ lại / lưu bảng sau QC và làm lại clip.
  window.EmBongUI = {
    showToast,
    switchView,
    getRows: () => state.batchRows,
    getBulkImages: () => ({ character: state.bulkCharacterImage, products: state.bulkProductImages || [] }),
    // Kịch bản AI (assets/script-ai.js): Trợ lý gửi ảnh tham chiếu của khung viết kịch bản.
    getScriptImages: () => ({ character: state.scriptCharacterImage, products: state.scriptProductImages || [] }),
    runPlannedRow,
    addSessionImages,
    attachImages,
    setBulkCharacter,
    openPreview: openMediaPreview,
    renderRows: renderBatchTable,
    saveRows: saveBatchRows,
  };

  document.addEventListener("DOMContentLoaded", init);
})();
