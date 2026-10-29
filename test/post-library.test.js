const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const L = require("../desktop/assets/post-library.js");

const LIB = JSON.parse(fs.readFileSync(path.join(__dirname, "../flowfit/skills/post/library.json"), "utf8"));
const item = (id) => LIB.items.find((it) => it.id === id);
const ctx = { t0: 1.5, end: 9, join: 1, style: "K02", caption_style: { style: "K02", accent: "#FF0000", scale: 1.2 } };

test("resolve: hook thả ở 1,5 s → text.add t0 = mốc thả, t1 = t0 + dur", () => {
  assert.deepStrictEqual(L.resolve(item("chu-hook"), ctx), [
    { op: "text.add", t0: 1.5, t1: 3.6, text: "Ai dáng nhỏ coi nè", pos: "top", style: { role: "hook", preset: "H02", emph: "dáng nhỏ" } },
  ]);
  assert.strictEqual(L.resolve(item("chu-cta"), { ...ctx, t0: 8 })[0].t1, 9, "không vượt cuối video");
});

test("resolve: đổi kiểu phụ đề giữ accent / scale cũ; Chữ to hơn nhân cỡ hiện tại", () => {
  assert.deepStrictEqual(L.resolve(item("phu-de-k01"), ctx), [{ op: "caption.style", style: { style: "K01", accent: "#FF0000", scale: 1.2 } }]);
  assert.deepStrictEqual(L.resolve(item("nhanh-chu-to"), ctx), [{ op: "caption.style", style: { style: "K02", accent: "#FF0000", scale: 1.38 } }]);
  assert.deepStrictEqual(L.resolve(item("phu-de-tu-dong"), ctx), [
    { op: "caption.from_words", style: "K02" },
    { op: "caption.style", style: { style: "K02", accent: "#FF0000", scale: 1.2 } },
  ]);
});

test("resolve: chuyển cảnh vào chỗ nối $join; mẫu đặt CTA ở 3 giây cuối; Bỏ nhạc = audio.set music rỗng", () => {
  assert.deepStrictEqual(L.resolve(item("noi-fade"), ctx), [{ op: "join.set", index: 1, type: "fade" }]);
  const tpl = L.resolve(item("mau-thu-do"), ctx);
  const cta = tpl.find((o) => o.op === "text.add" && o.pos === "bottom");
  assert.deepStrictEqual([cta.t0, cta.t1], [6, 9]);
  assert.deepStrictEqual(L.resolve(item("nhanh-bo-nhac"), ctx), [{ op: "audio.set", music: "" }]);
  const left = JSON.stringify(LIB.items.map((it) => L.resolve(it, ctx)));
  assert.ok(!/"\$/.test(left), "không còn chỗ trống nào chưa điền");
});

test("accepts: ô thả đúng track; Mẫu thả track nào cũng được", () => {
  assert.ok(L.accepts("chu", "txt") && !L.accepts("chu", "cap"));
  assert.ok(L.accepts("phu-de", "cap") && L.accepts("am-thanh", "au") && L.accepts("nguon", "vid") && L.accepts("chuyen", "vid"));
  assert.ok(["txt", "cap", "vid", "fx", "au"].every((t) => L.accepts("mau", t)));
});

test("resolve: khớp fixture chung với flowfit/post_library.py (#109)", () => {
  const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, "../flowfit/tests/fixtures/library-resolve.json"), "utf8"));
  assert.ok(cases.length >= 8);
  for (const c of cases) assert.deepStrictEqual(L.resolve(item(c.item), c.ctx), c.ops, c.item);
});

test("find: id hoặc kiểu phụ đề; actLine: một dòng chat cho việc agent làm bằng thư viện (09c)", () => {
  assert.strictEqual(L.find(LIB.items, "K01").id, "phu-de-k01");
  assert.strictEqual(L.find(LIB.items, "chu-hook").id, "chu-hook");
  assert.strictEqual(L.find(LIB.items, "khong-co"), undefined);
  const hook = item("chu-hook");
  assert.deepStrictEqual(L.actLine(hook, L.resolve(hook, ctx), {}), { text: "Đã thêm hook", detail: "2,1 s" });
  assert.deepStrictEqual(L.actLine(hook, [], {}, true), { text: "Đang kéo Hook vào Chữ", detail: "" });
  const k01 = item("phu-de-k01");
  assert.deepStrictEqual(L.actLine(k01, [], {}, true), { text: "Đang kéo K01 vào Phụ đề", detail: "" });
  const caps = [{ op: "caption.from_words", style: "K01" }, { op: "caption.style", style: { style: "K01" } }];
  assert.deepStrictEqual(L.actLine(k01, caps, { captions: [{}, {}, {}] }), { text: "Đã tạo phụ đề K01", detail: "3 câu" });
  assert.deepStrictEqual(L.actLine(item("nhac-lofi-tea"), [], {}), { text: "Đã thêm nhạc Tách trà", detail: "" });
});

test("#141: kiểu edit quay vòng kiểu nối trên mọi chỗ nối; 1 clip thì bỏ; SFX có dòng chat riêng", () => {
  const ops = L.resolve(item("kieu-tiktok-nhanh"), { ...ctx, joins: 3 });
  assert.deepStrictEqual(ops.filter((o) => o.op === "join.set").map((o) => [o.index, o.type]), [[0, "whip"], [1, "push"], [2, "whip"]]);
  assert.strictEqual(L.resolve(item("kieu-tiktok-nhanh"), { ...ctx, joins: 0 }).filter((o) => o.op === "join.set").length, 0);
  assert.deepStrictEqual(L.resolve(item("sfx-cha-ching"), ctx), [{ op: "sfx.add", id: "cash-register-cha-ching", at: 1.5 }]);
  assert.strictEqual(L.actLine(item("sfx-pop"), [], {}).text, "Đã thêm SFX pop nhãn");
  assert.strictEqual(L.actLine(item("kieu-review"), [], {}).text, "Đã áp kiểu Review chân thật");
  assert.ok(L.accepts("kieu", "fx"));
});

test("#141: menu Gợi ý — mục hiện khi đóng là 2–3 mục có thật, mỗi mục chạy thẳng hoặc điền chat", () => {
  const top = L.suggestTop(LIB.suggest);
  assert.ok(top.length >= 2 && top.length <= 3);
  assert.deepStrictEqual(top.map((c) => c.label), LIB.suggest.top);
  for (const g of LIB.suggest.groups) for (const c of g.items) assert.ok(Boolean(c.chat) !== Boolean(c.item && item(c.item)), c.label);
});

test("#143: thả mục Âm thanh vào track → audio.add đúng track + mốc; nhạc là mục music; whoosh / chime giữ ops cũ", () => {

  const sfx = { id: "sfx-pop", tab: "am-thanh", preview: "pop-1", ops: [{ op: "sfx.add", id: "pop-1", at: "$t0" }] };
  assert.deepStrictEqual(L.dropOps(sfx, { t0: 2.5, tid: "audio-2" }), [{ op: "audio.add", track: "audio-2", src: "pop-1", t0: 2.5, kind: "sfx" }]);
  const music = { id: "nhac-x", tab: "am-thanh", preview: "music-calm-loop", ops: [{ op: "audio.set", music: "music-calm-loop", duck: true }] };
  assert.deepStrictEqual(L.dropOps(music, { t0: 0, tid: "audio-1" }), [{ op: "audio.add", track: "audio-1", src: "music-calm-loop", t0: 0, kind: "music" }]);
  const whoosh = { id: "am-whoosh", tab: "am-thanh", preview: "whoosh-reverse-1s", ops: [{ op: "audio.set", whoosh: true }] };
  assert.strictEqual(L.dropOps(whoosh, { t0: 1, tid: "audio-1" }), null);
  assert.ok(L.accepts("nguon", "ov") && !L.accepts("chu", "ov"));
});
