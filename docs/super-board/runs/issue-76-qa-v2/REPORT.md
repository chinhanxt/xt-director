# QA #76 · v2 · head c09c124 (rebuild 1, sửa R1)

| AC | Proof |
|---|---|
| 1. 6 thao tác → rev 6; undo 2 lần → trạng thái sau thao tác 4 | `test_six_ops_build_edit_and_two_undos_return_state_after_op_four` · `test_undo_in_separate_requests_and_after_restart_returns_state_after_op_four` |
| 2. Thao tác sai → 422, rev không đổi | `test_bad_ops_are_refused_with_422_and_rev_unchanged`, nay có thêm `audio.set` nhạc `music-khong-co` (R1). Bỏ phần sửa ở `post_edit.py:425-428` thì test đỏ, trả lại thì xanh (`mutation-r1.log`) |
| 3. SSE đủ `op` theo thứ tự, nối lại bằng Last-Event-ID | `test_sse_sends_ops_in_order_and_resumes_from_last_event_id` |
| 4. Qua cổng Node: sự kiện đầu < 1 s | `test/flowfit.test.js` "/flowfit/* chuyển tiếp text/event-stream ngay" · 684 ms |
| 5. 2 job nối tiếp; khởi động lại → interrupted | `test_two_renders_run_one_after_another_and_write_mp4` · `test_restart_marks_unfinished_jobs_interrupted` |
| 6. edit_cli op / undo / show | `test_edit_cli_op_undo_show` |
| 7. /api/post/render cũ + tab Hậu kỳ y như trước | `desktop/assets/post.js` và route cũ không đổi trong diff; test cũ xanh |
| 8. npm test · check:py · check · smoke | `check-py.log` 255 passed · `npm-test.log` 116/116 · `check.log` 17 file JS hợp lệ · `smoke.log` OK |

R1: `audio.set` kiểm `music` với `audio_bed.catalog()` giống `/api/post/render` (`post_render.py:166-169`). `music: ''` vẫn được nhận (tắt nhạc), bài đúng trong catalog vẫn được nhận (`test_post_edit.py:174`).

## Test gaps (not written)
- Medium: chưa có test `/api/post/render` cũ và `/edits/{id}/render` chạy cùng lúc thì nối tiếp (chung `lock`, đọc code thấy đúng).
- Medium: AC4 thử với server giả, chưa chạy `/api/post/edits/{id}/stream` thật qua Node.
- Low: `audio.set` với `music: ''` (tắt nhạc) chưa có test riêng.
- Low: `edit_cli.py render` và `new` chưa có test.

Không phải UI: không chụp màn hình.
