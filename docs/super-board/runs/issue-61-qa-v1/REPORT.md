# QA #61 · v1 · head `23c1fa9`

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1. Summary chỉ nhóm Claude + `gemini-3-flash` 0.4 → `gemini["5h"]` 40, `weekly` null | ✅ | `test/ai-accounts.test.js:329` |
| 2. Summary có nhóm Gemini (5h 0.8, tuần 0.3) → dùng nhóm, không gọi `fetchAvailableModels` | ✅ | `test/ai-accounts.test.js:352` |
| 3. Dữ liệu cũ `{remaining, resetAt}` vẫn hiện thanh, proxy chọn đúng | ✅ | `test/ai-accounts.test.js:376` (list() trả nhóm) · `test/ai-proxy.test.js:350` (proxy dạng cũ) · `test/ai-proxy.test.js:376` (dạng nhóm) |
| 4. Ảnh app: "Gemini 5h …% · tuần —" cạnh "Claude 5h … · tuần …" | ✅ | `after-desktop.png` (trước: `before-desktop.png`, merge-base `89c9041`) · `test/e2e/ai-accounts-ui.e2e.js:242` |
| 5. `npm test`, `npm run check`, `npm run smoke` | ✅ | `verify.txt`: 110/110 · 16 file · smoke OK |

## Kiểm test (mutation, không commit)
- `if (quota && !quota.gemini)` → `if (quota)`: 1 test đỏ (AC2).
- `quotaGroup` bỏ chuyển dạng cũ: 2 test đỏ (AC3).
- `weekly.remaining` null → 100: 3 test đỏ (AC1).

## Test gaps (chưa viết)
- Medium: e2e không nạp dạng cũ thô vào renderer; renderer chỉ nhận dữ liệu qua `publicView` (`src/ai-accounts.js:90`), đã có unit test.
- Low: tài khoản hết cả Gemini lẫn Claude chỉ hiện nhãn "Nghỉ Claude" với tooltip "Gemini vẫn dùng được" (`desktop/renderer.js:638`); có từ trước #61, ngoài AC.

App desktop Electron, khung cố định 1520×930: không chụp tablet / mobile.
