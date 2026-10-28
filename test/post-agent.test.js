const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const A = require("../desktop/assets/post-agent.js");

const SKILLS = path.join(__dirname, "../flowfit/skills/post");

test("13 mẫu dựng khớp front matter templates/*.md; Agent chọn là ô đầu", () => {
  const ids = fs.readdirSync(path.join(SKILLS, "templates")).filter((f) => f.endsWith(".md")).map((f) => {
    const m = fs.readFileSync(path.join(SKILLS, "templates", f), "utf8").match(/^---\n[\s\S]*?^id: (.+)$/m);
    return m[1].trim();
  });
  assert.strictEqual(A.TEMPLATES.length, 13);
  assert.deepStrictEqual(A.TEMPLATES.map((t) => t.id).sort(), ids.sort());
  assert.ok(A.TEMPLATES.every((t) => t.name && /^\d+–\d+s$/.test(t.dur)));
});

test("16 kiểu phụ đề K01–K16 khớp captions.md; K16 tắt (chờ GĐ H6)", () => {
  const md = fs.readFileSync(path.join(SKILLS, "captions.md"), "utf8");
  const ids = [...md.matchAll(/^## (K\d\d)\./gm)].map((m) => m[1]);
  assert.deepStrictEqual(A.CAPTIONS.map((c) => c.id), ids);
  assert.deepStrictEqual(A.CAPTIONS.filter((c) => c.off).map((c) => c.id), ["K16"]);
});

test("editBody: clip đã chọn thành src tuyệt đối, meta có mẫu + kiểu phụ đề; Agent chọn = mẫu rỗng", () => {
  const clips = [
    { url: "/v1/media/a%20b.mp4", name: "a b", on: true },
    { url: "/v1/media/c.mp4", name: "c", on: false },
    { url: "/flowfit/files/post/x/hau_ky.mp4", name: "x", on: true },
  ];
  assert.deepStrictEqual(A.editBody(clips, { template: "thu-do", caption: "K01", title: "Váy lụa", source: "row:r1" }, "/m/"), {
    clips: [{ src: "/m/a b.mp4" }, { src: "/files/post/x/hau_ky.mp4" }],
    meta: { title: "Váy lụa", template: "thu-do", caption_style: "K01", source: "row:r1" },
  });
  assert.strictEqual(A.editBody(clips, { template: "auto", caption: "K02" }, "/m").meta.template, "");
});

test("chatBody: thêm dòng mẫu + phụ đề vào tin, model theo settings.aiModel (bỏ khi trống)", () => {
  assert.deepStrictEqual(A.chatBody("hook mạnh", { template: "thu-do", caption: "K01" }, "claude-sonnet-4-6"), {
    text: "hook mạnh\n\nMẫu dựng: Thử đồ (thu-do) · Kiểu phụ đề: K01 Karaoke",
    model: "claude-sonnet-4-6",
  });
  assert.deepStrictEqual(A.chatBody("Bỏ nhạc", null, ""), { text: "Bỏ nhạc" });
  assert.match(A.chatBody("x", { template: "auto", caption: "K05" }).text, /Mẫu dựng: agent chọn · Kiểu phụ đề: K05/);
});

test("parseSse: tách khung id / event / data, bỏ ping, giữ phần dở dang", () => {
  const a = A.parseSse('id: 1\nevent: step\ndata: {"text":"Phân tích"}\n\n: ping\n\nid: 2\nevent: say\ndata: {"te');
  assert.deepStrictEqual(a.events, [{ id: 1, event: "step", data: { text: "Phân tích" } }]);
  const b = A.parseSse(a.rest + 'xt":"Chào"}\n\n');
  assert.deepStrictEqual(b.events, [{ id: 2, event: "say", data: { text: "Chào" } }]);
  assert.strictEqual(b.rest, "");
});

test("reduce: bước, câu nói, thao tác theo bước, render %, vòng tự xem lại, done của agent", () => {
  const job = A.newJob({ id: "e1", title: "Váy" });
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
  const job = A.newJob({ id: "e2" });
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
