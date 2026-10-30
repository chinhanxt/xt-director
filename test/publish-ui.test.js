const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const P = require("../desktop/assets/publish.js");

const html = fs.readFileSync(path.join(__dirname, "../desktop/index.html"), "utf8");
const renderer = fs.readFileSync(path.join(__dirname, "../desktop/renderer.js"), "utf8");
const store = fs.readFileSync(path.join(__dirname, "../flowfit/publish_store.py"), "utf8");

test("mọi trạng thái hàng đợi có nhãn tiếng Việt + nút xử lý đúng", () => {
  const states = new Set([...store.matchAll(/state='(\w+)'|'(scheduled|uploading|submitting|published|failed|cancelled|unknown)'/g)].map((m) => m[1] || m[2]));
  for (const s of states) assert.ok(P.STATUS[s], `thiếu nhãn cho ${s}`);
  assert.deepStrictEqual(
    ["scheduled", "uploading", "published", "failed", "unknown"].map((s) => [P.statusOf(s).label, P.ACTIONS[P.statusOf(s).action] || ""]),
    [["Chờ lịch", "Hủy"], ["Đang đăng", ""], ["Đã đăng", "Xem bài"], ["Lỗi", "Thử lại"], ["Cần kiểm tra", "Kiểm tra lại"]]
  );
  assert.strictEqual(P.statusOf("lạ").label, "Cần kiểm tra");
  for (const s of Object.values(P.STATUS)) assert.doesNotMatch(s.label, /[a-z]+_|scheduled|failed/);
});

test("tài khoản: Đã kết nối / Chưa kết nối, tên hiện @username hoặc channel ID", () => {
  assert.strictEqual(P.accountStatus("ready"), "Đã kết nối");
  assert.strictEqual(P.accountStatus("disconnected"), "Chưa kết nối");
  assert.strictEqual(P.accountName({ label: "Shop", platform: "tiktok", username: "shop.a" }), "Shop · @shop.a");
  assert.strictEqual(P.accountName({ label: "Kênh", platform: "youtube", username: "" }), "Kênh");
});

test("lệnh đăng: xác nhận, múi giờ, YouTube mới có made_for_kids, Đăng ngay = scheduled_at null", () => {
  const yt = { id: "a".repeat(12), platform: "youtube" };
  const b = P.jobBody({ source: "/files/post/e/render-j/hau_ky.mp4", account: yt, caption: "c", when: "2030-01-02T09:30", kids: false, requestId: "pb_1" });
  assert.strictEqual(b.confirmed, true);
  assert.strictEqual(b.made_for_kids, false);
  assert.match(b.scheduled_at, /Z$/);
  const t = P.jobBody({ source: "x", account: { id: "b".repeat(12), platform: "tiktok" }, caption: "", when: "", kids: null, requestId: "pb_2" });
  assert.strictEqual(t.scheduled_at, null);
  assert.ok(!("made_for_kids" in t));
});

test("nút Đăng chỉ mở khi đủ bước, lý do tiếng Việt", () => {
  const acc = { id: "a".repeat(12), platform: "youtube", status: "ready" };
  const base = { enabled: true, source: "s", account: acc.id, accounts: [acc], kids: false, when: "" };
  assert.strictEqual(P.missing(base), "");
  assert.match(P.missing({ ...base, enabled: false }), /Bật đăng bài/);
  assert.match(P.missing({ ...base, source: "" }), /Chọn video/);
  assert.match(P.missing({ ...base, kids: null }), /trẻ em/);
  assert.match(P.missing({ ...base, accounts: [{ ...acc, status: "disconnected" }] }), /Kết nối/);
  assert.match(P.missing({ ...base, when: "2000-01-01T00:00" }), /Giờ đăng đã qua/);
});

test("caption AI: dùng lời thoại bản dựng, không emoji", () => {
  const speech = P.transcript({ clips: [{ words: [{ w: "Váy" }, { w: "đẹp" }] }, { words: [{ w: "lắm" }] }] });
  assert.strictEqual(speech, "Váy đẹp lắm");
  const prompt = P.captionPrompt({ title: "Váy hoa", platform: "tiktok", speech });
  assert.match(prompt, /TikTok/);
  assert.match(prompt, /Váy đẹp lắm/);
  assert.match(prompt, /Không dùng emoji/);
});

test("tab Đăng bài có thân thật, Cài đặt có công tắc tắt mặc định, Thư viện gửi video sang tab", () => {
  assert.match(html, /id="view-publish"[\s\S]*?id="publishBody"/);
  assert.doesNotMatch(html.match(/id="view-publish"[\s\S]*?<\/section>/)[0], /Đang làm/);
  assert.match(html, /<input type="checkbox" id="setPublishEnabled" \/>Bật đăng bài/);
  assert.match(html, /src="\/assets\/publish.js"/);
  assert.match(renderer, /data-publish-url=/);
  assert.match(renderer, /PublishView\?\.open\(\{ url: go\.dataset\.publishUrl/);
});

test("mọi icon tab Đăng bài có trong bảng ICONS", () => {
  const uiJs = fs.readFileSync(path.join(__dirname, "../desktop/assets/ui.js"), "utf8");
  const src = fs.readFileSync(path.join(__dirname, "../desktop/assets/publish.js"), "utf8");
  const used = new Set([...src.matchAll(/ic\("([^"]+)"\)/g)].map((m) => m[1]).concat(["loader", "sparkles", "x", "rotate-ccw"]));
  for (const name of used) assert.ok(uiJs.includes(`"${name}":`), name);
});

test("proxy FlowFit: chỉ Origin của chính Studio được đổi sang origin FlowFit, origin lạ giữ nguyên để bị chặn", () => {
  const { flowfitHeaders } = require("../src/server");
  const own = flowfitHeaders({ host: "127.0.0.1:18638", origin: "http://127.0.0.1:18638", "content-type": "application/json" }, 41000);
  assert.strictEqual(own.host, "127.0.0.1:41000");
  assert.strictEqual(own.origin, "http://127.0.0.1:41000");
  assert.strictEqual(own["content-type"], "application/json");
  const evil = flowfitHeaders({ host: "127.0.0.1:18638", origin: "https://evil.example" }, 41000);
  assert.strictEqual(evil.origin, "https://evil.example");
  assert.ok(!("origin" in flowfitHeaders({ host: "127.0.0.1:18638" }, 41000)));
});

test("#190 ngày giờ kiểu Việt: dd/mm/yyyy 24 giờ, ngày không có thật bị loại", () => {
  assert.strictEqual(P.parseVN("30/10/2026", "20:05"), "2026-10-30T20:05");
  assert.strictEqual(P.parseVN("1/2/2027", "7:30"), "2027-02-01T07:30");
  assert.strictEqual(P.parseVN("31/02/2027", "10:00"), "");
  assert.strictEqual(P.parseVN("10/30/2026", "10:00"), "", "kiểu Mỹ mm/dd bị loại");
  assert.strictEqual(P.parseVN("30/10/2026", "24:00"), "");
  assert.strictEqual(P.parseVN("30/10/2026", "8:00 PM"), "");
  assert.strictEqual(P.vnDate("2026-10-30T20:05"), "30/10/2026");
  assert.strictEqual(P.vnTime("2026-10-30T20:05"), "20:05");
  assert.strictEqual(P.localISO(new Date(2026, 0, 5, 9, 3)), "2026-01-05T09:03");
});

test("#190 nút nhanh: Ngay, +1 giờ, Tối nay 20:00 (đã qua thì khóa), Mai 11:00", () => {
  const morning = new Date(2026, 9, 30, 9, 41, 27);
  assert.strictEqual(P.quickTime("now", morning), "");
  assert.strictEqual(P.quickTime("hour", morning), "2026-10-30T10:41");
  assert.strictEqual(P.quickTime("tonight", morning), "2026-10-30T20:00");
  assert.strictEqual(P.quickTime("tomorrow", morning), "2026-10-31T11:00");
  const late = new Date(2026, 9, 31, 21, 0);
  assert.strictEqual(P.quickTime("tonight", late), null);
  assert.strictEqual(P.quickTime("tomorrow", late), "2026-11-01T11:00");
  assert.strictEqual(P.quickTime("hour", new Date(2026, 11, 31, 23, 30)), "2027-01-01T00:30");
});

test("#190 lịch tháng bắt đầu thứ Hai", () => {
  const nov = P.monthDays(2026, 10); // 1/11/2026 là Chủ nhật
  assert.strictEqual(nov.filter((d) => d === null).length, 6);
  assert.strictEqual(nov.at(-1), 30);
});

test("#190 danh sách dài: tìm bỏ dấu, sắp xếp mới nhất / tên, 200+ mục", () => {
  const items = Array.from({ length: 240 }, (_, i) => ({ title: i % 2 ? `Váy hoa ${i}` : `Áo len ${i}`, time: i }));
  const vay = P.filterVideos(items, { q: "vay HOA" });
  assert.strictEqual(vay.length, 120);
  assert.strictEqual(vay[0].title, "Váy hoa 239", "mới nhất trước");
  assert.deepStrictEqual(P.filterVideos(items, { q: "áo LEN 198" }).map((v) => v.title), ["Áo len 198"]);
  const byName = P.filterVideos([{ title: "b 10" }, { title: "b 2" }, { title: "a" }], { sort: "name" }).map((v) => v.title);
  assert.deepStrictEqual(byName, ["a", "b 2", "b 10"]);
  assert.strictEqual(P.fold("Đăng Bài"), "dang bai");
});

test("#190 hẹn giờ sai dạng / trống thì chưa cho Đăng", () => {
  const acc = { id: "a".repeat(12), platform: "tiktok", status: "ready" };
  const base = { enabled: true, source: "s", account: acc.id, accounts: [acc], kids: null, when: "", scheduleOn: true };
  assert.match(P.missing({ ...base, whenBad: true }), /dd\/mm\/yyyy/);
  assert.match(P.missing(base), /Chọn giờ đăng/);
  assert.strictEqual(P.missing({ ...base, scheduleOn: false }), "");
});
