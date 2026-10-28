"use strict";
/* Mockup GĐ H4 · Hậu kỳ agent dựng: dữ liệu mẫu, chuyển màn, con trỏ agent, chữ hiện dần. Không dùng trong app. */
(() => {
  // Icon Lucide (ISC) thêm cho mockup này; ui.js đã có bộ cơ bản.
  const EXTRA = {"undo-2":"<path d=\"M9 14 4 9l5-5\"/><path d=\"M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11\"/>","redo-2":"<path d=\"m15 14 5-5-5-5\"/><path d=\"M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13\"/>","square":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/>","type":"<polyline points=\"4 7 4 4 20 4 20 7\"/><line x1=\"9\" x2=\"15\" y1=\"20\" y2=\"20\"/><line x1=\"12\" x2=\"12\" y1=\"4\" y2=\"20\"/>","shapes":"<path d=\"M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/><circle cx=\"17.5\" cy=\"17.5\" r=\"3.5\"/>","arrow-left-right":"<path d=\"M8 3 4 7l4 4\"/><path d=\"M4 7h16\"/><path d=\"m16 21 4-4-4-4\"/><path d=\"M20 17H4\"/>","captions":"<rect width=\"18\" height=\"14\" x=\"3\" y=\"5\" rx=\"2\" ry=\"2\"/><path d=\"M7 15h4M15 15h2M7 11h2M13 11h4\"/>","layout-template":"<rect width=\"18\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\"/><rect width=\"9\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\"/><rect width=\"5\" height=\"7\" x=\"16\" y=\"14\" rx=\"1\"/>","mic":"<path d=\"M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z\"/><path d=\"M19 10v2a7 7 0 0 1-14 0v-2\"/><line x1=\"12\" x2=\"12\" y1=\"19\" y2=\"22\"/>","audio-lines":"<path d=\"M2 10v3\"/><path d=\"M6 6v11\"/><path d=\"M10 3v18\"/><path d=\"M14 8v7\"/><path d=\"M18 5v13\"/><path d=\"M22 10v3\"/>","mouse-pointer-2":"<path d=\"M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z\"/>","panel-right":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M15 3v18\"/>","panel-left":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M9 3v18\"/>","skip-forward":"<polygon points=\"5 4 15 12 5 20 5 4\"/><line x1=\"19\" x2=\"19\" y1=\"5\" y2=\"19\"/>","skip-back":"<polygon points=\"19 20 9 12 19 4 19 20\"/><line x1=\"5\" x2=\"5\" y1=\"19\" y2=\"5\"/>","list-checks":"<path d=\"m3 17 2 2 4-4\"/><path d=\"m3 7 2 2 4-4\"/><path d=\"M13 6h8\"/><path d=\"M13 12h8\"/><path d=\"M13 18h8\"/>","chevron-up":"<path d=\"m18 15-6-6-6 6\"/>","shopping-cart":"<circle cx=\"8\" cy=\"21\" r=\"1\"/><circle cx=\"19\" cy=\"21\" r=\"1\"/><path d=\"M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12\"/>","clock":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><polyline points=\"12 6 12 12 16 14\"/>","loader-circle":"<path d=\"M21 12a9 9 0 1 1-6.219-8.56\"/>","monitor-play":"<path d=\"M10 7.75a.75.75 0 0 1 1.142-.638l3.664 2.249a.75.75 0 0 1 0 1.278l-3.664 2.25a.75.75 0 0 1-1.142-.64z\"/><path d=\"M12 17v4\"/><path d=\"M8 21h8\"/><rect x=\"2\" y=\"3\" width=\"20\" height=\"14\" rx=\"2\"/>","sticker":"<path d=\"M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z\"/><path d=\"M14 3v4a2 2 0 0 0 2 2h4\"/><path d=\"M8 13h.01\"/><path d=\"M16 13h.01\"/><path d=\"M10 16s.8 1 2 1c1.3 0 2-1 2-1\"/>","bell":"<path d=\"M10.268 21a2 2 0 0 0 3.464 0\"/><path d=\"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326\"/>","magnet":"<path d=\"m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15\"/><path d=\"m5 8 4 4\"/><path d=\"m12 15 4 4\"/>","zap":"<path d=\"M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z\"/>","circle-stop":"<circle cx=\"12\" cy=\"12\" r=\"10\"/><rect x=\"9\" y=\"9\" width=\"6\" height=\"6\" rx=\"1\"/>","video":"<path d=\"m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5\"/><rect x=\"2\" y=\"6\" width=\"14\" height=\"12\" rx=\"2\"/>","maximize":"<path d=\"M8 3H5a2 2 0 0 0-2 2v3\"/><path d=\"M21 8V5a2 2 0 0 0-2-2h-3\"/><path d=\"M3 16v3a2 2 0 0 0 2 2h3\"/><path d=\"M16 21h3a2 2 0 0 0 2-2v-3\"/>","file-video":"<path d=\"M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z\"/><path d=\"M14 2v4a2 2 0 0 0 2 2h4\"/><path d=\"m10 11 5 3-5 3v-6Z\"/>","ellipsis-vertical":"<circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"12\" cy=\"5\" r=\"1\"/><circle cx=\"12\" cy=\"19\" r=\"1\"/>","arrow-up-right":"<path d=\"M7 7h10v10\"/><path d=\"M7 17 17 7\"/>"};
  const SHOT = new URLSearchParams(location.search).has("shot");
  if (SHOT) document.body.classList.add("shot");
  const $ = (id) => document.getElementById(id);
  const ic = (n) => `<i data-lucide="${n}"></i>`;
  const T = 24; // độ dài timeline (giây)
  const pc = (s) => `${((s / T) * 100).toFixed(3)}%`;
  const ring = (p, r = 8) => {
    const c = 2 * Math.PI * r;
    return `<svg class="ring" viewBox="0 0 22 22"><circle class="bg" cx="11" cy="11" r="${r}"/><circle class="fg" cx="11" cy="11" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - p / 100)).toFixed(2)}"/></svg>`;
  };

  // ---------- sidebar: vòng tiến độ trên mục Hậu kỳ ----------
  const postNav = document.querySelector('[data-nav="post"]');
  postNav.insertAdjacentHTML("beforeend", `<span class="nav-prog" title="Đang dựng · Váy lụa xanh · Render 42%">${ring(42)}<span>42%</span></span>`);

  // ---------- timeline ----------
  const ruler = Array.from({ length: 9 }, (_, i) => `<span style="left:${pc(i * 3)}">0:${String(i * 3).padStart(2, "0")}</span>`).join("");
  const caps = [
    [0.1, 1.6, "Ai dáng nhỏ"], [1.6, 3.2, "coi nè mọi người"], [3.4, 5.0, "váy lụa xanh"],
    [5.0, 6.3, "vải rủ mát lắm", "drag"], [7.0, 8.6, "đi làm đi chơi"], [8.8, 10.4, "đều hợp"],
    [10.6, 12.3, "eo chiết gọn"], [12.5, 14.2, "che bụng luôn"], [14.4, 15.5, "xoay nè"],
    [16.0, 17.8, "size S tới XL"], [18.0, 19.9, "màu xanh này"], [20.2, 21.8, "bấm giỏ hàng"], [21.9, 23.6, "chọn size nha"],
  ];
  const capHtml = caps
    .map(([a, b, t, d]) =>
      d
        ? `<div class="tc cap drag" id="dragCue" style="left:${pc(a)};width:${pc(b - a)}"><span>${t}</span><span class="was" style="left:100%;width:${pc(0.32)}"></span><span class="edge"></span></div>`
        : `<div class="tc cap" style="left:${pc(a)};width:${pc(b - a)}">${t}</div>`
    )
    .join("");
  // sóng âm giả, cố định để ảnh chụp lặp lại được
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const bars = Array.from({ length: 180 }, (_, i) => {
    const quiet = (i > 52 && i < 57) || (i > 112 && i < 116);
    const h = quiet ? 1.5 : 3 + rnd() * 18;
    return `<rect x="${i * 4 + 1}" y="${13 - h / 2}" width="2" height="${h}" rx="1"/>`;
  }).join("");
  const wave = `<svg class="wave" viewBox="0 0 720 26" preserveAspectRatio="none"><g fill="var(--faint)">${bars}</g></svg>`;

  const tl = `
    <div class="tl-bar">
      <button class="icon-btn sm" title="Hoàn tác (Ctrl Z)">${ic("undo-2")}</button>
      <button class="icon-btn sm" title="Làm lại">${ic("redo-2")}</button>
      <span class="tsep"></span>
      <button class="icon-btn sm" title="Tách clip tại đầu phát">${ic("scissors")}</button>
      <button class="icon-btn sm" title="Xóa đoạn chọn">${ic("trash-2")}</button>
      <button class="icon-btn sm" title="Hút vào mép clip">${ic("magnet")}</button>
      <span class="tsep"></span>
      <span title="Tốc độ con trỏ agent">Con trỏ</span>
      <div class="seg" data-pick title="Tốc độ con trỏ agent">
        <button class="seg-btn is-active">1×</button><button class="seg-btn">2×</button><button class="seg-btn" title="Áp thẳng, không diễn con trỏ">Bỏ qua</button>
      </div>
      <span class="grow"></span>
      <span class="mono" title="Độ dài sau khi dựng">0:23,8</span>
    </div>
    <div class="tl-grid">
      <div class="tl-labels">
        <div class="rh"></div>
        <div>${ic("type")}Chữ</div>
        <div>${ic("captions")}Phụ đề</div>
        <div>${ic("video")}Video</div>
        <div>${ic("zap")}Hiệu ứng</div>
        <div>${ic("audio-lines")}Âm thanh</div>
      </div>
      <div class="tl-tracks" id="tlTracks">
        <div class="ruler">${ruler}</div>
        <div class="track">
          <div class="tc plan" style="left:${pc(0.1)};width:${pc(2.1)}" title="Kế hoạch, chưa áp">Hook</div>
          <div class="tc plan" style="left:${pc(20.5)};width:${pc(3.3)}" title="Kế hoạch, chưa áp">CTA giỏ hàng</div>
        </div>
        <div class="track">${capHtml}</div>
        <div class="track">
          <div class="tc v" style="left:0;width:${pc(7.8)}"><span>Clip 1 · Hook</span></div>
          <div class="tc v b" style="left:${pc(7.8)};width:${pc(7.8)}"><span>Clip 2 · Xoay</span></div>
          <div class="tc v c" style="left:${pc(15.6)};width:${pc(8.2)}"><span>Clip 3 · CTA</span></div>
          <span class="joint-mk" style="left:${pc(7.8)}" title="Cắt thẳng">${ic("square-split-horizontal")}</span>
          <span class="joint-mk" style="left:${pc(15.6)}" title="Nối liền trên cú xoay">${ic("link")}</span>
        </div>
        <div class="track">
          <div class="tc plan" style="left:${pc(5)};width:${pc(1.2)}" title="Kế hoạch, chưa áp">Vệt sáng</div>
          <div class="tc plan" style="left:${pc(20.5)};width:${pc(1.6)}" title="Kế hoạch, chưa áp">Mũi tên</div>
        </div>
        <div class="track"><div class="tc au" style="left:0;width:${pc(23.8)}" title="Thoại gốc của clip · nhạc chưa đặt">${wave}</div></div>
        <span class="playhead" style="left:${pc(4.1)}"></span>
        <span class="snap" id="snapLine"></span>
        <span class="tip-agent" id="tipAgent">6,62 s · hết chữ "lắm"</span>
      </div>
    </div>`;
  $("edTimeline").innerHTML = tl;

  // ---------- chat agent ----------
  const STREAM = 'Câu "vải rủ mát lắm" đang tắt sớm 0,3 giây. Kéo dài tới hết chữ "lắm" rồi mới nhấn từ khoá.';
  const STREAM_CUT = 13; // số chữ đã hiện trong ảnh chụp
  const chat = `
    <div class="card-head">
      <span class="card-title">${ic("bot")}Agent dựng <span class="agent-chip"><span class="agent-dot"></span>Claude</span></span>
      <span>
        <button class="icon-btn sm" title="Lịch sử thao tác">${ic("clock")}</button>
        <button class="icon-btn sm" data-chat-focus title="Mở rộng / thu hẹp khung chat">${ic("panel-right")}</button>
      </span>
    </div>
    <details class="steps" id="steps">
      <summary>${ic("list-checks")}<b>3/7</b> bước<span class="bar-s"><i style="width:${(12 / 18) * 100}%"></i></span><b>12/18</b><i data-lucide="chevron-down" class="chev"></i></summary>
      <div class="step-list">
        <span class="st done">${ic("check")}Chép lời</span>
        <span class="st done">${ic("check")}Cắt khoảng lặng</span>
        <span class="st now">${ic("loader-circle")}Phụ đề K01</span>
        <span class="st">Hook</span><span class="st">CTA</span><span class="st">Nhạc</span><span class="st">Tự xem lại</span>
      </div>
    </details>
    <div class="msgs" id="msgs">
      <div class="m-user">Dựng video thử váy này, hook mạnh, phụ đề karaoke, CTA giỏ hàng</div>
      <div class="m-agent"><div class="who">${ic("bot")}Agent</div>Kế hoạch: mẫu Thử đồ, phụ đề karaoke K01, hook chữ to 1,5 giây đầu, CTA giỏ hàng cuối, nhạc acoustic nhẹ. Dài khoảng 24 giây.</div>
      <div class="ops">
        <div class="op">${ic("check")}<span class="t">Chép lời 3 clip</span></div>
        <div class="op">${ic("check")}<span class="t">Cắt 0,6 giây đứng chờ đầu clip 1</span><button class="icon-btn xs" title="Hoàn tác bước này">${ic("undo-2")}</button></div>
        <div class="op">${ic("check")}<span class="t">Bỏ đoạn lặng giây 4–5 clip 2</span><button class="icon-btn xs" title="Hoàn tác bước này">${ic("undo-2")}</button></div>
        <div class="op">${ic("check")}<span class="t">Nối clip 2 sang 3 liền trên cú xoay</span><button class="icon-btn xs" title="Hoàn tác bước này">${ic("undo-2")}</button></div>
        <div class="op">${ic("check")}<span class="t">Thêm phụ đề karaoke K01</span><button class="icon-btn xs" title="Hoàn tác bước này">${ic("undo-2")}</button></div>
        <div class="op now">${ic("loader-circle")}<span class="t">Khớp câu 4 với lời nói</span><button class="icon-btn xs" title="Hoàn tác bước này">${ic("undo-2")}</button></div>
      </div>
      <div class="applied">${ic("layers")}Đã áp <b>12/18</b> thao tác<span class="bar-s"><i style="width:${(12 / 18) * 100}%"></i></span></div>
      <div class="m-agent"><div class="who">${ic("bot")}Agent</div><span id="streamTxt"></span><span class="caret"></span></div>
    </div>
    <div class="composer">
      <div class="quick">
        <span class="chip" title="Gửi nhanh">Chữ to hơn</span>
        <span class="chip" title="Gửi nhanh">Bỏ nhạc</span>
        <span class="chip" title="Gửi nhanh">Hook khác</span>
      </div>
      <div class="row">
        <input class="input" placeholder="Góp ý hoặc ra lệnh cho agent…" />
        <button class="icon-btn solid" title="Gửi">${ic("send")}</button>
      </div>
    </div>`;
  $("edChat").innerHTML = chat;
  const words = STREAM.split(" ");

  // ---------- Nền: nhật ký + hàng đợi ----------
  const log = [
    ["14:02:10", "Chép lời 3 clip"], ["14:02:31", "Kế hoạch: mẫu Thử đồ, phụ đề K01, dài khoảng 24 giây"],
    ["14:02:44", "Cắt 0,6 giây đứng chờ đầu clip 1"], ["14:02:51", "Bỏ đoạn lặng giây 4–5 clip 2"],
    ["14:03:02", "Thêm phụ đề karaoke, nhấn \"vải rủ\" và \"giỏ hàng\""], ["14:03:15", "Thêm hook \"Ai dáng nhỏ coi nè\""],
    ["14:03:22", "Thêm CTA giỏ hàng, mũi tên chỉ xuống"], ["14:03:30", "Đặt nhạc acoustic, tự hạ khi có thoại"],
  ];
  $("nenLog").innerHTML =
    log.map(([t, s]) => `<div><time>${t}</time>${ic("check")}<span>${s}</span></div>`).join("") +
    `<div class="now"><time>14:03:41</time>${ic("loader-circle")}<span>Render nháp 480p… 42%<span class="caret"></span></span></div>`;
  const q = [
    ["Đang chạy"],
    ["Váy lụa xanh", "Render 42% · bản nháp", "c", "run", 42],
    ["Chờ"],
    ["Son Velvet 05", "Luồng 1 · mẫu Mỹ phẩm", "", "wait"],
    ["Kem chống nắng", "Luồng 2 · mẫu KOC nói", "b", "wait"],
    ["Xong"],
    ["Đầm maxi", "0:21 · 14:01", "e", "done"],
    ["Giày sneaker trắng", "0:18 · 13:40", "d", "done"],
  ];
  $("nenQueue").innerHTML = q
    .map(([n, s, ph, st, p]) => {
      if (!s) return `<div class="q-group">${n}</div>`;
      const right = {
        run: `${ring(p)}<button class="icon-btn sm danger" title="Dừng">${ic("circle-stop")}</button>`,
        wait: `<button class="icon-btn sm" title="Lên đầu hàng">${ic("arrow-up")}</button><button class="icon-btn sm danger" title="Bỏ khỏi hàng đợi">${ic("x")}</button>`,
        done: `<button class="btn btn-ghost sm" title="Mở trong Thư viện">${ic("images")}<span>Mở</span></button>`,
      }[st];
      return `<div class="q-item ${st === "run" ? "on" : ""}"><div class="ph ${ph}"></div><div class="nm"><b>${n}</b><span>${s}</span></div>${right}</div>`;
    })
    .join("");

  // ---------- Nguồn: mẫu dựng + kiểu phụ đề ----------
  const tpls = [
    ["Thử đồ", "18–30s", "fit"], ["Chớp mắt đổi đồ", "12–22s"], ["Lookbook điện ảnh", "12–25s"], ["Trước / sau", "12–22s"],
    ["Sale chốt đơn", "12–25s"], ["Nhiều món", "15–40s"], ["Chi tiết phụ kiện", "15–25s"], ["Mỹ phẩm", "15–30s"],
    ["KOC nói", "20–45s"], ["Unbox", "15–30s"], ["Gia dụng demo", "15–28s"], ["Giấu mặt", "12–22s"], ["Giải thích", "20–45s"],
  ];
  $("tplGrid").innerHTML =
    `<button class="tpl auto" title="Agent chọn theo skill Đạo diễn của luồng"><b>${ic("wand-sparkles")} Agent chọn</b><span>theo luồng</span></button>` +
    tpls.map(([n, d, f]) => `<button class="tpl ${f ? "on" : ""}"><b>${n}</b><span>${d}${f ? ' · <span class="fit">hợp luồng</span>' : ""}</span></button>`).join("");
  const capStyles = [
    ["K01", "Karaoke", `<span class="cs k01">vải <b>rủ</b> mát</span>`, "on"],
    ["K02", "Viền đậm", `<span class="cs k02">giỏ hàng</span>`],
    ["K03", "Từ khoá", `<span class="cs k03">che <b>bụng</b></span>`, "", "nhấn"],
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
    ["K15", "Đảo màu", `<span class="cs k15">tự đảo</span>`, "", "", "k15-tile"],
    ["K16", "Sau lưng người", `<span class="cs" style="opacity:.8">chờ H6</span>`, "off"],
  ];
  $("capGrid").innerHTML = capStyles
    .map(
      ([id, n, s, st, acc, tile]) =>
        `<div class="capk ${st || ""}" title="${id} · ${n}${st === "off" ? " · chờ GĐ H6" : ""}"><div class="tile ${tile || ""}">${s}${acc ? `<span class="accent2">+ nhấn</span>` : ""}</div><span class="nm"><b>${id}</b>${n}</span></div>`
    )
    .join("");

  // ---------- con trỏ agent ----------
  const POINTER = `<svg viewBox="0 0 24 24"><path d="M4.04 4.95a.75.75 0 0 1 .91-.91l15.2 5.6a.75.75 0 0 1-.02 1.42l-6.06 2.04a1 1 0 0 0-.63.63l-2.04 6.06a.75.75 0 0 1-1.42.02z" fill="var(--agent)" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  function placeCursor(animate) {
    const ed = $("ed");
    const cue = $("dragCue");
    const tracks = $("tlTracks");
    if (!ed.offsetParent || !cue) return;
    const er = ed.getBoundingClientRect();
    const cr = cue.getBoundingClientRect();
    const tr = tracks.getBoundingClientRect();
    const was = cue.querySelector(".was").getBoundingClientRect();
    const endX = was.right - er.left; // mép mới (sau khi kéo)
    const y = cr.top + cr.height / 2 - er.top;
    // vạch hút + nhãn mốc giờ
    const snap = $("snapLine");
    snap.style.left = `${was.right - tr.left}px`;
    const tip = $("tipAgent");
    tip.style.left = `${was.right - tr.left}px`;
    tip.style.top = `${cr.top - tr.top - 6}px`;
    // vệt mờ: con trỏ đi từ khung xem trước xuống mép phụ đề (vừa xem lại câu 4 trên khung)
    const sx = endX + 150, sy = y - 250;
    const cx = endX + 170, cy = y - 30;
    const pt = (t) => [(1 - t) ** 2 * sx + 2 * (1 - t) * t * cx + t * t * endX, (1 - t) ** 2 * sy + 2 * (1 - t) * t * cy + t * t * y];
    const layer = $("acurLayer");
    const ghosts = [0.28, 0.5, 0.7, 0.86]
      .map((t, i) => {
        const [gx, gy] = pt(t);
        return `<div class="acur ghost" style="transform:translate(${gx - 4}px,${gy - 4}px);opacity:${0.2 + i * 0.13}">${POINTER}</div>`;
      })
      .join("");
    layer.innerHTML = `
      <svg class="trail"><path d="M${sx},${sy} Q${cx},${cy} ${endX},${y}" fill="none" stroke="var(--agent)" stroke-width="1.5" stroke-dasharray="3 5" opacity=".45"/></svg>
      ${ghosts}
      <div class="acur" id="acur">${POINTER}<span class="lab">Agent</span></div>`;
    const cur = $("acur");
    const target = `translate(${endX - 4}px,${y - 4}px)`;
    if (animate && !SHOT) {
      // một lần trượt chậm từ khung xem trước tới mép phụ đề, không lặp
      cur.style.transition = "none";
      cur.style.transform = `translate(${sx - 4}px,${sy - 4}px)`;
      cur.getBoundingClientRect();
      cur.style.transition = "";
      cur.style.transform = target;
    } else cur.style.transform = target;
  }

  // ---------- chữ agent hiện dần ----------
  let streamTimer;
  function stream() {
    clearInterval(streamTimer);
    const el = $("streamTxt");
    if (SHOT) {
      el.textContent = words.slice(0, STREAM_CUT).join(" ");
      return;
    }
    let n = 0;
    el.textContent = "";
    streamTimer = setInterval(() => {
      n++;
      el.textContent = words.slice(0, n).join(" ");
      $("msgs").scrollTop = 1e6;
      if (n >= words.length) clearInterval(streamTimer);
    }, 140);
  }

  // ---------- chuyển màn ----------
  const SCREENS = {
    hien: { page: "hien", nav: "post" },
    "hien-chat": { page: "hien", nav: "post", focus: true },
    nen: { page: "nen", nav: "post" },
    "tab-khac": { page: "san-xuat", nav: "batch", dark: true },
    nguon: { page: "nguon", nav: "post", noJob: true },
  };
  function route() {
    const key = SCREENS[location.hash.slice(1)] ? location.hash.slice(1) : "hien";
    const s = SCREENS[key];
    document.documentElement.dataset.theme = s.dark ? "dark" : "light";
    document.querySelectorAll(".view-panel").forEach((p) => p.classList.toggle("active", p.id === `pg-${s.page}`));
    document.querySelectorAll("[data-nav]").forEach((n) => n.classList.toggle("active", n.dataset.nav === s.nav));
    document.querySelectorAll(".mk-bar a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === `#${key}`));
    postNav.querySelector(".nav-prog").style.display = s.noJob ? "none" : "";
    postNav.classList.toggle("has-job", !s.noJob);
    $("toasts").classList.toggle("hidden", key !== "tab-khac");
    $("jobPeek").classList.toggle("hidden", key !== "tab-khac");
    if (s.page === "hien") {
      $("ed").classList.toggle("chat-focus", !!s.focus);
      $("steps").open = !s.focus;
      document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("is-active", b.dataset.mode === "hien"));
      stream();
      requestAnimationFrame(() => {
        placeCursor(true);
        $("msgs").scrollTop = s.focus ? 0 : 1e6;
      });
    }
  }

  document.addEventListener("click", (e) => {
    const t = e.target;
    const mode = t.closest("[data-mode]");
    if (mode) {
      location.hash = mode.dataset.mode === "nen" ? "nen" : "hien";
      return;
    }
    if (t.closest("[data-chat-focus]")) {
      location.hash = location.hash === "#hien-chat" ? "hien" : "hien-chat";
      return;
    }
    const pick = t.closest("[data-pick] .seg-btn");
    if (pick) pick.parentElement.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-active", b === pick));
    const tpl = t.closest(".tpl");
    if (tpl) document.querySelectorAll(".tpl").forEach((b) => b.classList.toggle("on", b === tpl));
    const cap = t.closest(".capk:not(.off)");
    if (cap) document.querySelectorAll(".capk").forEach((b) => b.classList.toggle("on", b === cap));
    const cpk = t.closest(".cpk");
    if (cpk) cpk.classList.toggle("off");
    const chip = t.closest(".composer .chip");
    if (chip) chip.closest(".composer").querySelector(".input").value = chip.textContent;
    const nav = t.closest("[data-nav]");
    if (nav) {
      if (nav.dataset.nav === "post") location.hash = "hien";
      if (nav.dataset.nav === "batch") location.hash = "tab-khac";
    }
  });
  window.addEventListener("resize", () => placeCursor(false));
  window.addEventListener("hashchange", route);

  // icon thêm: chạy sau ui.js (ui.js bỏ qua tên nó không có)
  function hydrateExtra() {
    document.querySelectorAll("i[data-lucide]").forEach((el) => {
      const name = el.getAttribute("data-lucide");
      if (!EXTRA[name]) return;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }))
        svg.setAttribute(k, v);
      svg.setAttribute("class", `lucide lucide-${name}${el.className ? " " + el.className : ""}`);
      svg.innerHTML = EXTRA[name];
      el.replaceWith(svg);
    });
  }
  document.addEventListener("DOMContentLoaded", () => {
    hydrateExtra();
    new MutationObserver(hydrateExtra).observe(document.body, { childList: true, subtree: true });
    route();
  });
})();
