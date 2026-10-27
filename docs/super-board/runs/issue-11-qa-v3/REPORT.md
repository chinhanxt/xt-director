# QA v3 · issue #11 · head `529b8e1`

Lệnh: `npm test && npm run check && npm run smoke` — cả ba exit 0.

| AC | Kết quả | Bằng chứng |
|---|---|---|
| AC1 429 claude chuyển tài khoản 2, gemini vẫn dùng tài khoản 1 | ✅ | `test/ai-proxy.test.js:66`, giờ hồi riêng nhóm `test/ai-proxy.qa.test.js:72` |
| AC2 Authorization = token tài khoản, body + status nguyên vẹn | ✅ | `test/ai-proxy.test.js:106`; host lạ không nhận token `test/ai-proxy.qa.test.js:157`; path + query tới đúng upstream `test/ai-proxy.qa.test.js:179` |
| AC3 tắt proxy cổng 18639 đóng, bật lại mở | ✅ | `test/ai-proxy.test.js:198` |
| AC4 npm test, check, smoke | ✅ | `npm-test.txt` 25/25 · `npm-check.txt` · `npm-smoke.txt` |

Test mới (v3): URL gửi upstream giữ path + query, kể cả upstream có path gốc và đường dẫn `//host/x`.
Kiểm đột biến: bỏ `search` ở `src/ai-proxy.js:113` thì test mới đỏ; đã khôi phục.

Test gaps (not written):
- Low · `Retry-After` dạng ngày HTTP (`Wed, 21 Oct ...`) bị bỏ qua, rơi về retryDelay / 5 phút (`src/ai-proxy.js:28`).
- Low · cổng 18639 đang bận (EADDRINUSE) khi bật proxy.
- Không chạy với agy thật (`CLOUD_CODE_URL`): cần tài khoản thật, chinhan bật.
