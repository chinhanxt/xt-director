# QA #23 · v1 · head 3e14404

Server thật (dữ liệu tạm) + Chrome headless 1520×930, một trình duyệt.

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 4 nhóm + 4 mục mới, 10 mục mở đúng view | ✅ | `browser-check.txt`, `01-sidebar.png`, `view-*.png` |
| `npm run smoke` kiểm 10 `data-view` | ✅ | smoke OK; bỏ 1 `data-view` thì smoke báo "sidebar có 9 data-view, cần 10" |
| `npm run check`, `npm test` | ✅ | check: 10 file JS hợp lệ · test: 17/17 pass |

Thêm: dòng AI agy ẩn khi chưa có `/admin/ai/proxy`; menu gửi ở Thư viện mở Hậu kỳ / Đăng bài; 0 lỗi JS trên trang; 0 icon thiếu; không emoji.

Test gaps (not written): nhánh hiện dòng AI agy khi `/admin/ai/proxy` trả dữ liệu (Medium, route chưa có ở `staging`).
