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
    { op: "text.add", t0: 1.5, t1: 3.6, text: "Ai dáng nhỏ coi nè", pos: "top", style: { role: "hook" } },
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
