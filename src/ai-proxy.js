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
// Hết giờ chờ header từ upstream (#204): quá giờ thì huỷ, tài khoản nghỉ ngắn, thử tài khoản kế.
// Chỉ tính tới header đầu; luồng đang chảy không bị cắt. generateContent (không stream) trả header khi xong.
const HEADER_TIMEOUTS = { short: 10 * 1000, stream: 40 * 1000, generate: 120 * 1000 };
const TIMEOUT_COOLDOWN_MS = 30 * 1000;
const TOKEN_REFRESH_EVERY_MS = 60 * 1000;
const TOKEN_FRESH_MS = 5 * 60 * 1000; // refresh nền khi token còn dưới 5 phút
const SLOW_RATIO = 0.5; // trung bình (thời gian tới header / hạn) trên ngưỡng này thì xếp sau
const SLOW_TTL_MS = 10 * 60 * 1000; // dấu "chậm" hết hiệu lực sau 10 phút không đo lại
const LOG_SIZE = 200;
const GROUPS = ["gemini", "claude"];
const HOP_BY_HOP = new Set([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "te", "trailers", "transfer-encoding", "upgrade", "host", "authorization", "content-length",
]);

function requestKind(url) {
  if (/:streamGenerateContent\b/.test(url)) return "stream";
  if (/:generateContent\b/.test(url)) return "generate";
  return "short";
}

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
  constructor({
    accounts, upstream = DEFAULT_UPSTREAM, port = DEFAULT_PORT, host = "127.0.0.1", now = Date.now,
    timeouts = {}, refreshEveryMs = TOKEN_REFRESH_EVERY_MS,
  } = {}) {
    this.accounts = accounts;
    this.upstream = upstream;
    this.port = port;
    this.host = host;
    this.now = now;
    this.server = null;
    this.cooldown = new Map(); // `${id}:${group}` -> hết nghỉ lúc (ms)
    this.timeouts = { ...HEADER_TIMEOUTS, ...timeouts };
    this.refreshEveryMs = refreshEveryMs;
    this.refreshTimer = null;
    this.speed = new Map(); // `${id}:${group}` -> { ratio: trung bình trượt thời gian tới header / hạn, at }
    this.log = []; // các lượt gần nhất cho /admin/ai/proxy/stats
  }

  _slow(id, group) {
    const s = this.speed.get(`${id}:${group}`);
    return Boolean(s && s.ratio > SLOW_RATIO && this.now() - s.at < SLOW_TTL_MS);
  }

  _measure(id, group, ratio) {
    const key = `${id}:${group}`;
    const prev = this.speed.get(key);
    this.speed.set(key, { ratio: prev ? (prev.ratio + ratio) / 2 : ratio, at: this.now() });
  }

  // Refresh access token nền cho mọi tài khoản LIVE còn dưới 5 phút, để lượt agy không phải chờ.
  async refreshTokens() {
    const live = this.accounts.list().filter((a) => a.status === "LIVE");
    await Promise.all(live.map((a) => this.accounts.accessToken(a.id, { minValidMs: TOKEN_FRESH_MS }).catch(() => {})));
  }

  stats() {
    const latency = {};
    for (const [key, v] of this.speed) latency[key] = { ratio: Math.round(v.ratio * 100) / 100, at: v.at };
    return { recent: this.log.slice(), latency };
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
      .sort((a, b) => (this._slow(a.id, group) - this._slow(b.id, group)) || ((a.lastUsedAt || 0) - (b.lastUsedAt || 0)));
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
      this.refreshTokens();
      if (this.refreshEveryMs > 0) {
        this.refreshTimer = setInterval(() => this.refreshTokens(), this.refreshEveryMs);
        this.refreshTimer.unref();
      }
    }
    return `http://${this.host}:${this.port}`;
  }

  async stop() {
    const srv = this.server;
    if (!srv) return;
    this.server = null;
    clearInterval(this.refreshTimer);
    this.refreshTimer = null;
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

  // Gửi một lần lên upstream; resolve khi có header phản hồi, quá timeoutMs thì huỷ (err.timeout).
  _send(req, body, token, timeoutMs) {
    // Chỉ lấy path + query của client; host luôn là upstream đã cấu hình (token không lọt ra host lạ).
    const { pathname, search } = new URL(req.url, "http://proxy.invalid");
    const url = new URL(this.upstream.replace(/\/+$/, "") + pathname + search);
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP_BY_HOP.has(k)) headers[k] = v;
    headers.authorization = `Bearer ${token}`;
    if (body.length || !["GET", "HEAD"].includes(req.method)) headers["content-length"] = body.length;
    const lib = url.protocol === "https:" ? https : http;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const err = new Error(`upstream không trả header sau ${timeoutMs} ms`);
        err.timeout = true;
        up.destroy(err);
      }, timeoutMs);
      const up = lib.request(url, { method: req.method, headers }, (r) => { clearTimeout(timer); resolve(r); });
      up.on("error", (err) => { clearTimeout(timer); reject(err); });
      up.end(body);
    });
  }

  async _handle(req, res) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const group = modelGroup(body);
    const timeoutMs = this.timeouts[requestKind(req.url)];
    const tried = new Set();
    const entry = { at: Date.now(), path: new URL(req.url, "http://proxy.invalid").pathname, group, status: null, ms: null, attempts: [] };
    this.log.push(entry);
    if (this.log.length > LOG_SIZE) this.log.shift();
    const done = (status) => { entry.status = status; entry.ms = Date.now() - entry.at; };

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const acc = this._ready(group, tried)[0];
      if (!acc) break;
      tried.add(acc.id);
      const last = attempt === MAX_ATTEMPTS || !this._ready(group, tried).length;
      const step = { id: acc.id, email: acc.email, result: null, tokenMs: 0, headerMs: 0 };
      entry.attempts.push(step);

      let token;
      const t0 = Date.now();
      try {
        token = await this.accounts.accessToken(acc.id);
      } catch (err) {
        // Refresh hỏng: accessToken đã đánh DIE. Lỗi mạng / treo tới Google: nghỉ 60 giây.
        step.tokenMs = Date.now() - t0;
        step.result = "token-error";
        this._rest(acc.id, GROUPS, ERROR_COOLDOWN_MS);
        continue;
      }
      step.tokenMs = Date.now() - t0;
      this.accounts.markUsed(acc.id);

      let up;
      const t1 = Date.now();
      try {
        up = await this._send(req, body, token, timeoutMs);
      } catch (err) {
        step.headerMs = Date.now() - t1;
        step.result = err.timeout ? "timeout" : "net-error";
        if (err.timeout) this._measure(acc.id, group, 1);
        this._rest(acc.id, GROUPS, err.timeout ? TIMEOUT_COOLDOWN_MS : ERROR_COOLDOWN_MS);
        if (last) {
          done(err.timeout ? 504 : 502);
          return this._fail(res, err.timeout ? 504 : 502, `Upstream ${err.timeout ? "quá giờ" : "lỗi mạng"}: ${err.message}`);
        }
        continue;
      }
      step.headerMs = Date.now() - t1;
      step.result = up.statusCode;
      this._measure(acc.id, group, Math.min(1, step.headerMs / timeoutMs));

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
      done(up.statusCode);
      res.writeHead(up.statusCode, up.statusMessage, headers);
      if (quotaBody) return res.end(quotaBody);
      // pipeline: upstream đứt thì hủy res (agy nhận lỗi, không treo); agy ngắt thì hủy upstream.
      pipeline(up, res, () => {});
      return;
    }
    done(503);
    this._fail(res, 503, `Không còn tài khoản AI sẵn sàng cho nhóm ${group}`);
  }
}

module.exports = { AiProxy, modelGroup, requestKind, HEADER_TIMEOUTS, retryAfterMs, DEFAULT_PORT, DEFAULT_UPSTREAM };
