# QA #10 · v1 · head 8542534 (code) · non-visual (API), không có ảnh chụp

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 login PKCE S256 + finish lưu email | ✅ | `test/ai-accounts.test.js:90` |
| 2 quota 2 nhóm × 2 cửa sổ, DIE | ✅ | `test/ai-accounts.test.js:134`, `:170` |
| 3 file 600, không secret trong git | ✅ | `test/ai-accounts.test.js:116`, `test/ai-accounts.qa.test.js:103`, `secret-grep.log` |
| 4 check, smoke, npm test | ✅ | `check.log`, `smoke.log`, `npm-test.log` (10/10) |

Test QA thêm (mỗi test đã thấy đỏ khi phá dòng được bảo vệ, rồi xanh lại):
- không lộ refresh token qua quota / toggle / DIE / danh sách
- file cũ 644 được ghi lại 600
- đăng nhập lại cùng email: cập nhật token, không trùng
- code sai: 400, không lưu
- mất mạng khi làm mới token: giữ LIVE, không đánh DIE

Test gaps (not written):
- Medium · `remainingFraction: null` cho 100% (Python `or 0.0` cho 0%) · `src/ai-accounts.js:52`
- Medium · bucket hết lượt mà Google bỏ trường `remainingFraction` (proto3 bỏ giá trị 0) sẽ hiện 100%; giống bản Python, chưa kiểm được với API thật
- Low · `/admin/*` không có token, CORS `*`: trang web lạ có thể gọi `/admin/ai/*` trên 127.0.0.1 (kiểu có sẵn của mọi route admin)
- Low · finish với state lạ dùng verifier mới nhất (`src/ai-accounts.js:163`)
