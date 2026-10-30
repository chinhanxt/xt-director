"use strict";
/* Tab Video mẫu (#159): nhập video (file / link) → thẻ có ảnh bìa ngay → 4 bước Tải · Cắt khung · Nghe lời · AI học
   → trang kết quả Hook · Nhịp · Chữ · Chuyển cảnh · Hiệu ứng · Màu · Nhạc (mỗi mục một khung hình bằng chứng)
   → "Dùng trong Hậu kỳ" mở tab Phong cách với phong cách vừa học; "Xem skill" đọc skills/post/styles/<id>.md.
   API: FlowFit /api/references (flowfit/video_references.py). */
(() => {
  const STEPS = ["Tải", "Cắt khung", "Nghe lời", "AI học"];
  const STEP_OF = { queued: 0, downloading: 0, probing: 0, extracting: 1, listening: 2, analyzing: 3, done: 4 };
  const ACTIVE = new Set(["queued", "downloading", "probing", "extracting", "listening", "analyzing"]);

  // bước đang chạy (0–3), 4 = xong; lỗi / hủy: bước dừng lại = bước cuối đã tới (job.failed_at nếu có) hoặc 0
  const stepOf = (job) => (job.status in STEP_OF ? STEP_OF[job.status] : job.failed_step ?? 0);
  const statusText = (job) =>
    job.status === "done" ? "Đã học" : job.status === "failed" ? "Lỗi" : job.status === "cancelled" ? "Đã hủy" : `${STEPS[stepOf(job)]}…`;

  const nameOf = (j) => j.name || j.style_name || j.title || "Video mẫu";
  const fmt = (x, d = 1) => String(Math.round(x * 10 ** d) / 10 ** d).replace(".", ",");

  // khung hình bằng chứng gần mốc t nhất trong analysis.frames (#173: máy đã cắt khung đúng mốc từng mục, measure.moments)
  function frameAt(job, t) {
    const fr = job.analysis?.frames || [];
    if (!fr.length) return job.poster || "";
    return fr.reduce((a, b) => (Math.abs(b.time - t) < Math.abs(a.time - t) ? b : a)).url;
  }

  // #183 tóm tắt 1 câu in đậm + phần còn lại (thu gọn "Xem thêm"); câu đầu quá dài thì cắt ở ranh giới từ
  function brief(txt) {
    const t = String(txt || "").replace(/\s+/g, " ").trim();
    const m = t.match(/^(.{12,170}?)(?:([.!?…])\s|\s·\s)/);
    if (m) return { sum: m[1] + (m[2] || ""), more: t.slice(m[0].length).trim() };
    if (t.length <= 170) return { sum: t, more: "" };
    return { sum: t.slice(0, t.lastIndexOf(" ", 150)) + "…", more: t };
  }

  // 7 mục trang kết quả: số đo máy (measure) + lời AI (analysis.style / skill)
  function sections(job, style) {
    const m = job.measure || {};
    const ai = job.analysis?.style || {};
    const sk = style || {};
    const looks = sk.looks || {};
    const p = sk.picks || {};
    const start = m.window?.start || 0;
    const cut = (m.cuts || [])[0] ?? start + 1;
    const text = (m.text || [])[0];
    const flash = (m.flashes || [])[0];
    const music = m.music || {};
    const posName = { top: "trên", center: "giữa", bottom: "dưới" };
    const at = m.moments || {};
    const ocr = m.ocr || [];
    return [
      { k: "hook", nm: "Hook 3 s đầu", ic: "zap", t: at.hook ?? start + 0.3,
        txt: sk.formula?.hook || ai.hook || "",
        tags: m.hook ? [`${m.hook.cuts ?? 0} lần cắt`, m.hook.text?.length ? "có chữ" : "không chữ", m.hook.flash ? "có flash" : ""] : [] },
      { k: "nhip", nm: "Nhịp cắt", ic: "scissors", t: at.nhip ?? cut,
        txt: sk.formula?.middle || ai.pacing || "",
        tags: m.shot_count ? [`${m.shot_count} shot`, m.avg_shot ? `trung bình ${fmt(m.avg_shot)} s` : "", ...(m.shots || []).slice(0, 8).map((s) => `${fmt(s)} s`)] : [] },
      { k: "chu", nm: "Chữ trên hình", ic: "type", t: at.chu ?? (text ? text.t + 0.1 : start + 0.3),
        txt: (sk.text_looks || []).map((x) => `${x.role}: ${x.pos}, ${x.size}, ${x.color}, font gần ${x.font}, ${x.anim}`).join(" · ") || ai.type || "",
        swatch: ocr[0]?.color,
        tags: ocr.length
          ? [...ocr.slice(0, 4).map((x) => `"${x.text}" · ${posName[x.pos] || x.pos} · ${x.color}`), sk.font ? `font gần ${sk.font}` : ""]
          : (m.text || []).slice(0, 4).map((x) => `${posName[x.pos] || x.pos} · cao ${Math.round(x.size * 100)}%`) },
      { k: "chuyen", nm: "Chuyển cảnh", ic: "arrow-left-right", t: at.chuyen ?? cut + 0.08,
        txt: looks.transitions || "", tags: (p.joins || []).map((id) => id.replace(/^noi-/, "nối ")) },
      { k: "fx", nm: "Hiệu ứng", ic: "sparkles", t: at.fx ?? (flash ? flash.t0 : cut),
        txt: looks.effects || ai.camera || "",
        tags: [...(m.flashes || []).map((f) => `flash ${fmt(f.t0, 2)} s`), ...(p.fx || [])] },
      { k: "mau", nm: "Màu / tông", ic: "palette", t: at.mau ?? (m.window ? (m.window.start + m.window.end) / 2 : 1),
        txt: looks.color || m.color?.label || "", swatch: m.color?.mean, palette: m.color?.palette || [],
        tags: m.color ? [m.color.label, `sáng ${Math.round(m.color.brightness * 100)}%`, `bão hoà ${Math.round(m.color.saturation * 100)}%`,
                         m.color.accent ? `nhấn ${m.color.accent}` : ""] : [] },
      { k: "nhac", nm: "Nhạc · SFX", ic: "music", t: at.nhac ?? start + 1,
        txt: [looks.music, looks.sfx, ai.sound].filter(Boolean).join(" · "),
        tags: [music.bpm ? `${fmt(music.bpm, 0)} BPM` : m.music ? "không đo được nhịp" : "",
               music.cuts_on_beat ? `${Math.round((music.cuts_on_beat.ratio || 0) * 100)}% chỗ cắt đúng phách` : "",
               p.music ? `gần nhất: ${p.music.replace(/^nhac-/, "")}` : ""] },
    ].map((s) => ({ ...s, ...brief(s.txt), tags: s.tags.filter(Boolean) }));
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { STEPS, stepOf, statusText, sections, frameAt, brief, nameOf };
    return;
  }

  // ==================== UI ====================
  const $ = (sel) => document.querySelector(sel);
  const ic = (name) => `<i data-lucide="${name}"></i>`;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const toast = (t, err) => window.EmBongUI?.showToast(t, err);
  const API = "/flowfit/api/references";
  const file = (u) => (u ? `/flowfit${u}` : "");
  const st = { jobs: [], open: "", styles: {}, timer: 0, busy: false };

  async function call(path, opts = {}) {
    const r = await fetch(API + path, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.detail || `HTTP ${r.status}`);
    return data;
  }

  async function load() {
    try {
      st.jobs = await call("");
    } catch (err) {
      $("#rfGrid").innerHTML = `<div class="rf-empty">${ic("circle-alert")}<strong>Chưa kết nối được FlowFit</strong><span>${esc(err.message)}</span></div>`;
      return;
    }
    paint();
    clearTimeout(st.timer);
    if (st.jobs.some((j) => ACTIVE.has(j.status))) st.timer = setTimeout(load, 1000);
  }

  function card(j) {
    const now = stepOf(j);
    const bad = j.status === "failed" || j.status === "cancelled";
    const bars = STEPS.map((_, i) => `<i class="${i < now ? "ok" : i === now && !bad ? "now" : ""}"></i>`).join("");
    const lbl = STEPS.map((s, i) => `<span class="${i === now && !bad ? "now" : ""}">${s}</span>`).join("");
    const badge = j.status === "done" ? `<span class="rf-badge done">${ic("circle-check")}Đã học</span>` : bad ? `<span class="rf-badge failed">${ic("circle-alert")}${statusText(j)}</span>` : `<span class="rf-badge">${ic("loader-circle")}${statusText(j)}</span>`;
    const m = j.measure;
    const facts = j.legacy ? `<span class="rf-old">${ic("history")}Bản cũ</span>` :
      m ? [m.shot_count ? `${m.shot_count} shot` : "", m.music?.bpm ? `${Math.round(m.music.bpm)} BPM` : m.music ? "không nhạc" : ""].filter(Boolean).join(" · ") : "";
    return `<div class="rf-card${st.open === j.id ? " on" : ""}" data-ref="${esc(j.id)}" title="${esc(nameOf(j))}">` +
      `<div class="rf-poster">${j.poster ? `<img src="${file(j.poster)}" alt="" loading="lazy" decoding="async" draggable="false" />` : `<span class="rf-ph">${ic("film")}</span>`}${badge}</div>` +
      `<div class="rf-meta"><b>${esc(nameOf(j))}</b>` +
      (j.status === "done" ? (facts ? `<small>${facts}</small>` : "") :
        `<div class="rf-steps">${bars}</div><div class="rf-steplbl">${lbl}</div>`) +
      (bad ? `<div class="rf-err">${esc(j.error)}</div><div class="rf-acts"><button class="btn sm" data-retry="${esc(j.id)}">${ic("rotate-ccw")}Thử lại</button><button class="btn sm btn-ghost" data-del="${esc(j.id)}" title="Xóa video mẫu">${ic("trash-2")}</button></div>` : "") +
      `</div></div>`;
  }

  // #192: tìm không dấu theo tên, lọc trạng thái, sắp xếp, đếm "x / tổng", tải dần (ListKit)
  const lk = { q: "", sort: "new", kind: "all", limit: 0 };
  const KINDS = [["all", "Mọi trạng thái"], ["done", "Đã học"], ["run", "Đang học"], ["bad", "Lỗi / hủy"]];
  const kindOf = (j) => (j.status === "done" ? "done" : ACTIVE.has(j.status) ? "run" : "bad");
  function paint() {
    const grid = $("#rfGrid");
    if (!grid) return;
    $("#rfStDone").textContent = st.jobs.filter((j) => j.status === "done").length;
    const kit = window.ListKit;
    const bar = $("#rfLk");
    if (kit && bar && !bar.firstChild) {
      bar.innerHTML = kit.bar("ref", lk, { placeholder: "Tìm video mẫu", kinds: KINDS });
      kit.register("ref", lk, paint);
    }
    const res = kit ? kit.query(st.jobs, lk, { name: nameOf, kind: kindOf }) : { list: st.jobs, total: st.jobs.length, matched: st.jobs.length };
    kit?.count("ref", res);
    if (kit?.append(grid, "ref", lk, res, ".rf-card", card)) return paintDetail();
    grid.innerHTML = st.jobs.length ? res.list.map(card).join("") + (kit ? kit.foot("ref", res, { none: "Không có video mẫu khớp" }) : "") :
      `<div class="rf-empty">${ic("clapperboard")}<strong>Chưa có video mẫu</strong><span>Tải video lên hoặc dán link. App đo nhịp cắt, chữ, hiệu ứng, màu, nhạc rồi AI viết thành phong cách dùng ở Hậu kỳ.</span></div>`;
    paintDetail();
  }

  async function paintDetail() {
    const box = $("#rfDetail");
    const j = st.jobs.find((x) => x.id === st.open);
    if (!j || j.status !== "done") return box.classList.add("hidden");
    box.classList.remove("hidden");
    if (!st.styles[j.id]) {
      try {
        st.styles[j.id] = await call(`/${j.id}/skill`);
      } catch {
        st.styles[j.id] = { style: null, markdown: "" };
      }
    }
    const style = st.styles[j.id].style;
    const html =
      `<div class="rf-dh"><h2>${esc(nameOf(j))}${style?.description ? `<small>${esc(style.description)}</small>` : ""}</h2><button class="icon-btn" data-close title="Đóng">${ic("x")}</button></div>` +
      (j.legacy
        ? `<div class="rf-legacy">${ic("history")}<div><b>Bản cũ, chưa có số đo</b><span>Học lại để đo nhịp cắt, đọc chữ, màu, nhạc theo cách mới. Dùng lại video đã tải.</span></div></div>` +
          `<div class="rf-dacts"><button class="btn btn-primary" data-relearn="${esc(j.id)}">${ic("rotate-cw")}Học lại</button><button class="btn btn-ghost" data-del="${esc(j.id)}">${ic("trash-2")}Xóa</button></div>`
        : `<div class="rf-dacts"><button class="btn btn-primary" data-use="${esc(j.id)}">${ic("arrow-right")}Dùng trong Hậu kỳ</button><button class="btn" data-skill="${esc(j.id)}">${ic("file-text")}Xem skill</button><button class="btn btn-ghost" data-del="${esc(j.id)}">${ic("trash-2")}Xóa</button></div>`) +
      (j.timeline ? `<div><img class="rf-tl" src="${file(j.timeline)}" alt="Dải khung hình và sóng âm" /><div class="rf-tlnote">Dải khung hình + sóng âm: vạch đỏ = chỗ cắt, vạch vàng = phách nhạc.</div></div>` : "") +
      sections(j, style).map((s) =>
        `<div class="rf-sec" data-sec="${s.k}"><img src="${file(frameAt(j, s.t))}" alt="" loading="lazy" /><div class="rf-sb">` +
        `<h3>${ic(s.ic)}${esc(s.nm)}${[s.swatch, ...(s.palette || [])].filter(Boolean).map((c) => `<span class="rf-sw" style="background:${esc(c)}"></span>`).join("")}</h3>` +
        (s.sum ? `<p class="rf-sum">${esc(s.sum)}</p>` : "") +
        (s.tags.length ? `<div class="rf-k">${s.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : "") +
        (!s.sum && !s.tags.length ? `<p class="rf-none">Chưa đo được${j.legacy ? ". Học lại để có số đo" : ""}</p>` : "") +
        (s.more ? `<details class="rf-more"><summary><span class="o">Xem thêm</span><span class="c">Thu gọn</span></summary><p>${esc(s.more)}</p></details>` : "") +
        `</div></div>`).join("");
    if (box.dataset.html !== html) (box.dataset.html = html), (box.innerHTML = html);
  }

  async function add(form, json) {
    if (st.busy) return;
    st.busy = true;
    try {
      const j = await call("", json ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) } : { method: "POST", body: form });
      st.jobs = [j, ...st.jobs.filter((x) => x.id !== j.id)];
      paint();
      load();
    } catch (err) {
      toast(`Không nhập được video mẫu: ${err.message}`, true);
    } finally {
      st.busy = false;
    }
  }

  async function useInPost(id) {
    const j = st.jobs.find((x) => x.id === id);
    const ui = window.EmBongUI;
    const L = window.PostLibrary;
    if (!j?.style_id || !ui || !L) return;
    ui.switchView("post");
    L.state.lib = null; // thư viện có thêm phong cách vừa học
    await L.load();
    L.showTab("kieu");
    const n = L.tile(j.style_id);
    if (n) {
      n.classList.add("rf-hl");
      setTimeout(() => n.classList.remove("rf-hl"), 4000);
    }
    toast(`Phong cách "${j.style_name}" đã sẵn ở tab Phong cách: kéo vào timeline hoặc bấm Áp kiểu`);
  }

  async function showSkill(id) {
    const data = st.styles[id] || (st.styles[id] = await call(`/${id}/skill`));
    $("#rfModal").innerHTML = `<div class="card"><div class="rf-dh"><h2>Skill dựng<small>flowfit/skills/post/styles/${esc(data.style?.id || "")}.md</small></h2><button class="icon-btn" data-close-modal title="Đóng">${ic("x")}</button></div><pre>${esc(data.markdown)}</pre></div>`;
    $("#rfModal").classList.remove("hidden");
  }

  function bind() {
    $("#rfAddFile").addEventListener("click", () => $("#rfFile").click());
    $("#rfFile").addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      e.target.value = "";
      if (!f) return;
      const form = new FormData();
      form.append("file", f, f.name);
      add(form);
    });
    const byUrl = () => {
      const url = $("#rfUrl").value.trim();
      if (!/^https?:\/\//i.test(url)) return toast("Dán link http(s) của video công khai", true);
      $("#rfUrl").value = "";
      add(null, { url });
    };
    $("#rfAddUrl").addEventListener("click", byUrl);
    $("#rfUrl").addEventListener("keydown", (e) => e.key === "Enter" && byUrl());
    $("#view-ref").addEventListener("click", async (e) => {
      const t = e.target.closest("[data-retry],[data-relearn],[data-del],[data-use],[data-skill],[data-close],[data-close-modal],[data-ref]");
      if (!t) {
        if (e.target.id === "rfModal") $("#rfModal").classList.add("hidden");
        return;
      }
      try {
        if (t.dataset.retry) await call(`/${t.dataset.retry}/retry`, { method: "POST" }), load();
        else if (t.dataset.relearn) {
          t.disabled = true;
          await call(`/${t.dataset.relearn}/relearn`, { method: "POST" });
          delete st.styles[t.dataset.relearn];
          load();
        }
        else if (t.dataset.del) {
          if (!confirm("Xóa video mẫu này và phong cách đã học?")) return;
          await call(`/${t.dataset.del}`, { method: "DELETE" });
          if (st.open === t.dataset.del) st.open = "";
          load();
        } else if (t.dataset.use) useInPost(t.dataset.use);
        else if (t.dataset.skill) showSkill(t.dataset.skill);
        else if ("close" in t.dataset) (st.open = ""), paint();
        else if ("closeModal" in t.dataset) $("#rfModal").classList.add("hidden");
        else if (t.dataset.ref) (st.open = st.open === t.dataset.ref ? "" : t.dataset.ref), paint();
      } catch (err) {
        toast(err.message, true);
      }
    });
    document.querySelector('.nav-item[data-view="ref"]')?.addEventListener("click", load);
  }

  window.RefView = { load, state: st };
  document.addEventListener("DOMContentLoaded", () => {
    if (!$("#view-ref") || !$("#rfGrid")) return;
    bind();
    load();
  });
})();
