# QA #24 · v1 · head 798a3ea

Không có thay đổi giao diện: không chụp màn hình (chỉ engine + API).

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 redo clip 2 trong thread | ✅ | `test/engine-clip-plan.test.js:249` (đột biến bỏ câu snapshot của redoClip → đỏ) |
| 2 thread không mở được → khung cuối JPG | ✅ | `test/engine-clip-plan.test.js:280` (đột biến bỏ cắt khung → đỏ) |
| 3 luồng lần đầu giữ nguyên tin nhắn | ✅ | `test/engine-clip-plan.test.js:151` so với `test/fixtures/clip-prompts-legacy.json` |
| 4 npm test / check / smoke | ✅ | 65/65 · `npm-test.log`, `npm-check.log`, `npm-smoke.log`, `exit-codes.txt` |

Test QA thêm (đỏ khi đột biến, xanh trên code thật):
- threadUrl không phải `https://muse.ai/thread/<id>` không được điều hướng tới (đột biến `isMuseThreadUrl` luôn true → đỏ)
- clipIndex 0 / 4 / "abc" / -1 báo lỗi, không mở Chrome (đột biến bỏ kiểm phạm vi → đỏ)
- tên file `../ngoai.mp4` chỉ đọc trong media (đột biến bỏ `path.basename` → đỏ)

Test gaps (chưa viết, Medium/Low):
- redo clip 1 khi thread hỏng: không có khung cuối, chỉ prompt (Medium)
- redo với audioMode "off" gỡ tiếng clip mới (Medium)
- `/admin/generate` có redo + mode khác video, không prompt → 400 (Low)
- Muse thật: chưa chạy (chỉ chinhan chạy Muse thật)
