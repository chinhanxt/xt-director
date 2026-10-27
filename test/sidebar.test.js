const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "../desktop/index.html"), "utf8");
const uiJs = fs.readFileSync(path.join(__dirname, "../desktop/assets/ui.js"), "utf8");
const renderer = fs.readFileSync(path.join(__dirname, "../desktop/renderer.js"), "utf8");

const navViews = [...html.matchAll(/class="nav-item[^"]*" data-view="([^"]+)"/g)].map((m) => m[1]);

test("sidebar có 4 nhóm theo đúng thứ tự", () => {
  const groups = [...html.matchAll(/<div class="nav-group">([^<]+)<\/div>/g)].map((m) => m[1]);
  assert.deepStrictEqual(groups, ["Tạo", "Tài nguyên", "Phát hành", "Hệ thống"]);
});

test("sidebar có đủ 10 mục, 6 mục cũ giữ nguyên tên view", () => {
  assert.deepStrictEqual(navViews, [
    "batch", "chat", "post",
    "media", "kol", "ref",
    "publish",
    "accounts", "tasks", "api",
  ]);
});

test("mỗi mục sidebar có đúng một view-panel tương ứng", () => {
  for (const v of navViews) {
    const n = html.split(`id="view-${v}"`).length - 1;
    assert.strictEqual(n, 1, `view-${v}`);
  }
});

test("4 view mới có tiêu đề và dòng Đang làm", () => {
  const titles = { post: "Hậu kỳ", kol: "KOL", ref: "Video mẫu", publish: "Đăng bài" };
  for (const [v, title] of Object.entries(titles)) {
    const start = html.indexOf(`id="view-${v}"`);
    const section = html.slice(start, html.indexOf("</section>", start));
    assert.match(section, new RegExp(`<h1 class="view-title">${title}</h1>`), v);
    assert.match(section, /Đang làm/, v);
  }
});

test("dòng AI agy ẩn mặc định", () => {
  assert.match(html, /<div class="stat-line hidden" id="sideAgyLine"/);
});

test("mọi icon dùng trong HTML và thẻ Thư viện đều có trong bảng ICONS", () => {
  const used = new Set([
    ...[...html.matchAll(/data-lucide="([^"]+)"/g)].map((m) => m[1]),
    "scissors", "send",
  ]);
  for (const name of used) assert.ok(uiJs.includes(`"${name}":`), name);
});

test("thẻ Thư viện có menu gửi sang Hậu kỳ / Đăng bài", () => {
  assert.match(renderer, /data-goto-view="post"/);
  assert.match(renderer, /data-goto-view="publish"/);
});
