const test = require("node:test");
const assert = require("node:assert");
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { MuseServer } = require("../src/server");

const engine = { startKeepaliveLoop() {}, keepaliveTimer: null, isChromeAlive: async () => false, log() {}, getLogs: () => [] };

function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function newServer(flowfitDir, dataDir = tmp("flowfit-data-")) {
  return new MuseServer({ rootDir: path.resolve(__dirname, ".."), dataDir, port: 0, engine, flowfit: { flowfitDir } });
}

function uvicornAlive(marker) {
  return spawnSync("pgrep", ["-f", marker]).status === 0;
}

const python = (() => {
  try {
    return execFileSync("python3", ["-c", "import sys, uvicorn, fastapi; print(sys.executable)"]).toString().trim();
  } catch (_err) {
    return "";
  }
})();

test("thiếu .venv: flowfit.running=false, API cũ vẫn 200", { timeout: 30000 }, async () => {
  const srv = newServer(tmp("flowfit-empty-"));
  const base = await srv.start();
  try {
    await srv.flowfitReady;
    const status = await (await fetch(`${base}/admin/status`)).json();
    assert.deepStrictEqual(status.flowfit, { running: false, port: null });
    assert.strictEqual((await fetch(`${base}/admin/settings`)).status, 200);
    assert.strictEqual((await fetch(`${base}/admin/logs`)).status, 200);
    assert.strictEqual((await fetch(`${base}/flowfit/api/status`)).status, 503);
  } finally {
    await srv.stop();
  }
});

test("có .venv: /flowfit/* chuyển sang Python, dừng server thì tắt uvicorn", { timeout: 30000, skip: !python && "python3 thiếu uvicorn/fastapi" }, async () => {
  const dir = tmp("flowfit-svc-");
  fs.mkdirSync(path.join(dir, ".venv", "bin"), { recursive: true });
  fs.symlinkSync(python, path.join(dir, ".venv", "bin", "python"));
  fs.writeFileSync(
    path.join(dir, "server.py"),
    [
      "import os",
      "from fastapi import FastAPI, Request",
      "from fastapi.responses import StreamingResponse",
      "app = FastAPI()",
      "@app.get('/api/status')",
      "async def status():",
      "    return {'from': 'python', 'data': os.environ['KOL_DATA_DIR'], 'cc': os.environ['CLOUD_CODE_URL'], 'agy': os.environ['AGYXT_BIN']}",
      "@app.post('/api/echo')",
      "async def echo(request: Request):",
      "    return {'method': request.method, 'body': (await request.body()).decode(), 'x': request.headers.get('x-test'), 'q': request.query_params.get('q')}",
      "@app.get('/api/stream')",
      "async def stream():",
      "    return StreamingResponse(iter([b'a', b'b', b'c']), media_type='text/plain')",
      "",
    ].join("\n")
  );
  const dataDir = tmp("flowfit-data-");
  const srv = newServer(dir, dataDir);
  const base = await srv.start();
  try {
    await srv.flowfitReady;
    const status = await (await fetch(`${base}/admin/status`)).json();
    assert.strictEqual(status.flowfit.running, true);
    assert.ok(status.flowfit.port > 0);
    assert.ok(uvicornAlive(`uvicorn server:app --host 127.0.0.1 --port ${status.flowfit.port}`));

    const r = await fetch(`${base}/flowfit/api/status`);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(await r.json(), {
      from: "python",
      data: path.join(dataDir, "flowfit"),
      cc: "http://127.0.0.1:18639",
      agy: "agy",
    });

    const e = await fetch(`${base}/flowfit/api/echo?q=1`, { method: "POST", body: "xin chào", headers: { "x-test": "ok" } });
    assert.deepStrictEqual(await e.json(), { method: "POST", body: "xin chào", x: "ok", q: "1" });
    assert.strictEqual(await (await fetch(`${base}/flowfit/api/stream`)).text(), "abc");

    await srv.stop();
    assert.strictEqual(uvicornAlive(`uvicorn server:app --host 127.0.0.1 --port ${status.flowfit.port}`), false);
  } finally {
    await srv.stop();
  }
});

test(".venv/bin/python không chạy được: start() trả false, stop() xong ngay", { timeout: 10000 }, async () => {
  const { FlowfitService } = require("../src/flowfit");
  const dir = tmp("flowfit-noexec-");
  fs.mkdirSync(path.join(dir, ".venv", "bin"), { recursive: true });
  const py = path.join(dir, ".venv", "bin", "python");
  fs.writeFileSync(py, "#!/bin/sh\n");
  fs.chmodSync(py, 0o644);
  const logs = [];
  const svc = new FlowfitService({ flowfitDir: dir, dataDir: tmp("flowfit-data-"), readyTimeoutMs: 3000, log: (m) => logs.push(m) });
  assert.strictEqual(await svc.start(), false);
  assert.deepStrictEqual(svc.status(), { running: false, port: null });
  assert.ok(logs.some((m) => m.includes("không chạy được Python")));
  await svc.stop();
});
