const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { AiAccounts, parseModelsQuota } = require("../src/ai-accounts");
const { MuseServer } = require("../src/server");

// Google giả: token, userinfo, quota.
async function fakeGoogle() {
  const seen = { token: [] };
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
        seen.token.push(p);
        if (p.grant_type === "authorization_code" && p.code === "4/good") {
          return send(200, { access_token: "at-1", refresh_token: "rt-1" });
        }
        if (p.grant_type === "refresh_token" && p.refresh_token === "rt-1") {
          return send(200, { access_token: "at-2" });
        }
        return send(400, { error: "invalid_grant" });
      }
      if (req.url === "/userinfo") return send(200, { email: "kol@gmail.com" });
      if (req.url === "/quota") {
        return send(200, {
          groups: [
            {
              displayName: "Gemini Models",
              buckets: [
                { bucketId: "gemini-5h", window: "5h", remainingFraction: 0.42, resetTime: "2026-10-27T12:00:00Z" },
                { bucketId: "gemini-weekly", window: "weekly", remainingFraction: 0.9, resetTime: "2026-11-01T00:00:00Z" },
              ],
            },
            {
              displayName: "Claude and GPT-OSS",
              buckets: [
                { bucketId: "3p-5h", window: "5h", remainingFraction: 0, resetTime: "2026-10-27T13:00:00Z" },
                { bucketId: "3p-weekly", window: "weekly", remainingFraction: 0.255, resetTime: "2026-11-02T00:00:00Z" },
              ],
            },
          ],
        });
      }
      send(404, {});
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return {
    seen,
    close: () => srv.close(),
    endpoints: {
      authUrl: `${base}/auth`,
      tokenUrl: `${base}/token`,
      userinfoUrl: `${base}/userinfo`,
      quotaUrls: [`${base}/missing`, `${base}/quota`],
    },
  };
}

function tmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-acc-"));
  fs.writeFileSync(path.join(dir, "ai-oauth.json"), JSON.stringify({ client_id: "cid", client_secret: "csec" }));
  return dir;
}

async function startServer(dataDir, endpoints) {
  const engine = { startKeepaliveLoop() {}, keepaliveTimer: null };
  const store = { settings: {} };
  const aiAccounts = new AiAccounts({ dataDir, endpoints, env: {} });
  const server = new MuseServer({ rootDir: process.cwd(), dataDir, port: 0, engine, store, aiAccounts });
  const base = await server.start();
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json() };
  };
  return { server, call };
}

test("đăng nhập: start trả URL PKCE S256, finish lưu tài khoản với email (quyền 600, không lộ token)", async () => {
  const g = await fakeGoogle();
  const dir = tmpDir();
  const { server, call } = await startServer(dir, g.endpoints);
  try {
    const start = await call("POST", "/admin/ai/login/start");
    assert.strictEqual(start.status, 200);
    const url = new URL(start.data.url);
    assert.strictEqual(url.searchParams.get("code_challenge_method"), "S256");
    assert.strictEqual(url.searchParams.get("access_type"), "offline");
    const challenge = url.searchParams.get("code_challenge");
    assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);

    const callback = `https://antigravity.google/oauth-callback?state=${url.searchParams.get("state")}&code=4%2Fgood`;
    const fin = await call("POST", "/admin/ai/login/finish", { callback });
    assert.strictEqual(fin.status, 200);
    assert.strictEqual(fin.data.account.email, "kol@gmail.com");
    assert.strictEqual(fin.data.account.status, "LIVE");
    assert.ok(!JSON.stringify(fin.data).includes("rt-1"));

    const sent = g.seen.token[0];
    assert.strictEqual(sent.code, "4/good");
    const expected = crypto.createHash("sha256").update(sent.code_verifier).digest("base64url");
    assert.strictEqual(expected, challenge);

    const file = path.join(dir, "ai-accounts.json");
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
    assert.strictEqual(JSON.parse(fs.readFileSync(file, "utf8")).accounts[0].refreshToken, "rt-1");

    const list = await call("GET", "/admin/ai/accounts");
    assert.strictEqual(list.data.accounts.length, 1);
    assert.ok(!JSON.stringify(list.data).includes("rt-1"));
  } finally {
    await server.stop();
    g.close();
  }
});

test("thiếu OAuth client thì báo lỗi rõ", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-acc-"));
  const ai = new AiAccounts({ dataDir: dir, env: {} });
  assert.throws(() => ai.startLogin(), /ai-oauth\.json|AGY_OAUTH_CLIENT_ID/);
});

test("quota: 2 nhóm × 2 cửa sổ đúng %, giờ hồi; toggle tạm dừng; xóa", async () => {
  const g = await fakeGoogle();
  const dir = tmpDir();
  const { server, call } = await startServer(dir, g.endpoints);
  try {
    const { url } = (await call("POST", "/admin/ai/login/start")).data;
    const state = new URL(url).searchParams.get("state");
    const { account } = (await call("POST", "/admin/ai/login/finish", { code: "4/good", state })).data;

    const q = await call("POST", `/admin/ai/accounts/${account.id}/quota`);
    assert.strictEqual(q.status, 200);
    assert.deepStrictEqual(q.data.account.quota.gemini, {
      "5h": { remaining: 42, reset: "2026-10-27T12:00:00Z" },
      weekly: { remaining: 90, reset: "2026-11-01T00:00:00Z" },
    });
    assert.deepStrictEqual(q.data.account.quota.claude, {
      "5h": { remaining: 0, reset: "2026-10-27T13:00:00Z" },
      weekly: { remaining: 25.5, reset: "2026-11-02T00:00:00Z" },
    });
    assert.strictEqual(q.data.account.status, "LIVE");

    const t = await call("POST", `/admin/ai/accounts/${account.id}/toggle`);
    assert.strictEqual(t.data.account.status, "PAUSED");
    const t2 = await call("POST", `/admin/ai/accounts/${account.id}/toggle`);
    assert.strictEqual(t2.data.account.status, "LIVE");

    const d = await call("DELETE", `/admin/ai/accounts/${account.id}`);
    assert.strictEqual(d.status, 200);
    assert.strictEqual((await call("GET", "/admin/ai/accounts")).data.accounts.length, 0);
    assert.strictEqual((await call("DELETE", `/admin/ai/accounts/${account.id}`)).status, 404);
  } finally {
    await server.stop();
    g.close();
  }
});

test("refresh token hỏng thì tài khoản thành DIE", async () => {
  const g = await fakeGoogle();
  const dir = tmpDir();
  const ai = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  try {
    const { state } = ai.startLogin();
    const acc = await ai.finishLogin({ code: "4/good", state });
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "ai-accounts.json"), "utf8"));
    raw.accounts[0].refreshToken = "rt-revoked";
    fs.writeFileSync(path.join(dir, "ai-accounts.json"), JSON.stringify(raw));
    const after = await ai.checkQuota(acc.id);
    assert.strictEqual(after.status, "DIE");
    assert.match(after.lastError, /invalid_grant/);
  } finally {
    g.close();
  }
});

test("models: chạy agy models một lần, cache 10 phút", async () => {
  let runs = 0;
  let now = 0;
  const ai = new AiAccounts({
    dataDir: os.tmpdir(),
    env: {},
    now: () => now,
    runAgy: async () => {
      runs += 1;
      return "Fetching available models...\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)\nclaude-sonnet-4-6\n";
    },
  });
  assert.deepStrictEqual(await ai.listModels(), ["gemini-3.8-flash-high", "claude-sonnet-4-6"]);
  now = 9 * 60 * 1000;
  await ai.listModels();
  assert.strictEqual(runs, 1);
  now = 11 * 60 * 1000;
  await ai.listModels();
  assert.strictEqual(runs, 2);
});

// Google giả trả quota cố định (status, body) trên mọi URL quota.
async function fakeQuotaGoogle(status, body) {
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const ok = req.url === "/token";
      res.writeHead(ok ? 200 : status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(ok ? { access_token: "at-1", expires_in: 3600 } : body));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return {
    close: () => srv.close(),
    endpoints: { tokenUrl: `${base}/token`, quotaUrls: [`${base}/daily`, `${base}/prod`] },
  };
}

function seedAccount(dir, extra = {}) {
  const acc = { id: "a1", email: "a1@gmail.com", refreshToken: "rt-1", status: "LIVE", uses: 0, quota: null, ...extra };
  fs.writeFileSync(path.join(dir, "ai-accounts.json"), JSON.stringify({ accounts: [acc] }));
  return acc;
}

test("quota 403 license: tài khoản thành NO_LICENSE, không còn LIVE, lastError nói rõ license", async () => {
  const g = await fakeQuotaGoogle(403, {
    error: { code: 403, message: "You do not have a valid license of this product", status: "PERMISSION_DENIED" },
  });
  const dir = tmpDir();
  seedAccount(dir);
  const ai = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  try {
    const after = await ai.checkQuota("a1");
    assert.strictEqual(after.status, "NO_LICENSE");
    assert.match(after.lastError, /license/i);
  } finally {
    g.close();
  }
});

test("quota chỉ có nhóm Claude: quota.gemini là null, claude đọc đúng", async () => {
  const g = await fakeQuotaGoogle(200, {
    groups: [{
      displayName: "Claude and GPT models",
      buckets: [
        { bucketId: "3p-weekly", window: "weekly", remainingFraction: 0.507, resetTime: "2026-11-02T00:00:00Z" },
        { bucketId: "3p-5h", window: "5h", remainingFraction: 1, resetTime: "2026-10-27T13:00:00Z" },
      ],
    }],
  });
  const dir = tmpDir();
  seedAccount(dir, { status: "NO_LICENSE", lastError: "license" });
  const ai = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  try {
    const after = await ai.checkQuota("a1");
    assert.strictEqual(after.quota.gemini, null);
    assert.deepStrictEqual(after.quota.claude, {
      "5h": { remaining: 100, reset: "2026-10-27T13:00:00Z" },
      weekly: { remaining: 50.7, reset: "2026-11-02T00:00:00Z" },
    });
    assert.strictEqual(after.status, "LIVE");
    assert.strictEqual(after.lastError, null);
  } finally {
    g.close();
  }
});

// Google giả cho quota Gemini: summary chỉ nhóm Claude; loadCodeAssist trả project; fetchAvailableModels theo `models`.
async function fakeModelsGoogle(models, extraGroups = []) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ url: req.url, body });
      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (req.url === "/token") return send(200, { access_token: "at-1", expires_in: 3600 });
      if (req.url.endsWith(":retrieveUserQuotaSummary")) {
        return send(200, {
          groups: [{
            displayName: "Claude and GPT models",
            buckets: [
              { bucketId: "3p-5h", window: "5h", remainingFraction: 0.8, resetTime: "2026-10-27T13:00:00Z" },
              { bucketId: "3p-weekly", window: "weekly", remainingFraction: 0.5, resetTime: "2026-11-02T00:00:00Z" },
            ],
          }, ...extraGroups],
        });
      }
      if (req.url.endsWith(":loadCodeAssist")) return send(200, { cloudaicompanionProject: "proj-123" });
      if (req.url.endsWith(":fetchAvailableModels")) {
        return models ? send(200, { models }) : send(500, { error: { message: "boom" } });
      }
      send(404, {});
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return {
    seen,
    close: () => srv.close(),
    endpoints: { tokenUrl: `${base}/token`, quotaUrls: [`${base}/v1internal:retrieveUserQuotaSummary`] },
  };
}

test("quota Gemini từ fetchAvailableModels: mức thấp nhất model gemini-* có resetTime, giờ hồi của model đó", async () => {
  const g = await fakeModelsGoogle({
    "gemini-3-flash": { quotaInfo: { remainingFraction: 0.4, resetTime: "2026-10-27T15:00:00Z" } },
    "gemini-2.5-pro": { quotaInfo: { remainingFraction: 0.9, resetTime: "2026-10-27T11:00:00Z" } },
    "gemini-3-pro-image": { quotaInfo: { remainingFraction: 0.05, resetTime: "2026-10-27T10:00:00Z" } },
    tab_x: { quotaInfo: { remainingFraction: 0.1 } },
    "claude-opus-5-5-high": { quotaInfo: { remainingFraction: 0.7, resetTime: "2026-10-27T12:00:00Z" } },
  });
  const dir = tmpDir();
  seedAccount(dir);
  const ai = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  try {
    const after = await ai.checkQuota("a1");
    assert.deepStrictEqual(after.quota.gemini, {
      "5h": { remaining: 40, reset: "2026-10-27T15:00:00Z" },
      weekly: { remaining: null, reset: null },
      source: "models",
    });
    assert.strictEqual(after.quota.models["gemini-3-flash"], 40);
    assert.strictEqual(after.quota.models["gemini-2.5-pro"], 90);
    assert.ok(!("tab_x" in after.quota.models));
    assert.strictEqual(after.quota.claude["5h"].remaining, 80);
    assert.strictEqual(after.lastError, null);
    const models = g.seen.find((s) => s.url.endsWith(":fetchAvailableModels"));
    assert.deepStrictEqual(JSON.parse(models.body), { project: "proj-123" });
    const load = g.seen.find((s) => s.url.endsWith(":loadCodeAssist"));
    assert.deepStrictEqual(JSON.parse(load.body), { metadata: { ideType: "ANTIGRAVITY" } });

    // project cache theo tài khoản: lần đọc thứ 2 không gọi lại loadCodeAssist
    await ai.checkQuota("a1");
    assert.strictEqual(g.seen.filter((s) => s.url.endsWith(":loadCodeAssist")).length, 1);
  } finally {
    g.close();
  }
});

test("summary có nhóm Gemini (5h + tuần): dùng nhóm đó, không gọi fetchAvailableModels", async () => {
  const g = await fakeModelsGoogle({ "gemini-3-flash": { quotaInfo: { remainingFraction: 0.1, resetTime: "2026-10-27T15:00:00Z" } } }, [{
    displayName: "Gemini models",
    buckets: [
      { bucketId: "gemini-5h", window: "5h", remainingFraction: 0.8, resetTime: "2026-10-27T14:00:00Z" },
      { bucketId: "gemini-weekly", window: "weekly", remainingFraction: 0.3, resetTime: "2026-11-03T00:00:00Z" },
    ],
  }]);
  const dir = tmpDir();
  seedAccount(dir);
  const ai = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  try {
    const after = await ai.checkQuota("a1");
    assert.deepStrictEqual(after.quota.gemini, {
      "5h": { remaining: 80, reset: "2026-10-27T14:00:00Z" },
      weekly: { remaining: 30, reset: "2026-11-03T00:00:00Z" },
    });
    assert.ok(!g.seen.some((s) => s.url.endsWith(":fetchAvailableModels")));
    assert.ok(!g.seen.some((s) => s.url.endsWith(":loadCodeAssist")));
  } finally {
    g.close();
  }
});

test("tài khoản lưu dạng cũ Gemini { remaining, resetAt }: list() trả dạng nhóm 5h / tuần", () => {
  const dir = tmpDir();
  seedAccount(dir, { quota: { gemini: { remaining: 15, resetAt: "2026-10-27T15:00:00Z" }, claude: null, models: { "gemini-3-flash": 15 } } });
  const ai = new AiAccounts({ dataDir: dir, env: {} });
  const [a] = ai.list();
  assert.deepStrictEqual(a.quota.gemini, {
    "5h": { remaining: 15, reset: "2026-10-27T15:00:00Z" },
    weekly: { remaining: null, reset: null },
    source: "models",
  });
  assert.deepStrictEqual(a.quota.models, { "gemini-3-flash": 15 });
  assert.strictEqual(a.quota.claude, null);
  assert.ok(!("refreshToken" in a));
});

test("fetchAvailableModels lỗi: quota.gemini null, claude vẫn đúng, không lastError", async () => {
  const g = await fakeModelsGoogle(null);
  const dir = tmpDir();
  seedAccount(dir);
  const ai = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  try {
    const after = await ai.checkQuota("a1");
    assert.strictEqual(after.quota.gemini, null);
    assert.deepStrictEqual(after.quota.claude, {
      "5h": { remaining: 80, reset: "2026-10-27T13:00:00Z" },
      weekly: { remaining: 50, reset: "2026-11-02T00:00:00Z" },
    });
    assert.strictEqual(after.status, "LIVE");
    assert.strictEqual(after.lastError, null);
  } finally {
    g.close();
  }
});

test("parseModelsQuota: model hết sạch (Google bỏ remainingFraction = 0) là 0%, không phải còn đầy", () => {
  const { gemini, models } = parseModelsQuota({
    models: {
      "gemini-3-flash": { quotaInfo: { resetTime: "2026-10-27T15:00:00Z" } },
      "gemini-2.5-pro": { quotaInfo: { remainingFraction: 1, resetTime: "2026-10-27T11:00:00Z" } },
      chat_x: { quotaInfo: {} },
    },
  });
  assert.deepStrictEqual(gemini, {
    "5h": { remaining: 0, reset: "2026-10-27T15:00:00Z" },
    weekly: { remaining: null, reset: null },
    source: "models",
  });
  assert.deepStrictEqual(models, { "gemini-3-flash": 0, "gemini-2.5-pro": 100 });
});

test("parseModelsQuota: không có model gemini-* nào có resetTime thì gemini là null", () => {
  assert.deepStrictEqual(parseModelsQuota({ models: { tab_x: { quotaInfo: { remainingFraction: 0.1 } } } }), { gemini: null, models: {} });
  assert.deepStrictEqual(parseModelsQuota({}), { gemini: null, models: {} });
});
