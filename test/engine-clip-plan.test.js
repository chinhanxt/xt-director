const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { MuseEngine } = require("../src/engine");

// Muse giả: chặn trình duyệt + gửi/chờ/tải, chỉ ghi lại các tin nhắn gửi vào ô chat.
function fakeEngine({ threadOpens = true } = {}) {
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
  const navigated = [];
  const attached = [];
  let href = "https://muse.ai/thread/fake";
  const cdp = {
    send: async (method, params) => {
      if (method === "Page.navigate") {
        navigated.push(params.url);
        // Thread không mở được: Muse đẩy về chat mới.
        href = threadOpens || params.url.endsWith("/thread/new") ? params.url : "https://muse.ai/thread/new";
      }
      return {};
    },
    evaluate: async (js) => {
      if (js === "location.href") return href;
      return null;
    },
  };
  let n = 0;
  engine.log = () => {};
  engine._openSessionPage = async () => ({ cdp, streamSlot: 0 });
  engine._closeSessionPage = async () => {};
  engine._waitWsReady = async () => ({ ok: true });
  engine._attachReferenceImages = async (_cdp, imgs) => {
    attached.push(...imgs);
  };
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
  return {
    engine,
    sent,
    navigated,
    attached,
    dataDir,
    mediaDir,
    cleanup: () => fs.rmSync(dataDir, { recursive: true, force: true }),
  };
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
  assert.strictEqual(out.threadUrl, "https://muse.ai/thread/fake", "kết quả phải lưu URL cuộc chat");
});

const STORY = [
  { prompt: "PROMPT_A cô gái mở nắp nồi", dialogue: "THOAI_A xin chào cả nhà" },
  { prompt: "PROMPT_B cơm chín bốc khói", dialogue: "THOAI_B cơm dẻo thơm" },
  { prompt: "PROMPT_C cô gái cầm nồi cười", dialogue: "THOAI_C mua ngay nhé" },
];

test("clips + Muse ghép: 3 tin theo storyboard rồi 1 tin ghép, trả video ghép + 3 clips", async () => {
  const f = fakeEngine();
  try {
    const out = await f.engine.generateVideo({
      prompt: "Quảng cáo nồi điện",
      duration: "30s",
      audioMode: "on",
      aspectRatio: "9:16",
      quality: "4K",
      referenceImages: [productImage],
      museStitch: true,
      clips: STORY,
    });
    assert.strictEqual(f.sent.length, 4, f.sent.join("\n---\n"));
    STORY.forEach((c, i) => {
      assert.ok(f.sent[i].includes(c.prompt) && f.sent[i].includes(c.dialogue), `tin ${i + 1} sai clip`);
      assert.ok(f.sent[i].includes(`CLIP ${i + 1}/3`));
      assert.strictEqual(f.sent[i].includes("resume_from_snapshot_id"), i > 0, `tin ${i + 1} resume_from_snapshot_id`);
    });
    const stitch = f.sent[3];
    assert.ok(/ghép/i.test(stitch) && stitch.includes("3 clip") && /ffmpeg/i.test(stitch), stitch);
    assert.ok(!stitch.includes("PROMPT_"), "tin ghép không tạo clip mới");
    assert.strictEqual(out.clips.length, 3);
    assert.ok(!out.clips.some((c) => c.filename === out.video.filename), "video phải là file ghép, không phải clip");
    assert.ok(fs.existsSync(path.join(f.mediaDir, out.video.filename)), "file ghép phải nằm trong media");
    for (const c of out.clips) assert.ok(fs.existsSync(path.join(f.mediaDir, c.filename)));
  } finally {
    f.cleanup();
  }
});

test("clips + Muse ghép: tin ghép không trả video thì vẫn trả 3 clips, video = clip 1, không lỗi", async () => {
  const f = fakeEngine();
  const logs = [];
  f.engine.log = (m) => logs.push(String(m));
  const wait = f.engine._waitForNewVideoClip;
  let calls = 0;
  f.engine._waitForNewVideoClip = async (args) => {
    calls += 1;
    if (calls === 4) throw new Error("Hết giờ chờ video");
    return wait(args);
  };
  try {
    const out = await f.engine.generateVideo({ prompt: "x", duration: "30s", museStitch: true, clips: STORY });
    assert.strictEqual(f.sent.length, 4);
    assert.strictEqual(out.clips.length, 3);
    assert.strictEqual(out.video.filename, out.clips[0].filename);
    assert.ok(logs.some((m) => m.includes("Muse không ghép được, dùng Hậu kỳ")), logs.join("\n"));
  } finally {
    f.cleanup();
  }
});

test("clips + Muse ghép: storyboard 1 clip chỉ gửi 1 tin, không có tin ghép, video = clip 1", async () => {
  const f = fakeEngine();
  try {
    const out = await f.engine.generateVideo({ prompt: "x", duration: "10s", museStitch: true, clips: [STORY[0]] });
    assert.strictEqual(f.sent.length, 1, f.sent.join("\n---\n"));
    assert.ok(!/ghép/i.test(f.sent[0]) || f.sent[0].includes(STORY[0].prompt));
    assert.strictEqual(out.clips.length, 1);
    assert.strictEqual(out.video.filename, out.clips[0].filename);
  } finally {
    f.cleanup();
  }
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

// Chế độ Muse ghép (museStitch true) không có clips: chụp tin nhắn đầu tiên rồi dừng (không chờ Muse ghép).
async function firstStitchPrompt(opts) {
  const { engine, sent, cleanup } = fakeEngine();
  engine._sendPromptToMuse = async (_cdp, prompt) => {
    sent.push(prompt);
    throw new Error("DUNG_TEST");
  };
  try {
    await assert.rejects(
      () => engine.generateVideo({ museStitch: true, aspectRatio: "9:16", quality: "4K", ...opts }),
      /DUNG_TEST/
    );
    return sent;
  } finally {
    cleanup();
  }
}

test("không truyền clips + Muse ghép: tin nhắn giống hệt ảnh chụp chuỗi prompt ghép cũ", async () => {
  const fixture = path.join(__dirname, "fixtures", "clip-prompts-legacy-stitch.json");
  const got = {};
  for (const [name, opts] of Object.entries(LEGACY_CASES)) {
    got[name] = await firstStitchPrompt(opts);
  }
  if (process.env.UPDATE_SNAPSHOT === "1") {
    fs.writeFileSync(fixture, `${JSON.stringify(got, null, 2)}\n`);
  }
  assert.deepStrictEqual(got, JSON.parse(fs.readFileSync(fixture, "utf8")));
});

test("Không thoại (#71): xin Muse chỉ tiếng môi trường, không nhạc nền", async () => {
  for (const sent of [(await runCase(LEGACY_CASES["20s-khong-thoai"])).sent, await firstStitchPrompt(LEGACY_CASES["20s-khong-thoai"])]) {
    for (const msg of sent) {
      assert.ok(msg.includes("no music"), msg);
      assert.ok(!msg.includes("background music") && !msg.includes("nhạc nền và"), msg);
    }
  }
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

// Ba clip đã có của một lượt chạy; clip 1 là video thật để ffmpeg cắt được khung cuối.
function seedClips(mediaDir) {
  const clips = [1, 2, 3].map((i) => {
    const filename = `Nồi điện - clip ${i}.mp4`;
    return { url: `/v1/media/${encodeURIComponent(filename)}`, filename };
  });
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=1",
    "-pix_fmt", "yuv420p", path.join(mediaDir, clips[0].filename),
  ]);
  for (const c of clips.slice(1)) fs.writeFileSync(path.join(mediaDir, c.filename), "old");
  return clips;
}

test("làm lại clip 2 trong đúng thread: nối snapshot clip 1, chỉ clip 2 đổi file", async () => {
  const f = fakeEngine();
  try {
    const clips = seedClips(f.mediaDir);
    const threadUrl = "https://muse.ai/thread/abc123";
    const out = await f.engine.redoClip({
      clipIndex: 2,
      threadUrl,
      clips,
      duration: "30s",
      prompt: "PROMPT_MOI cơm chín",
      note: "GOP_Y cười tươi hơn",
    });
    assert.ok(f.navigated.includes(threadUrl), `không mở lại thread: ${f.navigated}`);
    assert.strictEqual(f.sent.length, 1);
    const msg = f.sent[0];
    assert.ok(msg.includes("resume_from_snapshot_id = the snapshot_id of clip 1"), msg);
    assert.ok(msg.includes("PROMPT_MOI") && msg.includes("GOP_Y"), msg);
    assert.strictEqual(f.attached.length, 0, "trong thread cũ không cần ảnh tham chiếu");
    assert.strictEqual(out.clips.length, 3);
    assert.deepStrictEqual(out.clips[0], clips[0]);
    assert.deepStrictEqual(out.clips[2], clips[2]);
    assert.notStrictEqual(out.clips[1].filename, clips[1].filename);
    assert.ok(fs.existsSync(path.join(f.mediaDir, out.clips[1].filename)));
    assert.strictEqual(fs.readFileSync(path.join(f.mediaDir, clips[1].filename), "utf8"), "old", "file clip cũ còn nguyên");
    assert.strictEqual(out.threadUrl, threadUrl);
  } finally {
    f.cleanup();
  }
});

test("làm lại clip 2 khi thread không mở được: chat mới kèm khung cuối clip 1, không snapshot", async () => {
  const f = fakeEngine({ threadOpens: false });
  try {
    const clips = seedClips(f.mediaDir);
    const out = await f.engine.redoClip({
      clipIndex: 2,
      threadUrl: "https://muse.ai/thread/het-han",
      clips,
      duration: "30s",
      prompt: "PROMPT_MOI cơm chín",
    });
    assert.strictEqual(f.sent.length, 1);
    const msg = f.sent[0];
    assert.ok(!msg.includes("resume_from_snapshot_id"), msg);
    assert.ok(msg.includes("PROMPT_MOI"), msg);
    assert.strictEqual(f.attached.length, 1, "phải kèm ảnh khung cuối clip 1");
    const frame = f.attached[0];
    assert.ok(/\.jpg$/.test(frame.name) && frame.mime === "image/jpeg", frame.name);
    const framePath = path.join(f.dataDir, "frames", frame.name);
    assert.ok(fs.existsSync(framePath) && fs.statSync(framePath).size > 0, "file JPG khung cuối không tồn tại");
    assert.ok(msg.includes(frame.name), "tin nhắn phải nhắc tới ảnh khung cuối");
    assert.deepStrictEqual(out.clips[0], clips[0]);
    assert.deepStrictEqual(out.clips[2], clips[2]);
    assert.notStrictEqual(out.clips[1].filename, clips[1].filename);
  } finally {
    f.cleanup();
  }
});

test("/admin/generate có redo: gọi engine.redoClip, trả clips đã cập nhật", async () => {
  const { MuseServer } = require("../src/server");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clip-redo-srv-"));
  const calls = [];
  const engine = {
    startKeepaliveLoop() {},
    keepaliveTimer: null,
    generateVideo: async () => {
      throw new Error("không được chạy lại cả lượt");
    },
    redoClip: async (opts) => {
      calls.push(opts);
      return {
        taskId: "t",
        accountName: "a",
        threadUrl: opts.threadUrl,
        video: { url: "/v1/media/c1.mp4", filename: "c1.mp4" },
        clips: [{ url: "/v1/media/c1.mp4", filename: "c1.mp4" }, { url: "/v1/media/c2b.mp4", filename: "c2b.mp4" }],
      };
    },
  };
  const server = new MuseServer({ rootDir: process.cwd(), dataDir: dir, port: 0, engine, store: { settings: {} } });
  const base = await server.start();
  try {
    const clips = [{ url: "/v1/media/c1.mp4", filename: "c1.mp4" }, { url: "/v1/media/c2.mp4", filename: "c2.mp4" }];
    const res = await fetch(`${base}/admin/generate`, {
      method: "POST",
      body: JSON.stringify({ duration: "20s", redo: { clipIndex: 2, threadUrl: "https://muse.ai/thread/x", note: "N", clips } }),
    }).then((r) => r.json());
    assert.strictEqual(res.ok, true, JSON.stringify(res));
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].clipIndex, 2);
    assert.strictEqual(calls[0].threadUrl, "https://muse.ai/thread/x");
    assert.strictEqual(calls[0].note, "N");
    assert.deepStrictEqual(calls[0].clips, clips);
    assert.strictEqual(res.threadUrl, "https://muse.ai/thread/x");
    assert.deepStrictEqual(res.clips.map((c) => c.filename), ["c1.mp4", "c2b.mp4"]);
  } finally {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("làm lại clip: threadUrl không phải muse.ai/thread thì không điều hướng tới, dùng khung cuối", async () => {
  const f = fakeEngine();
  try {
    const clips = seedClips(f.mediaDir);
    for (const bad of ["https://evil.example/thread/abc", "http://muse.ai/thread/abc", "https://muse.ai/thread/new"]) {
      f.navigated.length = 0;
      f.sent.length = 0;
      f.attached.length = 0;
      await f.engine.redoClip({ clipIndex: 2, threadUrl: bad, clips, duration: "30s" });
      assert.ok(!f.navigated.includes(bad) || bad.endsWith("/thread/new"), `đã điều hướng tới ${bad}`);
      assert.ok(!f.sent[0].includes("resume_from_snapshot_id"), bad);
      assert.strictEqual(f.attached.length, 1, `${bad}: phải kèm khung cuối clip 1`);
    }
  } finally {
    f.cleanup();
  }
});

test("làm lại clip: clipIndex ngoài danh sách thì báo lỗi, không mở Chrome, không gửi Muse", async () => {
  const f = fakeEngine();
  let opened = 0;
  f.engine._openSessionPage = async () => {
    opened += 1;
    throw new Error("không được mở Chrome");
  };
  try {
    const clips = seedClips(f.mediaDir);
    for (const idx of [0, 4, "abc", -1]) {
      await assert.rejects(() => f.engine.redoClip({ clipIndex: idx, threadUrl: "https://muse.ai/thread/a", clips }), /Không có clip/);
    }
    assert.strictEqual(opened, 0);
    assert.strictEqual(f.sent.length, 0);
  } finally {
    f.cleanup();
  }
});

test("làm lại clip: tên file clip có ../ chỉ được đọc trong thư mục media", async () => {
  const f = fakeEngine({ threadOpens: false });
  try {
    const clips = seedClips(f.mediaDir);
    // Một video thật nằm NGOÀI media, đường dẫn tương đối từ media trỏ tới nó.
    const outside = path.join(f.dataDir, "ngoai.mp4");
    fs.copyFileSync(path.join(f.mediaDir, clips[0].filename), outside);
    const evil = [{ url: "/x", filename: "../ngoai.mp4" }, clips[1]];
    await assert.rejects(
      () => f.engine.redoClip({ clipIndex: 2, threadUrl: "https://muse.ai/thread/a", clips: evil }),
      /Không tìm thấy file clip 1/
    );
    assert.strictEqual(f.sent.length, 0);
    assert.strictEqual(f.attached.length, 0);
  } finally {
    f.cleanup();
  }
});
