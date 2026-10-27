const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const Q = require("../desktop/assets/ai-quota.js");

const NOW = Date.parse("2026-10-27T10:00:00Z");
const later = (min) => new Date(NOW + min * 60000).toISOString();

test("chữ làm mới: ngày + giờ, giờ + phút, phút, Khả dụng", () => {
  assert.strictEqual(Q.refreshText({ remaining: 50, reset: later(24 * 60 + 17 * 60 + 5) }, NOW), "Làm mới sau 1 ngày 17h");
  assert.strictEqual(Q.refreshText({ remaining: 50, reset: later(3 * 60 + 20) }, NOW), "Làm mới sau 3h 20p");
  assert.strictEqual(Q.refreshText({ remaining: 50, reset: later(40) }, NOW), "Làm mới sau 40 phút");
  assert.strictEqual(Q.refreshText({ remaining: 100, reset: later(90) }, NOW), "Khả dụng");
  assert.strictEqual(Q.refreshText({ remaining: 0, reset: later(-5) }, NOW), "Khả dụng");
});

test("dòng mở: Claude 5h 100, tuần 50.7 sau 1 ngày 17h; Gemini 5h 96 sau 3h; Gemini tuần null", () => {
  const acc = {
    uses: 3,
    quota: {
      claude: { "5h": { remaining: 100, reset: later(300) }, weekly: { remaining: 50.7, reset: later(41 * 60) } },
      gemini: { "5h": { remaining: 96, reset: later(180) }, weekly: null },
    },
  };
  const html = Q.groups(acc.quota, NOW);
  const cells = html.split('<span class="aq-cell').slice(1);
  assert.strictEqual(cells.length, 4);
  assert.ok(html.indexOf("Claude &amp; GPT") < html.indexOf("Gemini"));
  assert.match(cells[0], /5h[\s\S]*100%[\s\S]*Khả dụng/);
  assert.match(cells[1], /Tuần[\s\S]*51%[\s\S]*Làm mới sau 1 ngày 17h/);
  assert.match(cells[2], /5h[\s\S]*96%[\s\S]*Làm mới sau 3h 0p/);
  assert.match(cells[3], /Tuần[\s\S]*—/);
  assert.match(cells[3], /title="Google chưa trả hạn mức này"/);
});

test("màu thanh: dưới 20% cảnh báo, 0 đỏ", () => {
  assert.match(Q.cell("5h", { remaining: 10, reset: later(30) }, NOW), /class="low"/);
  assert.match(Q.cell("5h", { remaining: 0, reset: later(30) }, NOW), /class="v zero"/);
  assert.doesNotMatch(Q.cell("5h", { remaining: 60, reset: later(30) }, NOW), /low|zero/);
});

test("renderer dùng AiQuota.groups và vẽ lại dòng mở mỗi phút; script nạp trước renderer", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const html = read("desktop/index.html");
  assert.ok(html.indexOf('src="/assets/ai-quota.js"') > 0);
  assert.ok(html.indexOf('src="/assets/ai-quota.js"') < html.indexOf('src="/renderer.js"'));
  const r = read("desktop/renderer.js");
  assert.match(r, /window\.AiQuota\.groups\(/);
  assert.match(r, /setInterval\([^]*aiOpenRows[^]*60000\)/);
});
