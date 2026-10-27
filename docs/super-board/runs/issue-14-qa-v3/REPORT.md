# QA v3 · #14 · PR #40 @ 9bcef2e

API only, không có màn hình nên không có ảnh chụp.

| AC | Kết quả | Bằng chứng |
|---|---|---|
| AC1 agy giả: đúng số clip, đủ trường; JSON hỏng lần 1 thì gọi sửa, lần 2 hợp lệ | ✅ | `test_storyboard_has_one_complete_clip_per_requested_clip`, `test_broken_json_first_time_is_sent_back_for_repair` |
| AC2 thoại vượt ngân sách âm tiết bị bắt sửa | ✅ | `test_dialogue_over_syllable_budget_is_sent_back_for_repair`, `test_validate_storyboard_rejects_long_dialogue_missing_fields_and_digits` |
| AC3 `npm run check:py` pass | ✅ | `check-py.txt`: 191 passed |

## Review R1 R2 (round 1) kiểm lại
- R1: `_base.md`, `thu-do.md`, `giau-mat.md` không còn brief keyframe / image-to-video; `test_director_prompt_never_briefs_flow_keyframe_or_image_to_video` khóa cả 3 skill. `keyframe_prompt` còn lại chỉ ở QC / replan (`director.py:394-475`, `server.py:229,306,696-711`), ngoài phạm vi #14 như PR ghi.
- R2: dò tay `validate_storyboard` với gốc là list, `scenes` None / dict / chuỗi, `transition` số, `dialogue` None / thiếu: đều thành dòng lỗi, không văng.

## Verify dự án
- `npm run check` exit 0 · `npm run smoke` exit 0 (`verify.txt`)
- Nhánh đã chứa staging mới nhất (0 commit sau).

## Test gaps (not written)
- Low: `purpose` là object (ví dụ `{"a":1}`) hoặc `kol_bible` là list vẫn qua kiểm vì `str(...)` khác rỗng. Không văng, chỉ lọt dữ liệu sai kiểu vào storyboard.
