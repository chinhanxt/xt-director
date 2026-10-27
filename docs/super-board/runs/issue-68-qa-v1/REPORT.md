# issue-68 QA v1

Head tested: `0b5d0f2` + QA test commit. Base: `staging`.

| AC | Proof | Result |
|---|---|---|
| 1 `import faster_whisper` sau `npm run check:py` | `ac1-import.txt`: faster_whisper 1.2.1, av 16.1.0 (venv mới tạo trong worktree) | ✅ |
| 2 Test chậm: mẫu tiếng Việt ra segments + timestamp tăng | `test_whisper_asr.py::test_vietnamese_sample_gives_text_with_increasing_timestamps` chạy thật (model cache), không skip | ✅ |
| 3 Video mẫu: không phụ đề gốc → `local-asr`; Whisper lỗi → `model-listen` | `test_local_whisper_transcribes_window_when_no_native_captions`, `test_whisper_error_falls_back_to_model_listen`, thêm `test_real_whisper_process_failure_falls_back_to_model_listen` (tiến trình whisper_asr.py thật chết) | ✅ |
| 4 Hậu kỳ bật tự hạ nhạc + clip có giọng → có đoạn hạ nhạc | `test_post_render.py::test_duck_with_real_whisper_puts_speech_spans_in_mix_plan` (Whisper thật, `duck_db > 0`, `speech` có span); lỗi Whisper vào notes: `test_whisper_error_is_logged_not_swallowed` | ✅ |
| 5 `check:py`, `check`, `smoke` pass | `check-py.txt` 220 passed · `check.txt` 17 file JS OK · `smoke.txt` server + UI + /admin/status OK | ✅ |

Mutation: bỏ `ValueError` khỏi except ở `video_references.py` `speech()` → test mới đỏ (`'failed' == 'done'`), trả lại → xanh.

Test gaps (not written):
- Medium: Video mẫu chưa có test chạy Whisper thật end-to-end (chỉ fake `local_asr` hoặc tiến trình lỗi).
- Low: `flow_import.py:61` vẫn gọi `voice_unify.py spans` bằng subprocess `check=True`, lỗi Whisper ở đó không qua `whisper_asr.run` nên thông báo kém rõ (ngoài phạm vi 3 tab của ticket).
- Low: Khóa giọng (`voice_unify.unify`) chưa có test tự động cho nhánh `whisper_asr.run`.

Không có AC giao diện: không chụp màn hình.
