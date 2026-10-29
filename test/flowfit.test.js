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
      "    return {'from': 'python', 'data': os.environ['KOL_DATA_DIR'], 'cc': os.environ['CLOUD_CODE_URL'], 'agy': os.environ['AGYXT_BIN'], 'muse': os.environ['FLOWFIT_MUSE_URL']}",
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
      muse: base, // #156: tạo ảnh bằng Muse gọi ngược engine của chính server này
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

// --- #57: dọn uvicorn mồ côi ---
const REAL_FLOWFIT = path.resolve(__dirname, "..", "flowfit");
const FLOWFIT_JS = path.resolve(__dirname, "..", "src", "flowfit.js");

function fakeFlowfit() {
  const dir = tmp("flowfit-orphan-");
  fs.mkdirSync(path.join(dir, ".venv", "bin"), { recursive: true });
  fs.symlinkSync(python, path.join(dir, ".venv", "bin", "python"));
  fs.writeFileSync(
    path.join(dir, "server.py"),
    [
      "import asyncio, sys",
      `sys.path.insert(0, ${JSON.stringify(REAL_FLOWFIT)})`,
      "from contextlib import asynccontextmanager",
      "from fastapi import FastAPI",
      "from parent_watch import watch_parent",
      "@asynccontextmanager",
      "async def lifespan(app):",
      "    task = asyncio.create_task(watch_parent())",
      "    yield",
      "    task.cancel()",
      "app = FastAPI(lifespan=lifespan)",
      "@app.get('/api/status')",
      "async def status():",
      "    return {}",
      "",
    ].join("\n")
  );
  return dir;
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (_err) {
    return false;
  }
}

function uvicornsIn(dir) {
  const out = spawnSync("pgrep", ["-f", "uvicorn server:app"]).stdout.toString().split("\n").filter(Boolean);
  return out.map(Number).filter((pid) => {
    try {
      return fs.realpathSync(`/proc/${pid}/cwd`) === fs.realpathSync(dir);
    } catch (_err) {
      return false;
    }
  });
}

async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return fn();
}

const skipPy = !python && "python3 thiếu uvicorn/fastapi";

test("cha bị SIGKILL: uvicorn tự thoát trong ≤10 giây", { timeout: 40000, skip: skipPy }, async () => {
  const dir = fakeFlowfit();
  const dataDir = tmp("flowfit-data-");
  const script = [
    `const { FlowfitService } = require(${JSON.stringify(FLOWFIT_JS)});`,
    `const svc = new FlowfitService({ flowfitDir: ${JSON.stringify(dir)}, dataDir: ${JSON.stringify(dataDir)} });`,
    "svc.start().then((ok) => { console.log(ok ? 'PID ' + svc.child.pid : 'FAIL'); setInterval(() => {}, 1000); });",
  ].join("\n");
  const { spawn } = require("child_process");
  const parent = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "inherit"] });
  let pid = 0;
  try {
    const line = await new Promise((resolve) => {
      let buf = "";
      parent.stdout.on("data", (c) => {
        buf += c;
        if (buf.includes("\n")) resolve(buf.trim());
      });
      parent.on("exit", () => resolve(buf.trim()));
    });
    const m = /^PID (\d+)$/.exec(line);
    assert.ok(m, `cha giả không bật được uvicorn: ${line}`);
    pid = Number(m[1]);
    assert.ok(alive(pid));
    parent.kill("SIGKILL");
    const t0 = Date.now();
    const gone = await waitFor(() => uvicornsIn(dir).length === 0, 10000);
    assert.ok(gone, "uvicorn còn sống sau 10 giây");
    assert.ok(Date.now() - t0 <= 10500);
  } finally {
    parent.kill("SIGKILL");
    if (pid && uvicornsIn(dir).length) process.kill(-pid, "SIGKILL");
  }
});

test("pidfile trỏ uvicorn cũ: start mới kill nó, chỉ còn 1 tiến trình", { timeout: 40000, skip: skipPy }, async () => {
  const { FlowfitService } = require("../src/flowfit");
  const dir = fakeFlowfit();
  const dataDir = tmp("flowfit-data-");
  const old = new FlowfitService({ flowfitDir: dir, dataDir });
  const svc = new FlowfitService({ flowfitDir: dir, dataDir });
  try {
    assert.strictEqual(await old.start(), true);
    const oldPid = old.child.pid;
    assert.strictEqual(fs.readFileSync(path.join(dataDir, "flowfit.pid"), "utf8").trim(), String(oldPid));
    assert.strictEqual(await svc.start(), true);
    assert.ok(await waitFor(() => uvicornsIn(dir).length === 1, 3000), `còn ${uvicornsIn(dir).length} uvicorn`);
    assert.deepStrictEqual(uvicornsIn(dir), [svc.child.pid]);
    assert.strictEqual(fs.readFileSync(path.join(dataDir, "flowfit.pid"), "utf8").trim(), String(svc.child.pid));
  } finally {
    await old.stop();
    await svc.stop();
  }
  assert.strictEqual(fs.existsSync(path.join(dataDir, "flowfit.pid")), false);
});

test("pidfile trỏ tiến trình khác (không phải uvicorn): không bị kill", { timeout: 40000, skip: skipPy }, async () => {
  const { FlowfitService } = require("../src/flowfit");
  const { spawn } = require("child_process");
  const dir = fakeFlowfit();
  const dataDir = tmp("flowfit-data-");
  const other = spawn("sleep", ["60"], { detached: true, stdio: "ignore" });
  fs.writeFileSync(path.join(dataDir, "flowfit.pid"), String(other.pid));
  const svc = new FlowfitService({ flowfitDir: dir, dataDir });
  try {
    assert.strictEqual(await svc.start(), true);
    assert.ok(alive(other.pid), "tiến trình khác bị kill nhầm");
  } finally {
    await svc.stop();
    other.kill("SIGKILL");
  }
});

test("pidfile trỏ uvicorn server:app của thư mục KHÁC: không bị kill", { timeout: 40000, skip: skipPy }, async () => {
  const { FlowfitService } = require("../src/flowfit");
  const otherDir = fakeFlowfit();
  const dir = fakeFlowfit();
  const otherData = tmp("flowfit-data-");
  const dataDir = tmp("flowfit-data-");
  const other = new FlowfitService({ flowfitDir: otherDir, dataDir: otherData });
  const svc = new FlowfitService({ flowfitDir: dir, dataDir });
  try {
    assert.strictEqual(await other.start(), true);
    const otherPid = other.child.pid;
    fs.writeFileSync(path.join(dataDir, "flowfit.pid"), String(otherPid));
    assert.strictEqual(await svc.start(), true);
    assert.ok(alive(otherPid), "uvicorn của thư mục khác bị kill nhầm");
    assert.deepStrictEqual(uvicornsIn(otherDir), [otherPid]);
    assert.deepStrictEqual(uvicornsIn(dir), [svc.child.pid]);
  } finally {
    await other.stop();
    await svc.stop();
  }
});

// --- #76: SSE qua cổng Node không bị gom đệm ---
test("/flowfit/* chuyển tiếp text/event-stream ngay, không chờ hết luồng", { timeout: 30000, skip: skipPy }, async () => {
  const dir = tmp("flowfit-sse-");
  fs.mkdirSync(path.join(dir, ".venv", "bin"), { recursive: true });
  fs.symlinkSync(python, path.join(dir, ".venv", "bin", "python"));
  fs.writeFileSync(
    path.join(dir, "server.py"),
    [
      "import asyncio",
      "from fastapi import FastAPI",
      "from fastapi.responses import StreamingResponse",
      "app = FastAPI()",
      "@app.get('/api/status')",
      "async def status():",
      "    return {}",
      "async def events():",
      "    yield 'id: 1\\nevent: op\\ndata: {\"rev\": 1}\\n\\n'",
      "    await asyncio.sleep(3)",
      "    yield 'id: 2\\nevent: done\\ndata: {}\\n\\n'",
      "@app.get('/api/sse')",
      "async def sse():",
      "    return StreamingResponse(events(), media_type='text/event-stream')",
      "",
    ].join("\n")
  );
  const srv = newServer(dir);
  const base = await srv.start();
  try {
    assert.strictEqual(await srv.flowfitReady, true);
    const t0 = Date.now();
    const r = await fetch(`${base}/flowfit/api/sse`);
    assert.match(r.headers.get("content-type"), /^text\/event-stream/);
    const reader = r.body.getReader();
    const { value } = await reader.read();
    const ms = Date.now() - t0;
    assert.match(Buffer.from(value).toString(), /event: op/);
    assert.ok(ms < 1000, `sự kiện đầu tới sau ${ms} ms`);
    await reader.cancel();
  } finally {
    await srv.stop();
  }
});

// #156: tab Tạo ảnh chọn Muse → FlowFit gọi /v1/images/edits (JSON) kèm tỉ lệ + ảnh tham chiếu. Engine giả, không Muse thật.
test("/v1/images/edits nhận aspect_ratio + ảnh tham chiếu theo thứ tự, trả url ảnh", async () => {
  const calls = [];
  const fake = {
    ...engine,
    generateImage: async (opts) => {
      calls.push(opts);
      return { taskId: "t1", accountName: "a", images: [{ url: "/v1/media/muse_1.png", filename: "muse_1.png" }] };
    },
  };
  const srv = new MuseServer({ rootDir: path.resolve(__dirname, ".."), dataDir: tmp("muse-edits-"), port: 0, engine: fake });
  const base = await srv.start();
  try {
    const images = [
      { b64: "AAA=", mime: "image/jpeg", name: "ref-1.jpg" },
      { b64: "BBB=", mime: "image/png", name: "ref-2.png" },
    ];
    const r = await fetch(`${base}/v1/images/edits`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "muse-image", prompt: "Reference image 1 = character.", aspect_ratio: "4:5", images, response_format: "url" }),
    });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual((await r.json()).data, [{ url: `${base}/v1/media/muse_1.png`, revised_prompt: "Reference image 1 = character." }]);
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(
      { prompt: calls[0].prompt, model: calls[0].model, aspectRatio: calls[0].aspectRatio, refs: calls[0].referenceImages },
      { prompt: "Reference image 1 = character.", model: "muse-image", aspectRatio: "4:5", refs: images }
    );
    // không gửi tỉ lệ thì giữ mặc định của engine như trước
    await fetch(`${base}/v1/images/edits`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: "x" }) });
    assert.ok(!("aspectRatio" in calls[1]));
  } finally {
    await srv.stop();
  }
});
