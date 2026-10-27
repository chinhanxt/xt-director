# QA #11 · v1 · head ff27c35

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 429 claude ở tài khoản 1 chuyển sang tài khoản 2; gemini vẫn dùng tài khoản 1 | ✅ | `test/ai-proxy.test.js:66` |
| Authorization là token tài khoản được chọn; body + status + stream nguyên vẹn | ✅ | `test/ai-proxy.test.js:106` |
| Tắt proxy thì cổng 18639 đóng, bật lại thì mở | ✅ | `test/ai-proxy.test.js:198` · `proxy-toggle.txt` (server thật, `ss -ltn`) |
| `npm test`, `npm run check`, `npm run smoke` pass | ✅ | `npm-test.log` (20/20) · `npm-check.log` · `npm-smoke.log` |

Test QA thêm (`test/ai-proxy.qa.test.js`): giờ hồi Retry-After / retryDelay / mặc định 5 phút, hết nghỉ thì dùng lại, trần 4 lần thử, lỗi mạng trả 502 và nghỉ cả hai nhóm, phân nhóm theo model. Kiểm đột biến (MAX_ATTEMPTS 4→5, Retry-After ×1000→×100): 3 test đỏ, đã khôi phục.

Test gaps (not written):
- Medium: 429 ở lần thử cuối nghỉ 5 phút cố định, bỏ qua Retry-After (`src/ai-proxy.js:163`).
- Low: `POST /admin/ai/proxy` khi cổng 18639 đang bị chiếm (EADDRINUSE) chưa có test.
- Low: client ngắt giữa stream chưa có test hủy request upstream.

Không có UI: không chụp màn hình.
