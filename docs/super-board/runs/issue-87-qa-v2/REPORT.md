# QA #87 · v2 · head 0a577ef

Kết quả: ✅ — lỗ hổng High của v1 đã sửa, 7/7 AC đạt.

## AC
| AC | Kết quả | Bằng chứng |
|---|---|---|
| Test QA v1 xanh (2 thao tác tay lúc agent diễn) | ✅ | test/post-timeline.test.js:162 ok · e2e "hai lần kéo mép phụ đề trong lúc agent đang diễn" ok |
| 1 · 6 op: con trỏ, đúng thứ tự rev, Bỏ qua áp ngay | ✅ | e2e-timeline.txt |
| 2 · kéo mép phụ đề caption.set ±1 khung; sửa chữ text.update | ✅ | e2e-timeline.txt |
| 3 · xem trước đúng chữ tại mốc | ✅ | e2e-timeline.txt |
| 4 · ≥ 50 fps, đường cong, dừng trước kéo, quay 10 s | ✅ | 51,7 fps · 26 khung · dừng 83 ms · con-tro-agent-10s.mp4 |
| 5 · không keyframe scale lặp vô hạn | ✅ | test/post-timeline.test.js:150 |
| 6 · ảnh app cạnh 08, 08b | ✅ | 08-hau-ky-hien.png, 08b-hau-ky-hien-chat.png |
| 7 · npm test, check, smoke | ✅ | npm-test.txt 134/135 · verify.txt |

npm test: 1 test hỏng không thuộc nhánh — `test/ai-proxy.test.js:209` đòi cổng 18639 trống, nhưng app EM BÔNG thật của chinhan (electron) đang giữ cổng đó trên máy QA. Nhánh không đụng `src/` hay test này. 11/11 test timeline xanh.

fps 51,7 (v1: 60,0): máy đang chạy song song một builder khác; vẫn trên ngưỡng 50.

Hồi quy: post-agent-ui e2e 10/10 (e2e-agent.txt).

## Test-gap check (diff rebuild 0a577ef)
- Thứ tự: thao tác tay FIFO, trước op agent còn chờ — test/post-timeline.test.js:162.
- Giữ thay đổi trước: op dựng từ edit mới nhất lúc gửi — e2e post-timeline-ui:426.
- Lỗi khi dựng (chỉ số không còn vì agent đã xóa khối): `manual()` ném lỗi, `send` báo toast và trả về bản trước — đọc code, chưa có test.

## Test gaps (not written)
- Medium: lỗi dựng / gửi thao tác tay (chỉ số ngoài mảng, POST /ops lỗi) trả về bản trước — chưa có test.
- Medium: agent chèn / xóa khối trước chỉ số mà thao tác tay đang chờ trỏ tới → thao tác áp vào khối khác (chỉ số tính lúc kéo).
- Medium: làm lại (redo) chưa có e2e · prefers-reduced-motion chưa có test (từ v1).

Ảnh chụp ở cỡ cửa sổ app 1520×930 (app desktop Electron, không có bố cục tablet / mobile).
