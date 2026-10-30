// #192: bộ danh sách chung — tìm không dấu, lọc loại, sắp xếp, cắt trang, đếm "x / tổng"
const test = require("node:test");
const assert = require("node:assert");
const { PAGE, fold, query, countText } = require("../desktop/assets/list-kit.js");

const items = Array.from({ length: 200 }, (_, i) => ({
  name: i === 137 ? "Váy lụa Đỏ đô" : `Clip ${i + 1}`,
  kind: i % 2 ? "video" : "image",
  created: 1000 + i,
}));

test("fold: bỏ dấu, đ → d, gộp khoảng trắng", () => {
  assert.equal(fold("  Váy  Lụa ĐỎ  "), "vay lua do");
  assert.equal(fold(null), "");
});

test("query: tìm không dấu, mọi từ đều phải có", () => {
  const r = query(items, { q: "vay do" });
  assert.deepEqual(r.list.map((x) => x.name), ["Váy lụa Đỏ đô"]);
  assert.equal(r.matched, 1);
  assert.equal(r.total, 200);
  assert.equal(countText(r), "1 / 200");
  assert.equal(query(items, { q: "vay xanh" }).matched, 0);
});

test("query: cắt trang PAGE mục, more + left, limit tăng thì thêm", () => {
  const r = query(items, {});
  assert.equal(r.list.length, PAGE);
  assert.ok(r.more);
  assert.equal(r.left, 200 - PAGE);
  const all = query(items, { limit: 1000 });
  assert.equal(all.list.length, 200);
  assert.ok(!all.more);
});

test("query: lọc loại + sắp xếp mới / cũ / tên, mặc định giữ thứ tự gốc", () => {
  assert.equal(query(items, { kind: "video", limit: 999 }).matched, 100);
  assert.equal(query(items, { kind: "all" }).matched, 200);
  assert.equal(query(items, { sort: "new" }).list[0].created, 1199);
  assert.equal(query(items, { sort: "old" }).list[0].created, 1000);
  assert.equal(query(items, {}).list[0].name, "Clip 1");
  const byName = query(items, { sort: "name", limit: 999 }).list.map((x) => x.name);
  assert.deepEqual(byName.slice(0, 3), ["Clip 1", "Clip 2", "Clip 3"]); // so số tự nhiên: Clip 2 trước Clip 10
  assert.equal(byName.at(-1), "Váy lụa Đỏ đô");
});

test("query: get tùy biến chữ tìm / thời gian; thời gian dạng chuỗi ngày", () => {
  const rows = [{ t: "2026-10-01", label: "A", p: "váy xanh" }, { t: "2026-10-30", label: "B", p: "áo" }];
  const get = { name: (r) => r.label, text: (r) => `${r.label} ${r.p}`, time: (r) => r.t };
  assert.deepEqual(query(rows, { q: "xanh" }, get).list.map((r) => r.label), ["A"]);
  assert.deepEqual(query(rows, { sort: "new" }, get).list.map((r) => r.label), ["B", "A"]);
});

test("query: st.page đổi cỡ trang riêng; limit đã tăng thì theo limit", () => {
  assert.equal(query(items, { page: 150 }).list.length, 150);
  assert.equal(query(items, { page: 150, limit: 300 }).list.length, 200);
});
