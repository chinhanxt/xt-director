# QA v3 · #87 · head `523f7bf`

## Kết quả: ❌ một lỗ High (sửa tay sai giá trị khi agent còn op chờ diễn)

| AC | Bằng chứng | Kết quả |
|---|---|---|
| Agent còn 3 op chờ diễn, sửa phụ đề: không op nào bị ghi đè, thứ tự khớp rev | e2e `post-timeline-ui.e2e.js:469` | ✅ |
| Test QA v1 (2 thao tác tay đúng thứ tự) vẫn xanh | e2e `:439`, unit `post-timeline.test.js` rebase | ✅ |
| Stream 6 op, rev order, Bỏ qua | e2e | ✅ |
| Kéo mép phụ đề ±1 khung, sửa chữ text.update | e2e | ✅ |
| Xem trước đúng chữ tại mốc | e2e | ✅ |
| Con trỏ ≥ 50 fps, đường cong, dừng trước khi kéo | e2e: 60 fps · 30 khung · dừng 82 ms (`e2e-timeline-gap.txt`). Lần chạy lúc máy tải 21 (1 worker khác chạy Chrome headless) ra 36 / 46 fps; code con trỏ không đổi ở `523f7bf` | ✅ |
| Không zoom lặp | `test/post-timeline.test.js` | ✅ |
| Ảnh chụp cạnh 08, 08b · quay 10 s | `08-hau-ky-hien.png`, `08b-hau-ky-hien-chat.png`, `con-tro-agent-10s.mp4/.gif` | ✅ |
| npm test · check · smoke | 136/136 · 19 file · smoke OK (`npm-test.txt`, `verify.txt`) | ✅ |
| Hồi quy #86 | e2e post-agent 10/10 · pytest test_post_edit 10/10 | ✅ |

## Lỗ High (data loss): sửa tay dựng từ `server` nhưng tọa độ / chỉ số lấy từ bản đang hiện

- `startDrag` (`desktop/assets/post-timeline.js:733`, `:752`) lấy `item` và `ch.t1` (giờ tuyệt đối trên timeline) từ `layout(st.edit)`, tức bản đang hiện.
- `send` (`:679`) áp `ch` lên `st.server.edit`. Khi op agent còn chờ diễn đã đổi vị trí clip (clip.trim / split / remove / cut_ranges) hoặc đổi chỉ số (fx.remove, text.remove, caption.set đổi số câu), `ch` rơi vào sai chỗ hoặc sai lượng.
- Witness: agent rev+2 `clip.trim` clip 1 bớt 1 s (chờ diễn). Người dùng kéo mép phải clip 2 vào 0,5 s. Gửi `clip.trim index 1 out 3` (3,5 bị kẹp về dur), muốn `out 2.5`: thao tác tay mất.
- Đối chứng: cùng thao tác, agent không cắt clip → gửi đúng 2.5 (e2e xanh 13/13).
- Test đỏ: `test/e2e/post-timeline-ui.e2e.js:521` (check "agent còn op cắt clip chờ diễn…").
- Sửa đúng trông như: thao tác tay nhắm đúng phần tử người dùng kéo với đúng lượng đã kéo, dù bản đang hiện còn trễ sau server. Ví dụ đơn giản: lúc bấm xuống (pointerdown / bấm đúp / Delete) mà hàng diễn còn op thì áp ngay các op đang chờ (như Bỏ qua cho phần còn lại) để bản đang hiện = server trước khi dựng `ch`; hoặc dịch `ch` sang bản server theo lượng kéo (delta) và danh tính phần tử.

## Test gaps (not written)
- Medium: khoảng hở mạng: op agent đã áp ở server nhưng sự kiện chưa tới client khi gửi `caption.set` cả mảng → vẫn có thể đè (cần kiểm `rev` gốc phía server).
- Medium: redo không có e2e (từ v1).
- Ghi chú merge: nhánh đang conflict với `staging` (`b391a94`, `ec592a3`, `0bbfc63`, `244fa8c` chạm flowfit); Builder nên rebase cùng vòng này.

root-cause-hash: eb94640cdcd8
