const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const clone = (o) => JSON.parse(JSON.stringify(o));
const T = require("../desktop/assets/post-timeline.js");

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);
const edit = () => ({
  id: "e1",
  rev: 3,
  clips: [
    { src: "/m/a.mp4", in: 0.6, out: 3, dur: 3 },
    { src: "/m/b.mp4", in: 0, out: 3, dur: 3 },
    { src: "/m/c.mp4", in: 0, out: 2, dur: 3 },
  ],
  joins: [{ type: "fade" }, { type: "lien" }],
  captions: [
    { t0: 0.1, t1: 1.2, text: "vải rủ mát lắm", words: [{ w: "vải", t0: 0.1, t1: 0.4 }, { w: "rủ", t0: 0.4, t1: 0.7 }, { w: "mát", t0: 0.7, t1: 0.95 }, { w: "lắm", t0: 0.95, t1: 1.2 }] },
    { t0: 1.4, t1: 2.6, text: "che bụng luôn", words: [] },
  ],
  texts: [{ t0: 0, t1: 1.5, text: "Ai dáng nhỏ", style: {}, pos: "" }],
  fx: [],
  audio: {},
  caption_style: {},
  meta: { caption_style: "K01" },
});

test("layout: mốc clip theo kiểu nối như post_render.timeline (hòa lùi 0,25 s, nối liền bớt 1 khung)", () => {
  const L = T.layout(edit());
  near(L.clips[0].t0, 0);
  near(L.clips[0].t1, 2.4);
  near(L.clips[1].t0, 2.15); // 2,4 − 0,25
  near(L.clips[1].t1, 5.15);
  near(L.clips[2].t0, 5.15); // liền: ngay sau clip trước
  near(L.clips[2].t1, 5.15 + 2 - 1 / 24);
  near(L.total, 5.15 + 2 - 1 / 24);
});

test("activeAt: clip + mốc trên file gốc, phụ đề và chữ đang hiện, chữ karaoke đang nói", () => {
  const a = T.activeAt(edit(), 0.8);
  assert.strictEqual(a.clip.i, 0);
  near(a.local, 1.4);
  assert.strictEqual(a.caption.text, "vải rủ mát lắm");
  assert.strictEqual(a.word.w, "mát");
  assert.deepStrictEqual(a.texts.map((t) => t.text), ["Ai dáng nhỏ"]);
  const b = T.activeAt(edit(), 2.2); // trong mối hòa: clip sau thắng
  assert.strictEqual(b.clip.i, 1);
  near(b.local, 0.05);
  assert.strictEqual(b.caption.text, "che bụng luôn");
  assert.strictEqual(T.activeAt(edit(), 1.3).caption, null);
});

test("captionHtml: K01 tô chữ đang nói, K05 một chữ to, kiểu khác giữ lớp mẫu", () => {
  const cap = edit().captions[0];
  assert.strictEqual(T.captionHtml(cap, cap.words[2], "K01"), '<span class="cs k01">vải rủ <b>mát</b> lắm</span>');
  assert.strictEqual(T.captionHtml(cap, cap.words[1], "K05"), '<span class="cs k05">RỦ</span>');
  assert.strictEqual(T.captionHtml(cap, null, "K02"), '<span class="cs k02">vải rủ mát lắm</span>');
  assert.strictEqual(T.captionHtml(null, null, "K01"), "");
});

test("intent: thao tác agent → động tác con trỏ (kéo mép, kéo khối, thả, gõ chữ, cắt, bấm)", () => {
  const a = edit();
  const longer = edit();
  longer.captions[0].t1 = 1.32;
  assert.deepStrictEqual(T.intent(a, longer, { op: "caption.set" }), { track: "cap", index: 0, action: "edge-r", from: 1.2, to: 1.32 });
  const fromWords = { ...edit(), captions: [] };
  assert.strictEqual(T.intent(fromWords, a, { op: "caption.from_words" }).action, "drop");
  const trimmed = edit();
  trimmed.clips[1].out = 2.5;
  const t = T.intent(a, trimmed, { op: "clip.trim", index: 1, out: 2.5 });
  assert.strictEqual(t.action, "edge-r");
  near(t.to - t.from, -0.5);
  const moved = edit();
  moved.texts[0] = { ...moved.texts[0], t0: 1, t1: 2.5 };
  assert.deepStrictEqual(T.intent(a, moved, { op: "text.update", index: 0 }), { track: "txt", index: 0, action: "move", from: 0, to: 1 });
  const typed = edit();
  typed.texts[0].text = "Ai dáng nhỏ coi nè";
  assert.deepStrictEqual(T.intent(a, typed, { op: "text.update", index: 0 }), { track: "txt", index: 0, action: "type", text: "Ai dáng nhỏ coi nè" });
  const added = edit();
  added.fx.push({ t0: 4, t1: 5, block: "vet-sang", params: {} });
  assert.deepStrictEqual(T.intent(a, added, { op: "fx.add" }), { track: "fx", index: 0, action: "drop", at: 4, to: 5, text: "vet-sang" });
  assert.strictEqual(T.intent(a, a, { op: "clip.split", index: 1, t: 1 }).action, "cut");
  assert.deepStrictEqual(T.intent(a, a, { op: "join.set", index: 1 }), { track: "join", index: 1, action: "click" });
  assert.strictEqual(T.intent(a, a, { op: "undo" }).track, "btn");
});

test("manual: kéo mép phụ đề → caption.set đúng mốc, hút về khung 1/24 s", () => {
  const m = T.manual(edit(), { track: "cap", index: 1, t1: 3.01 });
  assert.strictEqual(m.op.op, "caption.set");
  assert.strictEqual(m.op.captions.length, 2);
  near(m.op.captions[1].t1, 3, 1e-3); // 3,01 s → khung gần nhất 3,0
  near(m.op.captions[0].t1, 1.2);
  assert.strictEqual(m.edit.captions[1].t1, m.op.captions[1].t1);
});

test("manual: kéo cả khối phụ đề dời chữ karaoke theo; sửa chữ xóa mốc từng chữ", () => {
  const m = T.manual(edit(), { track: "cap", index: 0, t0: 0.5, t1: 1.6 });
  near(m.op.captions[0].t0, 0.5, 1e-3);
  near(m.op.captions[0].words[0].t0, 0.5, 1e-3);
  const t = T.manual(edit(), { track: "cap", index: 0, text: "vải rủ mát xỉu" });
  assert.deepStrictEqual([t.op.captions[0].text, t.op.captions[0].words], ["vải rủ mát xỉu", []]);
});

test("manual: chữ chèn → text.update chỉ gửi trường đổi; xóa → text.remove; clip → clip.trim / move / split / remove", () => {
  assert.deepStrictEqual(T.manual(edit(), { track: "txt", index: 0, text: "Hook mới" }).op, { op: "text.update", index: 0, text: "Hook mới" });
  assert.deepStrictEqual(T.manual(edit(), { track: "txt", index: 0, t1: 2 }).op, { op: "text.update", index: 0, t1: 2 });
  assert.deepStrictEqual(T.manual(edit(), { track: "txt", index: 0, remove: true }).op, { op: "text.remove", index: 0 });
  const out = T.manual(edit(), { track: "vid", index: 1, t1: 4.65 }); // kéo mép phải clip 2 lùi 0,5 s
  assert.deepStrictEqual(out.op, { op: "clip.trim", index: 1, out: 2.5 });
  const cin = T.manual(edit(), { track: "vid", index: 0, t0: -1 }); // không lùi quá đầu file
  assert.deepStrictEqual(cin.op, { op: "clip.trim", index: 0, in: 0 });
  assert.deepStrictEqual(T.manual(edit(), { track: "vid", index: 2, to: 0 }).op, { op: "clip.move", index: 2, to: 0 });
  const sp = T.manual(edit(), { track: "vid", index: 1, split: 3.15 });
  assert.deepStrictEqual(sp.op, { op: "clip.split", index: 1, t: 1 });
  assert.strictEqual(sp.edit.clips.length, 4);
  assert.deepStrictEqual(sp.edit.joins.map((j) => j.type), ["fade", "lien", "lien"]);
  const rm = T.manual(edit(), { track: "vid", index: 0, remove: true });
  assert.deepStrictEqual([rm.op, rm.edit.clips.length, rm.edit.joins.map((j) => j.type)], [{ op: "clip.remove", index: 0 }, 2, ["lien"]]);
});

test("cursorPlan: đường cong lệch 3–8% quãng đường, 250–700 ms theo Fitts, vượt 2–4 px, dừng 80–200 ms", () => {
  const from = { x: 0, y: 0 };
  for (let seed = 1; seed <= 40; seed++) {
    for (const d of [30, 200, 900, 2000]) {
      const to = { x: d, y: d / 3 };
      const p = T.cursorPlan(from, to, seed);
      const len = Math.hypot(to.x, to.y);
      const mid = T.bez(from, p.c, to, 0.5);
      const dev = Math.abs((mid.x * to.y - mid.y * to.x) / len); // khoảng cách tới đường thẳng
      assert.ok(dev >= 0.03 * len - 1e-6 && dev <= 0.08 * len + 1e-6, `lệch ${dev} / ${len}`);
      assert.ok(p.ms >= 250 && p.ms <= 700, `ms ${p.ms}`);
      assert.ok(p.over >= 2 && p.over <= 4);
      assert.ok(p.pauseMs >= 80 && p.pauseMs <= 200);
    }
  }
  assert.ok(T.cursorPlan(from, { x: 1200, y: 0 }, 3).ms > T.cursorPlan(from, { x: 60, y: 0 }, 3).ms, "xa thì lâu hơn");
  assert.strictEqual(T.ease(0), 0);
  assert.strictEqual(T.ease(1), 1);
  assert.ok(T.ease(0.5) - T.ease(0.4) > T.ease(0.95) - T.ease(0.85), "nhanh ở giữa, chậm dần tới đích");
});

test("enqueue: hàng diễn xếp op theo rev", () => {
  const q = [];
  for (const rev of [3, 1, 2, 5, 4]) T.enqueue(q, { rev });
  assert.deepStrictEqual(q.map((t) => t.rev), [1, 2, 3, 4, 5]);
});

test("styles.css: không có keyframe scale chạy lặp vô hạn (không zoom ra vào)", () => {
  const css = fs.readFileSync(path.join(__dirname, "../desktop/styles.css"), "utf8");
  const scaled = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{([^{}]*(\{[^{}]*\}[^{}]*)*)\}/g)].filter((m) => /scale/.test(m[2])).map((m) => m[1]);
  for (const name of scaled) {
    const uses = [...css.matchAll(new RegExp(`animation[^;]*\\b${name}\\b[^;]*;`, "g"))].map((m) => m[0]);
    assert.ok(uses.every((u) => !/infinite/.test(u)), `@keyframes ${name} có scale và chạy infinite`);
  }
  const block = css.slice(css.indexOf("/* con trỏ agent"), css.indexOf("/* chế độ Nền */"));
  const rules = block.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(rules.length > 100 && !/scale|@keyframes|animation/.test(rules), "con trỏ không dùng scale / keyframe");
});

test("rebase: hai thao tác tay nối tiếp giữ đúng thứ tự người dùng làm, lần sau giữ thay đổi của lần trước", () => {
  const caps = [{ t0: 0, t1: 1, text: "a" }, { t0: 1.5, t1: 2.62, text: "b" }, { t0: 3, t1: 4.9, text: "c" }];
  const A = { ch: { track: "cap", index: 1, t1: 2.9 } };
  const B = { ch: { track: "cap", index: 2, t1: 5.3 } };
  const after = T.rebase({ captions: caps }, [A, B]);
  assert.deepStrictEqual(after.captions.map((c) => c.t1), [1, 2.917, 5.292]);
  const opB = T.manual(T.rebase({ captions: caps }, [A]), B.ch).op;
  assert.deepStrictEqual(opB.captions.map((c) => c.t1), [1, 2.917, 5.292]);
  assert.strictEqual(T.rebase({ captions: caps }, [{ ch: { track: "cap", index: 9, t1: 1 } }]).captions.length, 3, "khối đã mất thì bỏ qua");
});

test("rebase: sửa tay dựng từ bản server giữ op agent chưa diễn; bản đang hiện vẫn là bản cũ có đè sửa tay", () => {
  const shown = { captions: [{ t0: 0.1, t1: 1.2, text: "a" }, { t0: 1.6, t1: 2.3, text: "b" }, { t0: 3, t1: 4.4, text: "c" }] };
  const server = clone(shown); // agent đã gửi 3 op, con trỏ chưa diễn
  server.captions[0].t1 = 0.9;
  server.captions[2].t0 = 3.2;
  server.fx = [{ t0: 4.6, t1: 5.4, block: "vet-sang" }];
  const ch = { track: "cap", index: 1, t1: 2.5 };
  const op = T.manual(server, ch).op;
  assert.deepStrictEqual(op.captions.map((c) => [c.t0, c.t1]), [[0.1, 0.9], [1.6, 2.5], [3.2, 4.4]]);
  const view = T.rebase(shown, [{ ch }]);
  assert.deepStrictEqual(view.captions.map((c) => c.t1), [1.2, 2.5, 4.4]);
});
