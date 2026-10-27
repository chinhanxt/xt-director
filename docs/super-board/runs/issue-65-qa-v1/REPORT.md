# QA #65 · v1 · head 8b1279a

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 Hàm định dạng | ✅ | `test/ai-quota.test.js:10` · đột biến bỏ nhánh "reset đã qua" → đỏ; đổi chữ "{h}h {m}p" → đỏ |
| 2 Dữ liệu giả 4 ô | ✅ | `test/e2e/ai-accounts-ui.e2e.js:259` · ô: `5h100%Khả dụng` · `Tuần51%Làm mới sau 1 ngày 17h` · `5h96%Làm mới sau 3h 0p` · `Tuần—` |
| 3 Ảnh sáng + tối, 2 dòng mở | ✅ | `ac3-dong-mo-sang.png` · `ac3-dong-mo-toi.png` (Electron, cửa sổ 1520×930) |
| 4 npm test / check / smoke | ✅ | test 114/114 · check 17 file JS · smoke OK · e2e ai-accounts 9/9 |

Test gaps (not written):
- Medium: đếm lùi mỗi phút chỉ được kiểm bằng regex mã nguồn (`test/ai-quota.test.js:49`), chưa có test hành vi với đồng hồ giả.
- Low: tài khoản không có nhóm Claude vẫn hiện tooltip "Google chưa trả hạn mức này" ở ô Claude.
- Low: ranh giới `reset == now` (mutant `<=` → `<`) chưa ghim.
