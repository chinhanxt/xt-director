const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const Clips = require("../desktop/assets/clips.js");

const html = fs.readFileSync(path.join(__dirname, "../desktop/index.html"), "utf8");

const clips = [
  { url: "/v1/media/a_clip1.mp4", filename: "a_clip1.mp4" },
  { url: "/v1/media/a_clip2.mp4", filename: "a_clip2.mp4" },
  { url: "/v1/media/a_clip3.mp4", filename: "a_clip3.mp4" },
];
const row = {
  id: "r1",
  aspectRatio: "9:16",
  duration: "30s",
  quality: "4K",
  accountId: "acc1",
  threadUrl: "https://www.muse.ai/chat/abc",
  clips,
  clipPlan: [
    { prompt: "Hook A", dialogue: "" },
    { prompt: "Try B", dialogue: "" },
    { prompt: "CTA C", dialogue: "" },
  ],
  productImage: { b64: "UA==", mime: "image/jpeg", name: "son.jpg", dataUrl: "data:image/jpeg;base64,UA==" },
};

test("chỉ dòng có từ 2 clip mới mở rộng được; dòng ghép / chưa có clip giữ như cũ", () => {
  assert.strictEqual(Clips.hasClips(row), true);
  assert.strictEqual(Clips.hasClips({ clips: [clips[0]] }), false);
  assert.strictEqual(Clips.hasClips({ mediaUrl: "/v1/media/x.mp4" }), false);
  assert.strictEqual(Clips.hasClips({}), false);
});

test("Làm lại clip 2: /admin/generate với redo đúng clip, threadUrl, prompt clip đó và danh sách clip", () => {
  const body = Clips.redoBody(row, 1, { audioMode: "on" });
  assert.deepStrictEqual(body.redo, {
    clipIndex: 2, // engine.redoClip đếm từ 1 (src/server.js, test/engine-clip-plan.test.js)
    threadUrl: "https://www.muse.ai/chat/abc",
    prompt: "Try B",
    note: "",
    clips: clips.map((c) => ({ url: c.url, filename: c.filename })),
  });
  assert.strictEqual(body.async, true);
  assert.strictEqual(body.mode, "video");
  assert.strictEqual(body.rowId, "r1");
  assert.strictEqual(body.duration, "30s");
  assert.strictEqual(body.accountId, "acc1");
  assert.strictEqual(body.audioMode, "on");
  assert.deepStrictEqual(body.productImage, { b64: "UA==", mime: "image/jpeg", name: "son.jpg", role: "product" });
  assert.strictEqual(body.characterImage, null);
});

test("Góp ý gửi kèm note; dòng không có storyboard để prompt trống (engine giữ nội dung cũ)", () => {
  const body = Clips.redoBody({ ...row, clipPlan: undefined }, 0, { note: "  Tay trái bị méo lúc cầm son " });
  assert.strictEqual(body.redo.clipIndex, 1);
  assert.strictEqual(body.redo.note, "Tay trái bị méo lúc cầm son");
  assert.strictEqual(body.redo.prompt, "");
});

test("chip QC: từ 7/10 là đạt, dưới 7 hiện lỗi ngắn; ghi chú đủ trong tooltip", () => {
  assert.deepStrictEqual(Clips.qcView({ score: 8, pass: true, issues: "", fix: "" }), { ok: true, text: "8/10", title: "QC: đạt" });
  const bad = Clips.qcView({ score: 5, pass: false, issues: "Tay méo, ngón dính nhau giây 4–6", fix: "Bàn tay khép tự nhiên" });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.text, "5/10 · Tay méo");
  assert.strictEqual(bad.title, "QC: Tay méo, ngón dính nhau giây 4–6\nCâu sửa: Bàn tay khép tự nhiên");
  assert.strictEqual(Clips.needsRedo({ score: 6.5 }), true);
  assert.strictEqual(Clips.needsRedo({ score: 7 }), false);
  assert.strictEqual(Clips.needsRedo({ score: 8, pass: false }), true); // tiêu chí sai (vd. đổi mặt) thì 8 điểm vẫn làm lại
  assert.strictEqual(Clips.needsRedo({ score: 8, pass: true }), false);
  const faceSwap = Clips.qcView({ score: 8, pass: false, issues: "Khung 4 đổi người", fix: "", transcript: "Váy này mát lắm" });
  assert.strictEqual(faceSwap.ok, false);
  assert.strictEqual(faceSwap.text, "8/10 · Khung 4 đổi người");
  assert.strictEqual(faceSwap.title, "QC: Khung 4 đổi người\nNghe được: «Váy này mát lắm»");
  assert.strictEqual(Clips.qcView({ score: 9, pass: true, transcript: "Chào cả nhà" }).title, "QC: đạt\nNghe được: «Chào cả nhà»");
  assert.strictEqual(Clips.needsRedo({ score: 8 }), false); // QC cũ chưa có pass: theo điểm như trước
  assert.strictEqual(Clips.needsRedo(null), false);
});

test("sau khi làm lại: giữ QC của clip không đổi file, bỏ QC của clip mới", () => {
  const old = clips.map((c, i) => ({ ...c, qc: { score: 6 + i } }));
  const fresh = [clips[0], { url: "/v1/media/redo2.mp4", filename: "redo2.mp4" }, clips[2]];
  assert.deepStrictEqual(Clips.mergeClips(old, fresh), [
    { ...clips[0], qc: { score: 6 } },
    { url: "/v1/media/redo2.mp4", filename: "redo2.mp4" },
    { ...clips[2], qc: { score: 8 } },
  ]);
});

test("Tự làm lại clip lỗi bật được (không còn khóa) và có giải thích trong title", () => {
  const tag = html.match(/<input[^>]*id="bulkAutoRedoCheck"[^>]*>/)[0];
  assert.doesNotMatch(tag, /disabled/);
  const label = html.slice(html.lastIndexOf("<label", html.indexOf('id="bulkAutoRedoCheck"')), html.indexOf('id="bulkAutoRedoCheck"'));
  assert.match(label, /title="[^"]*dưới 7\/10[^"]*tối đa 2 lần/);
});

test("bảng luồng có cột nút mở rộng ở đầu", () => {
  const head = html.slice(html.indexOf('id="batchTable"'), html.indexOf("</thead>", html.indexOf('id="batchTable"')));
  const ths = [...head.matchAll(/<th\b[^>]*>.*?<\/th>/g)].map((m) => m[0]);
  assert.strictEqual(ths.length, 11);
  assert.match(ths[0], /<th[^>]*><\/th>/);
  assert.match(ths[1], /selectAllBatch/);
});
