# QA #79 v2 · head `716f05d`

| AC | Kết quả | Bằng chứng |
|---|---|---|
| AC1 cuts khoảng lặng ±0,15 s | ✅ | `test_silence_cut_matches_the_silent_second_and_skips_speech` |
| AC2 Whisper thật ra words | ✅ | `test_vietnamese_sample_gives_words_with_increasing_stamps_inside_clip` chạy thật (model có cache) |
| AC3 caption.from_words | ❌ | `test_from_words_keeps_sentence_final_function_word_with_its_sentence` đỏ |
| AC4 cut_ranges dời phụ đề | ✅ | `test_cut_ranges_in_middle_shifts_later_captions_by_cut_length`, `test_cut_ranges_outside_trimmed_clip_never_lengthens_it` |
| AC5 số đo 2 clip thật | ✅ | bảng trong PR body |
| AC6 npm test / check:py / check / smoke | ❌ | npm test 116/116, check OK, smoke OK; check:py 263 passed, 1 failed (test AC3 mới) |

## AC3 hỏng
Bản sửa v1 chỉ xử lý riêng "không". Mọi hư từ khác ở cuối câu / cuối lời vẫn bị `close()`
(`flowfit/post_analyze.py:197`) đẩy sang nhóm sau:

- K01 "Váy này đẹp quá! Mua ngay đi bạn ơi" ra `['Váy này đẹp', 'quá! Mua ngay đi bạn ơi']`
- K01 "Chất vải mát lắm, mặc đẹp quá" ra `['Chất vải mát lắm, mặc đẹp', 'quá']` (nhóm chỉ có hư từ)
- K02 cùng câu ra `['Chất vải mát lắm, mặc', 'đẹp', 'quá']`

Đúng là: hư từ ở cuối câu (có `.?!…`) hoặc cuối lời ở chung nhóm với chữ trước; không vắt qua cuối câu, không nhóm nào chỉ toàn hư từ.

## Test gaps (không viết)
- Medium: nhóm vượt giới hạn khi dồn nhiều hư từ liên tiếp sang nhóm sau (K02 `sẽ sẽ đang cái các không` = 6 âm tiết, giới hạn 5); câu thật hiếm gặp.
- Low: giới hạn ký tự mỗi dòng (K01 20, K02 18, K04 24) chưa áp; AC chỉ nói giới hạn âm tiết.

Logs: `test_post_analyze.log`, `npm-test.log`, `check-py.log`, `check.log`, `smoke.log`.
