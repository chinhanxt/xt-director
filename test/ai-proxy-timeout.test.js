const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { AiAccounts } = require("../src/ai-accounts");
const { AiProxy } = require("../src/ai-proxy");
const { MuseServer } = require("../src/server");

function listen(srv) {
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${srv.address().port}`)));
}

// Google giả: rt-X -> at-X; refresh_token trong `hang` thì không trả lời. Đếm số lần refresh.
async function fakeGoogle(hang = new Set()) {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const p = Object.fromEntries(new URLSearchParams(body));
      calls.push(p.refresh_token);
      if (hang.has(p.refresh_token)) return;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ access_token: p.refresh_token.replace("rt-", "at-"), expires_in: 3600 }));
    });
  });
  const base = await listen(srv);
  return { calls, close: () => { srv.closeAllConnections(); srv.close(); }, endpoints: { tokenUrl: `${base}/token` } };
}

async function fakeUpstream(handler) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push({ url: req.url, auth: req.headers.authorization });
      handler(req, Buffer.concat(chunks), res);
    });
  });
  const base = await listen(srv);
  return { seen, base, close: () => { srv.closeAllConnections(); srv.close(); } };
}

function setup(accounts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-proxy-to-"));
  fs.writeFileSync(path.join(dir, "ai-oauth.json"), JSON.stringify({ client_id: "cid", client_secret: "csec" }));
  fs.writeFileSync(path.join(dir, "ai-accounts.json"), JSON.stringify({ accounts }));
  return dir;
}

const acc = (n, extra = {}) => ({ id: `a${n}`, email: `a${n}@gmail.com`, refreshToken: `rt-${n}`, status: "LIVE", uses: 0, quota: null, ...extra });

async function post(base, urlPath, data) {
  const r = await fetch(base + urlPath, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  return { status: r.status, text: await r.text() };
}

test("tài khoản 1 treo 60 s (loadCodeAssist): proxy chuyển tài khoản 2 trong ≤ 11 s, client nhận 200; lượt sau tài khoản treo bị xếp sau", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    if (req.headers.authorization === "Bearer at-1") return setTimeout(() => { res.writeHead(200); res.end("late"); }, 60000).unref();
    res.writeHead(200);
    res.end(req.headers.authorization);
  });
  const dir = setup([acc(1, { lastUsedAt: 0 }), acc(2, { lastUsedAt: 5 })]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  let t = 1_000_000;
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0, now: () => t, refreshEveryMs: 0 });
  const base = await proxy.start();
  try {
    const t0 = Date.now();
    const r = await post(base, "/v1internal:loadCodeAssist", { metadata: {} });
    const took = Date.now() - t0;
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.text, "Bearer at-2");
    assert.ok(took <= 11000, `mất ${took} ms`);

    // Hết nghỉ: tài khoản 1 (lastUsedAt cũ hơn) vẫn bị xếp sau vì chậm.
    t += 10 * 60 * 1000 - 1000;
    up.seen.length = 0;
    const r2 = await post(base, "/v1internal:loadCodeAssist", { metadata: {} });
    assert.strictEqual(r2.text, "Bearer at-2");
    assert.deepStrictEqual(up.seen.map((s) => s.auth), ["Bearer at-2"]);

    const stats = proxy.stats();
    const first = stats.recent[0];
    assert.strictEqual(first.path, "/v1internal:loadCodeAssist");
    assert.strictEqual(first.status, 200);
    assert.deepStrictEqual(first.attempts.map((a) => [a.id, a.result]), [["a1", "timeout"], ["a2", 200]]);
    assert.ok(first.attempts.every((a) => typeof a.tokenMs === "number" && typeof a.headerMs === "number"));
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("stream đang chảy lâu hơn hạn chờ header không bị cắt; header stream quá hạn thì chuyển tài khoản", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, body, res) => {
    if (req.headers.authorization === "Bearer at-1") return; // không bao giờ trả header
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    let i = 0;
    const iv = setInterval(() => {
      i += 1;
      if (i < 6) return res.write(`data: ${i}\n\n`);
      clearInterval(iv);
      res.end("data: end\n\n");
    }, 100);
  });
  const dir = setup([acc(1, { lastUsedAt: 0 }), acc(2, { lastUsedAt: 5 })]);
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0, timeouts: { short: 200, stream: 300, generate: 300 }, refreshEveryMs: 0 });
  const base = await proxy.start();
  try {
    const r = await post(base, "/v1internal:streamGenerateContent?alt=sse", { model: "gemini-3.8-pro" });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.text, "data: 1\n\ndata: 2\n\ndata: 3\n\ndata: 4\n\ndata: 5\n\ndata: end\n\n");
    assert.deepStrictEqual(up.seen.map((s) => s.auth), ["Bearer at-1", "Bearer at-2"]);
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("token: refresh nền trước hạn 5 phút; refresh treo thì hết giờ và chuyển tài khoản", async () => {
  const g = await fakeGoogle(new Set(["rt-1"]));
  const up = await fakeUpstream((req, body, res) => { res.writeHead(200); res.end(req.headers.authorization); });
  const dir = setup([acc(1, { lastUsedAt: 0 }), acc(2, { lastUsedAt: 5 })]);
  let t = 1_000_000;
  const accounts = new AiAccounts({ dataDir: dir, endpoints: g.endpoints, env: {}, now: () => t, tokenTimeoutMs: 200 });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0, now: () => t, refreshEveryMs: 0 });
  const base = await proxy.start();
  try {
    await proxy.refreshTokens(); // start() đã khởi động refresh nền; chờ cho xong
    assert.strictEqual(g.calls.filter((c) => c === "rt-2").length, 1);

    const t0 = Date.now();
    const r = await post(base, "/x", { model: "gemini-3.8-pro" });
    assert.strictEqual(r.text, "Bearer at-2");
    assert.ok(Date.now() - t0 < 2000);
    assert.strictEqual(g.calls.filter((c) => c === "rt-2").length, 1, "lượt đầu dùng token đã refresh nền");

    // Còn 4 phút tới hạn: refresh nền làm mới trước khi lượt kế cần.
    t += 56 * 60 * 1000;
    await proxy.refreshTokens();
    assert.strictEqual(g.calls.filter((c) => c === "rt-2").length, 2);
    // Token còn hạn xa: không refresh lại.
    await proxy.refreshTokens();
    assert.strictEqual(g.calls.filter((c) => c === "rt-2").length, 2);
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("GET /admin/ai/proxy/stats trả các lượt gần nhất", async () => {
  const dir = setup([acc(1)]);
  const engine = { startKeepaliveLoop() {}, keepaliveTimer: null };
  const proxy = new AiProxy({ accounts: new AiAccounts({ dataDir: dir, env: {} }), port: 0, refreshEveryMs: 0 });
  proxy.log.push({ at: 1, path: "/x", status: 200, attempts: [] });
  const server = new MuseServer({ rootDir: process.cwd(), dataDir: dir, port: 0, engine, store: { settings: {} }, aiProxy: proxy });
  const base = await server.start();
  try {
    const r = await (await fetch(`${base}/admin/ai/proxy/stats`)).json();
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(r.recent.map((x) => x.path), ["/x"]);
  } finally {
    await server.stop();
  }
});
