// QA #20: các ca biên của NO_LICENSE (403 license) và nhóm quota vắng mặt.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { AiAccounts, parseQuota } = require("../src/ai-accounts");
const { AiProxy } = require("../src/ai-proxy");

const LICENSE_403 = {
  error: { code: 403, message: "You do not have a valid license of this product", status: "PERMISSION_DENIED" },
};
const CLAUDE_ONLY = {
  groups: [{
    displayName: "Claude and GPT models",
    buckets: [
      { bucketId: "3p-weekly", window: "weekly", remainingFraction: 0.507 },
      { bucketId: "3p-5h", window: "5h", remainingFraction: 1 },
    ],
  }],
};

// Google giả: /token luôn cấp token; mỗi URL quota trả (status, body) riêng, hoặc cắt kết nối.
async function fakeGoogle(routes) {
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (req.url === "/token") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ access_token: "at-q", expires_in: 3600 }));
      }
      const r = routes[req.url];
      if (!r || r === "drop") return req.socket.destroy();
      res.writeHead(r[0], { "Content-Type": "application/json" });
      res.end(JSON.stringify(r[1]));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return {
    close: () => srv.close(),
    endpoints: { tokenUrl: `${base}/token`, quotaUrls: [`${base}/daily`, `${base}/prod`] },
  };
}

function setup(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-lic-qa-"));
  fs.writeFileSync(path.join(dir, "ai-oauth.json"), JSON.stringify({ client_id: "cid", client_secret: "csec" }));
  const acc = { id: "a1", email: "a1@gmail.com", refreshToken: "rt-1", status: "LIVE", uses: 0, quota: null, ...extra };
  fs.writeFileSync(path.join(dir, "ai-accounts.json"), JSON.stringify({ accounts: [acc] }));
  return dir;
}

async function check(routes, extra) {
  const g = await fakeGoogle(routes);
  const ai = new AiAccounts({ dataDir: setup(extra), endpoints: g.endpoints, env: {} });
  try {
    return { ai, after: await ai.checkQuota("a1") };
  } finally {
    g.close();
  }
}

test("403 license trên cả 2 URL (như tài khoản 1 thật): NO_LICENSE, lastError có license", async () => {
  const { after } = await check({ "/daily": [403, LICENSE_403], "/prod": [403, LICENSE_403] });
  assert.strictEqual(after.status, "NO_LICENSE");
  assert.match(after.lastError, /license/i);
  assert.strictEqual(after.quota, null);
});

test("403 không phải license (quyền khác): vẫn LIVE, lỗi đọc quota thường", async () => {
  const other = { error: { code: 403, message: "Caller does not have permission", status: "PERMISSION_DENIED" } };
  const { after } = await check({ "/daily": [403, other], "/prod": [403, other] });
  assert.strictEqual(after.status, "LIVE");
  assert.strictEqual(after.lastError, "Không đọc được quota");
});

test("URL đầu 403 license, URL sau 200: dùng phản hồi 200, vẫn LIVE", async () => {
  const { after } = await check({ "/daily": [403, LICENSE_403], "/prod": [200, CLAUDE_ONLY] });
  assert.strictEqual(after.status, "LIVE");
  assert.strictEqual(after.lastError, null);
  assert.strictEqual(after.quota.gemini, null);
  assert.strictEqual(after.quota.claude.weekly.remaining, 50.7);
});

test("NO_LICENSE gặp lỗi mạng: không bị hồi sinh thành LIVE", async () => {
  const { after } = await check({ "/daily": "drop", "/prod": "drop" }, { status: "NO_LICENSE", lastError: "license" });
  assert.strictEqual(after.status, "NO_LICENSE");
  assert.strictEqual(after.lastError, "Không đọc được quota");
});

test("PAUSED gặp 403 license: giữ PAUSED; bật lại thì proxy vẫn bỏ qua vì lastError license", async () => {
  const { ai, after } = await check({ "/daily": [403, LICENSE_403], "/prod": [403, LICENSE_403] }, { status: "PAUSED" });
  assert.strictEqual(after.status, "PAUSED");
  assert.match(after.lastError, /license/i);
  assert.strictEqual(ai.toggle("a1").status, "LIVE");
  const proxy = new AiProxy({ accounts: ai, upstream: "http://127.0.0.1:1", port: 0 });
  assert.deepStrictEqual(proxy.status().ready, { gemini: 0, claude: 0 });
});

test("parseQuota: phản hồi rỗng thì cả hai nhóm null; Gemini 0% vẫn là 0 (không lẫn với null)", () => {
  assert.deepStrictEqual(parseQuota({ groups: [] }), { gemini: null, claude: null });
  const q = parseQuota({
    groups: [{ displayName: "Gemini Models", buckets: [{ bucketId: "gemini-5h", window: "5h", remainingFraction: 0 }] }],
  });
  assert.strictEqual(q.gemini["5h"].remaining, 0);
  assert.strictEqual(q.gemini.weekly.remaining, null);
  assert.strictEqual(q.claude, null);
});

test("proxy: gemini null được chọn, gemini 0% chưa hồi thì bị loại", () => {
  const dir = setup();
  const future = new Date(Date.now() + 3600e3).toISOString();
  const accs = [
    { id: "n", email: "n@gmail.com", refreshToken: "r", status: "LIVE", quota: { gemini: null, claude: null } },
    { id: "z", email: "z@gmail.com", refreshToken: "r", status: "LIVE",
      quota: { gemini: { "5h": { remaining: 0, reset: future }, weekly: { remaining: null, reset: null } }, claude: null } },
  ];
  fs.writeFileSync(path.join(dir, "ai-accounts.json"), JSON.stringify({ accounts: accs }));
  const proxy = new AiProxy({ accounts: new AiAccounts({ dataDir: dir, env: {} }), upstream: "http://127.0.0.1:1", port: 0 });
  assert.deepStrictEqual(proxy._ready("gemini").map((a) => a.id), ["n"]);
  assert.deepStrictEqual(proxy._ready("claude").map((a) => a.id).sort(), ["n", "z"]);
});
