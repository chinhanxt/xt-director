# QA #87 · v1 · head a844913

Kết quả: ❌ — 7/7 AC đạt, nhưng có 1 lỗ hổng High (mất thao tác tay) cần sửa code app.

## AC
| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 · 6 op: con trỏ, đúng thứ tự rev, Bỏ qua áp ngay | ✅ | e2e-timeline.txt: "stream giả 6 sự kiện op", "2× … Bỏ qua" |
| 2 · kéo mép phụ đề gửi caption.set ±1 khung; sửa chữ gửi text.update | ✅ | e2e-timeline.txt |
| 3 · xem trước đúng chữ tại mốc | ✅ | e2e-timeline.txt |
| 4 · ≥ 50 fps, đường cong, dừng trước kéo, quay 10 s | ✅ | 60,0 fps · 30 khung · dừng 82 ms · con-tro-agent-10s.mp4 |
| 5 · không keyframe scale lặp vô hạn | ✅ | test/post-timeline.test.js:150 |
| 6 · ảnh app cạnh 08, 08b | ✅ | 08-hau-ky-hien.png, 08b-hau-ky-hien-chat.png |
| 7 · npm test, check, smoke | ✅ trên a844913 | npm-test.txt 134/134 · check.txt · smoke.txt |

Hồi quy: post-agent-ui e2e 10/10 (e2e-agent.txt) · post-ui e2e 11/11.

## Lỗ hổng High (test viết đỏ trước, app cần sửa)
Hai lần sửa tay trong lúc agent đang diễn:
- `enqueue` đặt thao tác tay bằng `unshift` (desktop/assets/post-timeline.js:239), nên lần sau chạy trước lần trước.
- Thao tác tay xếp hàng tính từ `st.edit` cũ (chưa có lần trước), và `caption.set` gửi nguyên mảng phụ đề, nên lần gửi sau ghi đè mất thay đổi lần trước.

Tái hiện (e2e-timeline-gap.txt): kéo câu 2 tới 2,9 s rồi câu 3 tới 5,3 s khi agent đang diễn fx.add.
- Thực tế gửi: [[1.458,2.62,5.292,7.9],[1.458,2.917,4.9,7.9]] — câu 3 về lại 4,9 s trên server.
- Đúng: gửi lần 1 trước; lần 2 giữ cả 2,9 s và 5,3 s.

Test đỏ: test/post-timeline.test.js:162 · test/e2e/post-timeline-ui.e2e.js:426

## Test gaps (not written)
- Medium: làm lại (redo) chưa có e2e.
- Medium: chế độ giảm chuyển động (prefers-reduced-motion) áp thẳng chưa có test.
- Low: thumbnail qua `<video #t=in>`, sóng âm giả (builder đã ghi).

Ảnh chụp ở cỡ cửa sổ app 1520×930 (app desktop Electron, không có bố cục tablet / mobile).
