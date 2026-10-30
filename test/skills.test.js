const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const S = require("../desktop/assets/skills.js");

const items = [
  { key: "nhom-sp/swimwear", name: "Đồ bơi, đồ lót", area: "dao-dien", description: "Luật quay đồ bơi", triggers: ["bikini"], uses: 2, last: 1000 },
  { key: "post/recipes/R-hook-text", name: "Chữ hook", area: "hau-ky", description: "Đặt chữ hook", triggers: ["hook đầu video"], uses: 0 },
];

test("#161 filterItems: tìm không dấu trên tên / mô tả / triggers, lọc khu", () => {
  assert.deepStrictEqual(S.filterItems(items, "", "do boi").map((x) => x.key), ["nhom-sp/swimwear"]);
  assert.deepStrictEqual(S.filterItems(items, "", "BIKINI").map((x) => x.key), ["nhom-sp/swimwear"]);
  assert.deepStrictEqual(S.filterItems(items, "hau-ky", "").map((x) => x.key), ["post/recipes/R-hook-text"]);
  assert.deepStrictEqual(S.filterItems(items, "hau-ky", "bikini"), []);
});

test("#161 usageText: số lần được chọn + lần gần nhất", () => {
  assert.strictEqual(S.usageText(items[0], 1000 + 7200), "Chọn 2 lần · 2 giờ trước");
  assert.strictEqual(S.usageText(items[1]), "Chưa dùng");
});

test("#183 mỗi khu có icon Lucide riêng (có trong bảng ICONS)", () => {
  const ui = fs.readFileSync(path.join(__dirname, "../desktop/assets/ui.js"), "utf8");
  for (const a of ["dao-dien", "hau-ky", "tao-anh", "video-mau"]) assert.ok(ui.includes(`"${S.AREA_ICON[a]}":`), a);
  assert.ok(ui.includes(`"pin":`) && ui.includes(`"eye-off":`));
});

test("#161 lintCount + nhãn tầng", () => {
  assert.deepStrictEqual(S.lintCount({ lint: [{ level: "error" }, { level: "warn" }, { level: "warn" }] }), { errors: 1, warns: 2 });
  assert.deepStrictEqual(S.TIER, { a: "luật", b: "nhúng", c: "model nhẹ" });
});

test("#161 view Quản lý skill có đủ ô: tìm, khu, danh sách, Thử câu, sửa + Bật + Lưu, lint", () => {
  const html = fs.readFileSync(path.join(__dirname, "../desktop/index.html"), "utf8");
  for (const id of ["skSearch", "skAreas", "skList", "skTryText", "skTryArea", "skTryBtn", "skTryOut", "skText", "skOn", "skSave", "skLint"])
    assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.includes('<script src="/assets/skills.js"></script>'));
});
