// Kịch bản AI (#28): dòng tóm tắt Tùy chọn và brief Trợ lý sang Đạo diễn AI.
const test = require("node:test");
const assert = require("node:assert");
const { optionsSummary, handoff } = require("../desktop/assets/script-ai.js");

test("tóm tắt Tùy chọn: provider · skill · số cảnh · thời lượng, bỏ skill trống", () => {
  assert.strictEqual(
    optionsSummary({ provider: "agy", skillName: "KOC review có thoại", count: "3", duration: "30s" }),
    "agy · KOC review có thoại · 3 cảnh · 30s"
  );
  assert.strictEqual(optionsSummary({ provider: "gemini", skillName: "", count: "5", duration: "20s" }), "Gemini · 5 cảnh · 20s");
});

test("brief Trợ lý sang Đạo diễn AI: skill, yêu cầu, thời lượng làm tròn lên, khung, thoại", () => {
  const h = handoff(
    { goal: "Review son Velvet 05", skill_id: "koc-review", total_seconds: 30, aspect: "9:16", dialogue: "none" },
    { actual_seconds: 24 },
    ["3 video review son", "Không thoại"]
  );
  assert.deepStrictEqual(h, {
    skillId: "koc-review",
    request: "Review son Velvet 05\n3 video review son\nKhông thoại",
    duration: "30s",
    aspect: "9:16",
    audio: "nodialogue",
  });
  assert.strictEqual(handoff({ dialogue: "vi" }, { actual_seconds: 70 }, []).duration, "60s");
  assert.strictEqual(handoff({ dialogue: "vi" }, null, []).audio, "on");
});
