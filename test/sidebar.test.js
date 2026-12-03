const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "../desktop/index.html"), "utf8");
const uiJs = fs.readFileSync(path.join(__dirname, "../desktop/assets/ui.js"), "utf8");
const renderer = fs.readFileSync(path.join(__dirname, "../desktop/renderer.js"), "utf8");
const postJs = fs.readFileSync(path.join(__dirname, "../desktop/assets/post.js"), "utf8");
const directorJs = fs.readFileSync(path.join(__dirname, "../desktop/assets/director.js"), "utf8");
const postAgentJs = fs.readFileSync(path.join(__dirname, "../desktop/assets/post-agent.js"), "utf8");
const kolJs = ["kol.js", "kol-picker.js"].map((f) => fs.readFileSync(path.join(__dirname, "../desktop/assets", f), "utf8")).join("\n");

const navViews = [...html.matchAll(/class="nav-item[^"]*" data-view="([^"]+)"/g)].map((m) => m[1]);

test("sidebar có 4 nhóm theo đúng thứ tự", () => {
  const groups = [...html.matchAll(/<div class="nav-group">([^<]+)<\/div>/g)].map((m) => m[1]);
  assert.deepStrictEqual(groups, ["Tạo", "Tài nguyên", "Phát hành", "Hệ thống"]);
});

test("sidebar có đủ 12 mục, 6 mục cũ giữ nguyên tên view (#161: Quản lý skill)", () => {
  assert.deepStrictEqual(navViews, [
    "batch", "chat", "image", "post",
    "media", "kol", "ref",
    "publish",
    "accounts", "tasks", "api", "skills",
  ]);
});

test("mỗi mục sidebar có đúng một view-panel tương ứng", () => {
  for (const v of navViews) {
    const n = html.split(`id="view-${v}"`).length - 1;
    assert.strictEqual(n, 1, `view-${v}`);
  }
});

test("mọi view đã có màn thật: Hậu kỳ, KOL, Video mẫu không còn dòng Đang làm", () => {
  const titles = {}; // Đăng bài có màn thật từ #158 (test/publish-ui.test.js), KOL từ #157, Video mẫu từ #159
  for (const [v, title] of Object.entries(titles)) {
    const start = html.indexOf(`id="view-${v}"`);
    const section = html.slice(start, html.indexOf("</section>", start));
    assert.match(section, new RegExp(`<h1 class="view-title">${title}</h1>`), v);
    assert.match(section, /Đang làm/, v);
  }
  const start = html.indexOf('id="view-post"');
  const post = html.slice(start, html.indexOf("</section>", start));
  assert.match(post, /<h1 class="view-title">Hậu kỳ<\/h1>/);
  assert.doesNotMatch(post, /Đang làm/);
  const r0 = html.indexOf('id="view-ref"');
  const ref = html.slice(r0, html.indexOf("</section>", r0));
  assert.match(ref, /<h1 class="view-title">Video mẫu<\/h1>/);
  assert.doesNotMatch(ref, /Đang làm/);
  const kolStart = html.indexOf('id="view-kol"');
  const kol = html.slice(kolStart, html.indexOf("</section>", kolStart));
  assert.match(kol, /<h1 class="view-title">KOL<\/h1>/);
  assert.match(kol, /id="kolGrid"/);
  assert.doesNotMatch(kol, /Đang làm/);
});

test("dòng AI agy ẩn mặc định", () => {
  assert.match(html, /<div class="stat-line hidden" id="sideAgyLine"/);
});

test("mọi icon dùng trong HTML và thẻ Thư viện đều có trong bảng ICONS", () => {
  const used = new Set([
    ...[...html.matchAll(/data-lucide="([^"]+)"/g)].map((m) => m[1]),
    "scissors", "send",
    ...[...postJs.matchAll(/ic\("([^"]+)"\)|\["(?:trim|cut|fade)", "([^"]+)"/g)].map((m) => m[1] || m[2]),
    ...[...directorJs.matchAll(/ic\("([^"]+)"\)/g)].map((m) => m[1]),
    ...[...postAgentJs.matchAll(/ic\("([^"]+)"\)/g)].map((m) => m[1]),
    ...[...kolJs.matchAll(/ic\("([^"]+)"/g)].map((m) => m[1]),
  ]);
  for (const name of used) assert.ok(uiJs.includes(`"${name}":`), name);
});

test("thẻ Thư viện có menu gửi sang Hậu kỳ / Đăng bài", () => {
  assert.match(renderer, /data-goto-view="post"/);
  assert.match(renderer, /data-goto-view="publish"/);
});
