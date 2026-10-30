// #159 tab Video mẫu: 4 bước tiếng Việt, trang kết quả 7 mục có khung hình bằng chứng, icon có trong bảng ICONS.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const R = require("../desktop/assets/ref-view.js");

const frames = [0.3, 1.58, 3.6, 5.62, 7.1].map((time, i) => ({ time, url: `/files/references/x/frames/00${i}.jpg` }));
const job = {
  id: "abcdef012345", status: "done", poster: "/files/references/x/poster.jpg",
  analysis: { frames, style: { hook: "Chữ vàng to", pacing: "nhanh", camera: "tĩnh", type: "đậm", sound: "nhịp gõ" } },
  measure: {
    window: { start: 0, end: 10.5 }, cuts: [1.5, 3.5, 4.5, 7, 8.5], shots: [1.5, 2, 1, 2.5, 1.5, 2], shot_count: 6, avg_shot: 1.75,
    flashes: [{ t0: 5.6, t1: 5.72 }], text: [{ t: 1.5, pos: "top", size: 0.07 }, { t: 7, pos: "bottom", size: 0.02 }],
    color: { mean: "#796363", label: "vừa · rực · ấm", brightness: 0.42, saturation: 0.82 },
    music: { bpm: 119, cuts_on_beat: { ratio: 1 } }, hook: { cuts: 1, text: [{}], flash: false },
  },
};

test("4 bước tiếng Việt theo trạng thái job", () => {
  assert.deepStrictEqual(R.STEPS, ["Tải", "Cắt khung", "Nghe lời", "AI học"]);
  assert.strictEqual(R.stepOf({ status: "downloading" }), 0);
  assert.strictEqual(R.stepOf({ status: "extracting" }), 1);
  assert.strictEqual(R.stepOf({ status: "listening" }), 2);
  assert.strictEqual(R.stepOf({ status: "analyzing" }), 3);
  assert.strictEqual(R.stepOf({ status: "failed", failed_step: 3 }), 3);
  assert.strictEqual(R.statusText({ status: "analyzing" }), "AI học…");
  assert.strictEqual(R.statusText({ status: "failed" }), "Lỗi");
});

test("trang kết quả: Hook · Nhịp · Chữ · Chuyển cảnh · Hiệu ứng · Màu · Nhạc, mỗi mục có khung hình gần mốc", () => {
  const style = { picks: { joins: ["noi-whip"], fx: ["fx-editorial-flash-overlay"], music: "nhac-funky-house" }, formula: { hook: "Vào thẳng", middle: "Cắt đều" }, looks: {} };
  const s = R.sections(job, style);
  assert.deepStrictEqual(s.map((x) => x.k), ["hook", "nhip", "chu", "chuyen", "fx", "mau", "nhac"]);
  const fx = s.find((x) => x.k === "fx");
  assert.strictEqual(R.frameAt(job, fx.t), frames[3].url, "khung bằng chứng của flash là khung gần 5,6 s");
  assert.ok(s.find((x) => x.k === "nhip").tags.includes("6 shot"));
  assert.ok(s.find((x) => x.k === "nhac").tags.includes("119 BPM"));
  assert.ok(s.every((x) => x.tags.every(Boolean)));
});

test("#173 khung bằng chứng đúng mốc từng mục (measure.moments), chữ OCR + màu trong mục Chữ", () => {
  const moments = { hook: 0.3, nhip: 1.54, chu: 0.75, chuyen: 1.62, fx: 5.66, mau: 5.25, nhac: 1 };
  const fr = Object.values(moments).map((time, i) => ({ time, url: `/f/${i}.jpg` }));
  const j = { ...job, analysis: { ...job.analysis, frames: fr },
    measure: { ...job.measure, moments, ocr: [{ text: "COI NÈ MỌI NGƯỜI", pos: "top", color: "#F7D20C" }],
               color: { ...job.measure.color, palette: ["#111111", "#F7D20C"], accent: "#F7D20C" } } };
  const s = R.sections(j, { font: "Be Vietnam Pro" });
  for (const sec of s) assert.strictEqual(R.frameAt(j, sec.t), fr[Object.keys(moments).indexOf(sec.k)].url, sec.k);
  const chu = s.find((x) => x.k === "chu");
  assert.ok(chu.tags.includes('"COI NÈ MỌI NGƯỜI" · trên · #F7D20C') && chu.swatch === "#F7D20C");
  assert.deepStrictEqual(s.find((x) => x.k === "mau").palette, ["#111111", "#F7D20C"]);
});

test("icon tab Video mẫu đều có trong bảng ICONS", () => {
  const src = fs.readFileSync(path.join(__dirname, "../desktop/assets/ref-view.js"), "utf8");
  const ui = fs.readFileSync(path.join(__dirname, "../desktop/assets/ui.js"), "utf8");
  const used = new Set([...src.matchAll(/ic\("([^"]+)"\)|ic: "([^"]+)"/g)].map((m) => m[1] || m[2]));
  for (const name of used) assert.ok(ui.includes(`"${name}":`), name);
});

test("#183 bản cũ thiếu số đo: không hiện '?' / '0 s' / '0 lần cắt'; tên lấy từ server, không 'Video mẫu'", () => {
  const old = { id: "0123456789ab", status: "done", name: "Váy cổ yếm", legacy: true,
    analysis: { frames, style: { hook: "Mở bằng cận cảnh (0.0s, không chữ). Sau đó cắt sang toàn thân.", pacing: "Cảnh ngắn 8s.", type: "Hai lớp chữ." } } };
  const s = R.sections(old, null);
  const tags = s.flatMap((x) => x.tags).join(" | ");
  assert.ok(!/\?|\b0 s\b|0 lần cắt|không đo được/.test(tags), tags);
  assert.strictEqual(R.nameOf(old), "Váy cổ yếm");
  assert.strictEqual(R.nameOf({ title: "clip-1" }), "clip-1");
});

test("#183 mỗi mục: 1 câu tóm tắt + phần còn lại thu gọn", () => {
  assert.deepStrictEqual(R.brief("Mở bằng cận cảnh (0.0s, không chữ). Sau đó cắt sang toàn thân."),
    { sum: "Mở bằng cận cảnh (0.0s, không chữ).", more: "Sau đó cắt sang toàn thân." });
  assert.deepStrictEqual(R.brief("hook: top, to · nhãn: bottom"), { sum: "hook: top, to", more: "nhãn: bottom" });
  assert.deepStrictEqual(R.brief("Ngắn"), { sum: "Ngắn", more: "" });
  const long = R.brief("chữ ".repeat(80));
  assert.ok(long.sum.length <= 152 && long.sum.endsWith("…") && long.more);
});
