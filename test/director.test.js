const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const Director = require("../desktop/assets/director.js");

const html = fs.readFileSync(path.join(__dirname, "../desktop/index.html"), "utf8");

test("số clip theo Thời lượng: mỗi clip tối đa 10 giây, 1–6 clip, giây mỗi clip như engine", () => {
  assert.deepStrictEqual(Director.clipLayout("30s"), { clips: 3, clipSec: 10 });
  assert.deepStrictEqual(Director.clipLayout("20s"), { clips: 2, clipSec: 10 });
  assert.deepStrictEqual(Director.clipLayout("15s"), { clips: 2, clipSec: 8 });
  assert.deepStrictEqual(Director.clipLayout("8s"), { clips: 1, clipSec: 8 });
  assert.deepStrictEqual(Director.clipLayout("5s"), { clips: 1, clipSec: 5 });
  assert.deepStrictEqual(Director.clipLayout("60s"), { clips: 6, clipSec: 10 });
});

test("body /flowfit/api/storyboard: skill, yêu cầu, ảnh đã tải lên, số clip, giây mỗi clip, tỉ lệ, model", () => {
  assert.deepStrictEqual(
    Director.storyboardBody({
      skillId: "koc_review",
      prompt: "  Review son kem lì  ",
      kolImage: "/files/uploads/kol_1.jpg",
      productImage: "/files/uploads/img_2.jpg",
      duration: "30s",
      aspect: "9:16",
      model: "gemini-3.8-flash-high",
    }),
    {
      skill_id: "koc_review",
      prompt: "Review son kem lì",
      kol_image: "/files/uploads/kol_1.jpg",
      product_images: ["/files/uploads/img_2.jpg"],
      clips: 3,
      duration: 10,
      aspect: "9:16",
      model: "gemini-3.8-flash-high",
    }
  );
  const bare = Director.storyboardBody({ skillId: "s", prompt: "", kolImage: "", productImage: "/files/uploads/a.jpg", duration: "5s", aspect: "16:9", model: "" });
  assert.strictEqual(bare.kol_image, null);
  assert.strictEqual(bare.model, null);
});

test("clipPlan: mỗi cảnh một {prompt, dialogue} đã sửa, bỏ cảnh không có prompt", () => {
  const sb = {
    scenes: [
      { purpose: "Hook", video_prompt: " Close-up A ", dialogue: " Ai môi khô? " },
      { purpose: "Thử màu", video_prompt: "Continuing B", dialogue: "" },
      { purpose: "Rỗng", video_prompt: "   ", dialogue: "x" },
      { purpose: "CTA", video_prompt: "Medium C", dialogue: "Bấm giỏ hàng nha!" },
    ],
  };
  assert.deepStrictEqual(Director.clipPlan(sb), [
    { prompt: "Close-up A", dialogue: "Ai môi khô?" },
    { prompt: "Continuing B", dialogue: "" },
    { prompt: "Medium C", dialogue: "Bấm giỏ hàng nha!" },
  ]);
  assert.deepStrictEqual(Director.clipPlan(null), []);
});

test("khung giờ từng clip: 0–10s, 10–20s, 20–30s", () => {
  assert.deepStrictEqual([0, 1, 2].map((i) => Director.clipRange(i, 10)), ["0–10s", "10–20s", "20–30s"]);
});

test("Prompt cố định giữ đủ id cũ của tab Sản xuất", () => {
  const before = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/batch-ids-before.json"), "utf8"));
  const start = html.indexOf('id="view-batch"');
  const section = html.slice(start, html.indexOf("<!-- VIEW: ACCOUNTS -->", start));
  const now = new Set([...section.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  assert.ok(before.length > 30, "fixture có đủ id");
  for (const id of before) assert.ok(now.has(id), id);
  for (const id of before) assert.strictEqual(html.split(`id="${id}"`).length - 1, 1, `trùng id ${id}`);
});

test("Thiết lập có Chế độ (Prompt cố định mặc định | Đạo diễn AI) + Skill, Nâng cao gập chứa Âm thanh / Lời thoại / Muse ghép / Tự làm lại", () => {
  assert.match(html, /data-dir-mode="prompt"[^>]*>Prompt cố định</);
  assert.match(html, /data-dir-mode="director"[^>]*>Đạo diễn AI</);
  assert.match(html, /id="dirSkillSelect"/);
  const adv = html.slice(html.indexOf('id="bulkAdvanced"'), html.indexOf("</details>", html.indexOf('id="bulkAdvanced"')));
  for (const id of ["bulkAudioSelect", "bulkDialogueInput", "bulkMuseStitchCheck", "bulkAutoRedoCheck"]) assert.match(adv, new RegExp(`id="${id}"`), id);
  assert.doesNotMatch(html.slice(html.indexOf('id="bulkAdvanced"'), html.indexOf(">", html.indexOf('id="bulkAdvanced"'))), /\bopen\b/);
});

test("Cài đặt có dòng FlowFit", () => {
  assert.match(html, /id="setFlowfitLine"/);
});

test("Đạo diễn AI có ô Muse ghép clip riêng: mặc định tắt, có title; ô cũ chỉ ở Prompt cố định", () => {
  const dir = html.match(/<label class="check director-only" title="([^"]+)">\s*<input type="checkbox" id="dirMuseStitchCheck"( checked)? \/>/);
  assert.ok(dir, "thiếu ô #dirMuseStitchCheck director-only");
  assert.strictEqual(dir[2], undefined, "ô ghép của Đạo diễn AI phải mặc định tắt");
  assert.ok(/ghép/.test(dir[1]) && /Hậu kỳ/.test(dir[1]), dir[1]);
  assert.match(html, /<label class="check prompt-only"[^>]*>\s*<input type="checkbox" id="bulkMuseStitchCheck" checked \/>/);
  const renderer = fs.readFileSync(path.join(__dirname, "../desktop/renderer.js"), "utf8");
  assert.match(renderer, /museStitch: plan \? Boolean\(\$\("#dirMuseStitchCheck"\)\?\.checked\)/);
});

test("#122 Chế độ nhạy cảm: ô director-only trong Nâng cao cạnh Muse ghép clip, mặc định tắt, có title", () => {
  const adv = html.slice(html.indexOf('id="bulkAdvanced"'), html.indexOf("</details>", html.indexOf('id="bulkAdvanced"')));
  const m = adv.match(/<label class="check director-only" title="([^"]+)">\s*<input type="checkbox" id="dirSensitiveCheck"( checked)? \/>\s*<span>Chế độ nhạy cảm \(18\+\)<\/span>/);
  assert.ok(m, "thiếu ô #dirSensitiveCheck director-only trong #bulkAdvanced");
  assert.strictEqual(m[2], undefined, "mặc định tắt");
  assert.ok(adv.indexOf("dirMuseStitchCheck") < adv.indexOf("dirSensitiveCheck"));
});

test("#122 body storyboard: sensitive: true chỉ khi bật, tắt thì body y như cũ", () => {
  const base = { skillId: "s", prompt: "", kolImage: "", productImage: "/files/uploads/a.jpg", duration: "20s", aspect: "9:16", model: "" };
  assert.strictEqual("sensitive" in Director.storyboardBody(base), false);
  assert.strictEqual("sensitive" in Director.storyboardBody({ ...base, sensitive: false }), false);
  assert.strictEqual(Director.storyboardBody({ ...base, sensitive: true }).sensitive, true);
});
