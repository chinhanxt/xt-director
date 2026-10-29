const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const G = require("../desktop/assets/image-gen.js");

const html = fs.readFileSync(path.join(__dirname, "../desktop/index.html"), "utf8");
const uiJs = fs.readFileSync(path.join(__dirname, "../desktop/assets/ui.js"), "utf8");
const src = fs.readFileSync(path.join(__dirname, "../desktop/assets/image-gen.js"), "utf8");

const zones = (o) => ({ char: [], outfit: [], prod: [], acc: [], bg: [], ...o });
const img = (p, extra) => ({ path: `/files/uploads/${p}.jpg`, name: p, ...extra });

test("5 vai trò đúng thứ tự gửi AI, mã khớp FlowFit và giới hạn số ảnh như mockup", () => {
  assert.deepStrictEqual(G.ROLES.map((r) => [r.k, r.max]), [["char", 1], ["outfit", 3], ["prod", 2], ["acc", 4], ["bg", 2]]);
});

test("orderInputs: đánh số theo thứ tự ô, trang phục mang mode (mặc định ảnh sản phẩm)", () => {
  const z = zones({
    acc: [img("kinh")],
    char: [img("linh")],
    outfit: [img("ao"), img("quan", { mode: "worn" })],
    prod: [img("tui")],
  });
  assert.deepStrictEqual(G.orderInputs(z), [
    { role: "char", path: "/files/uploads/linh.jpg" },
    { role: "outfit", path: "/files/uploads/ao.jpg", mode: "product" },
    { role: "outfit", path: "/files/uploads/quan.jpg", mode: "worn" },
    { role: "prod", path: "/files/uploads/tui.jpg" },
    { role: "acc", path: "/files/uploads/kinh.jpg" },
  ]);
  assert.deepStrictEqual(G.numbered(z).map((x) => [x.role, x.n]), [["char", 1], ["outfit", 2], ["outfit", 3], ["prod", 4], ["acc", 5]]);
});

test("autoTemplate giống FlowFit: ≥ 2 ô có nhân vật thì Kết hợp; chỉ nhân vật thì Bảng nhân vật", () => {
  assert.strictEqual(G.autoTemplate(new Set(["char", "prod"])), "combo");
  assert.strictEqual(G.autoTemplate(new Set(["char"])), "sheet");
  assert.strictEqual(G.autoTemplate(new Set(["prod", "acc"])), "studio");
  assert.strictEqual(G.autoTemplate(new Set(["outfit", "acc"])), "flat");
  assert.strictEqual(G.autoTemplate(new Set(["bg"])), null);
});

test("promptBody: tắt 18+ thì không gửi sensitive; tỉ lệ rỗng để FlowFit lấy theo mẫu", () => {
  const z = zones({ char: [img("linh")] });
  assert.deepStrictEqual(G.promptBody({ zones: z, tpl: "sheet", note: " nền xám ", aspect: "", count: 2, sensitive: false }), {
    template: "sheet",
    inputs: [{ role: "char", path: "/files/uploads/linh.jpg" }],
    note: "nền xám",
    count: 2,
  });
  const b = G.promptBody({ zones: z, tpl: "sheet", note: "", aspect: "9:16", count: 1, sensitive: true });
  assert.strictEqual(b.aspect, "9:16");
  assert.strictEqual(b.sensitive, true);
});

test("roleRows: các ảnh liền nhau cùng vai trò và cùng ý gộp thành Ảnh 5–7", () => {
  const rows = G.roleRows([
    { n: 1, role: "char", take: "giữ mặt" },
    { n: 2, role: "outfit", mode: "product", take: "lấy áo" },
    { n: 3, role: "outfit", mode: "worn", take: "chỉ lấy quần" },
    { n: 4, role: "acc", take: "đeo đủ" },
    { n: 5, role: "acc", take: "đeo đủ" },
    { n: 6, role: "acc", take: "đeo đủ" },
  ]);
  assert.deepStrictEqual(rows.map((r) => [r.label, r.role, r.take]), [
    ["1", "char", "giữ mặt"], ["2", "outfit", "lấy áo"], ["3", "outfit", "chỉ lấy quần"], ["4–6", "acc", "đeo đủ"],
  ]);
});

test("missingRoles: mẫu cần ô chưa điền thì báo tên tiếng Việt", () => {
  assert.deepStrictEqual(G.missingRoles({ needs: ["char", "outfit"] }, new Set(["char"])), ["Trang phục"]);
  assert.deepStrictEqual(G.missingRoles({ needs: ["prod"] }, new Set(["prod"])), []);
});

test("useSlot: mẫu nhóm Sản phẩm / Quảng cáo vào ô Sản phẩm, Khung đầu vào ô khung đầu, còn lại ô Nhân vật", () => {
  const T = { studio: { group: "san-pham" }, poster: { group: "quang-cao" }, frame: { group: "video" }, sheet: { group: "video" } };
  assert.strictEqual(G.useSlot("studio", T), "productImage");
  assert.strictEqual(G.useSlot("poster", T), "productImage");
  assert.strictEqual(G.useSlot("frame", T), "referenceImage");
  assert.strictEqual(G.useSlot("sheet", T), "characterImage");
  assert.strictEqual(G.useSlot("import", T), "characterImage");
});

test("filterLib: lọc theo mẫu, tìm trong tóm tắt / prompt / tên mẫu, sắp mới / cũ", () => {
  const items = [
    { id: "a", template: "sheet", summary_vi: "Linh nhiều góc", prompt: "", created: 1 },
    { id: "b", template: "studio", summary_vi: "Túi kẹp nách", prompt: "black bag", created: 3 },
    { id: "c", template: "sheet", summary_vi: "Linh cận mặt", prompt: "", created: 2 },
  ];
  const names = { sheet: "Bảng nhân vật nhiều góc", studio: "Ảnh sản phẩm studio" };
  assert.deepStrictEqual(G.filterLib(items, { filter: "all", q: "", sort: "new" }, names).map((x) => x.id), ["b", "c", "a"]);
  assert.deepStrictEqual(G.filterLib(items, { filter: "sheet", q: "", sort: "old" }, names).map((x) => x.id), ["a", "c"]);
  assert.deepStrictEqual(G.filterLib(items, { filter: "all", q: "BAG", sort: "new" }, names).map((x) => x.id), ["b"]);
  assert.deepStrictEqual(G.filterLib(items, { filter: "all", q: "studio", sort: "new" }, names).map((x) => x.id), ["b"]);
});

test("sidebar: Tạo ảnh nằm giữa Kịch bản AI và Hậu kỳ, có view-panel", () => {
  const views = [...html.matchAll(/class="nav-item[^"]*" data-view="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(views.slice(0, 4), ["batch", "chat", "image", "post"]);
  assert.match(html, /data-view="image"[^>]*>\s*<i data-lucide="image-plus"><\/i><span class="nav-label">Tạo ảnh<\/span>/);
  assert.strictEqual(html.split('id="view-image"').length - 1, 1);
  assert.match(html, /<script src="\/assets\/image-gen.js"><\/script>/);
});

test("mọi icon tab Tạo ảnh có trong bảng ICONS, không emoji, dùng chữ tài khoản", () => {
  const used = new Set([...src.matchAll(/ic\("([^"]+)"/g)].map((m) => m[1]).concat(G.ROLES.map((r) => r.ic)));
  for (const name of used) assert.ok(uiJs.includes(`"${name}":`), name);
  assert.doesNotMatch(src, /\p{Extended_Pictographic}/u);
  assert.doesNotMatch(src, /ních/);
});
