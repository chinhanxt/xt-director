# QA #81 · v1 · head 649ab14 · ❌

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 thứ tự step → say → op → render → QC → done | ✅ | `flowfit/tests/test_post_agent.py:93` |
| 2 thao tác sai → 422 vòng sau, không áp nửa vời | ✅ | `flowfit/tests/test_post_agent.py:130` |
| 3 QC trượt 3 lần → dừng vòng 3, vẫn xuất + say lỗi còn lại | ✅ | `flowfit/tests/test_post_agent.py:145` |
| 4 2 tin chat nối tiếp; cancel giữ rev | ✅ | `flowfit/tests/test_post_agent.py:160` |
| 5 đóng stream giữa chừng, job vẫn tới done, nối lại đủ sự kiện | ✅ | `flowfit/tests/test_post_agent.py:229` |
| 6 npm test · check:py · check · smoke | ❌ | check:py 283 passed, 1 failed (test mới); npm test 116/116; check OK; smoke OK |

## Lỗ hổng High (đã viết test, đỏ 3/3 lần)
`test_manual_op_during_agent_apply_is_not_lost` (`flowfit/tests/test_post_agent.py:261`).
`post_agent.turn` gọi `h.plan` một lần cho cả lô (`flowfit/post_agent.py:173`) rồi `h.commit` từng trạng thái đã tính sẵn,
nghỉ PAUSE giữa các lần (`flowfit/post_agent.py:193-197`). Một POST /ops tay lọt vào khoảng nghỉ bị ghi đè:
edit.json mất thao tác tay, ops.jsonl có rev trùng.
- Witness: agent trả [HOOK, CTA], PAUSE 0.4 s, POST /ops text.add "Sửa tay" sau op đầu.
- Mong đợi: texts có cả 3 chữ, rev trong ops.jsonl tăng dần không trùng.
- Thực tế: texts chỉ còn ['Ai dáng nhỏ coi nè', 'Bấm giỏ hàng'].
- Sửa đúng trông như: kiểm cả lô một lần (giữ "không áp nửa vời"), rồi trước mỗi commit plan lại đúng thao tác đó trên edit.json hiện tại (hoặc khóa /ops trong lúc agent áp).

## Test gaps (not written)
- Medium: vòng 1 lỗi 422, vòng 2 agent trả `ops: []` → vẫn render nháp + QC rồi báo "Agent trả thao tác sai 3 vòng liền" (`flowfit/post_agent.py:188-210`). Sai thông điệp, tốn một lượt render.
- Medium: cancel giữa lúc đang áp (giữa hai commit) chưa có test giữ các thao tác đã áp; test hiện chỉ hủy lúc agy đang chạy.
- Low: kill tiến trình agy thật khi cancel chỉ được bảo đảm bởi `director.run_agy` (code cũ), test dùng agy giả.

root-cause-hash: 2962424de348
