"use strict";

// Dịch vụ FlowFit (Python): bật uvicorn cùng app, tắt cả nhóm tiến trình khi dừng.
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function ping(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: "/api/status", timeout: 1000 }, (res) => {
      res.resume();
      resolve(res.statusCode < 500);
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => req.destroy());
  });
}

function killGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch (_err) {
    // nhóm tiến trình đã tắt
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (_err) {
    return false;
  }
}

// PID có đúng là `uvicorn server:app` chạy trong thư mục flowfitDir này không (Linux /proc)
function isOurUvicorn(pid, flowfitDir) {
  try {
    const argv = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
    if (!argv.includes("uvicorn") || !argv.includes("server:app")) return false;
    return fs.realpathSync(`/proc/${pid}/cwd`) === fs.realpathSync(flowfitDir);
  } catch (_err) {
    return false;
  }
}

class FlowfitService {
  constructor({ flowfitDir, dataDir, log = () => {}, readyTimeoutMs = 60000, museUrl = null }) {
    this.flowfitDir = flowfitDir;
    this.museUrl = museUrl;
    this.dataDir = dataDir;
    this.log = log;
    this.readyTimeoutMs = readyTimeoutMs;
    this.child = null;
    this.port = null;
    this.running = false;
    this.stopped = false;
    this.pidFile = path.join(dataDir, "flowfit.pid");
    this._killOnExit = () => this.child && killGroup(this.child.pid, "SIGKILL");
  }

  // uvicorn mồ côi từ lần app chết đột ngột trước: tắt cả nhóm trước khi bật mới
  async _reapStale() {
    let pid;
    try {
      pid = Number(fs.readFileSync(this.pidFile, "utf8").trim());
    } catch (_err) {
      return;
    }
    if (pid > 0 && isOurUvicorn(pid, this.flowfitDir)) {
      this.log(`FlowFit: tắt dịch vụ Python cũ còn sót (PID ${pid})`, "warn");
      killGroup(pid, "SIGTERM");
      const deadline = Date.now() + 5000;
      while (isAlive(pid) && isOurUvicorn(pid, this.flowfitDir) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
      }
      killGroup(pid, "SIGKILL");
    }
    fs.rmSync(this.pidFile, { force: true });
  }

  _clearPidFile(pid) {
    try {
      if (fs.readFileSync(this.pidFile, "utf8").trim() === String(pid)) fs.rmSync(this.pidFile, { force: true });
    } catch (_err) {
      // không có pidfile
    }
  }

  status() {
    return { running: this.running, port: this.running ? this.port : null };
  }

  async start() {
    if (this.child) return this.running;
    const python = path.join(this.flowfitDir, ".venv", "bin", "python");
    if (!fs.existsSync(python)) {
      this.log(`FlowFit: không thấy ${python}, bỏ qua dịch vụ Python`, "warn");
      return false;
    }
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.stopped = false;
    await this._reapStale();
    this.port = await freePort();
    if (this.stopped) return false;
    const child = spawn(python, ["-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", String(this.port)], {
      cwd: this.flowfitDir,
      env: { ...process.env, KOL_DATA_DIR: this.dataDir, CLOUD_CODE_URL: "http://127.0.0.1:18639", AGYXT_BIN: "agy", FLOWFIT_PARENT_PID: String(process.pid), ...(this.museUrl ? { FLOWFIT_MUSE_URL: this.museUrl() } : {}) },
      detached: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    this.child = child;
    if (child.pid) fs.writeFileSync(this.pidFile, String(child.pid));
    process.on("exit", this._killOnExit);
    let stderr = "";
    child.stderr.on("data", (c) => (stderr = (stderr + c).slice(-2000)));
    // spawn lỗi (EACCES, ENOENT…) chỉ phát `error`, không phát `exit`: cả hai đều coi là đã dừng
    child.gone = new Promise((resolve) => {
      const done = (why) => {
        this._clearPidFile(child.pid);
        if (this.child === child) {
          this.child = null;
          this.running = false;
          process.removeListener("exit", this._killOnExit);
          this.log(`FlowFit: dịch vụ Python đã dừng (${why}) ${stderr.trim().split("\n").pop() || ""}`.trim(), "warn");
        }
        resolve();
      };
      child.on("error", (err) => {
        this.log(`FlowFit: không chạy được Python: ${err.message}`, "error");
        if (child.pid === undefined) done(err.code || "error");
      });
      child.on("exit", (code, signal) => done(signal || code));
    });

    const deadline = Date.now() + this.readyTimeoutMs;
    while (this.child === child && Date.now() < deadline) {
      if (await ping(this.port)) {
        this.running = true;
        this.log(`FlowFit: dịch vụ Python chạy ở cổng ${this.port}`);
        return true;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (this.child === child) {
      this.log(`FlowFit: Python không phản hồi sau ${this.readyTimeoutMs / 1000}s, tắt dịch vụ`, "error");
      await this.stop();
    }
    return false;
  }

  async stop() {
    this.stopped = true;
    const child = this.child;
    if (!child) return;
    killGroup(child.pid, "SIGTERM");
    const timer = setTimeout(() => killGroup(child.pid, "SIGKILL"), 5000);
    await child.gone;
    clearTimeout(timer);
    // tiến trình con của Python (agy, ffmpeg…) cùng nhóm: dọn nốt
    killGroup(child.pid, "SIGKILL");
  }
}

module.exports = { FlowfitService };
