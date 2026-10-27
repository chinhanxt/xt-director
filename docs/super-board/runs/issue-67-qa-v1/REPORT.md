# QA #67 · v1 · head 534249f

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 video.mp4 đúng đoạn + frames/, prompt xem/nghe | ✅ | `test_analysis_watches_selected_clip_and_uses_heard_speech`, `test_watched_clip_starts_at_selected_second_not_video_start` |
| 2 model-listen có segments; phụ đề gốc thắng | ✅ | `test_analysis_watches_selected_clip_and_uses_heard_speech`, `test_native_captions_win_over_heard_speech`, `test_heard_segments_are_clamped_to_selected_window` |
| 3 lỗi xem video rơi về ảnh + unknown | ✅ | `test_failed_video_watch_falls_back_to_frames`, `test_invalid_watch_output_falls_back_to_frames` |
| 4 không import post_tools; import OK | ✅ | `import.log`, `test_reference_analysis_imports_without_post_tools` |
| 5 check:py, check, smoke | ✅ | `check-py.log` 213 passed · `check.log` · `smoke.log` |

Kiểm đột biến: đổi `-ss start` thành `-ss 0` trong `cut` thì `test_watched_clip_starts_at_selected_second_not_video_start` đỏ (`['red'] != ['blue']`).
Chưa chạy: agy thật (`gemini-3.8-flash-high`) — tốn lượt, ngoài phạm vi lane.
