const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const A = require("../desktop/assets/post-agent.js");


test("editBody #108: clip thành src tuyệt đối, meta chỉ có tên + nguồn (không mẫu, không kiểu phụ đề)", () => {
  const clips = [
    { url: "/v1/media/a%20b.mp4", name: "a b" },
    { url: "/flowfit/files/post/x/hau_ky.mp4", name: "x" },
  ];
  assert.deepStrictEqual(A.editBody(clips, { title: "Váy lụa", source: "row:r1" }, "/m/"), {
    clips: [{ src: "/m/a b.mp4" }, { src: "/files/post/x/hau_ky.mp4" }],
    meta: { title: "Váy lụa", source: "row:r1" },
  });
});

test("chatBody: tin nguyên văn, model theo settings.aiModel (bỏ khi trống)", () => {
  assert.deepStrictEqual(A.chatBody(" hook mạnh ", "claude-sonnet-4-6"), { text: "hook mạnh", model: "claude-sonnet-4-6" });
  assert.deepStrictEqual(A.chatBody("Bỏ nhạc", ""), { text: "Bỏ nhạc" });
});

test("newJob #108: mở clip là idle (không Dừng agent, không vòng tiến độ); thao tác tay / chép lời không làm agent chạy", () => {
  const job = A.newJob({ id: "e3", title: "Váy" });
  assert.strictEqual(job.status, "idle");
  A.reduce(job, { id: 1, event: "op", data: { rev: 1, op: { op: "text.add" }, by: "user" } });
  assert.strictEqual(job.applied, 0);
  assert.deepStrictEqual(A.steps(job), []);
  job.analyzing = true;
  A.reduce(job, { id: 2, event: "step", data: { text: "Đang chép lời 2 clip…" } });
  assert.strictEqual(job.status, "idle");
  A.reduce(job, { id: 3, event: "done", data: { analysis: true, clips: 2 } });
  assert.strictEqual(job.analyzing, false);
  assert.deepStrictEqual(A.steps(job), [], "chép lời người dùng bấm không thành bước agent");
  A.reduce(job, { id: 4, event: "step", data: { text: "Lên kịch bản dựng…" } });
  assert.strictEqual(job.status, "running");
});

test("exportNums: khung đã xuất / tổng (24 khung/giây), còn khoảng theo tốc độ", () => {
  assert.deepStrictEqual(A.exportNums(0.46, 23.8, 34000), { pct: 46, frames: "263 / 571", left: "40 giây" });
  assert.strictEqual(A.exportNums(0, 10, 0).left, "Đang ước tính");
  assert.strictEqual(A.exportNums(0.1, 60, 30000).left, "4 phút 30 giây");
});

test("parseSse: tách khung id / event / data, bỏ ping, giữ phần dở dang", () => {
  const a = A.parseSse('id: 1\nevent: step\ndata: {"text":"Phân tích"}\n\n: ping\n\nid: 2\nevent: say\ndata: {"te');
  assert.deepStrictEqual(a.events, [{ id: 1, event: "step", data: { text: "Phân tích" } }]);
  const b = A.parseSse(a.rest + 'xt":"Chào"}\n\n');
  assert.deepStrictEqual(b.events, [{ id: 2, event: "say", data: { text: "Chào" } }]);
  assert.strictEqual(b.rest, "");
});

test("reduce: bước, câu nói, thao tác theo bước, render %, vòng tự xem lại, done của agent", () => {
  const job = A.newJob({ id: "e1", title: "Váy" }, "running");
  const evs = [
    [1, "step", { text: "Chép lời 2 clip" }],
    [2, "step", { text: "Lên kịch bản dựng (vòng 1/3)…" }],
    [3, "say", { text: "Kế hoạch: mẫu Thử đồ." }],
    [4, "op", { rev: 1, op: { op: "clip.trim" } }],
    [5, "op", { rev: 2, op: { op: "caption.from_words" } }],
    [6, "render", { job: "j1", progress: 0.42, stage: "Ghép clip" }],
  ];
  for (const [id, event, data] of evs) assert.strictEqual(A.reduce(job, { id, event, data }), true);
  assert.strictEqual(A.reduce(job, { id: 4, event: "op", data: { op: { op: "clip.trim" } } }), false, "trùng id bị bỏ");
  assert.strictEqual(job.applied, 2);
  assert.strictEqual(job.round, 1);
  assert.strictEqual(A.percent(job), 42);
  const steps = A.steps(job);
  assert.deepStrictEqual(steps.map((s) => [s.text, s.ops, s.state]), [
    ["Chép lời 2 clip", 0, "done"],
    ["Lên kịch bản dựng (vòng 1/3)…", 2, "now"],
  ]);
  A.reduce(job, { id: 7, event: "done", data: { job: "j1", file: "/files/post/e1/render-j1/hau_ky.mp4" } });
  assert.strictEqual(job.status, "running", "render nháp xong chưa phải agent xong");
  assert.strictEqual(job.draft, "/flowfit/files/post/e1/render-j1/hau_ky.mp4");
  A.reduce(job, { id: 8, event: "op", data: { rev: 3, op: { op: "undo" } } });
  assert.strictEqual(job.applied, 1);
  A.reduce(job, { id: 9, event: "done", data: { agent: true, url: "/v1/media/hau-ky-e1.mp4", summary: "Xong", passed: true } });
  assert.strictEqual(job.status, "done");
  assert.strictEqual(job.url, "/v1/media/hau-ky-e1.mp4");
  assert.ok(A.steps(job).every((s) => s.state === "done"));
});

test("reduce: error của agent (Dừng) đổi trạng thái; error render nháp thì chưa", () => {
  const job = A.newJob({ id: "e2" }, "running");
  A.reduce(job, { id: 1, event: "error", data: { job: "j", error: "ffmpeg" } });
  assert.strictEqual(job.status, "running");
  A.reduce(job, { id: 2, event: "error", data: { agent: true, cancelled: true, error: "Đã dừng theo yêu cầu" } });
  assert.strictEqual(job.status, "cancelled");
  assert.strictEqual(job.error, "Đã dừng theo yêu cầu");
});

test("undoOps: đủ số undo của bước; modelLabel", () => {
  assert.deepStrictEqual(A.undoOps({ ops: 3 }), [{ op: "undo" }, { op: "undo" }, { op: "undo" }]);
  assert.deepStrictEqual(A.undoOps({ ops: 0 }), []);
  assert.strictEqual(A.modelLabel("claude-sonnet-4-6-thinking"), "Claude");
  assert.strictEqual(A.modelLabel("gemini-3.8-flash-high"), "Gemini");
  assert.strictEqual(A.modelLabel(""), "Antigravity");
});

test("reduce: op có item (#109) gộp thành một dòng act cho cả mục, không cộng vào bước", () => {
  const job = A.newJob({ id: "e3" }, "running");
  A.reduce(job, { id: 1, event: "step", data: { text: "Lên kịch bản dựng…" } });
  A.reduce(job, { id: 2, event: "op", data: { rev: 1, op: { op: "caption.from_words", style: "K01" }, item: "K01", use: 0, edit: { captions: [{}] } } });
  A.reduce(job, { id: 3, event: "op", data: { rev: 2, op: { op: "caption.style", style: { style: "K01" } }, item: "K01", use: 0, edit: { captions: [{}] } } });
  A.reduce(job, { id: 4, event: "op", data: { rev: 3, op: { op: "text.add", t0: 0, t1: 2.1 }, item: "chu-hook", use: 1, edit: {} } });
  const acts = job.items.filter((it) => it.kind === "act");
  assert.deepStrictEqual(acts.map((a) => [a.item, a.ops, a.revs]), [["K01", 2, [1, 2]], ["chu-hook", 1, [3]]]);
  assert.strictEqual(job.applied, 3);
  assert.strictEqual(A.steps(job)[0].ops, 0);
  assert.deepStrictEqual(A.undoOps(acts[0]), [{ op: "undo" }, { op: "undo" }]);
});

test("turnToast #168: hết lượt chỉ 1 toast (job trùng không báo lại), đang xem ở Hậu kỳ thì không toast, không còn 'agent dừng' khi xong", () => {
  const seen = new Set();
  const a = A.newJob({ id: "e9", title: "QC MVP 30/10" });
  const b = A.newJob({ id: "e9", title: "QC MVP 30/10" }); // cùng bản dựng, nối stream thứ hai
  for (const j of [a, b]) j.status = "running";
  const done = { id: 7, event: "done", data: { agent: true } };
  A.reduce(a, done);
  A.reduce(b, done);
  assert.deepStrictEqual(A.turnToast(a, "running", done, false, seen), { text: "Đã dựng xong QC MVP 30/10", error: false });
  assert.strictEqual(A.turnToast(b, "running", done, false, seen), null);
  assert.strictEqual(A.turnToast(a, "running", done, false, seen), null);
  const c = A.newJob({ id: "e9", title: "QC MVP 30/10" });
  c.status = "running";
  const next = { id: 12, event: "done", data: { agent: true } };
  A.reduce(c, next);
  assert.strictEqual(A.turnToast(c, "running", next, true, seen), null, "đang ở Hậu kỳ: không toast, kể cả 'agent dừng'");
  const err = { id: 20, event: "error", data: { agent: true, error: "agy lỗi" } };
  c.status = "running";
  A.reduce(c, err);
  assert.deepStrictEqual(A.turnToast(c, "running", err, false, seen), { text: "QC MVP 30/10: agy lỗi", error: true });
  assert.strictEqual(A.turnToast(c, "idle", err, false, new Set()), null);
});
