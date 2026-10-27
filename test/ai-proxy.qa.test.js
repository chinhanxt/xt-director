// QA #11: các nhánh proxy chưa có test của builder — giờ hồi 429, trần 4 lần thử, lỗi mạng.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { AiAccounts } = require("../src/ai-accounts");
const { AiProxy, modelGroup, retryAfterMs } = require("../src/ai-proxy");

function listen(srv) {
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${srv.address().port}`)));
}

async function fakeGoogle() {
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const p = Object.fromEntries(new URLSearchParams(body));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ access_token: p.refresh_token.replace("rt-", "at-"), expires_in: 3600 }));
    });
  });
  const base = await listen(srv);
  return { close: () => srv.close(), endpoints: { tokenUrl: `${base}/token` } };
}

async function fakeUpstream(handler) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push(req.headers.authorization);
      handler(req, res);
    });
  });
  const base = await listen(srv);
  return { seen, base, close: () => srv.close() };
}

function setup(n) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-proxy-qa-"));
  fs.writeFileSync(path.join(dir, "ai-oauth.json"), JSON.stringify({ client_id: "cid", client_secret: "csec" }));
  const accounts = Array.from({ length: n }, (_, i) => ({
    id: `a${i + 1}`, email: `a${i + 1}@gmail.com`, refreshToken: `rt-${i + 1}`, status: "LIVE", uses: 0, quota: null, lastUsedAt: i + 1,
  }));
  fs.writeFileSync(path.join(dir, "ai-accounts.json"), JSON.stringify({ accounts }));
  return dir;
}

async function post(base, model) {
  const r = await fetch(`${base}/v1internal:generateContent`, { method: "POST", body: JSON.stringify({ model }) });
  return { status: r.status, text: await r.text() };
}

test("retryAfterMs: Retry-After giây, retryDelay trong body, không rõ thì 5 phút", () => {
  assert.strictEqual(retryAfterMs({ "retry-after": "30" }, Buffer.from("")), 30000);
  assert.strictEqual(retryAfterMs({}, Buffer.from('{"error":{"details":[{"retryDelay": "12.5s"}]}}')), 12500);
  assert.strictEqual(retryAfterMs({}, Buffer.from("{}")), 5 * 60 * 1000);
  assert.strictEqual(retryAfterMs({ "retry-after": "0" }, Buffer.from("x")), 5 * 60 * 1000);
});

test("modelGroup: claude-* thành claude; gemini, body hỏng, thiếu model thành gemini", () => {
  assert.strictEqual(modelGroup(Buffer.from('{"model":"claude-opus-4-6"}')), "claude");
  assert.strictEqual(modelGroup(Buffer.from('{"model":"gemini-3.8-pro"}')), "gemini");
  assert.strictEqual(modelGroup(Buffer.from("không phải json")), "gemini");
  assert.strictEqual(modelGroup(Buffer.from("")), "gemini");
});

test("429 nghỉ đúng giờ hồi Retry-After rồi tài khoản dùng lại được", async () => {
  let clock = 1_000_000;
  const now = () => clock;
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, res) => {
    if (req.headers.authorization === "Bearer at-1" && clock < 1_000_000 + 30000) {
      res.writeHead(429, { "Retry-After": "30" });
      return res.end("{}");
    }
    res.writeHead(200);
    res.end(req.headers.authorization);
  });
  const accounts = new AiAccounts({ dataDir: setup(2), endpoints: g.endpoints, env: {}, now });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0, now });
  const base = await proxy.start();
  try {
    assert.strictEqual((await post(base, "claude-sonnet-4-6")).text, "Bearer at-2");
    assert.deepStrictEqual(proxy.status().ready, { gemini: 2, claude: 1 });
    clock += 29000;
    assert.deepStrictEqual(proxy.status().ready.claude, 1);
    clock += 2000;
    assert.deepStrictEqual(proxy.status().ready.claude, 2);
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("tối đa 4 lần thử: 6 tài khoản đều 429 thì upstream chỉ thấy 4 request, client nhận 429", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, res) => {
    res.writeHead(429, { "Content-Type": "application/json" });
    res.end('{"error":{"code":429}}');
  });
  const accounts = new AiAccounts({ dataDir: setup(6), endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    const r = await post(base, "claude-sonnet-4-6");
    assert.strictEqual(r.status, 429);
    assert.strictEqual(r.text, '{"error":{"code":429}}');
    assert.strictEqual(up.seen.length, 4);
    assert.strictEqual(new Set(up.seen).size, 4);
    assert.deepStrictEqual(proxy.status().ready, { gemini: 6, claude: 2 });
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});

test("lỗi mạng tới upstream: một tài khoản thì trả 502, tài khoản nghỉ cả hai nhóm", async () => {
  const g = await fakeGoogle();
  const dead = http.createServer();
  const deadBase = await listen(dead);
  await new Promise((r) => dead.close(r));
  const accounts = new AiAccounts({ dataDir: setup(1), endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: deadBase, port: 0 });
  const base = await proxy.start();
  try {
    const r = await post(base, "gemini-3.8-pro");
    assert.strictEqual(r.status, 502);
    assert.match(JSON.parse(r.text).error.message, /mạng/);
    assert.deepStrictEqual(proxy.status().ready, { gemini: 0, claude: 0 });
  } finally {
    await proxy.stop();
    g.close();
  }
});

// Đường dẫn dạng tuyệt đối ("http://host/x") hoặc "//host/x" không được đổi upstream:
// token Google của tài khoản chỉ được gửi tới upstream đã cấu hình.
function rawPost(base, rawPath) {
  const { hostname, port } = new URL(base);
  return new Promise((resolve) => {
    const req = http.request({ hostname, port, method: "POST", path: rawPath, headers: { "Content-Type": "application/json" } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    });
    req.on("error", () => resolve(0));
    req.end(JSON.stringify({ model: "gemini-3.8-pro" }));
  });
}

test("token tài khoản không bị gửi tới host lạ nêu trong đường dẫn request", async () => {
  const g = await fakeGoogle();
  const up = await fakeUpstream((req, res) => res.end("{}"));
  const evil = await fakeUpstream((req, res) => res.end("{}"));
  const accounts = new AiAccounts({ dataDir: setup(1), endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: up.base, port: 0 });
  const base = await proxy.start();
  try {
    const evilHost = new URL(evil.base).host;
    await rawPost(base, `http://${evilHost}/steal`);
    await rawPost(base, `//${evilHost}/steal`);
    assert.deepStrictEqual(evil.seen, [], "host lạ nhận được Authorization của tài khoản");
  } finally {
    await proxy.stop();
    up.close();
    evil.close();
    g.close();
  }
});

// QA v3: sau khi sửa Q1, URL gửi đi phải giữ đúng path + query của client trên upstream đã cấu hình
// (kể cả upstream có path gốc); đường dẫn "//host/x" chỉ còn path "/x" trên upstream.
test("URL gửi upstream = upstream đã cấu hình + path + query của client", async () => {
  const g = await fakeGoogle();
  const urls = [];
  const up = await fakeUpstream((req, res) => { urls.push(req.url); res.end("{}"); });
  const accounts = new AiAccounts({ dataDir: setup(1), endpoints: g.endpoints, env: {} });
  const proxy = new AiProxy({ accounts, upstream: `${up.base}/goc/`, port: 0 });
  const base = await proxy.start();
  try {
    const r = await fetch(`${base}/v1internal:streamGenerateContent?alt=sse&x=1`, { method: "POST", body: JSON.stringify({ model: "gemini-3.8-pro" }) });
    assert.strictEqual(r.status, 200);
    await r.text();
    await rawPost(base, "//127.0.0.9:1/steal?q=2");
    assert.deepStrictEqual(urls, ["/goc/v1internal:streamGenerateContent?alt=sse&x=1", "/goc/steal?q=2"]);
  } finally {
    await proxy.stop();
    up.close();
    g.close();
  }
});
