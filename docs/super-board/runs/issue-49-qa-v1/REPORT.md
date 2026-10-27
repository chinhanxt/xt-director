# QA #49 · v1 · head 7223541

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 grep rỗng; brief đủ thì `ready`, có "Tạo luồng", không tạo batch | ✅ | `ac1-grep.txt` · `flowfit/tests/test_studio_agent.py:37` (đổi lại câu Google Flow thì đỏ) |
| 2 Tạo luồng: Đạo diễn AI có ảnh SP + KOL, `/api/storyboard` gọi 1 lần, Storyboard hiện | ✅ | `test/e2e/script-ui.e2e.js:360` · `ac2-dao-dien-ai-sau-tao-luong.png` · createFlow của staging thì đỏ (`e2e-script-ui-mutant-staging-createFlow.txt`) |
| 3 chưa có ảnh SP thì hỏi ảnh, không có Tạo luồng | ✅ | `flowfit/tests/test_studio_agent.py:53` (bỏ nhánh kiểm ảnh thì đỏ) · UI: thẻ chỉ hiện khi `status==ready`, `script-ui.e2e.js:318` |
| 4 ảnh app cạnh 06b, 04b | ✅ | `docs/mockups/shots/06c-tro-ly-tom-tat.png`, `04c-dao-dien-ai-tu-tro-ly.png` · bản QA chụp lại ở đây |
| 5 npm test / check:py / check / smoke | ✅ | 90/90 · 199 passed · 16 file JS · smoke OK |

Thêm: e2e director-ui 14/14 (Đạo diễn AI bấm tay không đổi).

Viewport: app Electron cửa sổ cố định, e2e chụp 1520×930; không chụp tablet / mobile.

## Test gaps (not written)
- Medium: lỗi tải ảnh phiên (HTTP 404 từ `/flowfit/files/uploads/x.jpg`) chỉ ra toast, chưa có test.
- Medium: bấm Tạo luồng 2 lần liền (`st.flowing`) chưa có test; mong đợi `/api/storyboard` 1 lần.
- Medium: UI với phiên `collecting` vì thiếu ảnh SP (plan.ready = true) chưa có e2e riêng; server test `:53` giữ.
- Low: phiên `study` không ảnh SP vẫn Tạo luồng được, Đạo diễn AI báo "Cần ít nhất 1 ảnh sản phẩm".
- Low: tên ảnh `04c-dao-dien-ai-tu-tro-ly.png` trùng tiền tố với `04c-dao-dien-nang-cao.png` có sẵn.
