# QA issue #80 · v1 · head d948c20

Máy: 15 GB RAM, không GPU. Chạy nối tiếp, không job nặng nào khác cùng lúc.

## npm run check:py
```
........................................................................ [ 25%]
........................................................................ [ 50%]
........................................................................ [ 76%]
...................................................................      [100%]
283 passed in 410.74s (0:06:50)
real	12m58.909s
user	12m18.241s
sys	2m8.303s
```
## pytest -v tests/test_post_hf.py (HF_FRAME_DIR đặt, có render thật)
```
tests/test_post_hf.py::test_vietnamese_fonts_and_blocks_are_in_repo PASSED [ 14%]
tests/test_post_hf.py::test_sample_edit_builds_composition_that_passes_lint PASSED [ 28%]
tests/test_post_hf.py::test_unknown_caption_style_falls_back_to_k01_and_missing_block_is_skipped PASSED [ 42%]
tests/test_post_hf.py::test_draft_composition_is_540x960 PASSED          [ 57%]
tests/test_post_hf.py::test_other_hyperframes_render_process_is_found PASSED [ 71%]
tests/test_post_hf.py::test_two_overlay_renders_run_in_turn_and_wait_for_other_hyperframes_process PASSED [ 85%]
tests/test_post_hf.py::test_draft_render_has_captions_aac_and_right_duration PASSED [100%]
========================= 7 passed in 67.32s (0:01:07) =========================
	Elapsed (wall clock) time (h:mm:ss or m:ss): 1:08.95
	Maximum resident set size (kbytes): 254176
```
## npm test
```
ℹ tests 116
ℹ suites 0
ℹ pass 116
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 21127.327484
```
## npm run check
```
check: 17 file JS hợp lệ
```
## npm run smoke
```
smoke: server + UI + /admin/status OK (cổng 37681)
```
## Kiểm thử bằng đột biến (đã khôi phục, không commit)
| Đột biến | Test | Kết quả |
|---|---|---|
| `wait_machine` return ngay (bỏ chờ tiến trình HF khác) | `test_two_overlay_renders_run_in_turn_and_wait_for_other_hyperframes_process` | FAIL (bắt được) |
| K01 phụ đề giữ `opacity: 0` (không hiện chữ) | `test_draft_render_has_captions_aac_and_right_duration` | FAIL `assert 0.0 > 5` (bắt được) |

## Ngoài repo
`find ~/video-studio/post-projects ~/video-studio/library/fonts ~/.claude/skills -newermt '2026-10-28 16:00'` rỗng.
`~/video-studio/post-projects/_demo` bị xoá lúc 13:59 (trước khi card vào Ready 18:21), không do #80.

## Dấu tiếng Việt
`vi-diacritics-draft.png`: khung 0,5 s / 2,0 s / 3,4 s của bản nháp 540×960 (hook, phụ đề K01, CTA).
