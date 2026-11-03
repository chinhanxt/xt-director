"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Store } = require("./store");
const { AiAccounts } = require("./ai-accounts");
const { AiProxy } = require("./ai-proxy");
const { FlowfitService } = require("./flowfit");
const { MuseEngine, resolveModel, findChromeBinary } = require("./engine");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

/**
 * Pure Node.js ZIP builder (Store method) for packaging Chrome Extension on the fly
 */
function buildZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j += 1) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf-8");
    const dataBuf = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, "utf-8");
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    localParts.push(localHeader, dataBuf);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function parseMultipart(buffer, boundary) {
  const fields = {};
  const files = [];
  const sep = `--${boundary}`;
  const raw = buffer.toString("latin1");
  const parts = raw.split(sep).slice(1, -1);

  for (const part of parts) {
    const trimmed = part.replace(/^\r\n/, "").replace(/\r\n$/, "");
    const headerEnd = trimmed.indexOf("\r\n\r\n");
    if (headerEnd < 0) continue;
    const headerText = trimmed.slice(0, headerEnd);
    const bodyLatin1 = trimmed.slice(headerEnd + 4);
    const bodyBuf = Buffer.from(bodyLatin1, "latin1");

    const nameMatch = headerText.match(/name="([^"]+)"/i);
    const filenameMatch = headerText.match(/filename="([^"]+)"/i);
    const ctMatch = headerText.match(/Content-Type:\s*([^\r\n]+)/i);
    const fieldName = nameMatch ? nameMatch[1] : "file";

    if (filenameMatch) {
      files.push({
        fieldName,
        filename: Buffer.from(filenameMatch[1], "latin1").toString("utf-8"),
        mime: ctMatch ? ctMatch[1].trim() : "application/octet-stream",
        buffer: bodyBuf,
        b64: bodyBuf.toString("base64"),
      });
    } else {
      fields[fieldName] = bodyBuf.toString("utf-8");
    }
  }
  return { fields, files };
}

// Header gửi sang FlowFit (#158): FlowFit chỉ nhận thao tác tài khoản / đăng bài cùng origin với nó (local_actions).
// Request từ chính Studio (Origin = host của Studio) được đổi Origin sang FlowFit; origin lạ giữ nguyên để FlowFit chặn.
function flowfitHeaders(headers, port) {
  const out = { ...headers, host: `127.0.0.1:${port}` };
  if (headers.origin && headers.host && headers.origin === `http://${headers.host}`) out.origin = `http://127.0.0.1:${port}`;
  return out;
}

class MuseServer {
  constructor(options = {}) {
    this.rootDir = options.rootDir || path.resolve(__dirname, "..");
    this.dataDir = options.dataDir || path.join(this.rootDir, "data");
    this.desktopDir = path.join(this.rootDir, "desktop");
    this.store = options.store || new Store(this.dataDir);
    this.engine = options.engine || new MuseEngine(this.store, options);
    this.aiAccounts = options.aiAccounts || new AiAccounts({ dataDir: this.dataDir });
    this.aiProxy = options.aiProxy || new AiProxy({ accounts: this.aiAccounts });
    this.host = options.host || "127.0.0.1";
    this.port =
      options.port !== undefined
        ? Number(options.port)
        : Number(this.store.settings.port || 18638);
    this.server = null;
    this.asyncJobs = new Map();
    // FlowFit (Python) chỉ bật khi được yêu cầu (Electron truyền flowfit: true).
    const ff = options.flowfit;
    this.flowfit = ff
      ? new FlowfitService({
          flowfitDir: (ff && ff.flowfitDir) || path.join(this.rootDir, "flowfit"),
          dataDir: path.join(this.dataDir, "flowfit"),
          log: (msg, level) => this.engine.log && this.engine.log(msg, level),
          museUrl: () => this.baseUrl, // #156: tạo ảnh bằng Muse gọi ngược /v1/images/edits của server này
        })
      : null;
    this.flowfitReady = Promise.resolve(false);
    // Kịch bản AI gọi agy (#48): đường dự phòng xếp hàng 1 lệnh một lúc trong Node.
    this._agyChain = Promise.resolve();
    this._agyLocalWaiting = 0;
    this._agyViaFlowfit = 0;
  }

  get baseUrl() {
    return `http://127.0.0.1:${this.port}`;
  }

  async start() {
    if (this.server) return this.baseUrl;
    this.engine.startKeepaliveLoop();

    let retries = 0;
    await new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        this._handleRequest(req, res).catch((err) => {
          console.error("[MuseServer] Request error:", err);
          if (!res.headersSent) {
            this._sendJson(res, 500, {
              error: { message: err.message || "Internal server error", type: "server_error" },
            });
          }
        });
      });

      srv.on("error", (err) => {
        if ((err.code === "EADDRINUSE" || err.code === "EACCES") && retries < 20) {
          retries += 1;
          this.port = retries > 10 ? 0 : this.port + 17;
          srv.listen(this.port, this.host);
        } else {
          reject(err);
        }
      });

      srv.listen(this.port, this.host, () => {
        const addr = srv.address();
        if (addr && typeof addr === "object") {
          this.port = addr.port;
        }
        this.server = srv;
        resolve();
      });
    });

    if (this.store.settings && this.store.settings.aiProxyOn) {
      // Proxy Antigravity bật lần trước thì bật lại: agent dựng / đạo diễn xoay vòng tài khoản ngay khi mở app
      await this.aiProxy.start().catch((err) => this.engine.log && this.engine.log(`Proxy AI: ${err.message}`, "error"));
    }
    if (this.flowfit) {
      this.flowfitReady = this.flowfit.start().catch((err) => {
        this.engine.log && this.engine.log(`FlowFit: lỗi khởi động: ${err.message}`, "error");
        return false;
      });
    }
    return this.baseUrl;
  }

  async stop() {
    if (this.flowfit) await this.flowfit.stop();
    await this.aiProxy.stop();
    if (this.engine.keepaliveTimer) {
      clearInterval(this.engine.keepaliveTimer);
      this.engine.keepaliveTimer = null;
    }
    if (!this.server) return;
    await new Promise((resolve) => {
      this.server.close(() => resolve());
    });
    this.server = null;
  }

  _sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    });
    res.end(body);
  }

  async _readBodyBuffer(req, maxBytes = 250 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on("data", (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          reject(new Error("Payload too large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });
  }

  async _readJson(req) {
    const buf = await this._readBodyBuffer(req);
    if (!buf.length) return {};
    try {
      return JSON.parse(buf.toString("utf-8"));
    } catch (_err) {
      return {};
    }
  }

  _checkApiKey(req) {
    const configured = this.store.settings.apiKey;
    if (!configured) return true;
    const auth = String(req.headers.authorization || "");
    if (!auth) return true; // allow local direct calls or check bearer
    const token = auth.replace(/^Bearer\s+/i, "").trim();
    return !token || token === configured;
  }

  // Tài khoản AI agy: trả true khi đã xử lý route.
  async _handleAiAccounts(req, res, pathname) {
    const ai = this.aiAccounts;
    const m = pathname.match(/^\/admin\/ai\/accounts\/([^/]+)(?:\/(quota|toggle))?$/);
    const id = m ? decodeURIComponent(m[1]) : null;
    let result;
    try {
      if (pathname === "/admin/ai/login/start" && req.method === "POST") {
        result = { ok: true, ...ai.startLogin() };
      } else if (pathname === "/admin/ai/login/finish" && req.method === "POST") {
        result = { ok: true, account: await ai.finishLogin(await this._readJson(req)) };
      } else if (pathname === "/admin/ai/accounts" && req.method === "GET") {
        result = { ok: true, accounts: ai.list() };
      } else if (pathname === "/admin/ai/models" && req.method === "GET") {
        result = { ok: true, models: await ai.listModels() };
      } else if (pathname === "/admin/ai/proxy" && req.method === "GET") {
        result = { ok: true, ...this.aiProxy.status() };
      } else if (pathname === "/admin/ai/proxy/stats" && req.method === "GET") {
        result = { ok: true, ...this.aiProxy.stats() };
      } else if (pathname === "/admin/ai/proxy" && req.method === "POST") {
        const { on } = await this._readJson(req);
        if (on) await this.aiProxy.start();
        else await this.aiProxy.stop();
        if (typeof this.store.saveSettings === "function") this.store.saveSettings({ aiProxyOn: Boolean(on) }); // nhớ qua lần mở app sau
        result = { ok: true, ...this.aiProxy.status() };
      } else if (m && m[2] === "quota" && req.method === "POST") {
        result = { ok: true, account: await ai.checkQuota(id) };
      } else if (m && m[2] === "toggle" && req.method === "POST") {
        result = { ok: true, account: ai.toggle(id) };
      } else if (m && !m[2] && req.method === "DELETE") {
        ai.remove(id);
        result = { ok: true };
      } else {
        return false;
      }
    } catch (err) {
      this._sendJson(res, err.status || 500, { ok: false, error: err.message });
      return true;
    }
    this._sendJson(res, 200, result);
    return true;
  }

  // Gọi JSON tới dịch vụ FlowFit, không giới hạn thời gian (lệnh agy có thể phải xếp hàng lâu).
  _flowfitJson(port, method, urlPath, payload) {
    return new Promise((resolve, reject) => {
      const data = payload === undefined ? null : Buffer.from(JSON.stringify(payload));
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          method,
          path: urlPath,
          headers: data ? { "Content-Type": "application/json", "Content-Length": data.length } : {},
        },
        (up) => {
          let raw = "";
          up.setEncoding("utf8");
          up.on("data", (c) => (raw += c));
          up.on("end", () => {
            let json = {};
            try {
              json = JSON.parse(raw || "{}");
            } catch (_err) {
              json = { detail: raw.slice(0, 300) };
            }
            resolve({ status: up.statusCode, data: json });
          });
        }
      );
      req.on("error", reject);
      req.end(data);
    });
  }

  // Một lệnh agy của Kịch bản AI. FlowFit chạy → POST /api/agy/text (chung khóa với storyboard / QC,
  // workspace tạm, --gemini_dir riêng). FlowFit không chạy → agy tại chỗ, xếp hàng 1 lệnh một lúc.
  async _runScriptAgy({ prompt, images, model }) {
    const ff = this.flowfit && this.flowfit.status();
    if (ff && ff.running) {
      this._agyViaFlowfit += 1;
      try {
        const r = await this._flowfitJson(ff.port, "POST", "/api/agy/text", { prompt, images, model, timeout: 240 });
        if (r.status !== 200) {
          const detail = r.data && r.data.detail;
          throw new Error(typeof detail === "string" ? detail : `FlowFit trả HTTP ${r.status}`);
        }
        return String((r.data && r.data.response) || "");
      } catch (err) {
        // Không kết nối được FlowFit (vừa sập / đang khởi động lại) → đường dự phòng agy tại chỗ.
        if (!["ECONNREFUSED", "ECONNRESET", "EPIPE", "ETIMEDOUT"].includes(err && err.code)) throw err;
        this.engine.log && this.engine.log("Kịch bản AI: FlowFit không phản hồi, chuyển sang agy tại chỗ", "warn");
      } finally {
        this._agyViaFlowfit -= 1;
      }
    }
    this._agyLocalWaiting += 1;
    const run = this._agyChain.then(() => {
      this._agyLocalWaiting -= 1;
      return this._execAgyLocal({ prompt, images, model });
    });
    this._agyChain = run.catch(() => {});
    return run;
  }

  // Đường dự phòng: agy trong thư mục tạm chứa ảnh, xóa thư mục khi xong.
  async _execAgyLocal({ prompt, images, model }) {
    const tmpDir = fs.mkdtempSync(path.join(require("os").tmpdir(), "embong-agy-"));
    try {
      for (const img of images) fs.writeFileSync(path.join(tmpDir, img.name), Buffer.from(img.b64, "base64"));
      const raw = await new Promise((resolve, reject) => {
        const { execFile } = require("child_process");
        execFile(
          process.env.AGY_BIN || "agy",
          ["-p", prompt, "--model", model, "--dangerously-skip-permissions", "--output-format", "json", "--print-timeout", "240s"],
          {
            cwd: tmpDir,
            timeout: 270000,
            maxBuffer: 8 * 1024 * 1024,
            env: { ...process.env, CLOUD_CODE_URL: `http://127.0.0.1:${this.aiProxy.port}` },
          },
          (err, stdout, stderr) => {
            if (err) return reject(new Error(String(stderr || err.message).trim().slice(0, 400)));
            resolve(String(stdout || ""));
          }
        ).stdin?.end();
      });
      let data = null;
      try {
        data = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
      } catch (_err) {
        throw new Error(`không phản hồi: ${raw.slice(-300)}`);
      }
      if (data.status !== "SUCCESS") throw new Error(JSON.stringify(data).slice(0, 300));
      return data.response || "";
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // Lệnh agy của Kịch bản AI đang chờ tới lượt (UI hiện "AI đang bận việc khác, đang xếp hàng…").
  async _scriptAgyWaiting() {
    if (this._agyLocalWaiting > 0) return true;
    const ff = this.flowfit && this.flowfit.status();
    if (!this._agyViaFlowfit || !ff || !ff.running) return false;
    try {
      const r = await this._flowfitJson(ff.port, "GET", "/api/status");
      return Number(r.data && r.data.agy_waiting) > 0;
    } catch (_err) {
      return false;
    }
  }

  // Chuyển tiếp /flowfit/* sang dịch vụ Python: giữ method, body, header, stream.
  _proxyFlowfit(req, res) {
    const ff = this.flowfit && this.flowfit.status();
    if (!ff || !ff.running) {
      return this._sendJson(res, 503, { error: { message: "Dịch vụ FlowFit chưa chạy", type: "flowfit_unavailable" } });
    }
    const upstream = http.request(
      {
        host: "127.0.0.1",
        port: ff.port,
        method: req.method,
        path: "/" + req.url.slice("/flowfit".length).replace(/^\//, ""),
        headers: flowfitHeaders(req.headers, ff.port),
      },
      (up) => {
        res.writeHead(up.statusCode, up.rawHeaders);
        up.pipe(res);
        // FlowFit cắt ngang (stream SSE, dịch vụ khởi động lại): cắt luôn phía client để client tự nối lại
        up.on("close", () => !up.complete && res.destroy());
      }
    );
    upstream.on("error", (err) => {
      if (!res.headersSent) this._sendJson(res, 502, { error: { message: `FlowFit: ${err.message}`, type: "flowfit_error" } });
      else res.destroy();
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  }

  async _handleRequest(req, res) {
    if (/^\/flowfit(\/|\?|$)/.test(req.url || "")) {
      return this._proxyFlowfit(req, res);
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      });
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = parsedUrl.pathname;

    // Static UI routes
    if (req.method === "GET" && (pathname === "/" || pathname === "/admin" || pathname === "/index.html")) {
      const htmlPath = path.join(this.desktopDir, "index.html");
      if (fs.existsSync(htmlPath)) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(fs.readFileSync(htmlPath));
        return;
      }
    }

    if (req.method === "GET" && (pathname === "/styles.css" || pathname === "/renderer.js")) {
      const filePath = path.join(this.desktopDir, pathname.slice(1));
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "text/plain" });
        res.end(fs.readFileSync(filePath));
        return;
      }
    }

    if (req.method === "GET" && pathname.startsWith("/assets/")) {
      const safeName = path.basename(pathname);
      // ảnh mẫu thư viện / Tạo ảnh (#134) nằm trong assets/thumbs/; còn lại chỉ phẳng trong assets/
      const sub = pathname.startsWith("/assets/thumbs/") ? "thumbs" : "";
      const assetPath = path.join(this.desktopDir, "assets", sub, safeName);
      if (fs.existsSync(assetPath)) {
        const ext = path.extname(assetPath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        res.end(fs.readFileSync(assetPath));
        return;
      }
    }

    // Media file serving
    if (req.method === "GET" && pathname.startsWith("/v1/media/")) {
      const filename = path.basename(decodeURIComponent(pathname.slice("/v1/media/".length)));
      const fullPath = path.join(this.store.mediaDir, filename);
      if (!fs.existsSync(fullPath)) {
        return this._sendJson(res, 404, { error: "Media file not found" });
      }
      const ext = path.extname(fullPath).toLowerCase();
      const stat = fs.statSync(fullPath);
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Content-Length": stat.size,
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=86400",
      });
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    // ==================== ADMIN API ====================
    if (pathname === "/admin/status" && req.method === "GET") {
      const chromeAlive = await this.engine.isChromeAlive();
      if (chromeAlive && typeof this.engine.syncActiveBrowserSession === "function") {
        this.engine.syncActiveBrowserSession().catch(() => {});
      }
      const chromeBin = findChromeBinary(this.engine.chromeBin);
      const runningTasks = this.store
        .listTasks(30)
        .filter((t) => t.status === "running")
        .map((t) => ({
          id: t.id,
          row_id: t.row_id || "",
          type: t.type,
          prompt: t.prompt,
          account_id: t.account_id,
          progress: t.progress || 10,
          progress_text: t.progress_text || "Đang xử lý trên Chrome...",
        }));
      return this._sendJson(res, 200, {
        ok: true,
        base_url: this.baseUrl,
        api_key: this.store.settings.apiKey,
        chrome_alive: chromeAlive,
        chrome_installed: Boolean(chromeBin),
        chrome_bin: chromeBin,
        cdp_port: this.engine.cdpPort,
        active_tasks: this.engine.activeCount,
        running_tasks: runningTasks,
        max_concurrency: this.store.settings.maxConcurrency || 3,
        keepalive_running: this.engine.keepaliveRunning,
        keepalive_interval_minutes: this.store.settings.keepaliveIntervalMinutes || 360,
        settings: this.store.settings,
        stats: this.store.stats(),
        flowfit: this.flowfit ? this.flowfit.status() : { running: false, port: null },
        media_dir: this.store.mediaDir,
      });
    }

    if (pathname === "/admin/chrome/show" && req.method === "POST") {
      try {
        this.store.saveSettings({ showChromeWindow: true });
        await this.engine.ensureChrome(true);
        await this.engine.bringChromeToFront({ saveSetting: true });
        if (typeof this.engine.syncActiveBrowserSession === "function") {
          this.engine.syncActiveBrowserSession({ force: true }).catch(() => {});
        }
        return this._sendJson(res, 200, {
          ok: true,
          visible: true,
          cdp_port: this.engine.cdpPort,
        });
      } catch (err) {
        return this._sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    if (pathname === "/admin/chrome/hide" && req.method === "POST") {
      try {
        this.store.saveSettings({ showChromeWindow: false });
        if (typeof this.engine.hideChromeWindows === "function") {
          await this.engine.hideChromeWindows({ saveSetting: true });
        }
        return this._sendJson(res, 200, {
          ok: true,
          visible: false,
          cdp_port: this.engine.cdpPort,
        });
      } catch (err) {
        return this._sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    if (pathname === "/admin/chrome/close" && req.method === "POST") {
      try {
        let out = { ok: true, closed: false };
        if (typeof this.engine.closeAllChromeBrowsers === "function") {
          out = await this.engine.closeAllChromeBrowsers();
        }
        return this._sendJson(res, 200, out);
      } catch (err) {
        return this._sendJson(res, 500, { ok: false, error: err.message });
      }
    }


    if (pathname === "/admin/accounts" && req.method === "GET") {
      return this._sendJson(res, 200, {
        accounts: this.store.listAccounts(),
      });
    }

    if (pathname === "/admin/accounts" && req.method === "POST") {
      const body = await this._readJson(req);
      try {
        const { account, isNew } = this.store.addAccount(
          body.name || "",
          body.cookies || body.cookie || "",
          body.email || "",
          { imported: true }
        );
        let checkResult = null;
        if (body.autoCheck && typeof this.engine.renewAccount === "function") {
          checkResult = await this.engine.renewAccount(account);
        }
        const latest =
          this.store.listAccounts().find((a) => a.id === account.id) || {
            id: account.id,
            name: account.name,
            cookie_count: account.cookies.length,
            status: account.status,
          };
        return this._sendJson(res, 200, {
          ok: true,
          is_new: isNew,
          check: checkResult,
          account: latest,
        });
      } catch (err) {
        return this._sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/admin/accounts/browser-login" && req.method === "POST") {
      const body = await this._readJson(req);
      try {
        const result = await this.engine.loginWithBrowser({
          accountName: body.name || "",
          accountId: body.accountId || "",
          forceNewProfile: Boolean(body.forceNewProfile),
          slotOffset: Number(body.slotOffset || 0),
          timeoutSec: Number(body.timeoutSec || 240),
        });
        return this._sendJson(res, 200, result);
      } catch (err) {
        return this._sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (
      (pathname === "/admin/accounts/renew-all" || pathname === "/admin/accounts/keepalive") &&
      req.method === "POST"
    ) {
      const result = await this.engine.renewAllAccounts();
      return this._sendJson(res, 200, result);
    }

    const accActionMatch = pathname.match(
      /^\/admin\/accounts\/([^/]+)\/(toggle|test|renew|quota|open-chrome)$/
    );
    if (accActionMatch) {
      const accId = accActionMatch[1];
      const action = accActionMatch[2];
      const acc = this.store.getAccount(accId);
      if (!acc) {
        return this._sendJson(res, 404, { ok: false, error: "Không tìm thấy tài khoản" });
      }

      if (action === "toggle" && req.method === "POST") {
        const updated = this.store.toggleAccount(accId);
        return this._sendJson(res, 200, { ok: true, status: updated.status });
      }
      if ((action === "test" || action === "renew") && req.method === "POST") {
        const r = await this.engine.renewAccount(acc);
        return this._sendJson(res, 200, r);
      }
      if (action === "quota" && (req.method === "GET" || req.method === "POST")) {
        const r = await this.engine.checkAccountQuota(acc);
        return this._sendJson(res, 200, r);
      }
      if (action === "open-chrome" && req.method === "POST") {
        try {
          const r = await this.engine.loginWithBrowser({
            accountId: acc.id,
            accountName: acc.name || "",
            timeoutSec: 240,
          });
          return this._sendJson(res, 200, r);
        } catch (err) {
          return this._sendJson(res, 400, { ok: false, error: err.message });
        }
      }
    }

    const accDeleteMatch = pathname.match(/^\/admin\/accounts\/([^/]+)$/);
    if (accDeleteMatch && req.method === "DELETE") {
      const ok = this.store.deleteAccount(accDeleteMatch[1]);
      return this._sendJson(res, 200, { ok });
    }

    if (pathname === "/admin/tasks" && req.method === "GET") {
      const limit = Number(parsedUrl.searchParams.get("limit") || 100);
      return this._sendJson(res, 200, { tasks: this.store.listTasks(limit) });
    }

    if (pathname === "/admin/tasks" && req.method === "DELETE") {
      this.store.clearTasks();
      return this._sendJson(res, 200, { ok: true });
    }

    if (pathname === "/admin/media" && req.method === "GET") {
      const files = [];
      try {
        const names = fs.readdirSync(this.store.mediaDir);
        for (const name of names) {
          const ext = path.extname(name).toLowerCase();
          if (![".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm"].includes(ext)) continue;
          const st = fs.statSync(path.join(this.store.mediaDir, name));
          files.push({
            name,
            url: `/v1/media/${encodeURIComponent(name)}`,
            type: [".mp4", ".webm"].includes(ext) ? "video" : "image",
            size: st.size,
            created_at: Math.floor(st.mtimeMs / 1000),
          });
        }
        files.sort((a, b) => b.created_at - a.created_at);
      } catch (_err) {
        // ignore
      }
      return this._sendJson(res, 200, { media: files });
    }

    // Nhập file từ máy / lưu bản xuất Hậu kỳ vào Thư viện: thân request là nội dung file.
    if (pathname === "/admin/media/upload" && req.method === "POST") {
      const raw = path.basename(String(parsedUrl.searchParams.get("name") || "video.mp4"));
      const ext = path.extname(raw).toLowerCase();
      if (![".mp4", ".webm"].includes(ext)) {
        return this._sendJson(res, 400, { error: { message: "Chỉ nhận video .mp4 / .webm" } });
      }
      const buf = await this._readBodyBuffer(req, 1024 * 1024 * 1024);
      fs.mkdirSync(this.store.mediaDir, { recursive: true });
      let name = raw;
      if (fs.existsSync(path.join(this.store.mediaDir, name))) name = `${path.basename(raw, ext)}-${Date.now()}${ext}`;
      fs.writeFileSync(path.join(this.store.mediaDir, name), buf, { flag: "wx" });
      return this._sendJson(res, 200, { ok: true, name, url: `/v1/media/${encodeURIComponent(name)}` });
    }

    const mediaDeleteMatch = pathname.match(/^\/admin\/media\/([^/]+)$/);
    if (mediaDeleteMatch && req.method === "DELETE") {
      const name = path.basename(decodeURIComponent(mediaDeleteMatch[1]));
      const p = path.join(this.store.mediaDir, name);
      if (fs.existsSync(p)) {
        // #203: video Xuất Hậu kỳ đã xoá khỏi Thư viện thì Đăng bài cũng thôi liệt kê (bỏ biên nhận cùng sha256)
        let sha = "";
        try { sha = crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"); } catch (_) {}
        fs.unlinkSync(p);
        const ff = this.flowfit && this.flowfit.status();
        if (sha && ff && ff.running) {
          await this._flowfitJson(ff.port, "POST", "/api/publishing/exports/forget", { sha256: sha }).catch(() => {});
        }
        return this._sendJson(res, 200, { ok: true });
      }
      return this._sendJson(res, 404, { ok: false, error: "File not found" });
    }

    if (pathname === "/admin/batch-rows" && req.method === "GET") {
      return this._sendJson(res, 200, { rows: this.store.getBatchRows() });
    }

    if (pathname === "/admin/batch-rows" && req.method === "POST") {
      const body = await this._readJson(req);
      const saved = this.store.saveBatchRows(body.rows || []);
      return this._sendJson(res, 200, { ok: true, count: saved.length });
    }

    if (pathname === "/admin/settings" && req.method === "GET") {
      return this._sendJson(res, 200, { settings: this.store.settings });
    }

    if (pathname === "/admin/settings" && req.method === "POST") {
      const body = await this._readJson(req);
      const updated = this.store.saveSettings(body);
      this.engine.startKeepaliveLoop();
      return this._sendJson(res, 200, { ok: true, settings: updated });
    }

    if (pathname === "/admin/apikey/rotate" && req.method === "POST") {
      const newKey = this.store.rotateApiKey();
      return this._sendJson(res, 200, { ok: true, api_key: newKey });
    }

    if (pathname === "/admin/logs" && req.method === "GET") {
      return this._sendJson(res, 200, { logs: this.engine.getLogs(120) });
    }

    if (pathname.startsWith("/admin/ai/") && (await this._handleAiAccounts(req, res, pathname))) {
      return;
    }

    if (pathname === "/admin/ai/test-gemini" && req.method === "POST") {
      const body = await this._readJson(req);
      const apiKey = String(body.apiKey || this.store.settings.geminiApiKey || "").trim();
      const model = String(body.model || this.store.settings.geminiModel || "gemini-2.5-flash").trim();
      if (!apiKey) {
        return this._sendJson(res, 400, { ok: false, error: "Vui lòng nhập Gemini API Key" });
      }
      try {
        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: "Trả lời ngắn gọn: OK" }] }],
            }),
            signal: AbortSignal.timeout(15000),
          }
        );
        const data = await geminiRes.json().catch(() => ({}));
        if (!geminiRes.ok) {
          throw new Error(data.error?.message || `Gemini HTTP ${geminiRes.status}`);
        }
        this.store.saveSettings({ geminiApiKey: apiKey, geminiModel: model });
        return this._sendJson(res, 200, {
          ok: true,
          model,
          reply: data.candidates?.[0]?.content?.parts?.[0]?.text || "OK",
        });
      } catch (err) {
        return this._sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/admin/ai/agy-queue" && req.method === "GET") {
      return this._sendJson(res, 200, { ok: true, waiting: await this._scriptAgyWaiting() });
    }

    if (pathname === "/admin/ai/generate-script" && req.method === "POST") {
      const body = await this._readJson(req);
      const provider = String(body.provider || "gemini").toLowerCase();
      const topic = String(body.topic || "").trim();
      const count = Math.max(1, Math.min(30, Number(body.count || 5)));
      const duration = String(body.duration || "20s");
      const durSec = Math.max(5, parseInt(duration.replace(/[^\d]/g, ""), 10) || 20);
      const quality = String(body.quality || "4K");
      const aspectRatio = String(body.aspectRatio || "9:16");
      const targetMode = String(body.mode || body.targetMode || "both");
      const characterImage = body.characterImage || null;
      const productImages = Array.isArray(body.productImages)
        ? body.productImages.filter((p) => p && p.b64)
        : body.productImage && body.productImage.b64
        ? [body.productImage]
        : [];

      if (!topic) {
        return this._sendJson(res, 400, { ok: false, error: "Vui lòng nhập chủ đề kịch bản" });
      }

      const longVideoNote =
        (targetMode === "video" || targetMode === "both") && durSec > 10
          ? `\n- Vì mỗi video có độ dài ${durSec} giây (>10s), trong mỗi dòng Prompt Video hãy mô tả chuỗi chuyển động nối tiếp qua ${Math.ceil(durSec / 10)} phân cảnh nhỏ liên mạch và kèm yêu cầu ghép nối các đoạn thành 1 video hoàn chỉnh dài ${durSec} giây.`
          : "";

      const charNote =
        characterImage && characterImage.b64
          ? "\nLưu ý về Nhân vật mẫu: Người dùng có đính kèm Ảnh tham chiếu Nhân vật. Hãy quan sát kỹ khuôn mặt, kiểu tóc, trang phục, vóc dáng và thần thái của nhân vật trong ảnh để mô tả đồng nhất xuyên suốt tất cả các phân cảnh."
          : "";
      const prodNote =
        productImages.length > 0
          ? `\nLưu ý về Sản phẩm mẫu (${productImages.length} sản phẩm): Người dùng có đính kèm ${productImages.length} Ảnh tham chiếu Sản phẩm. Hãy quan sát kỹ đặc điểm sản phẩm trong ảnh (màu sắc, kiểu dáng, bao bì, chất liệu) và mô tả đồng nhất sản phẩm trong từng phân cảnh.`
          : "";

      const modeInstruction =
        targetMode === "both"
          ? `Hãy viết bộ kịch bản gồm 2 phần theo đúng thứ tự Luồng (Tạo Ảnh trước ➔ Tạo Video sau):
- Phần 1: Viết chính xác ${count} dòng bắt đầu bằng tiền tố "[IMAGE] " để tạo Ảnh AI sắc nét (${quality}) làm khung hình chuẩn.
- Phần 2: Viết chính xác ${count} dòng bắt đầu bằng tiền tố "[VIDEO] " để tạo Video AI chuyển động mượt mà (tỉ lệ ${aspectRatio}, thời lượng ${duration}, chất lượng ${quality}) tương ứng với ${count} ảnh ở Phần 1.`
          : `Hãy viết chính xác ${count} câu lệnh Prompt chi tiết để tạo ${
              targetMode === "video"
                ? `Video AI (tỉ lệ ${aspectRatio}, thời lượng ${duration}, chất lượng ${quality})`
                : `Ảnh AI (tỉ lệ ${aspectRatio}, chất lượng ${quality})`
            } về chủ đề: "${topic}".`;

      // Skill (#28): file chủ đề của FlowFit, nối vào cuối prompt. Không chọn skill thì prompt y như cũ.
      const skillId = String(body.skillId || "").trim();
      let skillNote = "";
      if (skillId) {
        const skillFile = path.join(this.rootDir, "flowfit", "skills", `${skillId}.md`);
        if (!/^[a-z0-9][a-z0-9-]*$/.test(skillId) || !fs.existsSync(skillFile)) {
          return this._sendJson(res, 400, { ok: false, error: `Không có skill "${skillId}"` });
        }
        const raw = fs.readFileSync(skillFile, "utf8");
        const name = (raw.match(/^name:\s*(.+)$/m) || [])[1] || skillId;
        skillNote = `\nSkill "${name.trim()}" (cách dựng video, làm theo):\n${raw.replace(/^---\n[\s\S]*?\n---\n/, "").trim()}`;
      }

      const systemPrompt = `Bạn là đạo diễn hình ảnh & biên kịch AI chuyên nghiệp của EM BÔNG AI Studio.
Chủ đề kịch bản: "${topic}".${charNote}${prodNote}
${modeInstruction}
Yêu cầu bắt buộc:
- Mỗi dòng là 1 Prompt hoàn chỉnh (mô tả bối cảnh, nhân vật/sản phẩm, góc máy, ánh sáng điện ảnh ${quality}).${longVideoNote}
- KHÔNG đánh số thứ tự đầu dòng, KHÔNG dùng dấu gạch đầu dòng, KHÔNG viết lời mở đầu hay kết thúc.` + skillNote;

      const parseGeneratedLines = (rawText) => {
        const cleaned = String(rawText || "")
          .split("\n")
          .map((l) => l.replace(/^(\d+[\.\)\-]|[-*•])\s*/, "").trim())
          .filter((l) => l.length > 8);

        if (targetMode === "both") {
          const imagePrompts = [];
          const videoPrompts = [];
          const otherLines = [];
          for (const line of cleaned) {
            if (/^\[(IMAGE|ANH|ẢNH)\]/i.test(line)) {
              imagePrompts.push(line.replace(/^\[(IMAGE|ANH|ẢNH)\]\s*:?\s*/i, "").trim());
            } else if (/^\[(VIDEO|VID)\]/i.test(line)) {
              videoPrompts.push(line.replace(/^\[(VIDEO|VID)\]\s*:?\s*/i, "").trim());
            } else {
              otherLines.push(line);
            }
          }
          if (!imagePrompts.length && !videoPrompts.length && otherLines.length) {
            const half = Math.ceil(otherLines.length / 2);
            imagePrompts.push(...otherLines.slice(0, half));
            videoPrompts.push(...otherLines.slice(half));
          }
          const combined = [
            ...imagePrompts.slice(0, count).map((p) => `[IMAGE] ${p}`),
            ...videoPrompts.slice(0, count).map((p) => `[VIDEO] ${p}`),
          ];
          return {
            imagePrompts: imagePrompts.slice(0, count),
            videoPrompts: videoPrompts.slice(0, count),
            prompts: combined,
            text: combined.join("\n"),
          };
        }

        const lines = cleaned
          .map((l) => l.replace(/^\[(IMAGE|ANH|ẢNH|VIDEO|VID)\]\s*:?\s*/i, "").trim())
          .slice(0, count);
        return {
          imagePrompts: targetMode === "image" ? lines : [],
          videoPrompts: targetMode === "video" ? lines : [],
          prompts: lines,
          text: lines.join("\n"),
        };
      };

      if (provider === "gemini") {
        const rawKey = body.apiKey || body.geminiApiKey || this.store.settings.geminiApiKey || "";
        const apiKey = String(rawKey).trim();
        const rawModel =
          body.model || body.geminiModel || this.store.settings.geminiModel || "gemini-2.5-flash";
        const model = String(rawModel).trim();
        if (!apiKey) {
          return this._sendJson(res, 400, {
            ok: false,
            error: "Chưa nhập Gemini API Key! Vui lòng dán Gemini API Key ở ô cấu hình bên trên.",
          });
        }
        if (body.apiKey || body.geminiApiKey) {
          this.store.saveSettings({ geminiApiKey: apiKey, geminiModel: model });
        }

        try {
          const parts = [{ text: systemPrompt }];
          if (characterImage && characterImage.b64) {
            parts.push({
              inlineData: {
                mimeType: characterImage.mime || "image/png",
                data: characterImage.b64,
              },
            });
          }
          for (const pImg of productImages.slice(0, 6)) {
            parts.push({
              inlineData: {
                mimeType: pImg.mime || "image/png",
                data: pImg.b64,
              },
            });
          }

          const geminiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts }],
                generationConfig: { temperature: 0.7 },
              }),
              signal: AbortSignal.timeout(45000),
            }
          );
          const data = await geminiRes.json().catch(() => ({}));
          if (!geminiRes.ok) {
            throw new Error(data.error?.message || `Gemini API lỗi HTTP ${geminiRes.status}`);
          }
          const rawText =
            (data.candidates?.[0]?.content?.parts || [])
              .map((p) => p.text || "")
              .join("\n")
              .trim() || "";
          const parsed = parseGeneratedLines(rawText);
          return this._sendJson(res, 200, {
            ok: true,
            provider: "gemini",
            model,
            ...parsed,
          });
        } catch (err) {
          return this._sendJson(res, 500, { ok: false, error: `Lỗi Gemini API: ${err.message}` });
        }
      }

      // Ảnh tham chiếu cho CLI đọc (nhanvat_* = nhân vật, sanpham_* = sản phẩm).
      const refImages = () => {
        const refImgs = [];
        if (characterImage && characterImage.b64) refImgs.push({ ...characterImage, role: "nhanvat" });
        for (const pImg of productImages.slice(0, 6)) refImgs.push({ ...pImg, role: "sanpham" });
        return refImgs.map((img, i) => {
          const ext = /jpe?g/i.test(img.mime || "") ? ".jpg" : /webp/i.test(img.mime || "") ? ".webp" : ".png";
          return { name: `${img.role}_${i + 1}${ext}`, b64: img.b64 };
        });
      };
      const writeRefImages = (dir) =>
        refImages().map((img) => {
          const p = path.join(dir, img.name);
          fs.writeFileSync(p, Buffer.from(img.b64, "base64"));
          return p;
        });

      if (provider === "agy") {
        // agy (Antigravity CLI) qua proxy xoay vòng tài khoản của app, chung hàng đợi với FlowFit (#48).
        const model = String(body.model || this.store.settings.aiModel || "gemini-3.8-flash-high").trim();
        try {
          const images = refImages();
          const imgNote = images.length
            ? `\n\nẢnh tham chiếu trong thư mục hiện tại, mở xem trước khi viết: ${images.map((i) => i.name).join(", ")}`
            : "";
          const prompt = `${systemPrompt}${imgNote}\n\nChỉ in ra các dòng prompt, không thêm gì khác.`;
          const text = await this._runScriptAgy({ prompt, images, model });
          const parsed = parseGeneratedLines(text);
          return this._sendJson(res, 200, { ok: true, provider: "agy", model, ...parsed });
        } catch (err) {
          return this._sendJson(res, 500, { ok: false, error: `Lỗi agy: ${err.message}` });
        }
      }

      if (provider === "claude") {
        const tmpDir = fs.mkdtempSync(path.join(require("os").tmpdir(), "embong-claude-"));
        try {
          const imgPaths = writeRefImages(tmpDir);
          const imgNote = imgPaths.length
            ? `\n\nTrước khi viết, dùng tool Read xem các ảnh tham chiếu sau (nhanvat_* = nhân vật, sanpham_* = sản phẩm):\n${imgPaths.join("\n")}`
            : "";
          const prompt = `${systemPrompt}${imgNote}\n\nChỉ in ra các dòng prompt, không thêm gì khác.`;
          const claudeBin = process.env.CLAUDE_BIN || "claude";
          const rawText = await new Promise((resolve, reject) => {
            const { execFile } = require("child_process");
            const child = execFile(
              claudeBin,
              ["-p", prompt, "--output-format", "text", "--allowedTools", "Read", "--add-dir", tmpDir],
              { cwd: tmpDir, timeout: 240000, maxBuffer: 8 * 1024 * 1024 },
              (err, stdout, stderr) => {
                if (err) return reject(new Error(String(stderr || err.message).trim().slice(0, 400)));
                resolve(String(stdout || "").trim());
              }
            );
            child.stdin && child.stdin.end();
          });
          const parsed = parseGeneratedLines(rawText);
          return this._sendJson(res, 200, { ok: true, provider: "claude", model: "Claude CLI", ...parsed });
        } catch (err) {
          return this._sendJson(res, 500, { ok: false, error: `Lỗi Claude CLI: ${err.message}` });
        } finally {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      }

      // Fallback / Muse-Spark provider
      try {
        const out = await this.engine.chatCompletion({
          prompt: systemPrompt,
          model: "muse-spark",
        });
        const parsed = parseGeneratedLines(out.text || "");
        return this._sendJson(res, 200, {
          ok: true,
          provider: "muse-spark",
          ...parsed,
        });
      } catch (err) {
        return this._sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    if (pathname === "/admin/generate" && req.method === "POST") {
      const body = await this._readJson(req);
      const mode = String(body.mode || "video").toLowerCase();
      const prompt = String(body.prompt || "").trim();
      // Redo one clip of an earlier clip-mode run: {clipIndex (1-based), threadUrl, prompt?, note?, clips}.
      const redo = body.redo && typeof body.redo === "object" ? body.redo : null;
      if (!prompt && !(redo && mode === "video")) {
        return this._sendJson(res, 400, { ok: false, error: "Prompt không được để trống" });
      }

      const refList = [];
      if (body.characterImage && body.characterImage.b64) {
        refList.push({ ...body.characterImage, role: "character" });
      }
      if (body.productImage && body.productImage.b64) {
        refList.push({ ...body.productImage, role: "product" });
      }
      if (Array.isArray(body.referenceImages)) {
        for (const r of body.referenceImages) {
          if (r && r.b64) refList.push(r);
        }
      } else if (body.referenceImage && body.referenceImage.b64) {
        refList.push(body.referenceImage);
      } else if (body.linkedImageFilename) {
        try {
          const safeName = path.basename(String(body.linkedImageFilename));
          const fullPath = path.join(this.store.mediaDir, safeName);
          if (fs.existsSync(fullPath)) {
            const buf = fs.readFileSync(fullPath);
            const ext = path.extname(safeName).toLowerCase();
            const mime =
              ext === ".jpg" || ext === ".jpeg"
                ? "image/jpeg"
                : ext === ".webp"
                ? "image/webp"
                : "image/png";
            refList.push({
              b64: buf.toString("base64"),
              mime,
              name: safeName,
              role: "reference",
            });
          }
        } catch (_err) {
          // ignore if file read fails
        }
      }

      const runGenerationPayload = async () => {
        if (mode === "image") {
          const out = await this.engine.generateImage({
            prompt,
            model: body.model || "muse-image",
            aspectRatio: body.aspectRatio || "1:1",
            quality: body.quality || "4K",
            referenceImages: refList,
            accountId: body.accountId || "",
            rowId: body.rowId || "",
          });
          return {
            ok: true,
            mode: "image",
            taskId: out.taskId,
            accountName: out.accountName,
            productTitle: out.productTitle || "",
            mediaUrl: out.images[0]?.url || "",
            filename: out.images[0]?.filename || "",
            images: out.images.map((i) => ({ url: i.url, filename: i.filename })),
          };
        }

        if (mode === "chat") {
          const out = await this.engine.chatCompletion({
            prompt,
            model: body.model || "muse-spark",
          });
          return {
            ok: true,
            mode: "chat",
            taskId: out.taskId,
            text: out.text,
          };
        }

        const videoResult = (out) => ({
          ok: true,
          mode: "video",
          taskId: out.taskId,
          accountName: out.accountName,
          productTitle: out.productTitle || "",
          threadUrl: out.threadUrl || "",
          mediaUrl: out.video?.url || "",
          filename: out.video?.filename || "",
          video: { url: out.video?.url, filename: out.video?.filename },
          clips: Array.isArray(out.clips) ? out.clips.map((c) => ({ url: c.url, filename: c.filename })) : [],
        });

        if (redo) {
          return videoResult(
            await this.engine.redoClip({
              clipIndex: redo.clipIndex,
              threadUrl: String(redo.threadUrl || ""),
              prompt: String(redo.prompt || "").trim(),
              note: String(redo.note || "").trim(),
              clips: Array.isArray(redo.clips) ? redo.clips : [],
              referenceImages: refList,
              accountId: body.accountId || "",
              aspectRatio: body.aspectRatio || "9:16",
              duration: body.duration || "",
              quality: body.quality || "4K",
              audioMode: body.audioMode || "",
            })
          );
        }

        const out = await this.engine.generateVideo({
          prompt,
          model: body.model || "muse-video",
          aspectRatio: body.aspectRatio || "9:16",
          duration: body.duration || "20s",
          quality: body.quality || "4K",
          referenceImages: refList,
          accountId: body.accountId || "",
          rowId: body.rowId || "",
          audioMode: body.audioMode || "",
          dialogue: body.dialogue || "",
          museStitch: body.museStitch !== false,
          clips: Array.isArray(body.clips) ? body.clips : null,
        });
        return videoResult(out);
      };

      if (body.async) {
        const jobId = `job_${crypto.randomBytes(6).toString("hex")}`;
        const jobRecord = {
          jobId,
          rowId: body.rowId || "",
          status: "running",
          createdAt: Date.now(),
          result: null,
          error: null,
        };
        this.asyncJobs.set(jobId, jobRecord);

        runGenerationPayload()
          .then((resultData) => {
            jobRecord.status = "done";
            jobRecord.result = resultData;
          })
          .catch((err) => {
            jobRecord.status = "error";
            jobRecord.error = err.message || "Lỗi tạo video";
          })
          .finally(() => {
            setTimeout(() => {
              this.asyncJobs.delete(jobId);
            }, 2 * 60 * 60 * 1000);
          });

        return this._sendJson(res, 200, {
          ok: true,
          async: true,
          jobId,
        });
      }

      try {
        const payload = await runGenerationPayload();
        return this._sendJson(res, 200, payload);
      } catch (err) {
        return this._sendJson(res, 500, { ok: false, error: err.message });
      }
    }

    const genJobMatch = pathname.match(/^\/admin\/generate\/job\/([^/]+)$/);
    if (genJobMatch && req.method === "GET") {
      const job = this.asyncJobs.get(genJobMatch[1]);
      if (!job) {
        return this._sendJson(res, 404, { ok: false, error: "Job not found" });
      }
      let progress = job.status === "done" ? 100 : 0;
      let progressText = "";
      if (job.status === "running" && job.rowId) {
        // Store không có listActiveTasks (gọi là lỗi 500 lúc đang chạy): lấy các task đang chạy từ listTasks
        const activeTask = (this.store.listTasks(200) || []).filter((t) => t.status === "running").find(
          (t) => t.row_id === job.rowId
        );
        if (activeTask) {
          progress = Number(activeTask.progress || 0);
          progressText = String(activeTask.progress_text || "");
        }
      }
      return this._sendJson(res, 200, {
        ok: true,
        jobId: job.jobId,
        status: job.status,
        progress,
        progress_text: progressText,
        result: job.result,
        error: job.error,
      });
    }

    if (pathname === "/admin/extension.zip" && req.method === "GET") {
      const extDir = path.join(this.rootDir, "extension");
      const files = [];
      if (fs.existsSync(extDir)) {
        for (const f of fs.readdirSync(extDir)) {
          const fp = path.join(extDir, f);
          if (!fs.statSync(fp).isFile()) continue;
          let content = fs.readFileSync(fp);
          if (f === "popup.js") {
            let txt = content.toString("utf-8");
            txt = txt.replace(/http:\/\/localhost:8638/g, this.baseUrl);
            content = Buffer.from(txt, "utf-8");
          }
          files.push({ name: `muse-cookie-grabber/${f}`, data: content });
        }
      }
      const zipBuf = buildZipBuffer(files);
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="embongai-muse-cookie-extension.zip"',
        "Content-Length": zipBuf.length,
      });
      res.end(zipBuf);
      return;
    }

    if (pathname === "/admin/tampermonkey.user.js" && req.method === "GET") {
      const script = `// ==UserScript==
// @name         EM BÔNG AI · Muse.ai Cookie Sync
// @namespace    https://embongai.local/
// @version      1.0.0
// @description  Đồng bộ Cookie Muse.ai 1-Click về EM BÔNG AI Muse Studio
// @match        https://muse.ai/*
// @grant        GM_xmlhttpRequest
// ==/UserScript==

(function() {
  'use strict';
  const SERVER = ${JSON.stringify(this.baseUrl)};
  const btn = document.createElement('button');
  btn.textContent = '🌱 Đồng bộ về EM BÔNG AI';
  btn.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:999999;background:#12bd86;color:#fff;border:none;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer;box-shadow:0 8px 24px rgba(4,154,108,0.35);font-family:sans-serif;';
  btn.onclick = () => {
    GM_xmlhttpRequest({
      method: 'POST',
      url: SERVER + '/admin/accounts',
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ name: document.title || 'Muse Web', cookies: document.cookie }),
      onload: (r) => alert('Đã gửi Cookie về EM BÔNG AI Studio! (' + r.status + ')'),
      onerror: () => alert('Không kết nối được EM BÔNG AI Studio tại ' + SERVER)
    });
  };
  document.body.appendChild(btn);
})();
`;
      res.writeHead(200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Content-Disposition": 'attachment; filename="embongai-muse.user.js"',
      });
      res.end(script);
      return;
    }

    // ==================== OPENAI V1 API ====================
    if (pathname.startsWith("/v1/")) {
      if (!this._checkApiKey(req)) {
        return this._sendJson(res, 401, {
          error: { message: "Invalid API Key", type: "authentication_error" },
        });
      }
    }

    if (pathname === "/v1/models" && req.method === "GET") {
      const now = Math.floor(Date.now() / 1000);
      const modelIds = [
        "muse-spark",
        "muse-image",
        "muse-video",
        "muse-code",
        "gpt-4o",
        "gpt-4o-mini",
        "claude-sonnet-4-20250514",
        "dall-e-3",
        "gpt-image-1",
        "sora",
        "veo-3",
      ];
      return this._sendJson(res, 200, {
        object: "list",
        data: modelIds.map((id) => ({
          id,
          object: "model",
          created: now,
          owned_by: "em-bong-ai-muse",
        })),
      });
    }

    if (pathname === "/v1/chat/completions" && req.method === "POST") {
      const body = await this._readJson(req);
      const model = body.model || "muse-spark";
      const stream = Boolean(body.stream);
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const prompt = messages
        .map((m) => {
          if (typeof m.content === "string") return m.content;
          if (Array.isArray(m.content)) {
            return m.content
              .map((part) => (typeof part === "string" ? part : part.text || ""))
              .join("\n");
          }
          return "";
        })
        .filter(Boolean)
        .join("\n\n");

      const resolved = resolveModel(model);
      const chatId = "chatcmpl-" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
      const created = Math.floor(Date.now() / 1000);

      try {
        if (resolved.type === "image") {
          const imgOut = await this.engine.generateImage({ prompt, model });
          const md = imgOut.images
            .map((img) => `![Generated Image](${this.baseUrl}${img.url})`)
            .join("\n\n");
          return this._sendChatResponse(res, { chatId, created, model, text: md, stream });
        }

        if (resolved.type === "video") {
          const vidOut = await this.engine.generateVideo({ prompt, model });
          const fullUrl = `${this.baseUrl}${vidOut.video.url}`;
          const md = `[🎬 Tải Video (${vidOut.video.filename})](${fullUrl})\n\n<video controls src="${fullUrl}" width="480"></video>`;
          return this._sendChatResponse(res, { chatId, created, model, text: md, stream });
        }

        if (stream) {
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
            "Access-Control-Allow-Origin": "*",
          });

          const roleChunk = {
            id: chatId,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
          };
          res.write(`data: ${JSON.stringify(roleChunk)}\n\n`);

          await this.engine.chatCompletion({
            prompt,
            model,
            onDelta: (delta) => {
              const chunk = {
                id: chatId,
                object: "chat.completion.chunk",
                created,
                model,
                choices: [{ index: 0, delta: { content: delta }, finish_reason: null }],
              };
              res.write(`data: ${JSON.stringify(chunk)}\n\n`);
            },
          });

          const stopChunk = {
            id: chatId,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          };
          res.write(`data: ${JSON.stringify(stopChunk)}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }

        const out = await this.engine.chatCompletion({ prompt, model });
        return this._sendChatResponse(res, {
          chatId,
          created,
          model,
          text: out.text,
          stream: false,
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    if (pathname === "/v1/responses" && req.method === "POST") {
      const body = await this._readJson(req);
      const model = body.model || "muse-spark";
      let prompt = "";
      if (typeof body.input === "string") {
        prompt = body.input;
      } else if (Array.isArray(body.input)) {
        prompt = body.input
          .map((item) => {
            if (typeof item === "string") return item;
            if (typeof item.content === "string") return item.content;
            if (Array.isArray(item.content)) {
              return item.content.map((c) => c.text || "").join("\n");
            }
            return "";
          })
          .filter(Boolean)
          .join("\n\n");
      }

      try {
        const out = await this.engine.chatCompletion({ prompt, model });
        const respId = "resp_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
        return this._sendJson(res, 200, {
          id: respId,
          object: "response",
          created_at: Math.floor(Date.now() / 1000),
          status: "completed",
          model,
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: out.text }],
            },
          ],
          output_text: out.text,
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    if (pathname === "/v1/images/generations" && req.method === "POST") {
      const body = await this._readJson(req);
      const prompt = body.prompt || "";
      const responseFormat = body.response_format || "url";
      try {
        const out = await this.engine.generateImage({
          prompt,
          model: body.model || "muse-image",
          aspectRatio: body.aspect_ratio || "",
        });
        return this._sendJson(res, 200, {
          created: Math.floor(Date.now() / 1000),
          data: out.images.map((img) =>
            responseFormat === "b64_json"
              ? { b64_json: img.b64, revised_prompt: prompt }
              : { url: `${this.baseUrl}${img.url}`, revised_prompt: prompt }
          ),
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    if (pathname === "/v1/images/edits" && req.method === "POST") {
      const ct = String(req.headers["content-type"] || "");
      let prompt = "";
      let model = "muse-image";
      let responseFormat = "url";
      let aspectRatio = ""; // #156: tab Tạo ảnh gửi tỉ lệ; không gửi thì engine giữ mặc định
      const referenceImages = [];

      if (ct.includes("multipart/form-data")) {
        const boundaryMatch = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
        const boundary = boundaryMatch ? boundaryMatch[1] || boundaryMatch[2] : "";
        const buf = await this._readBodyBuffer(req);
        const { fields, files } = parseMultipart(buf, boundary);
        prompt = fields.prompt || "";
        model = fields.model || "muse-image";
        responseFormat = fields.response_format || "url";
        aspectRatio = fields.aspect_ratio || "";
        for (const f of files) {
          referenceImages.push({ b64: f.b64, mime: f.mime, name: f.filename });
        }
      } else {
        const body = await this._readJson(req);
        prompt = body.prompt || "";
        model = body.model || "muse-image";
        responseFormat = body.response_format || "url";
        aspectRatio = body.aspect_ratio || "";
        if (Array.isArray(body.images)) {
          for (const item of body.images) {
            if (typeof item === "string") {
              const b64 = item.includes(",") ? item.split(",")[1] : item;
              referenceImages.push({ b64, mime: "image/png", name: "ref.png" });
            } else if (item && item.b64) {
              referenceImages.push(item);
            }
          }
        }
      }

      try {
        const out = await this.engine.generateImage({
          prompt,
          model,
          referenceImages,
          ...(aspectRatio ? { aspectRatio } : {}),
        });
        return this._sendJson(res, 200, {
          created: Math.floor(Date.now() / 1000),
          data: out.images.map((img) =>
            responseFormat === "b64_json"
              ? { b64_json: img.b64, revised_prompt: prompt }
              : { url: `${this.baseUrl}${img.url}`, revised_prompt: prompt }
          ),
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    if (pathname === "/v1/images/tasks" && req.method === "POST") {
      const body = await this._readJson(req);
      const prompt = body.prompt || "";
      const model = body.model || "muse-image";
      const placeholder = this.store.createTask("image_async", prompt, model);

      this.engine
        .generateImage({
          prompt,
          model,
          aspectRatio: body.aspect_ratio || "",
        })
        .then((out) => {
          this.store.finishTask(placeholder.id, {
            data: out.images.map((i) => ({ url: `${this.baseUrl}${i.url}` })),
          });
        })
        .catch((err) => {
          this.store.finishTask(placeholder.id, null, err.message);
        });

      return this._sendJson(res, 200, {
        id: placeholder.id,
        status: "running",
        created_at: placeholder.created_at,
      });
    }

    const imgTaskMatch = pathname.match(/^\/v1\/images\/tasks\/([^/]+)$/);
    if (imgTaskMatch && req.method === "GET") {
      const t = this.store.getTask(imgTaskMatch[1]);
      if (!t) return this._sendJson(res, 404, { error: "Task not found" });
      return this._sendJson(res, 200, t);
    }

    if (pathname === "/v1/videos" && req.method === "POST") {
      const ct = String(req.headers["content-type"] || "");
      let prompt = "";
      let model = "muse-video";
      let aspectRatio = "9:16";
      let duration = "5s";
      let referenceImage = null;
      let asyncMode = false;

      if (ct.includes("multipart/form-data")) {
        const boundaryMatch = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
        const boundary = boundaryMatch ? boundaryMatch[1] || boundaryMatch[2] : "";
        const buf = await this._readBodyBuffer(req);
        const { fields, files } = parseMultipart(buf, boundary);
        prompt = fields.prompt || "";
        model = fields.model || "muse-video";
        aspectRatio = fields.aspect_ratio || fields.size || "9:16";
        duration = fields.duration || "5s";
        asyncMode = fields.async === "true";
        if (files.length > 0) {
          referenceImage = {
            b64: files[0].b64,
            mime: files[0].mime,
            name: files[0].filename,
          };
        }
      } else {
        const body = await this._readJson(req);
        prompt = body.prompt || "";
        model = body.model || "muse-video";
        aspectRatio = body.aspect_ratio || body.size || "9:16";
        duration = body.duration || "5s";
        asyncMode = Boolean(body.async);
        if (body.input_reference) {
          const b64 = String(body.input_reference).includes(",")
            ? String(body.input_reference).split(",")[1]
            : String(body.input_reference);
          referenceImage = { b64, mime: "image/png", name: "first_frame.png" };
        }
      }

      if (asyncMode) {
        const placeholder = this.store.createTask("video_async", prompt, model);
        this.engine
          .generateVideo({ prompt, model, aspectRatio, duration, referenceImage })
          .then((out) => {
            this.store.finishTask(placeholder.id, {
              url: `${this.baseUrl}${out.video.url}`,
              filename: out.video.filename,
            });
          })
          .catch((err) => {
            this.store.finishTask(placeholder.id, null, err.message);
          });

        return this._sendJson(res, 200, {
          id: placeholder.id,
          object: "video",
          status: "in_progress",
          created_at: placeholder.created_at,
        });
      }

      try {
        const out = await this.engine.generateVideo({
          prompt,
          model,
          aspectRatio,
          duration,
          referenceImage,
        });
        return this._sendJson(res, 200, {
          id: out.taskId,
          object: "video",
          status: "completed",
          created_at: Math.floor(Date.now() / 1000),
          url: `${this.baseUrl}${out.video.url}`,
          data: [{ url: `${this.baseUrl}${out.video.url}` }],
        });
      } catch (err) {
        return this._sendJson(res, 500, {
          error: { message: err.message, type: "api_error" },
        });
      }
    }

    const vidTaskMatch = pathname.match(/^\/v1\/videos\/([^/]+)$/);
    if (vidTaskMatch && req.method === "GET") {
      const t = this.store.getTask(vidTaskMatch[1]);
      if (!t) return this._sendJson(res, 404, { error: "Video task not found" });
      return this._sendJson(res, 200, {
        id: t.id,
        object: "video",
        status:
          t.status === "succeeded"
            ? "completed"
            : t.status === "failed"
            ? "failed"
            : "in_progress",
        url: t.result?.url || (t.result?.video?.url ? `${this.baseUrl}${t.result.video.url}` : null),
        error: t.error || null,
      });
    }

    return this._sendJson(res, 404, { error: `Not found: ${pathname}` });
  }

  _sendChatResponse(res, { chatId, created, model, text, stream }) {
    if (stream) {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": "*",
      });
      const chunk1 = {
        id: chatId,
        object: "chat.completion.chunk",
        created,
        model,
        choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }],
      };
      const chunk2 = {
        id: chatId,
        object: "chat.completion.chunk",
        created,
        model,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      };
      res.write(`data: ${JSON.stringify(chunk1)}\n\n`);
      res.write(`data: ${JSON.stringify(chunk2)}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    this._sendJson(res, 200, {
      id: chatId,
      object: "chat.completion",
      created,
      model,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: text },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 20, completion_tokens: 80, total_tokens: 100 },
    });
  }
}

module.exports = {
  MuseServer,
  buildZipBuffer,
  flowfitHeaders,
};
