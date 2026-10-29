const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { MuseServer } = require("../src/server");
const Post = require("../desktop/assets/post.js");

const engine = { startKeepaliveLoop() {}, keepaliveTimer: null, isChromeAlive: async () => false, log() {}, getLogs: () => [] };

test("payload: thứ tự, cắt, kiểu nối, âm thanh đúng dạng /api/post/render", () => {
  const clips = [
    { url: "/v1/media/b%20clip.mp4", duration: 9.4, trimStart: 0.3, trimEnd: 0.3, join: "fade" },
    { url: "/v1/media/a.mp4", duration: 9.6, trimStart: 0, trimEnd: 0.4, join: "trim" },
  ];
  const audio = { musicOn: true, music: "music-cozy-acoustic", volume: 35, duck: true, whoosh: true, chime: false, voiceLock: true, voice: "Chị gái" };
  assert.deepStrictEqual(Post.payload(clips, audio, "/data/media"), {
    clips: [
      { path: "/data/media/b clip.mp4", trim_start: 0.3, trim_end: 0.3, join: "cut" },
      { path: "/data/media/a.mp4", trim_start: 0, trim_end: 0.4, join: "trim" },
    ],
    audio: { music: "music-cozy-acoustic", volume_db: -6, duck: true, whoosh: true, chime: false, voice_lock: true, voice: "Chị gái" },
  });
});

test("payload: tắt nhạc thì music rỗng; 50% là 0 dB, 100% là +20 dB", () => {
  const clip = [{ url: "/v1/media/a.mp4", duration: 5, trimStart: 0, trimEnd: 0, join: "cut" }];
  const off = Post.payload(clip, { musicOn: false, music: "music-x", volume: 50 }, "/m");
  assert.strictEqual(off.audio.music, "");
  assert.strictEqual(off.audio.volume_db, 0);
  assert.strictEqual(Post.payload(clip, { musicOn: true, music: "m", volume: 100 }, "/m").audio.volume_db, 20);
});

test("tổng thời lượng trừ phần cắt và 0,25 s mỗi mối hòa", () => {
  const clips = [
    { duration: 9.6, trimStart: 0, trimEnd: 0.4, join: "cut" },
    { duration: 9.4, trimStart: 0.3, trimEnd: 0.3, join: "fade" },
    { duration: 9.2, trimStart: 0, trimEnd: 0, join: "cut" },
  ];
  assert.strictEqual(Post.totalSeconds(clips), 26.95);
  assert.strictEqual(Post.clock(26.95), "0:27");
});

test("POST /admin/media/upload lưu MP4 vào Thư viện, không ghi đè, chặn đuôi lạ; /admin/status có media_dir", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "post-ui-"));
  const srv = new MuseServer({ rootDir: path.resolve(__dirname, ".."), dataDir, port: 0, engine });
  const base = await srv.start();
  try {
    const status = await (await fetch(`${base}/admin/status`)).json();
    assert.strictEqual(status.media_dir, srv.store.mediaDir);
    const up = (name, body) => fetch(`${base}/admin/media/upload?name=${encodeURIComponent(name)}`, { method: "POST", body });
    const a = await (await up("../hau ky.mp4", "mp4-1")).json();
    assert.strictEqual(a.name, "hau ky.mp4");
    assert.strictEqual(a.url, "/v1/media/hau%20ky.mp4");
    assert.strictEqual(fs.readFileSync(path.join(srv.store.mediaDir, "hau ky.mp4"), "utf8"), "mp4-1");
    const b = await (await up("hau ky.mp4", "mp4-2")).json();
    assert.notStrictEqual(b.name, "hau ky.mp4");
    assert.strictEqual(fs.readFileSync(path.join(srv.store.mediaDir, "hau ky.mp4"), "utf8"), "mp4-1");
    assert.strictEqual((await up("x.sh", "echo")).status, 400);
    const media = await (await fetch(`${base}/admin/media`)).json();
    assert.deepStrictEqual(media.media.map((m) => m.name).sort(), [b.name, "hau ky.mp4"].sort());
  } finally {
    await srv.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("#153 posterUrl: ô Nguồn / avatar bản dựng dùng ảnh jpg cache của FlowFit, không nạp <video>", () => {
  const P = "/flowfit/api/post/poster?src=";
  assert.strictEqual(Post.posterUrl("/v1/media/hau%20ky.mp4", "/data/media/"), `${P}${encodeURIComponent("/data/media/hau ky.mp4")}`);
  assert.strictEqual(Post.posterUrl("/flowfit/files/out/a.mp4", ""), `${P}${encodeURIComponent("/files/out/a.mp4")}`);
  assert.strictEqual(Post.posterUrl("/data/media/a.mp4", ""), `${P}${encodeURIComponent("/data/media/a.mp4")}`); // src của bản dựng
  assert.strictEqual(Post.posterUrl("/files/a.mp4", ""), `${P}${encodeURIComponent("/files/a.mp4")}`);
  assert.strictEqual(Post.posterUrl("/v1/media/a.mp4", ""), ""); // chưa biết thư mục Thư viện
  assert.strictEqual(Post.posterUrl("https://x/a.mp4", "/d"), "");
  assert.strictEqual(Post.posterUrl("", "/d"), "");
});
