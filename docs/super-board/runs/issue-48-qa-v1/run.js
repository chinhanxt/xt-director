// Cross-process: real Node MuseServer -> real FlowFit uvicorn (fake agy). Script + storyboard sent together.
const fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");
const wt = process.argv[2], work = process.argv[3];
const { Store } = require(path.join(wt, "src/store"));
const { MuseServer } = require(path.join(wt, "src/server"));
const port = 18000 + Math.floor(Math.random() * 1000);
(async () => {
  const data = path.join(work, "ffdata"); fs.mkdirSync(path.join(data, "uploads"), { recursive: true });
  fs.writeFileSync(path.join(data, "uploads/kol.jpg"), "kol"); fs.writeFileSync(path.join(data, "uploads/dress.jpg"), "dress");
  const ff = spawn(path.join(wt, "flowfit/.venv/bin/uvicorn"), ["server:app", "--host", "127.0.0.1", "--port", String(port)],
    { cwd: path.join(wt, "flowfit"), env: { ...process.env, KOL_DATA_DIR: data, AGY_BIN: path.join(__dirname, "fake_agy.py"), FAKE_AGY_DIR: work }, stdio: ["ignore", "inherit", "inherit"] });
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/status`)).ok) break; } catch {} await new Promise(r => setTimeout(r, 250)); }
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa48-node-"));
    const server = new MuseServer({ rootDir: wt, dataDir, port: 0, store: new Store(dataDir),
      engine: { startKeepaliveLoop() {}, keepaliveTimer: null }, aiProxy: { port: 18639, status: () => ({ on: true, port: 18639 }), stop: async () => {} } });
    const base = await server.start();
    server.flowfit = { status: () => ({ running: true, port }), stop: async () => {} };
    const img = { b64: Buffer.from("png").toString("base64"), mime: "image/png", name: "son.png" };
    const script = fetch(`${base}/admin/ai/generate-script`, { method: "POST", body: JSON.stringify({ provider: "agy", model: "gemini-3.8-flash-medium", topic: "Review son", count: 2, mode: "video", productImages: [img] }) }).then(async r => ({ status: r.status, data: await r.json() }));
    const board = fetch(`http://127.0.0.1:${port}/api/storyboard`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ skill_id: "kol", prompt: "váy đi hẹn hò", kol_image: "/files/uploads/kol.jpg", product_images: ["/files/uploads/dress.jpg"], clips: 2, duration: 8, aspect: "9:16" }) }).then(async r => ({ status: r.status, data: await r.json() }));
    await new Promise(r => setTimeout(r, 300));
    const queue = await (await fetch(`${base}/admin/ai/agy-queue`)).json();
    const [s, b] = await Promise.all([script, board]);
    const calls = fs.readFileSync(path.join(work, "calls.jsonl"), "utf8").trim().split("\n").map(JSON.parse).sort((x, y) => x.start - y.start);
    const out = { queueDuringRun: queue, script: s, storyboardStatus: b.status, storyboardScenes: (b.data.scenes || []).length, calls,
      serial: calls.length === 2 && calls[0].end <= calls[1].start,
      scriptGeminiIsolated: calls.filter(c => c.kind === "script").every(c => c.gemini_dir && c.gemini_dir.startsWith(c.cwd)),
      workspacesRemoved: calls.every(c => !fs.existsSync(c.cwd)) };
    console.log(JSON.stringify(out, null, 2));
    await server.stop();
    const ok = s.status === 200 && s.data.prompts.length === 2 && b.status === 200 && out.storyboardScenes === 2 && out.serial && out.scriptGeminiIsolated && out.workspacesRemoved;
    console.log(ok ? "E2E PASS" : "E2E FAIL"); process.exitCode = ok ? 0 : 1;
  } finally { ff.kill(); }
})();
