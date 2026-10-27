# issue-15 QA v1

Head tested: `54e7786` (builder) + `da54684` (QA test)

## npm run check:py
```
198 passed, 1 warning in 30.65s
```

## pytest -v tests/test_qc_api.py
```
tests/test_qc_api.py::test_qc_builds_six_frame_sheet_and_returns_verdict PASSED [ 16%]
tests/test_qc_api.py::test_qc_failing_clip_returns_issues_fix_and_passes_feedback PASSED [ 33%]
tests/test_qc_api.py::test_qc_agy_error_returns_clear_502 PASSED         [ 50%]
tests/test_qc_api.py::test_qc_agy_timeout_returns_502_without_hanging PASSED [ 66%]
tests/test_qc_api.py::test_qc_real_hanging_agy_is_killed_and_returns_502 PASSED [ 83%]
tests/test_qc_api.py::test_qc_rejects_missing_clip_bad_video_and_foreign_images PASSED [100%]
============================== 6 passed in 6.38s ===============================
```

## Mutation check (new hang test)
- killpg + communicate removed from run_agy: test fails (`agy … vẫn chạy sau khi hết giờ`)
- wait_for removed: test fails (TimeoutError after 20 s)

## contact-sheet.jpg
ffmpeg testsrc 360x640 3 s through `contact_sheet`: 1080x1280, 3x2 = 6 frames (t = 0, 0.5, 1, 1.5, 2, 2.5 s).
