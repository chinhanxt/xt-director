// QA #10: các ca biên của tài khoản AI agy (lộ token, quyền file, đăng nhập lại, lỗi mạng).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { AiAccounts } = require("../src/ai-accounts");
const { MuseServer } = require("../src/server");

// Google giả: mỗi code đổi ra một refresh token riêng, cùng một email.
async function fakeGoogle() {
  const codes = { "4/a": "rt-a", "4/b": "rt-b" };
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (req.url === "/token") {
        const p = Object.fromEntries(new URLSearchParams(body));
        if (p.grant_type === "authorization_code" && codes[p.code]) {
          return send(200, { access_token: "at-1", refresh_token: codes[p.code] });
        }
        if (p.grant_type === "refresh_token" && Object.values(codes).includes(p.refresh_token)) {
          return send(200, { access_token: "at-2" });
        }
        return send(400, { error: "invalid_grant" });
      }
      if (req.url === "/userinfo") return send(200, { email: "kol@gmail.com" });
      if (req.url === "/quota") {
        return send(200, {
          groups: [{ displayName: "Gemini Models", buckets: [{ bucketId: "gemini-5h", window: "5h", remainingFraction: 0.5 }] }],
        });
      }
      send(404, {});
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return {
    close: () => srv.close(),
    endpoints: {
      authUrl: `${base}/auth`,
      tokenUrl: `${base}/token`,
      userinfoUrl: `${base}/userinfo`,
      quotaUrls: [`${base}/quota`],
    },
  };
}

function tmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-acc-qa-"));
  fs.writeFileSync(path.join(dir, "ai-oauth.json"), JSON.stringify({ client_id: "cid", client_secret: "csec" }));
  return dir;
}

async function login(ai, code) {
  const { state } = ai.startLogin();
  return ai.finishLogin({ code, state });
}

test("không lộ refresh token qua quota, toggle, DIE, danh sách", async () => {
  const g = await fakeGoogle();
  const dir = tmpDir();
  const engine = { startKeepaliveLoop() {}, keepaliveTimer: null };
  const aiAccounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const server = new MuseServer({ rootDir: process.cwd(), dataDir: dir, port: 0, engine, store: { settings: {} }, aiAccounts });
  const base = await server.start();
  const call = async (method, url) => (await fetch(base + url, { method })).text();
  try {
    const acc = await login(aiAccounts, "4/a");
    const bodies = [
      await call("POST", `/admin/ai/accounts/${acc.id}/quota`),
      await call("POST", `/admin/ai/accounts/${acc.id}/toggle`),
      await call("GET", "/admin/ai/accounts"),
    ];
    const file = path.join(dir, "ai-accounts.json");
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    raw.accounts[0].refreshToken = "rt-revoked";
    fs.writeFileSync(file, JSON.stringify(raw));
    const die = await call("POST", `/admin/ai/accounts/${acc.id}/quota`);
    bodies.push(die, await call("GET", "/admin/ai/accounts"));
    assert.strictEqual(JSON.parse(die).account.status, "DIE");
    for (const b of bodies) {
      assert.ok(!b.includes("rt-a") && !b.includes("rt-revoked") && !b.includes("refreshToken"), b);
    }
  } finally {
    await server.stop();
    g.close();
  }
});

test("file tài khoản cũ quyền 644 được ghi lại thành 600", async () => {
  const dir = tmpDir();
  const file = path.join(dir, "ai-accounts.json");
  fs.writeFileSync(file, JSON.stringify({ accounts: [{ id: "x1", email: "a@gmail.com", refreshToken: "rt-old", status: "LIVE" }] }));
  fs.chmodSync(file, 0o644);
  const ai = new AiAccounts({ dataDir: dir, env: {} });
  assert.strictEqual(ai.toggle("x1").status, "PAUSED");
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
});

test("đăng nhập lại cùng email: cập nhật token, không tạo bản trùng, DIE thành LIVE", async () => {
  const g = await fakeGoogle();
  const dir = tmpDir();
  const ai = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  try {
    const first = await login(ai, "4/a");
    const file = path.join(dir, "ai-accounts.json");
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    raw.accounts[0].status = "DIE";
    fs.writeFileSync(file, JSON.stringify(raw));
    const second = await login(ai, "4/b");
    assert.strictEqual(second.id, first.id);
    assert.strictEqual(second.status, "LIVE");
    const saved = JSON.parse(fs.readFileSync(file, "utf8")).accounts;
    assert.strictEqual(saved.length, 1);
    assert.strictEqual(saved[0].refreshToken, "rt-b");
  } finally {
    g.close();
  }
});

test("code đăng nhập sai: lỗi 400 từ Google, không lưu tài khoản", async () => {
  const g = await fakeGoogle();
  const dir = tmpDir();
  const ai = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  try {
    await assert.rejects(login(ai, "4/bad"), (err) => err.status === 400 && /invalid_grant/.test(err.message));
    assert.deepStrictEqual(ai.list(), []);
  } finally {
    g.close();
  }
});

test("mất mạng khi làm mới token: giữ LIVE, ghi lỗi, không đánh DIE", async () => {
  const g = await fakeGoogle();
  const dir = tmpDir();
  try {
    const acc = await login(new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} }), "4/a");
    const offline = new AiAccounts({ dataDir: dir, endpoints: { ...g.endpoints, tokenUrl: "http://127.0.0.1:1/token" }, env: {} });
    const after = await offline.checkQuota(acc.id);
    assert.strictEqual(after.status, "LIVE");
    assert.ok(after.lastError);
  } finally {
    g.close();
  }
});
