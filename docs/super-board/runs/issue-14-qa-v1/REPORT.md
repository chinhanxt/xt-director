# issue-14 QA v1 · head `ff07913`

| AC | Kết quả | Bằng chứng |
|---|---|---|
| AC1 agy giả: đúng số clip, đủ trường; JSON hỏng lần 1 thì gọi sửa | ✅ | `test_storyboard_api.py:76`, `:94` |
| AC2 thoại vượt ngân sách âm tiết bị bắt sửa | ❌ | `:109`, `:120` xanh; nhưng `dialogue` không phải chuỗi làm `validate_storyboard` văng TypeError (500) thay vì gọi sửa — `test_non_string_dialogue_is_sent_back_for_repair` đỏ |
| AC3 `npm run check:py` | ❌ | 176 passed ở `ff07913`; 1 failed, 178 passed khi có test QA mới |

## Lỗi
- `flowfit/director.py:254` `count_syllables(s.get("dialogue"))` và `:257` `re.search(..., s.get("dialogue") or "")` nhận list/số
- `:250` đã ghi lỗi "thiếu 'dialogue'" nhưng hai dòng sau văng TypeError, `ask_json` không bắt, API trả 500
- Sửa đúng: khi `dialogue` không phải chuỗi thì bỏ qua đếm âm tiết / kiểm chữ số (vd. `d = s.get("dialogue") if isinstance(...) else ""`), lỗi đi vào vòng gọi sửa

## Test QA thêm
- `test_non_string_dialogue_is_sent_back_for_repair` — đỏ
- `test_ai_failing_every_attempt_returns_502` — xanh
- `test_storyboard_without_kol_image_sends_only_product_images` — xanh

## Test gaps (not written)
- Medium: `duration` / `aspect` không kiểm biên (duration 0 vẫn chạy, ngân sách 4 âm tiết)
- Low: cảnh không phải object (chuỗi) cũng văng AttributeError

Merge thử với staging `736a66f`: sạch.
root-cause-hash: 029a46dc7501
