const path = require("path"), fs = require("fs"), os = require("os");
const { FlowfitService } = require(path.join(process.argv[2], "src/flowfit"));
const mode = process.argv[3];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qa12e-"));
fs.mkdirSync(path.join(dir, ".venv", "bin"), { recursive: true });
const p = path.join(dir, ".venv", "bin", "python");
if (mode === "noexec") { fs.writeFileSync(p, "#!/bin/sh\n"); fs.chmodSync(p, 0o644); }
if (mode === "exit1") { fs.writeFileSync(p, "#!/bin/sh\necho 'No module named uvicorn' >&2\nexit 1\n"); fs.chmodSync(p, 0o755); }
if (mode === "hang") { fs.writeFileSync(p, "#!/bin/sh\nexec sleep 300\n"); fs.chmodSync(p, 0o755); }
const svc = new FlowfitService({ flowfitDir: dir, dataDir: path.join(dir, "data"), log: (m, l) => console.log(`   log ${l || "info"}: ${m.slice(0, 150)}`), readyTimeoutMs: 3000 });
const T = (pr, ms) => Promise.race([pr, new Promise((r) => setTimeout(() => r("TREO"), ms))]);
(async () => {
  let t = Date.now(); const ok = await T(svc.start(), 10000);
  console.log(`${mode}: start() => ${ok} (${Date.now() - t}ms), status=${JSON.stringify(svc.status())}`);
  t = Date.now(); const s = await T(svc.stop(), 10000);
  console.log(`${mode}: stop() => ${s === "TREO" ? "TREO >10s" : "xong"} (${Date.now() - t}ms)`);
  process.exit(0);
})();
