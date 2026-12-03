const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const html = read("desktop/index.html");
const renderer = read("desktop/renderer.js");

function section(id) {
  const start = html.indexOf(`id="${id}"`);
  return html.slice(start, html.indexOf("</section>", start));
}

test("khối Tài khoản AI nằm trong tab Tài khoản, dưới bảng Muse, gập mặc định", () => {
  const acc = section("view-accounts");
  assert.ok(acc.indexOf('id="aiAccBlock"') > acc.indexOf('id="accountsTableBody"'));
  assert.match(acc, /<details class="card dx ai-sum hidden" id="aiAccBlock">/);
  for (const id of ["proxySwitch", "aiSumGemini", "aiSumClaude", "btnAiCheckAll", "btnAiAdd", "aiAccBody"]) {
    assert.match(acc, new RegExp(`id="${id}"`), id);
  }
});

test("hộp Thêm tài khoản AI có 2 bước: mở trình duyệt, dán URL callback", () => {
  const start = html.indexOf('id="aiAddModal"');
  assert.ok(start > 0);
  const modal = html.slice(start, html.indexOf("</div>\n    </div>", start));
  for (const id of ["btnAiLoginOpen", "aiCallbackInput", "btnAiPaste", "btnAiLoginSave"]) {
    assert.match(modal, new RegExp(`id="${id}"`), id);
  }
});

test("Cài đặt có ô Model mặc định, nút Lưu gửi aiModel", () => {
  assert.match(section("view-api"), /<select id="setAiModel"/);
  assert.match(renderer, /aiModel: \$\("#setAiModel"\)/);
  assert.match(renderer, /api\("\/admin\/ai\/models"\)/);
});

test("công tắc Proxy gọi POST /admin/ai/proxy; menu ⋯ gọi quota / toggle / DELETE", () => {
  assert.match(renderer, /api\("\/admin\/ai\/proxy", \{ method: "POST", body: \{ on/);
  assert.match(renderer, /\/admin\/ai\/accounts\/\$\{encodeURIComponent\(id\)\}\/quota/);
  assert.match(renderer, /\/admin\/ai\/accounts\/\$\{encodeURIComponent\(id\)\}\/toggle/);
  assert.match(renderer, /method: "DELETE"/);
});

test("quota null hiện —, NO_LICENSE hiện nhãn đỏ Hết license", () => {
  assert.match(renderer, /không giới hạn \/ chưa rõ/);
  assert.match(renderer, /NO_LICENSE: `<span class="badge badge-fail"[^`]*>Hết license<\/span>`/);
});
