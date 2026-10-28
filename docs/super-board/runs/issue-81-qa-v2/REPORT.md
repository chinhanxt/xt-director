# QA #81 · v2 · head 29ad206 · ✅

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 thứ tự step phân tích → say → op từng cái → render nháp → QC → done; edit.json có phụ đề, hook, CTA, fx | ✅ | `flowfit/tests/test_post_agent.py:93` |
| 2 thao tác sai → 422 vòng sau, sửa đúng → xong, không áp nửa vời | ✅ | `flowfit/tests/test_post_agent.py:130`, `:283` |
| 3 QC trượt 3 lần → dừng vòng 3, vẫn xuất + say lỗi còn lại | ✅ | `flowfit/tests/test_post_agent.py:145` |
| 4 2 tin chat nối tiếp; cancel dừng job, rev giữ nguyên | ✅ | `flowfit/tests/test_post_agent.py:160`, `:296` |
| 5 đóng stream giữa chừng, job vẫn tới done, nối lại đủ sự kiện | ✅ | `flowfit/tests/test_post_agent.py:229` |
| 6 npm test · check:py · check · smoke | ✅ | check:py 286 passed; npm test 116/116; check 17 file JS; smoke OK |

- Lỗi QA v1 (sửa tay bị ghi đè): `test_manual_op_during_agent_apply_is_not_lost` xanh, 3/3 lần chạy `test_post_agent.py` 10 passed.
- Lần chạy check:py đầu: 285 passed, 1 failed `test_video_references.py::test_native_timeout_kills_process_group`
  (ProcessLookupError, test cũ không thuộc #81, đo thời gian lúc máy tải nặng). Chạy riêng 3/3 xanh; chạy lại cả bộ 286 passed (`pytest.txt`).
- Hủy kill agy thật: `director.run_agy` bắt BaseException và `os.killpg` (`flowfit/director.py:126-133`); test dùng agy giả.

## Test gaps (not written)
- Low: vòng cuối (3) mà thao tác hết hợp lệ do sửa tay giữa chừng, nếu chưa có nháp nào được QC thì bản cuối xuất không qua QC và không có `say` nêu lý do (`flowfit/post_agent.py:199-232`).
- Low: agy thật + render thật chưa chạy (API thuần, test dùng bản giả theo AC).
