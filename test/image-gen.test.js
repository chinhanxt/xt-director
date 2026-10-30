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

// mẫu như GET /api/images/templates (#134): needs bắt buộc, optional tùy chọn, max số ảnh từng vai trò
const SHEET = { id: "sheet", needs: ["char"], optional: [], max: { char: 1 } };
const STUDIO = { id: "studio", needs: ["prod"], optional: ["bg"], max: { prod: 2, bg: 2 } };
const COMBO = { id: "combo", needs: ["char"], optional: ["outfit", "prod", "acc", "bg"], max: { char: 1, outfit: 3, prod: 2, acc: 4, bg: 2 } };
const INFO = { id: "info", needs: ["prod"], optional: [], max: { prod: 1 } };

test("slotsOf: chỉ các ô mẫu dùng, theo thứ tự vai trò, ô bắt buộc có dấu và số ảnh cần", () => {
  assert.deepStrictEqual(G.slotsOf(null), []);
  assert.deepStrictEqual(G.slotsOf(SHEET).map((x) => [x.k, x.max, x.req]), [["char", 1, true]]);
  assert.deepStrictEqual(G.slotsOf(STUDIO).map((x) => [x.k, x.max, x.req]), [["prod", 2, true], ["bg", 2, false]]);
  assert.deepStrictEqual(G.slotsOf(COMBO).map((x) => x.k), ["char", "outfit", "prod", "acc", "bg"]);
  assert.strictEqual(G.slotSub(G.slotsOf(SHEET)[0]), "bắt buộc · cần 1 ảnh");
  assert.strictEqual(G.slotSub(G.slotsOf(STUDIO)[0]), "bắt buộc · cần 1–2 ảnh");
  assert.strictEqual(G.slotSub(G.slotsOf(STUDIO)[1]), "tùy chọn · 0–2 ảnh");
});

test("fitZones: đổi mẫu giữ ảnh ô trùng vai trò, bỏ ô mẫu mới không dùng và báo", () => {
  const z = zones({ char: [img("linh")], prod: [img("tui"), img("vi")], acc: [img("kinh")] });
  const toSheet = G.fitZones(z, SHEET);
  assert.deepStrictEqual(Object.entries(toSheet.zones).filter(([, v]) => v.length).map(([k, v]) => [k, v.length]), [["char", 1]]);
  assert.deepStrictEqual(toSheet.dropped, ["Sản phẩm", "Phụ kiện"]);
  assert.strictEqual(G.fitNote(toSheet), "Mẫu này không dùng ảnh sản phẩm, phụ kiện, đã bỏ ra");
  const toInfo = G.fitZones(z, INFO);
  assert.deepStrictEqual(toInfo.zones.prod.map((x) => x.name), ["tui"]);
  assert.strictEqual(G.fitNote(toInfo), "Mẫu này không dùng ảnh nhân vật, phụ kiện, đã bỏ ra. Mẫu này nhận tối đa 1 ảnh sản phẩm, đã bỏ bớt");
  const keep = G.fitZones(z, COMBO);
  assert.deepStrictEqual(keep.dropped, []);
  assert.strictEqual(G.fitNote(keep), "");
  assert.strictEqual(keep.zones.prod.length, 2);
});

test("không còn tự đổi mẫu theo số ô đã điền (autoTemplate), thẻ mẫu dùng ảnh mẫu thật", () => {
  assert.strictEqual(G.autoTemplate, undefined);
  assert.doesNotMatch(src, /autoTemplate|tplManual/);
  assert.strictEqual(G.thumbOf("sheet"), "/assets/thumbs/img-sheet.webp");
  for (const id of ["combo", "sheet", "look", "thumb", "frame", "bg", "psheet", "studio", "flat", "detail", "poster", "banner", "info"]) {
    const f = path.join(__dirname, "../desktop", G.thumbOf(id));
    assert.ok(fs.existsSync(f), f);
    assert.ok(fs.statSync(f).size <= 80000, f);
  }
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
  const T = { studio: { group: "san-pham" }, poster: { group: "video-qc" }, frame: { group: "video-qc" }, sheet: { group: "nguoi-mau" } };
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

test("#192 filterLib: tìm không dấu, nhiều từ; sắp theo tên", () => {
  const items = [
    { id: "a", template: "sheet", summary_vi: "Linh nhiều góc", prompt: "", created: 1 },
    { id: "b", template: "studio", summary_vi: "Áo đỏ đô", prompt: "", created: 3 },
    { id: "c", template: "sheet", summary_vi: "Linh cận mặt", prompt: "", created: 2 },
  ];
  assert.deepStrictEqual(G.filterLib(items, { filter: "all", q: "ao do", sort: "new" }).map((x) => x.id), ["b"]);
  assert.deepStrictEqual(G.filterLib(items, { filter: "all", q: "linh mat", sort: "new" }).map((x) => x.id), ["c"]);
  assert.deepStrictEqual(G.filterLib(items, { filter: "all", q: "", sort: "name" }).map((x) => x.id), ["b", "c", "a"]);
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

test("stepState: phase của FlowFit ra đúng bước thẻ ảnh, không còn lùi bậc (#156); sự kiện cũ không phase vẫn hiểu", () => {
  assert.deepStrictEqual(G.stepState({ phase: "gen", text: "Đang vẽ ảnh 1/1" }), { st: "gen", label: "Đang vẽ…", text: "Đang vẽ ảnh 1/1" });
  assert.strictEqual(G.stepState({ phase: "check", text: "Tự kiểm ảnh 1" }).label, "Đang tự kiểm…");
  assert.strictEqual(G.stepState({ text: "Tự kiểm ảnh 2" }).st, "check");
  assert.strictEqual(G.stepState({ text: "Đang tạo ảnh 1/3" }).st, "gen");
  assert.doesNotMatch(src, /lùi bậc|fallback/i);
});

test("#156: 3 nhóm theo ý định, thứ tự thẻ, dòng phụ đầu vào; AIDancing chỉ mẫu có aidancing", () => {
  assert.deepStrictEqual(G.GROUPS.map((g) => g.nm), ["Người mẫu", "Sản phẩm", "Video & quảng cáo"]);
  assert.deepStrictEqual(G.ORDER.slice(0, 5), ["look", "swap", "edit", "sheet", "bg"]);
  assert.strictEqual(G.needsText({ needs: ["char", "outfit"], max: { char: 1, outfit: 1 } }), "1 người + 1 đồ");
  assert.strictEqual(G.needsText({ needs: ["char", "outfit"], max: { char: 1, outfit: 3, acc: 4 } }), "1 người + 1–3 đồ");
  assert.deepStrictEqual(G.ENGINES.map((x) => x.nm), ["AGY", "Muse", "AIDancing", "Codex"]);
  assert.strictEqual(G.engineBlocked("aidancing", { id: "swap", aidancing: "OUTFIT_SWAP" }), "");
  assert.match(G.engineBlocked("aidancing", { id: "look" }), /^Chỉ cho Đổi đồ \/ Sửa ảnh$/);
  assert.strictEqual(G.engineBlocked("muse", { id: "look" }), "");
  assert.strictEqual(G.engineBlocked("agy", null), "");
  assert.strictEqual(G.engineBlocked("codex", { id: "look" }), ""); // #205: Codex cho mọi mẫu
});
