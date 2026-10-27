// /admin/ai/generate-script: provider agy (#28) chạy `agy -p` qua proxy app, 3 provider cũ giữ nguyên.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Store } = require("../src/store");
const { MuseServer } = require("../src/server");

// Bin giả: ghi argv + CLOUD_CODE_URL + file trong cwd ra calls.json, in câu trả lời như CLI thật.
function fakeBin(dir, name, stdout) {
  const bin = path.join(dir, name);
  fs.writeFileSync(
    bin,
    `#!${process.execPath}
const fs = require("fs");
fs.writeFileSync(${JSON.stringify(path.join(dir, `${name}-call.json`))}, JSON.stringify({
  argv: process.argv.slice(2), cloud: process.env.CLOUD_CODE_URL || null, files: fs.readdirSync(".").sort() }));
process.stdout.write(${JSON.stringify(stdout)});
`
  );
  fs.chmodSync(bin, 0o755);
  return bin;
}

async function withServer(fn, { engine = {}, settings = {} } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "script-agy-"));
  const store = new Store(dataDir);
  store.saveSettings(settings);
  const aiProxy = { port: 18639, status: () => ({ on: true, port: 18639 }), stop: async () => {} };
  const server = new MuseServer({
    rootDir: process.cwd(),
    dataDir,
    port: 0,
    engine: { startKeepaliveLoop() {}, keepaliveTimer: null, ...engine },
    store,
    aiProxy,
  });
  const base = await server.start();
  const post = (body) =>
    fetch(`${base}/admin/ai/generate-script`, { method: "POST", body: JSON.stringify(body) }).then(async (r) => ({
      status: r.status,
      data: await r.json(),
    }));
  try {
    await fn({ post, dataDir });
  } finally {
    await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

const IMG = { b64: Buffer.from("png").toString("base64"), mime: "image/png", name: "son.png" };

test("agy: chạy agy -p với CLOUD_CODE_URL trỏ proxy, model chọn, skill + ảnh, trả prompt", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-agy-"));
  const reply = JSON.stringify({ status: "SUCCESS", response: "Cận mặt KOL cầm son mở nắp\nTô son một lần, mím môi" });
  process.env.AGY_BIN = fakeBin(dir, "agy", reply);
  try {
    await withServer(async ({ post }) => {
      const { status, data } = await post({
        provider: "agy",
        model: "claude-sonnet-4-6",
        skillId: "koc-review",
        topic: "Review son kem lì cho dân văn phòng",
        count: 2,
        mode: "video",
        productImages: [IMG],
      });
      assert.strictEqual(status, 200, JSON.stringify(data));
      assert.strictEqual(data.provider, "agy");
      assert.strictEqual(data.model, "claude-sonnet-4-6");
      assert.deepStrictEqual(data.prompts, ["Cận mặt KOL cầm son mở nắp", "Tô son một lần, mím môi"]);
      const call = JSON.parse(fs.readFileSync(path.join(dir, "agy-call.json"), "utf8"));
      assert.strictEqual(call.cloud, "http://127.0.0.1:18639");
      const p = call.argv.indexOf("-p");
      assert.ok(p >= 0, "có -p");
      assert.match(call.argv[p + 1], /Review son kem lì/);
      assert.match(call.argv[p + 1], /KOC review/i, "nội dung skill nằm trong prompt");
      assert.strictEqual(call.argv[call.argv.indexOf("--model") + 1], "claude-sonnet-4-6");
      assert.deepStrictEqual(call.files, ["sanpham_1.png"]);
    });
  } finally {
    delete process.env.AGY_BIN;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("agy: không chọn model thì dùng model mặc định trong Cài đặt", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-agy-"));
  process.env.AGY_BIN = fakeBin(dir, "agy", JSON.stringify({ status: "SUCCESS", response: "Một cảnh quay sản phẩm" }));
  try {
    await withServer(
      async ({ post }) => {
        const { status, data } = await post({ provider: "agy", topic: "Son", count: 1, mode: "video" });
        assert.strictEqual(status, 200, JSON.stringify(data));
        assert.strictEqual(data.model, "gemini-3.8-flash-medium");
        const call = JSON.parse(fs.readFileSync(path.join(dir, "agy-call.json"), "utf8"));
        assert.strictEqual(call.argv[call.argv.indexOf("--model") + 1], "gemini-3.8-flash-medium");
      },
      { settings: { aiModel: "gemini-3.8-flash-medium" } }
    );
  } finally {
    delete process.env.AGY_BIN;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("agy: skill không có thật bị từ chối, agy lỗi trả 500 có thông báo", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-agy-"));
  process.env.AGY_BIN = fakeBin(dir, "agy", JSON.stringify({ status: "ERROR", error: "quota" }));
  try {
    await withServer(async ({ post }) => {
      const bad = await post({ provider: "agy", topic: "Son", skillId: "../_base" });
      assert.strictEqual(bad.status, 400);
      const failed = await post({ provider: "agy", topic: "Son" });
      assert.strictEqual(failed.status, 500);
      assert.match(failed.data.error, /agy/);
    });
  } finally {
    delete process.env.AGY_BIN;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("provider cũ: claude chạy CLI như trước, muse-spark qua engine, gemini thiếu key báo lỗi", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  process.env.CLAUDE_BIN = fakeBin(dir, "claude", "Cảnh một quay cận sản phẩm\n");
  try {
    await withServer(
      async ({ post }) => {
        const c = await post({ provider: "claude", topic: "Son", count: 1, mode: "video" });
        assert.strictEqual(c.status, 200, JSON.stringify(c.data));
        assert.strictEqual(c.data.provider, "claude");
        assert.deepStrictEqual(c.data.prompts, ["Cảnh một quay cận sản phẩm"]);
        const call = JSON.parse(fs.readFileSync(path.join(dir, "claude-call.json"), "utf8"));
        assert.ok(!call.argv.includes("--model"), "claude không nhận model agy");

        const m = await post({ provider: "muse-spark", topic: "Son", count: 1, mode: "video" });
        assert.strictEqual(m.status, 200, JSON.stringify(m.data));
        assert.strictEqual(m.data.provider, "muse-spark");
        assert.deepStrictEqual(m.data.prompts, ["Muse viết một cảnh sản phẩm"]);

        const g = await post({ provider: "gemini", topic: "Son", count: 1 });
        assert.strictEqual(g.status, 400);
        assert.match(g.data.error, /Gemini API Key/);
      },
      { engine: { chatCompletion: async () => ({ text: "Muse viết một cảnh sản phẩm" }) } }
    );
  } finally {
    delete process.env.CLAUDE_BIN;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
