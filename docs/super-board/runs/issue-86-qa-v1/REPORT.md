# QA #86 · v1 · head 171aa0e

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 chọn 2 clip + mẫu + K01, gửi chat; Nền cập nhật % và bước | ✅ | `test/e2e/post-agent-ui.e2e.js:170-202` · e2e-post-agent.log |
| 2 tab Sản xuất có vòng tiến độ; `done` giả ra toast có nút Mở | ✅ | `post-agent-ui.e2e.js:221-239` |
| 3 ngắt stream rồi nối lại: không mất, không trùng | ✅ | `post-agent-ui.e2e.js:206-214` (Last-Event-ID `[null,"7"]`, server phát chồng 1 sự kiện) |
| 4 hoàn tác gửi đủ `undo`; Dừng gọi `/cancel` | ✅ | `post-agent-ui.e2e.js:248-268` (3 undo, by user) |
| 5 Dựng tay mở giao diện cũ; e2e Hậu kỳ cũ xanh | ✅ | `post-agent-ui.e2e.js:280` · e2e-post-ui.log 11/11 |
| 6 ảnh app cạnh 08c / 08d / 08e / 08b | ✅ | shots/ |
| 7 npm test / check / smoke | ✅ | npm-test.log 124/124 · check.log 18 file · smoke.log OK |

Hợp đồng sự kiện đối chiếu với `flowfit/post_agent.py` (nhánh #81) và `flowfit/post_edit.py` (staging): `say`/`step`/`op`/`render`/`done`/`error`, `agent: true`, `cancelled`, `op.op == "undo"`, `url: /v1/media/...` khớp.

Kiểm test: đột biến bỏ chống trùng trong `reduce` và `undoOps` luôn trả 1: `test/post-agent.test.js` đều đỏ; mã đã trả lại.

Khung hình: app desktop Electron, chụp 1520×930 như mockup; tablet / mobile không áp dụng.

## Test gaps (not written)
- Medium: sự kiện `render` của #76 không có `frame`, nên khung mới nhất ở Nền luôn là bản nháp / clip đầu với server thật.
- Low: hàng đợi Xong ghi `Bản dựng <id>` cho bản dựng mở ở phiên khác (`/api/post/jobs` không có tên).
- Low: tổng bước ở chat đếm bước đã hoàn tác là xong (`3/4 bước`).
- Low: job không giữ qua khi tải lại app; theme tối chưa chụp.
- Low: "x/y thao tác" chỉ có x (#81 không báo tổng).
