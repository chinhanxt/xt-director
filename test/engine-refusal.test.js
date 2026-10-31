const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { MuseEngine, museLimitMessage, MUSE_REFUSAL_RE, _js } = require("../src/engine");
const WAKE_MARK = "hatch-chat-attachment-presentation-";

// Muse giả cho đường video ngắn (≤10s): trước khi gửi chưa có tin, sau khi gửi Muse trả `reply` (đã xong lượt, không tệp).
function fakeEngine(reply, tail = "", { lazyVideo = false } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "refusal-"));
  const account = { id: "acc1", name: "Tài khoản giả" };
  const marks = [];
  const store = {
    dataDir,
    mediaDir: path.join(dataDir, "media"),
    accounts: [account],
    settings: { videoTimeout: 120 },
    pickAccount: () => account,
    getAccount: () => account,
    createTask: () => ({ id: "task1" }),
    updateTaskProgress: () => {},
    finishTask: () => {},
    markLive: () => {},
    markFail: (_id, err) => marks.push(String(err)),
    markDie: () => marks.push("die"),
  };
  const engine = new MuseEngine(store);
  let sent = false;
  let woke = false;
  const cdp = {
    send: async () => ({}),
    evaluate: async (js) => {
      if (js === "location.href") return "https://muse.ai/thread/fake";
      if (js.includes(WAKE_MARK) && js.includes("skeleton")) { woke = true; return 1; }
      if (js === _js.JS_GET_ATTACHMENTS) return lazyVideo && woke ? [{ tid: "video", hasVideo: true, src: "blob:clip", vSrc: "blob:clip", w: 2160, h: 3840 }] : [];
      if (js === _js.JS_POLL_AGENT_STATUS) return sent ? { cnt: 1, txt: reply, stop: false, tail: tail || reply } : { cnt: 0, txt: "", stop: false, tail: "" };
      if (js === _js.JS_HYDRATION_STATE) return { ready: true, hydrated: true };
      return null;
    },
  };
  engine.log = () => {};
  engine._openSessionPage = async () => ({ cdp, streamSlot: 0 });
  engine._closeSessionPage = async () => {};
  engine._waitWsReady = async () => ({ ok: true });
  engine._attachReferenceImages = async () => {};
  engine._syncRefreshedCookies = async () => {};
  engine._extractProductTitleFallback = async () => "";
  engine._sendPromptToMuse = async () => { sent = true; };
  engine._saveMediaFromAttachment = async (_cdp, _src, _expect, base) => {
    fs.mkdirSync(store.mediaDir, { recursive: true });
    const fullPath = path.join(store.mediaDir, `${base || "v"}.mp4`);
    fs.writeFileSync(fullPath, "x");
    return { filename: path.basename(fullPath), fullPath, url: `/v1/media/${path.basename(fullPath)}`, size: 1 };
  };
  return { engine, marks, cleanup: () => fs.rmSync(dataDir, { recursive: true, force: true }) };
}

test("museLimitMessage: trích nguyên văn câu Muse, không có chữ \"hết hạn\" (store coi là DIE)", () => {
  const msg = museLimitMessage("…rất tiếc, bạn đã 达到上限 số video tạo cùng lúc, vui lòng thử lại sau 1 giờ");
  assert.ok(msg.includes("达到上限") && msg.includes("thử lại sau 1 giờ"), msg);
  assert.ok(!/hết hạn/i.test(msg), msg);
});

test("MUSE_REFUSAL_RE: nhận câu từ chối thật của Muse, không nhận câu báo đang tạo", () => {
  assert.ok(MUSE_REFUSAL_RE.test("Tui chưa làm được video bản này cho ông rồi, tiếc ghê."));
  assert.ok(MUSE_REFUSAL_RE.test("Sorry, I can't create this video because it violates our guidelines."));
  assert.ok(!MUSE_REFUSAL_RE.test("Đang tạo video 8 giây theo ảnh của bạn, chờ chút nhé."));
  assert.ok(!MUSE_REFUSAL_RE.test("Video đã xong, xem bên dưới."));
});

test("video ngắn: Muse trả lời từ chối (không tệp) thì báo ngay \"Muse từ chối\" kèm nguyên văn, không chờ hết giờ", async () => {
  const reply = "[[PRODUCT_TITLE: NONE]] Tui chưa làm được video bản này cho ông rồi, tiếc ghê. Tui đề xuất mặc thêm quần dài.";
  const { engine, cleanup } = fakeEngine(reply);
  const t0 = Date.now();
  try {
    await assert.rejects(
      engine.generateVideo({ prompt: "khoe đồ", duration: "8s", aspectRatio: "9:16", audioMode: "off", museStitch: false }),
      (err) => {
        assert.match(err.message, /Muse từ chối: "Tui chưa làm được video bản này/);
        assert.ok(!err.message.includes("PRODUCT_TITLE"), err.message);
        return true;
      }
    );
    assert.ok(Date.now() - t0 < 30000, "phải báo trong vài giây");
  } finally {
    cleanup();
  }
});

test("video ngắn: câu trả lời của Muse báo 达到上限 thì lỗi \"giới hạn lượt\" kèm câu của Muse, tài khoản không bị DIE", async () => {
  const { engine, marks, cleanup } = fakeEngine("Bạn đã 达到上限 hôm nay, thử lại sau");
  try {
    await assert.rejects(
      engine.generateVideo({ prompt: "khoe đồ", duration: "8s", aspectRatio: "9:16", audioMode: "off", museStitch: false }),
      /Muse báo giới hạn lượt, thử lại sau: ".*达到上限/
    );
    assert.ok(!marks.includes("die"), marks.join(" | "));
  } finally {
    cleanup();
  }
});

test("video ngắn: Muse báo \"clip attached below\" mà tệp còn là khung chờ: cuộn tới cho tải, lấy được video, không báo chỉ trả lời văn bản", async () => {
  const reply = "Done, tui đã kiểm tra rồi nè. The finished clip is attached below. Muốn chỉnh thêm thì nói tui nha.";
  const { engine, cleanup } = fakeEngine(reply, "", { lazyVideo: true });
  try {
    const out = await engine.generateVideo({ prompt: "khoe đồ", duration: "6s", aspectRatio: "9:16", audioMode: "off", museStitch: false });
    assert.ok(out && out.video && /\.mp4$/.test(out.video.filename), JSON.stringify(out));
  } finally {
    cleanup();
  }
});

test("chữ token limit / quota ở chỗ khác trên trang (nhật ký Searched memory…) không bị coi là giới hạn: vẫn lấy được video", async () => {
  const reply = "The finished clip is attached below.";
  const pageTail = "Searched memory for quota settings issue 5:40 pm Fix token limit out of credits " + reply;
  const { engine, cleanup } = fakeEngine(reply, pageTail, { lazyVideo: true });
  try {
    const out = await engine.generateVideo({ prompt: "khoe đồ", duration: "6s", aspectRatio: "9:16", audioMode: "off", museStitch: false });
    assert.ok(out && out.video, JSON.stringify(out));
  } finally {
    cleanup();
  }
});
