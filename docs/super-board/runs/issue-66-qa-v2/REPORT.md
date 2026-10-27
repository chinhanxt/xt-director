# QA v2 · #66 · PR #73 @ 08d137f

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 clip.mp4 + thoại + chế độ trong prompt | ✅ | `test_qc_sends_real_clip_with_expected_dialogue_and_audio_mode` |
| 2 face_stable=false, score=8 → pass=false, needsRedo | ✅ | `test_qc_any_false_criterion_fails_even_with_good_score`, `test/clips.test.js` |
| 3 lỗi xem video → contact sheet | ✅ | `test_qc_falls_back_*` (3 test, gồm JSON video sai schema) |
| 4 nodialogue + transcript có lời → dialogue_ok=false | ✅ | `test_qc_speech_in_no_dialogue_mode_fails_dialogue`, thêm `off` |
| 5 npm test · check:py · check · smoke | ✅ | npm-test.txt · check-py.txt · check.txt · smoke.txt · e2e-clips-ui.txt |

Lỗi QA v1 (luồng Prompt luôn trượt dialogue_ok): đã sửa, `dialogue: null` = thoại tự do.

Test thêm: tắt tiếng có người nói, không thoại im lặng vẫn đạt, JSON video thiếu trường âm thanh, ngưỡng 7 ở nhánh contact sheet, audio_mode lạ → 422, QC cũ không có pass.

Khoảng hở chưa viết (Medium): AI ghi chú thích vào transcript (`[nhạc nền]`) ở chế độ nodialogue/off thì server đặt dialogue_ok=false — transcript-placeholder-probe.txt.
Low: audio_mode lấy từ ô chọn hiện tại, không theo chế độ lúc tạo luồng (giống redo).
