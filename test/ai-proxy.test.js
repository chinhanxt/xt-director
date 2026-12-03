const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");
const { AiAccounts } = require("../src/ai-accounts");
const { AiProxy } = require("../src/ai-proxy");
const { MuseServer } = require("../src/server");

function listen(srv) {
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${srv.address().port}`)));
}

// Google giả: refresh_token "rt-X" -> access_token "at-X"; "rt-dead" -> invalid_grant.
async function fakeGoogle() {
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const p = Object.fromEntries(new URLSearchParams(body));
      const ok = p.grant_type === "refresh_token" && p.refresh_token !== "rt-dead";
      res.writeHead(ok ? 200 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify(ok ? { access_token: p.refresh_token.replace("rt-", "at-"), expires_in: 3600 } : { error: "invalid_grant" }));
    });
  });
  const base = await listen(srv);
  return { close: () => srv.close(), endpoints: { tokenUrl: `${base}/token` } };
}

// Upstream giả: ghi lại mọi request; handler(req, body) quyết định phản hồi.
async function fakeUpstream(handler) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      handler(req, body, res);
    });
  });
  const base = await listen(srv);
  return { seen, base, close: () => srv.close() };
}

function setup(accounts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-proxy-"));
  fs.writeFileSync(path.join(dir, "ai-oauth.json"), JSON.stringify({ client_id: "cid", client_secret: "csec" }));
  fs.writeFileSync(path.join(dir, "ai-accounts.json"), JSON.stringify({ accounts }));
  return dir;
}

const acc = (n, extra = {}) => ({ id: `a${n}`, email: `a${n}@gmail.com`, refreshToken: `rt-${n}`, status: "LIVE", uses: 0, quota: null, ...extra });

async function post(base, urlPath, data, headers = {}) {
  const r = await fetch(base + urlPath, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof data === "string" ? data : JSON.stringify(data),
  });
  return { status: r.status, headers: r.headers, text: await r.text() };
}

test("429 nhóm claude chuyển sang tài khoản 2; ngay sau đó gemini vẫn dùng tài khoản 1", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    const model = JSON.parse(body).model;
    if (req.headers.authorization === "Bearer at-1" && model.startsWith("claude")) {
      res.writeHead(429, { "Content-Type": "application/json" });
      return res.end('{"error":{"code":429}}');
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ by: req.headers.authorization }));
  });
  const dir = setup([acc(1), acc(2)]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    const c = await post(base, "/v1internal:streamGenerateContent?alt=sse", { model: "claude-sonnet-4-6", request: {} });
    assert.strictEqual(c.status, 200);
    assert.deepStrictEqual(JSON.parse(c.text), { by: "Bearer at-2" });
    assert.deepStrictEqual(up.seen.map((s) => s.auth), ["Bearer at-1", "Bearer at-2"]);
    assert.strictEqual(up.seen[0].url, "/v1internal:streamGenerateContent?alt=sse");

    const gm = await post(base, "/v1internal:generateContent", { model: "gemini-3.8-flash-high", request: {} });
    assert.strictEqual(gm.status, 200);
    assert.deepStrictEqual(JSON.parse(gm.text), { by: "Bearer at-1" });

    // Tài khoản 1 đang nghỉ nhóm claude: request claude kế tiếp đi thẳng tài khoản 2.
    up.seen.length = 0;
    await post(base, "/v1internal:generateContent", { model: "claude-opus-4-6", request: {} });
    assert.deepStrictEqual(up.seen.map((s) => s.auth), ["Bearer at-2"]);

    const status = proxy.status();
    assert.deepStrictEqual(status.ready, { gemini: 2, claude: 1 });
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("Authorization là token tài khoản được chọn, không phải của client; body + status + stream nguyên vẹn", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    res.writeHead(201, { "Content-Type": "text/event-stream", "X-Up": "yes" });
    res.write("data: 1\n\n");
    setTimeout(() => res.end("data: 2\n\n"), 20);
  });
  const dir = setup([acc(7)]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    const raw = '{"model":"gemini-3.8-pro","request":{"contents":[{"text":"Xin chào ✓"}]}}';
    const r = await post(base, "/v1internal:streamGenerateContent?alt=sse", raw, { Authorization: "Bearer client-token" });
    assert.strictEqual(r.status, 201);
    assert.strictEqual(r.headers.get("x-up"), "yes");
    assert.strictEqual(r.text, "data: 1\n\ndata: 2\n\n");
    assert.strictEqual(up.seen.length, 1);
    assert.strictEqual(up.seen[0].auth, "Bearer at-7");
    assert.strictEqual(up.seen[0].body.toString("utf8"), raw);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, "ai-accounts.json"), "utf8")).accounts[0];
    assert.strictEqual(saved.uses, 1);
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("bỏ qua tài khoản DIE / PAUSED / lỗi license / hết quota nhóm; quota null coi là còn; refresh hỏng thì DIE", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    res.writeHead(200);
    res.end(req.headers.authorization);
  });
  const empty = { "5h": { remaining: 0, reset: "2999-01-01T00:00:00Z" }, weekly: { remaining: 50, reset: null } };
  const none = { "5h": { remaining: null, reset: null }, weekly: { remaining: null, reset: null } };
  const dir = setup([
    acc(1, { status: "DIE" }),
    acc(2, { status: "PAUSED" }),
    acc(3, { lastError: "Google HTTP 403: license" }),
    acc(4, { quota: { gemini: none, claude: empty }, lastUsedAt: 5 }),
    acc("dead", { lastUsedAt: 0 }),
  ]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    const gm = await post(base, "/x", { model: "gemini-3.8-pro" });
    assert.strictEqual(gm.text, "Bearer at-4");
    const dead = accounts.list().find((a) => a.id === "adead");
    assert.strictEqual(dead.status, "DIE");

    const cl = await post(base, "/x", { model: "claude-sonnet-4-6" });
    assert.strictEqual(cl.status, 503);
    assert.match(JSON.parse(cl.text).error.message, /claude/);
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("5xx thì nghỉ tài khoản đó và chuyển tài khoản kế", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    res.writeHead(req.headers.authorization === "Bearer at-1" ? 503 : 200);
    res.end(req.headers.authorization);
  });
  const dir = setup([acc(1), acc(2)]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    const r = await post(base, "/x", { model: "gemini-3.8-pro" });
    assert.strictEqual(r.text, "Bearer at-2");
    assert.deepStrictEqual(proxy.status().ready, { gemini: 1, claude: 1 });
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1");
    s.on("connect", () => { s.destroy(); resolve(true); });
    s.on("error", () => resolve(false));
  });
}

test("bật/tắt qua /admin/ai/proxy: cổng 18639 mở rồi đóng", async () => {
  const dir = setup([acc(1)]);
  const engine = { startKeepaliveLoop() {}, keepaliveTimer: null };
  const server = new MuseServer({ rootDir: process.cwd(), dataDir: dir, port: 0, engine, store: { settings: {} } });
  const base = await server.start();
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  };
  try {
    assert.strictEqual((await call("GET", "/admin/ai/proxy")).on, false);
    assert.strictEqual(await portOpen(18639), false);

    const on = await call("POST", "/admin/ai/proxy", { on: true });
    assert.strictEqual(on.on, true);
    assert.strictEqual(on.port, 18639);
    assert.deepStrictEqual(on.ready, { gemini: 1, claude: 1 });
    assert.strictEqual(await portOpen(18639), true);

    assert.strictEqual((await call("POST", "/admin/ai/proxy", { on: false })).on, false);
    assert.strictEqual(await portOpen(18639), false);

    await call("POST", "/admin/ai/proxy", { on: true });
    assert.strictEqual(await portOpen(18639), true);
  } finally {
    await server.stop();
  }
  assert.strictEqual(await portOpen(18639), false);
});

test("upstream đứt giữa stream thì client nhận lỗi, không treo", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write("data: 1\n\n");
    setTimeout(() => res.socket.destroy(), 20);
  });
  const dir = setup([acc(1)]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    const outcome = await Promise.race([
      post(base, "/x", { model: "gemini-3.8-pro" }).then(() => "ended", () => "error"),
      new Promise((r) => setTimeout(() => r("hung"), 2000)),
    ]);
    assert.strictEqual(outcome, "error");
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("client ngắt giữa stream thì proxy đóng luôn kết nối upstream", async () => {
  const g = await fakeGoogle();
  let upClosed;
  const closed = new Promise((r) => (upClosed = r));
  const up = await fakeUpstream((req, body, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write("data: 1\n\n");
    res.on("close", () => upClosed(true));
  });
  const dir = setup([acc(1)]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    const ctrl = new AbortController();
    const r = await fetch(base + "/x", { method: "POST", body: '{"model":"gemini-3.8-pro"}', signal: ctrl.signal });
    const reader = r.body.getReader();
    await reader.read();
    ctrl.abort();
    const outcome = await Promise.race([closed, new Promise((r2) => setTimeout(() => r2(false), 2000))]);
    assert.strictEqual(outcome, true);
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("429 ở lần thử cuối vẫn nghỉ theo Retry-After / retryDelay, không cố định 5 phút", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    if (JSON.parse(body).model.startsWith("claude")) {
      res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "10" });
      return res.end('{"error":{"code":429}}');
    }
    res.writeHead(429, { "Content-Type": "application/json" });
    res.end('{"error":{"details":[{"retryDelay":"20s"}]}}');
  });
  const dir = setup([acc(1)]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  let t = 1_000_000;
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0, now: () => t });
  const base = await proxy.start();
  try {
    const c = await post(base, "/x", { model: "claude-sonnet-4-6" });
    assert.strictEqual(c.status, 429);
    assert.strictEqual(c.text, '{"error":{"code":429}}');
    const gm = await post(base, "/x", { model: "gemini-3.8-pro" });
    assert.strictEqual(gm.status, 429);
    assert.strictEqual(gm.text, '{"error":{"details":[{"retryDelay":"20s"}]}}');
    assert.deepStrictEqual(proxy.status().ready, { gemini: 0, claude: 0 });
    t += 11_000;
    assert.deepStrictEqual(proxy.status().ready, { gemini: 0, claude: 1 });
    t += 10_000;
    assert.deepStrictEqual(proxy.status().ready, { gemini: 1, claude: 1 });
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("quota chỉ có nhóm Claude (gemini null) vẫn được chọn cho gemini-*; NO_LICENSE bị bỏ qua", async () => {
  const { parseQuota } = require("../src/ai-accounts");
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    res.writeHead(200);
    res.end(req.headers.authorization);
  });
  const quota = parseQuota({
    groups: [{
      displayName: "Claude and GPT models",
      buckets: [
        { bucketId: "3p-weekly", window: "weekly", remainingFraction: 0.507 },
        { bucketId: "3p-5h", window: "5h", remainingFraction: 1 },
      ],
    }],
  });
  assert.strictEqual(quota.gemini, null);
  const dir = setup([
    acc(1, { status: "NO_LICENSE", lastError: "Không có license", lastUsedAt: 0 }),
    acc(2, { quota, lastUsedAt: 5 }),
  ]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    const gm = await post(base, "/x", { model: "gemini-3.8-pro" });
    assert.strictEqual(gm.status, 200);
    assert.strictEqual(gm.text, "Bearer at-2");
    assert.strictEqual(proxy.status().ready.gemini, 1);
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("Gemini 0% (từ danh sách model) bị bỏ qua cho gemini-* tới giờ hồi, vẫn dùng cho claude-*", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    res.writeHead(200);
    res.end(req.headers.authorization);
  });
  const dir = setup([
    acc(1, { quota: { gemini: { remaining: 0, resetAt: "2999-01-01T00:00:00Z" }, claude: null }, lastUsedAt: 0 }),
    acc(2, { quota: { gemini: { remaining: 0, resetAt: "2000-01-01T00:00:00Z" }, claude: null }, lastUsedAt: 5 }),
  ]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    assert.strictEqual(proxy.status().ready.gemini, 1);
    const gm = await post(base, "/x", { model: "gemini-3-flash" });
    assert.strictEqual(gm.text, "Bearer at-2");
    const cl = await post(base, "/x", { model: "claude-opus-5-5-high" });
    assert.strictEqual(cl.text, "Bearer at-1");
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("Gemini 5h = 0% (dạng nhóm từ danh sách model) bị bỏ qua cho gemini-* tới giờ hồi; tuần null coi là còn", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    res.writeHead(200);
    res.end(req.headers.authorization);
  });
  const gem = (remaining, reset) => ({ "5h": { remaining, reset }, weekly: { remaining: null, reset: null }, source: "models" });
  const dir = setup([
    acc(1, { quota: { gemini: gem(0, "2999-01-01T00:00:00Z"), claude: null }, lastUsedAt: 0 }),
    acc(2, { quota: { gemini: gem(40, "2999-01-01T00:00:00Z"), claude: null }, lastUsedAt: 5 }),
  ]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    assert.strictEqual(proxy.status().ready.gemini, 1);
    const gm = await post(base, "/x", { model: "gemini-3-flash" });
    assert.strictEqual(gm.text, "Bearer at-2");
    const cl = await post(base, "/x", { model: "claude-opus-5-5-high" });
    assert.strictEqual(cl.text, "Bearer at-1");
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("trạng thái Proxy được nhớ: bật lần trước thì mở app lại tự bật", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "proxy-remember-"));
  const calls = [];
  const fake = { port: 18639, start: async () => calls.push("start"), stop: async () => calls.push("stop"), status: () => ({ on: calls.at(-1) === "start" }) };
  const { Store } = require("../src/store");
  const store = new Store(dir);
  const mk = () => new MuseServer({ rootDir: process.cwd(), dataDir: dir, port: 0, engine: { startKeepaliveLoop() {}, log() {} }, store, aiProxy: fake });
  const a = mk();
  await a.start();
  await fetch(`${a.baseUrl}/admin/ai/proxy`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: true }) });
  await a.stop();
  calls.length = 0;
  const b = mk();
  await b.start();
  assert.deepStrictEqual(calls.slice(0, 1), ["start"]);
  await b.stop();
});
