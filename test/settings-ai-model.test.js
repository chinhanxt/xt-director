const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Store } = require("../src/store");
const { MuseServer } = require("../src/server");

test("settings.aiModel lưu qua POST /admin/settings, đọc lại qua GET và sau khi mở lại store", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "settings-ai-"));
  const engine = { startKeepaliveLoop() {}, keepaliveTimer: null };
  const server = new MuseServer({ rootDir: process.cwd(), dataDir, port: 0, engine, store: new Store(dataDir) });
  const base = await server.start();
  try {
    const saved = await fetch(`${base}/admin/settings`, {
      method: "POST",
      body: JSON.stringify({ aiModel: "claude-sonnet-4-6", maxConcurrency: 2 }),
    }).then((r) => r.json());
    assert.strictEqual(saved.settings.aiModel, "claude-sonnet-4-6");

    const read = await fetch(`${base}/admin/settings`).then((r) => r.json());
    assert.strictEqual(read.settings.aiModel, "claude-sonnet-4-6");
    assert.strictEqual(read.settings.maxConcurrency, 2);
    assert.ok(read.settings.apiKey, "các cài đặt cũ vẫn còn");

    assert.strictEqual(new Store(dataDir).settings.aiModel, "claude-sonnet-4-6");
  } finally {
    await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
