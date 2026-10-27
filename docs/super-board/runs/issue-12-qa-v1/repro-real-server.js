const path = require("path"), fs = require("fs"), os = require("os");
const { spawnSync } = require("child_process");
const root = process.argv[2];
const { MuseServer } = require(path.join(root, "src/server"));
const engine = { startKeepaliveLoop() {}, keepaliveTimer: null, isChromeAlive: async () => false, log: (m, l) => console.log("LOG", l || "info", m), getLogs: () => [] };
const alive = () => spawnSync("pgrep", ["-f", "[u]vicorn server:app"]).stdout.toString().trim();
(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa12-"));
  const srv = new MuseServer({ rootDir: root, dataDir, port: 0, engine, flowfit: true });
  const base = await srv.start();
  const t0 = Date.now(); await srv.flowfitReady; console.log("ready_ms", Date.now() - t0);
  const st = await (await fetch(`${base}/admin/status`)).json();
  console.log("admin/status.flowfit", JSON.stringify(st.flowfit));
  for (const p of ["/flowfit/api/status", "/flowfit/api/skills", "/admin/settings", "/flowfit/nope-404"]) {
    const r = await fetch(base + p); const b = await r.text();
    console.log("GET", p, r.status, b.slice(0, 120));
  }
  console.log("uvicorn pids before stop:", alive().split("\n").join(","));
  await srv.stop();
  console.log("uvicorn pids after stop:", JSON.stringify(alive()));
  const st2 = srv.flowfit.status(); console.log("status after stop", JSON.stringify(st2));
  fs.rmSync(dataDir, { recursive: true, force: true });
})();
