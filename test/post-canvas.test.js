// #154: phần thuần của khung đặt vị trí trên xem trước (desktop/assets/post-canvas.js)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const C = require("../desktop/assets/post-canvas.js");

const LIB = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "flowfit", "skills", "post", "library.json"), "utf8")).items;
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

test("boxOf: hiệu ứng theo box / chỗ mặc định trong library.json, toàn khung thì không; chữ theo pos; lớp chồng theo x, y, w", () => {
  assert.deepStrictEqual(C.boxOf("fx", { block: "fx-circle" }, LIB), { x: 0.506, y: 0.489, w: 0.574, h: 0.212, rot: 0 });
  assert.strictEqual(C.boxOf("fx", { block: "fx-film-grain", box: { x: 0.5, y: 0.5, w: 0.2, h: 0.2 } }, LIB), null);
  assert.deepStrictEqual(C.boxOf("fx", { block: "fx-arrow", box: { x: 0.3, y: 0.4, w: 0.2, h: 0.1, rot: 5 } }, LIB), { x: 0.3, y: 0.4, w: 0.2, h: 0.1, rot: 5 });
  const hook = C.boxOf("txt", { pos: "top", style: { role: "hook" }, text: "Hook" }, LIB);
  near(hook.y, 518 / 1920);
  near(hook.w, 930 / 1080);
  near(C.boxOf("txt", { pos: "center", text: "A" }, LIB).y, 0.47);
  assert.deepStrictEqual(C.boxOf("txt", { pos: "center", text: "A" }, LIB, { x: 0.5, y: 0.4, w: 0.7, h: 0.05 }), { x: 0.5, y: 0.4, w: 0.7, h: 0.05, rot: 0 });
  const ov = C.boxOf("ov", { x: 0.7, y: 0.3, w: 0.36, rot: 10 }, LIB);
  assert.deepStrictEqual([ov.x, ov.y, ov.w, ov.rot], [0.7, 0.3, 0.36, 10]);
  near(ov.h, 0.36 * 1080 / 1920);
});

test("inside: điểm trong khung đã xoay", () => {
  const b = { x: 0.5, y: 0.5, w: 0.2, h: 0.05, rot: 0 };
  assert.ok(C.inside(b, { x: 0.59, y: 0.5 }) && !C.inside(b, { x: 0.5, y: 0.53 }));
  const r = { ...b, rot: 90 }; // xoay đứng: dài theo trục dọc
  assert.ok(C.inside(r, { x: 0.5, y: 0.5 + (0.09 * 1080) / 1920 }) && !C.inside(r, { x: 0.59, y: 0.5 }));
});

test("snap: hít vào giữa / mép khung trong ngưỡng, có đường gióng", () => {
  const s = C.snap({ x: 0.505, y: 0.3, w: 0.2, h: 0.1, rot: 0 }, 0.01, 0.01);
  assert.deepStrictEqual([s.box.x, s.gx, s.gy], [0.5, [0.5], []]);
  const e = C.snap({ x: 0.108, y: 0.952, w: 0.2, h: 0.1, rot: 0 }, 0.01, 0.01);
  near(e.box.x, 0.1);
  near(e.box.y, 0.95);
  assert.deepStrictEqual([e.gx, e.gy], [[0], [1]]);
  assert.deepStrictEqual(C.snap({ x: 0.3, y: 0.3, w: 0.2, h: 0.1, rot: 0 }, 0.01, 0.01).gx, []);
});

test("resize: kéo góc giữ tỉ lệ quanh tâm, Shift tự do; rotateTo hít 0 / 90", () => {
  const b = { x: 0.5, y: 0.5, w: 0.2, h: 0.1, rot: 0 };
  const big = C.resize(b, { x: 0.6, y: 0.55 }, { x: 0.7, y: 0.6 }, false); // xa tâm gấp đôi
  near(big.w, 0.4);
  near(big.h, 0.2);
  const free = C.resize(b, { x: 0.6, y: 0.55 }, { x: 0.8, y: 0.55 }, true);
  near(free.w, 0.6);
  near(free.h, 0.1);
  assert.strictEqual(C.rotateTo(b, { x: 0.5, y: 0.2 }).rot, 0);
  assert.strictEqual(C.rotateTo(b, { x: 0.9, y: 0.51 }).rot, 90);
  near(C.rotateTo(b, { x: 0.6, y: 0.5 - (0.1 * 1080) / 1920 }).rot, 45, 0.1);
});

test("setOf: lớp chồng gửi x, y, w, rot; chữ / hiệu ứng gửi box", () => {
  assert.deepStrictEqual(C.setOf("ov", { x: 0.2, y: 0.3, w: 1.4, h: 0.5, rot: 3 }), { x: 0.2, y: 0.3, w: 1, rot: 3 });
  assert.deepStrictEqual(C.setOf("fx", { x: 0.2, y: 0.3, w: 0.4, h: 0.5, rot: 0 }), { box: { x: 0.2, y: 0.3, w: 0.4, h: 0.5, rot: 0 } });
  assert.deepStrictEqual(C.tidy({ x: 1.2, y: -0.1, w: 0.001, h: 3, rot: 200 }), { x: 1, y: 0, w: 0.02, h: 1.5, rot: 180 });
});

test("fxStyle khớp post_hf.fx_box_style (xem trước sống = bản xuất)", () => {
  const s = C.fxStyle({ x: 0.3, y: 0.4, w: 0.287, h: 0.106, rot: 0 }, { x: 0.506, y: 0.489, w: 0.574, h: 0.212 });
  assert.ok(s.includes("transform-origin: 50.6% 48.9%") && s.includes("translate(-20.6%, -8.9%) rotate(0deg) scale(0.5, 0.5)"), s);
});
