# QA #76 · v1 · head 7d19945 (+ QA test commit)

| AC | Proof |
|---|---|
| 1. 6 thao tác → rev 6; undo 2 lần → trạng thái sau thao tác 4 | `flowfit/tests/test_post_edit.py::test_six_ops_build_edit_and_two_undos_return_state_after_op_four` (undo trong một lô) + QA thêm `test_undo_in_separate_requests_and_after_restart_returns_state_after_op_four` (2 request riêng, lần 2 sau khi khởi động lại; đã thấy đỏ khi bỏ nhánh đọc `undo` trong `ops.jsonl` ở `post_edit.py:454`) |
| 2. Thao tác sai → 422, rev không đổi | `test_bad_ops_are_refused_with_422_and_rev_unchanged` (trim vượt 9 s, block rỗng, lô có một thao tác sai, undo quá số, src không có) |
| 3. SSE đủ `op` theo thứ tự, nối lại bằng Last-Event-ID | `test_sse_sends_ops_in_order_and_resumes_from_last_event_id` (uvicorn thật) |
| 4. Qua cổng Node: sự kiện đầu < 1 s | `test/flowfit.test.js` "/flowfit/* chuyển tiếp text/event-stream ngay" (server FastAPI giả giữ luồng 3 s) |
| 5. 2 job nối tiếp; khởi động lại → interrupted | `test_two_renders_run_one_after_another_and_write_mp4` (`first.finished <= second.started`, MP4 đúng độ dài) · `test_restart_marks_unfinished_jobs_interrupted` |
| 6. edit_cli op / undo / show | `test_edit_cli_op_undo_show` |
| 7. /api/post/render cũ + tab Hậu kỳ y như trước | `desktop/assets/post.js` không đổi; test cũ xanh trong check:py + npm test |
| 8. npm test · check:py · check · smoke | check-py.log 255 pass · npm-test.log 116 pass · check.log exit 0 · smoke.log exit 0 |

## Test gaps (not written)
- Medium: chưa có test `/api/post/render` cũ và `/edits/{id}/render` chạy cùng lúc thì nối tiếp (dùng chung `lock`; đọc code `post_render.py:149-159` thấy đúng).
- Medium: AC4 thử với server giả, chưa chạy luồng `/api/post/edits/{id}/stream` thật qua Node.
- Low: `edit_cli.py render` và `new` chưa có test; lỗi kết nối (URLError) in traceback thay vì 1 dòng.
- Low: `Last-Event-ID` lớn hơn số sự kiện hiện có thì client đợi im (không lỗi).

Không phải UI: không chụp màn hình.
