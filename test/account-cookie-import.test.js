const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { MuseEngine } = require("../src/engine");
const { Store } = require("../src/store");

const cookie = (name, value, domain = ".muse.ai") => ({ name, value, domain, path: "/" });
const OLD = [cookie("hatch_sess", "old-sess"), cookie("hatch_vml", "old-vml"), cookie("hatch_native_auth_token", "old-auth", "muse.ai"), cookie("__Host-hatch_old", "old-host", "muse.ai")];
const NEW = [cookie("hatch_sess", "new-sess"), cookie("hatch_vml", "new-vml")];

// Chrome giả của một cổng: giữ cookie theo CDP thật (đặt / xoá / đọc), phiên đang có vẫn "còn LIVE" như tài khoản cũ chưa hết hạn.
function fakeChrome(cookies) {
  const jar = cookies.map((c) => ({ ...c }));
  const calls = [];
  return {
    jar,
    calls,
    cdp: {
      send: async (method, params = {}) => {
        calls.push(method);
        if (method === "Network.getCookies") return { cookies: jar.map((c) => ({ ...c })) };
        if (method === "Network.deleteCookies") {
          const i = jar.findIndex((c) => c.name === params.name);
          if (i >= 0) jar.splice(i, 1);
        }
        if (method === "Network.setCookie") {
          const i = jar.findIndex((c) => c.name === params.name);
          if (i >= 0) jar.splice(i, 1);
          jar.push({ name: params.name, value: params.value, domain: params.domain || "muse.ai", path: "/" });
        }
        return {};
      },
      evaluate: async (js) => (js === "location.href" ? "https://muse.ai/" : { live: true, vm_state: "RUNNING" }),
    },
  };
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cookie-import-"));
  const store = new Store(dir);
  const engine = new MuseEngine(store);
  engine.log = () => {};
  return { store, engine, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const sess = (jar) => jar.find((c) => c.name === "hatch_sess").value;

test("nhập cookie tài khoản mới vào hồ sơ còn phiên cũ đang LIVE: cookie mới thắng, không còn dấu vết tài khoản cũ", async () => {
  const { store, engine, cleanup } = setup();
  try {
    const { account } = store.addAccount("", NEW, "", { imported: true });
    const chrome = fakeChrome(OLD);
    const inject = await engine._prepareAccountSession(chrome.cdp, account, 9225);
    assert.strictEqual(inject, true);
    assert.strictEqual(sess(chrome.jar), "new-sess");
    assert.ok(!chrome.jar.some((c) => c.value.startsWith("old-")), JSON.stringify(chrome.jar));
    assert.ok(chrome.calls.includes("Storage.clearDataForOrigin"), "phải xoá dữ liệu site của tài khoản cũ");
    assert.strictEqual(sess(store.getAccount(account.id).cookies), "new-sess");
    assert.ok(!store.getAccount(account.id).cookies_imported, "chỉ ưu tiên đúng một lần");
  } finally {
    cleanup();
  }
});

test("tài khoản không vừa nhập cookie: phiên Chrome còn LIVE vẫn được giữ và đồng bộ như cũ", async () => {
  const { store, engine, cleanup } = setup();
  try {
    const { account } = store.addAccount("", NEW);
    const chrome = fakeChrome(OLD);
    const inject = await engine._prepareAccountSession(chrome.cdp, account, 9225);
    assert.strictEqual(inject, false);
    assert.strictEqual(sess(chrome.jar), "old-sess");
    assert.strictEqual(sess(store.getAccount(account.id).cookies), "old-sess");
    assert.ok(!chrome.calls.includes("Storage.clearDataForOrigin"));
  } finally {
    cleanup();
  }
});

test("nhập lại đúng phiên Chrome đang có: không xoá gì, bỏ cờ nhập", async () => {
  const { store, engine, cleanup } = setup();
  try {
    const { account } = store.addAccount("", NEW, "", { imported: true });
    const chrome = fakeChrome(NEW);
    assert.strictEqual(await engine._prepareAccountSession(chrome.cdp, account, 9225), false);
    assert.ok(!chrome.calls.includes("Network.deleteCookies"));
    assert.ok(!store.getAccount(account.id).cookies_imported);
  } finally {
    cleanup();
  }
});

test("đồng bộ phiên: bỏ qua cổng đang chờ nạp cookie, không thêm lại tài khoản đã xoá", () => {
  const { store, engine, cleanup } = setup();
  try {
    const { account } = store.addAccount("", NEW, "", { imported: true, cdpPort: 9225 });
    assert.strictEqual(engine._syncBlocked(9225, []), true);
    assert.strictEqual(engine._syncBlocked(9226, []), false);
    store.clearCookieImport(account.id);
    assert.strictEqual(engine._syncBlocked(9225, NEW), false);
    store.deleteAccount(account.id);
    assert.strictEqual(engine._syncBlocked(9225, NEW), true, "phiên của tài khoản vừa xoá");
    assert.strictEqual(engine._syncBlocked(9225, OLD), false, "phiên khác vẫn đồng bộ");
  } finally {
    cleanup();
  }
});
