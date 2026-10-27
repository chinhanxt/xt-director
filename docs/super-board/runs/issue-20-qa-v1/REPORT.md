# QA #20 · v1 · head 8a0e598

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 403 license thì NO_LICENSE, không LIVE, lastError có license | ✅ | `test/ai-accounts.test.js` "quota 403 license" · `test/ai-license.qa.test.js` ca 1, 3, 5 |
| Chỉ nhóm Claude thì `quota.gemini === null`, proxy vẫn chọn cho `gemini-*` | ✅ | `test/ai-proxy.test.js` "gemini null vẫn được chọn" · `test/ai-license.qa.test.js` ca 3, 6, 7 |
| `npm test`, `npm run check`, `npm run smoke` pass | ✅ | `npm-test.log` 42/42 · `check.log` · `smoke.log` |

Ca biên QA thêm (`test/ai-license.qa.test.js`, 7 ca, 4 ca đỏ trên `staging`, xanh trên nhánh):
- 403 không phải license thì vẫn LIVE
- URL đầu 403 license, URL sau 200 thì LIVE
- NO_LICENSE gặp lỗi mạng không hồi sinh LIVE
- PAUSED gặp 403 license giữ PAUSED; bật lại vẫn bị proxy loại nhờ lastError
- Gemini 0% (chưa hồi) vẫn bị loại, không lẫn với null

Không có thay đổi UI: không chụp màn hình.
