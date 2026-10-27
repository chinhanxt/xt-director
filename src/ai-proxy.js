"use strict";
// Proxy agy xoay vòng tài khoản AI theo nhóm quota (gemini / claude).
// agy trỏ vào bằng CLOUD_CODE_URL=http://127.0.0.1:18639. Port từ antigravity-switcher/proxy.py,
// nhưng KHÔNG ghi keyring / IDE / ~/.gemini và không đụng cổng 8899.
const http = require("http");
const https = require("https");
const { pipeline } = require("stream");

const DEFAULT_PORT = 18639;
const DEFAULT_UPSTREAM = "https://daily-cloudcode-pa.googleapis.com";
const MAX_ATTEMPTS = 4;
const QUOTA_COOLDOWN_MS = 5 * 60 * 1000;
const ERROR_COOLDOWN_MS = 60 * 1000;
const GROUPS = ["gemini", "claude"];
const HOP_BY_HOP = new Set([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "te", "trailers", "transfer-encoding", "upgrade", "host", "authorization", "content-length",
]);

function modelGroup(body) {
  let model = "";
  try { model = String(JSON.parse(body.toString("utf8")).model || ""); } catch (_err) { /* không phải JSON */ }
  return /claude|gpt/i.test(model) ? "claude" : "gemini";
}

// Giờ hồi sau 429: header Retry-After (giây) hoặc retryDelay "12.5s" trong body; không rõ thì 5 phút.
function retryAfterMs(headers, body) {
  const ra = Number(headers["retry-after"]);
  if (ra > 0) return ra * 1000;
  const m = body.toString("utf8").match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  if (m) return Math.ceil(Number(m[1]) * 1000);
  return QUOTA_COOLDOWN_MS;
}

class AiProxy {
  constructor({ accounts, upstream = DEFAULT_UPSTREAM, port = DEFAULT_PORT, host = "127.0.0.1", now = Date.now } = {}) {
    this.accounts = accounts;
    this.upstream = upstream;
    this.port = port;
    this.host = host;
    this.now = now;
    this.server = null;
    this.cooldown = new Map(); // `${id}:${group}` -> hết nghỉ lúc (ms)
  }

  _cooling(id, group) {
    return (this.cooldown.get(`${id}:${group}`) || 0) > this.now();
  }

  _rest(id, groups, ms) {
    for (const g of groups) this.cooldown.set(`${id}:${g}`, this.now() + ms);
  }

  _exhausted(acc, group) {
    const q = acc.quota && acc.quota[group];
    if (!q) return false;
    // Dạng phẳng { remaining, resetAt } (Gemini từ danh sách model): hết thì nghỉ tới giờ hồi.
    if (q.remaining === 0) return !q.resetAt || Date.parse(q.resetAt) > this.now();
    return ["5h", "weekly"].some((w) => {
      const slot = q[w];
      if (!slot || slot.remaining !== 0) return false; // null = Google không báo -> coi là còn
      return !slot.reset || Date.parse(slot.reset) > this.now();
    });
  }

  _ready(group, skip = new Set()) {
    return this.accounts.list()
      .filter((a) => a.status === "LIVE" && !/license/i.test(a.lastError || ""))
      .filter((a) => !skip.has(a.id) && !this._cooling(a.id, group) && !this._exhausted(a, group))
      .sort((a, b) => (a.lastUsedAt || 0) - (b.lastUsedAt || 0));
  }

  status() {
    const ready = {};
    for (const g of GROUPS) ready[g] = this._ready(g).length;
    return { on: Boolean(this.server), port: this.port, upstream: this.upstream, ready };
  }

  async start() {
    if (!this.server) {
      const srv = http.createServer((req, res) => {
        this._handle(req, res).catch((err) => this._fail(res, 502, `Proxy lỗi: ${err.message}`));
      });
      await new Promise((resolve, reject) => {
        srv.once("error", reject);
        srv.listen(this.port, this.host, resolve);
      });
      this.port = srv.address().port;
      this.server = srv;
    }
    return `http://${this.host}:${this.port}`;
  }

  async stop() {
    const srv = this.server;
    if (!srv) return;
    this.server = null;
    await new Promise((resolve) => {
      srv.close(() => resolve());
      if (srv.closeAllConnections) srv.closeAllConnections();
    });
  }

  _fail(res, status, message) {
    if (res.headersSent) return res.destroy();
    const body = JSON.stringify({ error: { code: status, message } });
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body) });
    res.end(body);
  }

  // Gửi một lần lên upstream; resolve khi có header phản hồi.
  _send(req, body, token) {
    // Chỉ lấy path + query của client; host luôn là upstream đã cấu hình (token không lọt ra host lạ).
    const { pathname, search } = new URL(req.url, "http://proxy.invalid");
    const url = new URL(this.upstream.replace(/\/+$/, "") + pathname + search);
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP_BY_HOP.has(k)) headers[k] = v;
    headers.authorization = `Bearer ${token}`;
    if (body.length || !["GET", "HEAD"].includes(req.method)) headers["content-length"] = body.length;
    const lib = url.protocol === "https:" ? https : http;
    return new Promise((resolve, reject) => {
      const up = lib.request(url, { method: req.method, headers }, resolve);
      up.on("error", reject);
      up.end(body);
    });
  }

  async _handle(req, res) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const group = modelGroup(body);
    const tried = new Set();

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const acc = this._ready(group, tried)[0];
      if (!acc) break;
      tried.add(acc.id);
      const last = attempt === MAX_ATTEMPTS || !this._ready(group, tried).length;

      let token;
      try {
        token = await this.accounts.accessToken(acc.id);
      } catch (_err) {
        // Refresh hỏng: accessToken đã đánh DIE. Lỗi mạng tới Google: nghỉ 60 giây.
        this._rest(acc.id, GROUPS, ERROR_COOLDOWN_MS);
        continue;
      }
      this.accounts.markUsed(acc.id);

      let up;
      try {
        up = await this._send(req, body, token);
      } catch (err) {
        this._rest(acc.id, GROUPS, ERROR_COOLDOWN_MS);
        if (last) return this._fail(res, 502, `Upstream lỗi mạng: ${err.message}`);
        continue;
      }

      // 429: đọc hết body (nhỏ) để lấy retryDelay, kể cả ở lần thử cuối rồi trả nguyên body cho client.
      let quotaBody = null;
      if (up.statusCode === 429) {
        const drained = [];
        for await (const c of up) drained.push(c);
        quotaBody = Buffer.concat(drained);
        this._rest(acc.id, [group], retryAfterMs(up.headers, quotaBody));
        if (!last) continue;
      } else if (up.statusCode >= 500) {
        this._rest(acc.id, GROUPS, ERROR_COOLDOWN_MS);
        if (!last) {
          up.resume();
          continue;
        }
      }

      const headers = {};
      for (const [k, v] of Object.entries(up.headers)) {
        if (!HOP_BY_HOP.has(k) || k === "content-length") headers[k] = v;
      }
      res.writeHead(up.statusCode, up.statusMessage, headers);
      if (quotaBody) return res.end(quotaBody);
      // pipeline: upstream đứt thì hủy res (agy nhận lỗi, không treo); agy ngắt thì hủy upstream.
      pipeline(up, res, () => {});
      return;
    }
    this._fail(res, 503, `Không còn tài khoản AI sẵn sàng cho nhóm ${group}`);
  }
}

module.exports = { AiProxy, modelGroup, retryAfterMs, DEFAULT_PORT, DEFAULT_UPSTREAM };
