"use strict";
/* Tài khoản AI · dòng mở rộng (#65): 2 hàng "Claude & GPT" / "Gemini", mỗi hàng 2 ô 5h / Tuần.
   Mỗi ô: thanh + % + "Khả dụng" hoặc "Làm mới sau …" đếm từ quota[g][w].reset tới bây giờ. */
(() => {
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // Chữ phụ của một ô: đầy hoặc đã qua giờ làm mới → "Khả dụng"; không rõ giờ → "".
  function refreshText(slot, now = Date.now()) {
    if (!slot) return "";
    const at = Date.parse(slot.reset || "");
    if (slot.remaining >= 100 || (!Number.isNaN(at) && at <= now)) return "Khả dụng";
    if (Number.isNaN(at)) return "";
    const min = Math.max(1, Math.floor((at - now) / 60000));
    const d = Math.floor(min / 1440);
    const h = Math.floor((min % 1440) / 60);
    const m = min % 60;
    if (d) return `Làm mới sau ${d} ngày ${h}h`;
    if (h) return `Làm mới sau ${h}h ${m}p`;
    return `Làm mới sau ${m} phút`;
  }

  function resetTitle(slot) {
    const d = new Date(slot.reset || "");
    if (Number.isNaN(d.getTime())) return "";
    const time = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    return `Làm mới lúc ${time} ngày ${d.toLocaleDateString("vi-VN")}`;
  }

  function cell(label, slot, now = Date.now()) {
    if (!slot || slot.remaining == null) {
      return `<span class="aq-cell off" title="Google chưa trả hạn mức này"><span class="aq-w">${label}</span><span class="bar"></span><span class="v">—</span></span>`;
    }
    const v = Number(slot.remaining);
    const cls = v === 0 ? "zero" : v < 20 ? "low" : "";
    const sub = refreshText(slot, now);
    const tip = resetTitle(slot);
    return `<span class="aq-cell"${tip ? ` title="${esc(tip)}"` : ""}><span class="aq-w">${label}</span><span class="bar"><i${cls ? ` class="${cls}"` : ""} style="width:${Math.max(0, Math.min(100, v))}%"></i></span><span class="v${cls ? ` ${cls}` : ""}">${Math.round(v)}%</span><span class="aq-sub">${esc(sub)}</span></span>`;
  }

  function groups(quota, now = Date.now()) {
    const q = quota || {};
    const row = (name, g) => `<div class="aq-row"><span class="aq-name">${esc(name)}</span>${cell("5h", g && g["5h"], now)}${cell("Tuần", g && g.weekly, now)}</div>`;
    return `<div class="aq">${row("Claude & GPT", q.claude)}${row("Gemini", q.gemini)}</div>`;
  }

  const api = { refreshText, cell, groups };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.AiQuota = api;
})();
