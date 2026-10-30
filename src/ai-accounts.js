"use strict";
// Tài khoản AI agy (Antigravity): đăng nhập OAuth PKCE, lưu refresh token, quota 2 nhóm.
// Port từ antigravity-switcher/switcher.py. Client id/secret đọc lúc chạy, không nằm trong git.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const DEFAULT_ENDPOINTS = {
  authUrl: "https://accounts.google.com/o/oauth2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  userinfoUrl: "https://www.googleapis.com/oauth2/v2/userinfo",
  quotaUrls: [
    "https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary",
    "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary",
  ],
};
const REDIRECT_URI = "https://antigravity.google/oauth-callback";
const SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/cclog",
  "https://www.googleapis.com/auth/experimentsandconfigs",
  "https://www.googleapis.com/auth/aicode",
  "openid",
].join(" ");
const MODELS_TTL_MS = 10 * 60 * 1000;
const TOKEN_TIMEOUT_MS = 10 * 1000; // refresh token treo thì bỏ, proxy chuyển tài khoản (#204)

class AiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Phản hồi retrieveUserQuotaSummary -> { gemini, claude } × { 5h, weekly } (% còn lại + giờ hồi).
// Nhóm Google không trả về -> null (không rõ / không giới hạn, như switcher gốc coi là 100%), không phải 0.
function parseQuota(data) {
  const empty = () => ({ "5h": { remaining: null, reset: null }, weekly: { remaining: null, reset: null } });
  const out = { gemini: null, claude: null };
  for (const g of (data && data.groups) || []) {
    const name = String(g.displayName || "").toLowerCase();
    for (const b of g.buckets || []) {
      const id = String(b.bucketId || "").toLowerCase();
      const win = String(b.window || "").toLowerCase();
      const group = name.includes("claude") || name.includes("gpt") || id.includes("3p") ? "claude"
        : name.includes("gemini") ? "gemini" : null;
      const slot = win.includes("5h") || id.includes("5h") ? "5h"
        : win.includes("weekly") || id.includes("weekly") ? "weekly" : null;
      if (!group || !slot) continue;
      out[group] = out[group] || empty();
      out[group][slot] = {
        remaining: Math.round((b.remainingFraction ?? 1) * 10000) / 100,
        reset: b.resetTime || null,
      };
    }
  }
  return out;
}

// Phản hồi fetchAvailableModels -> { gemini: nhóm 5h / tuần | null, models: { tên: % còn } }.
// Bỏ model nội bộ (không resetTime: tab_*, chat_*). Gemini 5h = model gemini-* (trừ *-image) còn ít nhất;
// resetTime của model là 5 giờ sau lúc đọc nên đây là hạn mức 5 giờ. Tuần: Google không trả -> null.
// remainingFraction vắng mặt khi có resetTime = 0 (proto3 JSON bỏ giá trị 0).
function parseModelsQuota(data) {
  const models = {};
  let low = null;
  for (const [name, m] of Object.entries((data && data.models) || {})) {
    const info = (m && m.quotaInfo) || {};
    if (!info.resetTime) continue;
    const remaining = Math.round((info.remainingFraction ?? 0) * 10000) / 100;
    models[name] = remaining;
    if (!/^gemini-/i.test(name) || /-image$/i.test(name)) continue;
    if (!low || remaining < low.remaining
      || (remaining === low.remaining && Date.parse(info.resetTime) < Date.parse(low.reset))) {
      low = { remaining, reset: info.resetTime };
    }
  }
  return { gemini: low && modelsGroup(low), models };
}

const modelsGroup = (slot5h) => ({ "5h": slot5h, weekly: { remaining: null, reset: null }, source: "models" });

// Dữ liệu cũ (#59) lưu Gemini dạng phẳng { remaining, resetAt } -> đọc thành nhóm 5h / tuần.
function quotaGroup(q) {
  return q && q.remaining !== undefined ? modelsGroup({ remaining: q.remaining, reset: q.resetAt || null }) : q;
}

function publicView(acc) {
  const { refreshToken, ...rest } = acc;
  if (rest.quota && rest.quota.gemini) rest.quota = { ...rest.quota, gemini: quotaGroup(rest.quota.gemini) };
  return rest;
}

class AiAccounts {
  constructor({ dataDir, endpoints, env = process.env, now = Date.now, runAgy, tokenTimeoutMs = TOKEN_TIMEOUT_MS } = {}) {
    this.dataDir = dataDir;
    this.tokenTimeoutMs = tokenTimeoutMs;
    this.file = path.join(dataDir, "ai-accounts.json");
    this.endpoints = { ...DEFAULT_ENDPOINTS, ...endpoints };
    this.env = env;
    this.now = now;
    this.runAgy = runAgy || (() => new Promise((resolve, reject) => {
      execFile("agy", ["models"], { timeout: 30000 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
    }));
    this.pending = new Map(); // state -> code_verifier
    this.modelsCache = null;
    this.projects = new Map(); // id tài khoản -> cloudaicompanionProject
  }

  async _rpc(url, access, body) {
    const r = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json", "User-Agent": "antigravity/1.1.12" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }

  // Quota từng model qua loadCodeAssist (project, cache theo tài khoản) + fetchAvailableModels. Lỗi -> null.
  async _modelsQuota(id, access, quotaUrl) {
    const rpc = (method) => quotaUrl.replace(/retrieveUserQuotaSummary$/, method);
    try {
      let project = this.projects.get(id);
      if (!project) {
        const p = (await this._rpc(rpc("loadCodeAssist"), access, { metadata: { ideType: "ANTIGRAVITY" } })).cloudaicompanionProject;
        project = p && typeof p === "object" ? p.id : p;
        if (!project) return null;
        this.projects.set(id, project);
      }
      return parseModelsQuota(await this._rpc(rpc("fetchAvailableModels"), access, { project }));
    } catch (_err) {
      return null;
    }
  }

  _oauth() {
    let id = this.env.AGY_OAUTH_CLIENT_ID;
    let secret = this.env.AGY_OAUTH_CLIENT_SECRET;
    const file = path.join(this.dataDir, "ai-oauth.json");
    if ((!id || !secret) && fs.existsSync(file)) {
      const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
      id = id || cfg.client_id;
      secret = secret || cfg.client_secret;
    }
    if (!id || !secret) {
      throw new AiError(400,
        "Thiếu OAuth client agy: tạo data/ai-oauth.json {client_id, client_secret} hoặc đặt AGY_OAUTH_CLIENT_ID / AGY_OAUTH_CLIENT_SECRET");
    }
    return { id, secret };
  }

  _load() {
    if (!fs.existsSync(this.file)) return [];
    return JSON.parse(fs.readFileSync(this.file, "utf8")).accounts || [];
  }

  _save(accounts) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ accounts }, null, 2), { mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, this.file);
  }

  _update(id, fn) {
    const accounts = this._load();
    const acc = accounts.find((a) => a.id === id);
    if (!acc) throw new AiError(404, "Không tìm thấy tài khoản AI");
    fn(acc);
    this._save(accounts);
    return publicView(acc);
  }

  async _postForm(params) {
    const r = await fetch(this.endpoints.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(this.tokenTimeoutMs),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new AiError(r.status, `Google HTTP ${r.status}: ${data.error || "lỗi"}`);
    return data;
  }

  list() {
    return this._load().map(publicView);
  }

  startLogin() {
    const { id } = this._oauth();
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    const state = crypto.randomBytes(16).toString("hex");
    this.pending.set(state, verifier);
    const qs = new URLSearchParams({
      access_type: "offline",
      client_id: id,
      code_challenge: challenge,
      code_challenge_method: "S256",
      prompt: "consent",
      redirect_uri: REDIRECT_URI,
      response_type: "code",
      scope: SCOPES,
      state,
    });
    return { url: `${this.endpoints.authUrl}?${qs}`, state };
  }

  // Nhận URL callback (…?code=…&state=…) hoặc code trần (+ state tùy chọn).
  async finishLogin({ callback, code, state } = {}) {
    const input = String(callback || code || "").trim();
    if (input.includes("code=")) {
      const qs = new URLSearchParams(input.slice(input.indexOf("?") + 1));
      code = qs.get("code");
      state = qs.get("state") || state;
    } else {
      code = input;
    }
    if (!code) throw new AiError(400, "Thiếu code đăng nhập");
    const verifier = this.pending.get(state) || [...this.pending.values()].pop();
    if (!verifier) throw new AiError(400, "Chưa bắt đầu đăng nhập (gọi login/start trước)");
    const { id, secret } = this._oauth();
    const tok = await this._postForm({
      client_id: id,
      client_secret: secret,
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    if (!tok.refresh_token) {
      throw new AiError(400, "Google không trả refresh token: thu hồi quyền ở myaccount.google.com/permissions rồi thử lại");
    }
    this.pending.delete(state);
    const info = await fetch(this.endpoints.userinfoUrl, {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    }).then((r) => r.json()).catch(() => ({}));
    if (!info.email) throw new AiError(502, "Không lấy được email tài khoản Google");

    const accounts = this._load();
    let acc = accounts.find((a) => a.email === info.email);
    if (!acc) {
      acc = { id: crypto.randomBytes(6).toString("hex"), email: info.email, uses: 0, quota: null, addedAt: this.now() };
      accounts.push(acc);
    }
    Object.assign(acc, { refreshToken: tok.refresh_token, status: "LIVE", lastError: null });
    this._save(accounts);
    return publicView(acc);
  }

  async checkQuota(id) {
    const acc = this._load().find((a) => a.id === id);
    if (!acc) throw new AiError(404, "Không tìm thấy tài khoản AI");
    const { id: cid, secret } = this._oauth();
    let access;
    try {
      access = (await this._postForm({
        client_id: cid,
        client_secret: secret,
        grant_type: "refresh_token",
        refresh_token: acc.refreshToken,
      })).access_token;
    } catch (err) {
      const dead = err.status === 400 || err.status === 401;
      return this._update(id, (a) => {
        if (dead) a.status = "DIE";
        a.lastError = dead ? `refresh token hỏng: ${err.message}` : err.message;
      });
    }
    let data = null;
    let dataUrl = null;
    let license = null; // 403 "valid license" từ Google: tài khoản không dùng được agy
    for (const url of this.endpoints.quotaUrls) {
      try {
        const r = await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json", "User-Agent": "antigravity/1.1.12" },
          body: "{}",
        });
        const body = await r.json();
        if (r.ok && body && body.groups) { data = body; dataUrl = url; break; }
        const msg = String((body && body.error && body.error.message) || "");
        if (r.status === 403 && /license/i.test(msg)) license = msg;
      } catch (_err) { /* thử URL kế */ }
    }
    let quota = data && parseQuota(data);
    if (quota && !quota.gemini) {
      const extra = await this._modelsQuota(id, access, dataUrl);
      if (extra) quota = { ...quota, gemini: extra.gemini, models: extra.models };
    }
    return this._update(id, (a) => {
      if (a.status === "DIE") a.status = "LIVE";
      if (quota) {
        if (a.status === "NO_LICENSE") a.status = "LIVE";
        a.quota = { ...quota, checkedAt: this.now() };
        a.lastError = null;
      } else if (license) {
        if (a.status !== "PAUSED") a.status = "NO_LICENSE";
        a.lastError = `Không có license agy (Google 403): ${license}`;
      } else {
        a.lastError = "Không đọc được quota";
      }
    });
  }

  // Access token cho proxy (cache trong RAM tới minValidMs trước hạn; refresh nền của proxy gọi với 5 phút).
  // Hai lượt cùng refresh một tài khoản thì dùng chung một request. Refresh token hỏng thì DIE.
  async accessToken(id, { minValidMs = 60000 } = {}) {
    this.tokens = this.tokens || new Map();
    this.refreshing = this.refreshing || new Map();
    const hit = this.tokens.get(id);
    if (hit && this.now() < hit.expiresAt - minValidMs) return hit.token;
    if (!this.refreshing.has(id)) {
      const p = this._refreshAccess(id).finally(() => this.refreshing.delete(id));
      this.refreshing.set(id, p);
    }
    return this.refreshing.get(id);
  }

  async _refreshAccess(id) {
    const acc = this._load().find((a) => a.id === id);
    if (!acc) throw new AiError(404, "Không tìm thấy tài khoản AI");
    const { id: cid, secret } = this._oauth();
    let tok;
    try {
      tok = await this._postForm({ client_id: cid, client_secret: secret, grant_type: "refresh_token", refresh_token: acc.refreshToken });
    } catch (err) {
      if (err.status === 400 || err.status === 401) {
        this._update(id, (a) => { a.status = "DIE"; a.lastError = `refresh token hỏng: ${err.message}`; });
      }
      throw err;
    }
    this.tokens.set(id, { token: tok.access_token, expiresAt: this.now() + (tok.expires_in || 3600) * 1000 });
    return tok.access_token;
  }

  // Proxy ghi nhận một lượt dùng (chọn tài khoản dùng lâu nhất chưa dùng theo lastUsedAt).
  markUsed(id) {
    return this._update(id, (a) => { a.uses = (a.uses || 0) + 1; a.lastUsedAt = this.now(); });
  }

  toggle(id) {
    return this._update(id, (a) => { a.status = a.status === "PAUSED" ? "LIVE" : "PAUSED"; });
  }

  remove(id) {
    const accounts = this._load();
    const rest = accounts.filter((a) => a.id !== id);
    if (rest.length === accounts.length) throw new AiError(404, "Không tìm thấy tài khoản AI");
    this._save(rest);
  }

  async listModels() {
    if (this.modelsCache && this.now() - this.modelsCache.at < MODELS_TTL_MS) return this.modelsCache.models;
    const out = await this.runAgy();
    // agy mới in "id<Tab>tên hiển thị"; bỏ dòng tiêu đề ("Fetching…") và dòng không phải id model.
    const models = String(out).split("\n").map((l) => l.split("\t")[0].trim()).filter((m) => /^[a-z0-9][\w.-]*$/i.test(m));
    this.modelsCache = { at: this.now(), models };
    return models;
  }
}

module.exports = { AiAccounts, AiError, parseQuota, parseModelsQuota };
