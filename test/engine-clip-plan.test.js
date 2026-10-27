const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { MuseEngine } = require("../src/engine");

// Muse giả: chặn trình duyệt + gửi/chờ/tải, chỉ ghi lại các tin nhắn gửi vào ô chat.
function fakeEngine() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "clip-plan-"));
  const mediaDir = path.join(dataDir, "media");
  fs.mkdirSync(mediaDir, { recursive: true });
  const account = { id: "acc1", name: "Tài khoản giả" };
  const store = {
    dataDir,
    mediaDir,
    accounts: [account],
    settings: { videoTimeout: 600 },
    pickAccount: () => account,
    getAccount: () => account,
    createTask: () => ({ id: "task1" }),
    updateTaskProgress: () => {},
    finishTask: () => {},
    markLive: () => {},
    markFail: () => {},
    markDie: () => {},
  };
  const engine = new MuseEngine(store);
  const sent = [];
  const cdp = {
    send: async () => ({}),
    evaluate: async (js) => {
      if (js === "location.href") return "https://www.meta.ai/thread/fake";
      return null;
    },
  };
  let n = 0;
  engine.log = () => {};
  engine._openSessionPage = async () => ({ cdp, streamSlot: 0 });
  engine._closeSessionPage = async () => {};
  engine._waitWsReady = async () => ({ ok: true });
  engine._attachReferenceImages = async () => {};
  engine._syncRefreshedCookies = async () => {};
  engine._extractProductTitleFallback = async () => "";
  engine._sendPromptToMuse = async (_cdp, prompt) => {
    sent.push(prompt);
  };
  engine._waitForNewVideoClip = async () => {
    n += 1;
    return { src: `blob:clip${n}` };
  };
  engine._saveMediaFromAttachment = async (_cdp, _src, _expect, base) => {
    const fullPath = path.join(mediaDir, `${base}.mp4`);
    fs.writeFileSync(fullPath, "x");
    return { filename: `${base}.mp4`, fullPath, url: `/v1/media/${base}.mp4`, size: 1 };
  };
  return { engine, sent, cleanup: () => fs.rmSync(dataDir, { recursive: true, force: true }) };
}

const productImage = { b64: "aGVsbG8=", mime: "image/png", name: "Nồi điện.png", role: "product" };

// Các kịch bản chế độ clip cũ (không truyền clips), ảnh chụp ở test/fixtures/clip-prompts-legacy.json.
const LEGACY_CASES = {
  "30s-thoai-anh-sp": {
    prompt: "Cô gái giới thiệu nồi điện trong bếp",
    duration: "30s",
    audioMode: "on",
    dialogue: "Nồi này nấu cơm siêu ngon. Mua ngay nhé!",
    referenceImages: [productImage],
  },
  "20s-im-lang": { prompt: "Cảnh hoàng hôn trên biển", duration: "20s", audioMode: "off" },
  "20s-api": { prompt: "Mèo chơi bóng", duration: "20s" },
  "20s-khong-thoai": { prompt: "Cảnh chợ đêm", duration: "20s", audioMode: "nodialogue" },
  "15s-co-tieng-tu-thoai": { prompt: "Bé tập đi xe đạp", duration: "15s", audioMode: "on" },
};

async function runCase(opts) {
  const { engine, sent, cleanup } = fakeEngine();
  try {
    const out = await engine.generateVideo({ museStitch: false, aspectRatio: "9:16", quality: "4K", ...opts });
    return { sent, out };
  } finally {
    cleanup();
  }
}

test("clips: mỗi clip một tin nhắn với đúng prompt + thoại riêng, tin 2-3 nối snapshot", async () => {
  const clips = [
    { prompt: "PROMPT_A cô gái mở nắp nồi", dialogue: "THOAI_A xin chào cả nhà" },
    { prompt: "PROMPT_B cơm chín bốc khói", dialogue: "THOAI_B cơm dẻo thơm" },
    { prompt: "PROMPT_C cô gái cầm nồi cười", dialogue: "THOAI_C mua ngay nhé" },
  ];
  const { sent, out } = await runCase({
    prompt: "Quảng cáo nồi điện",
    duration: "30s",
    audioMode: "on",
    referenceImages: [productImage],
    clips,
  });
  assert.strictEqual(sent.length, 3);
  assert.strictEqual(out.clips.length, 3);
  const tags = ["A", "B", "C"];
  sent.forEach((msg, i) => {
    assert.ok(msg.includes(clips[i].prompt), `tin ${i + 1} thiếu prompt clip ${i + 1}`);
    assert.ok(msg.includes(clips[i].dialogue), `tin ${i + 1} thiếu thoại clip ${i + 1}`);
    assert.ok(msg.includes(`CLIP ${i + 1}/3`));
    for (const other of tags.filter((_t, j) => j !== i)) {
      assert.ok(!msg.includes(`PROMPT_${other}`) && !msg.includes(`THOAI_${other}`), `tin ${i + 1} lẫn clip ${other}`);
    }
    if (i > 0) {
      assert.ok(msg.includes("resume_from_snapshot_id"), `tin ${i + 1} mất resume_from_snapshot_id`);
      assert.ok(!msg.includes("Diễn biến tiếp theo của kịch bản"));
      assert.ok(!msg.includes("strictly preserve"), "ảnh tham chiếu chỉ ở tin 1");
    }
  });
  assert.ok(sent[0].includes("strictly preserve the exact appearance"), "tin 1 vẫn kèm ảnh sản phẩm");
});

test("clips: số clip theo clips, không theo thời lượng", async () => {
  const { sent } = await runCase({
    prompt: "x",
    duration: "40s",
    clips: [{ prompt: "P1" }, { prompt: "P2" }],
  });
  assert.strictEqual(sent.length, 2);
  assert.ok(sent[1].includes("CLIP 2/2") && sent[1].includes("P2"));
});

test("không truyền clips: tin nhắn giống hệt ảnh chụp chuỗi prompt cũ", async () => {
  const fixture = path.join(__dirname, "fixtures", "clip-prompts-legacy.json");
  const got = {};
  for (const [name, opts] of Object.entries(LEGACY_CASES)) {
    got[name] = (await runCase(opts)).sent;
  }
  if (process.env.UPDATE_SNAPSHOT === "1") {
    fs.writeFileSync(fixture, `${JSON.stringify(got, null, 2)}\n`);
  }
  assert.deepStrictEqual(got, JSON.parse(fs.readFileSync(fixture, "utf8")));
});

test("clips toàn prompt rỗng: chạy y như không truyền clips", async () => {
  const opts = { prompt: "Mèo chơi bóng", duration: "20s" };
  const base = (await runCase(opts)).sent;
  const { sent } = await runCase({ ...opts, clips: [{ prompt: "  ", dialogue: "D" }, {}] });
  assert.deepStrictEqual(sent, base);
});

test("clips + tắt âm thanh: không lọt thoại riêng, giữ lệnh im lặng", async () => {
  const { sent } = await runCase({
    prompt: "x",
    duration: "20s",
    audioMode: "off",
    clips: [{ prompt: "P1", dialogue: "THOAI_1" }, { prompt: "P2", dialogue: "THOAI_2" }],
  });
  assert.strictEqual(sent.length, 2);
  for (const msg of sent) {
    assert.ok(!msg.includes("THOAI_"), "thoại riêng lọt vào khi tắt âm thanh");
    assert.ok(msg.includes("Video KHÔNG có âm thanh"));
  }
});

test("clips + có tiếng: clip thoại rỗng không nhận thoại chung, nói không lời thoại", async () => {
  const { sent } = await runCase({
    prompt: "x",
    duration: "20s",
    audioMode: "on",
    dialogue: "THOAI_CHUNG",
    clips: [{ prompt: "P1", dialogue: "D1" }, { prompt: "P2", dialogue: "" }, { prompt: "P3" }],
  });
  assert.strictEqual(sent.length, 3);
  for (const msg of sent) assert.ok(!msg.includes("THOAI_CHUNG"), "thoại chung lọt vào clip theo kế hoạch");
  assert.ok(sent[0].includes('"D1"'));
  for (const msg of sent.slice(1)) assert.ok(msg.includes("KHÔNG có lời thoại"), "clip thoại rỗng phải ghi không lời thoại");
});

test("clips: tin 1 ghi tổng thời lượng = số clip × độ dài clip", async () => {
  const two = (await runCase({ prompt: "x", duration: "60s", clips: [{ prompt: "P1" }, { prompt: "P2" }] })).sent;
  assert.ok(two[0].includes("MỘT video liền mạch dài 20 giây"), two[0]);
  const three = (
    await runCase({ prompt: "x", duration: "10s", clips: [{ prompt: "P1" }, { prompt: "P2" }, { prompt: "P3" }] })
  ).sent;
  assert.ok(three[0].includes("MỘT video liền mạch dài 15 giây"), three[0]);
});

test("/admin/generate chuyển clips sang engine; không gửi clips thì engine nhận null", async () => {
  const { MuseServer } = require("../src/server");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clip-plan-srv-"));
  const calls = [];
  const engine = {
    startKeepaliveLoop() {},
    keepaliveTimer: null,
    generateVideo: async (opts) => {
      calls.push(opts);
      return { taskId: "t", accountName: "a", video: { url: "/v1/media/x.mp4", filename: "x.mp4" }, clips: [] };
    },
  };
  const server = new MuseServer({ rootDir: process.cwd(), dataDir: dir, port: 0, engine, store: { settings: {} } });
  const base = await server.start();
  const post = (body) =>
    fetch(`${base}/admin/generate`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
  try {
    const clips = [{ prompt: "P1", dialogue: "D1" }, { prompt: "P2", dialogue: "D2" }];
    assert.strictEqual((await post({ prompt: "x", museStitch: false, clips })).ok, true);
    assert.strictEqual((await post({ prompt: "x", museStitch: false })).ok, true);
    assert.deepStrictEqual(calls[0].clips, clips);
    assert.strictEqual(calls[1].clips, null);
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
