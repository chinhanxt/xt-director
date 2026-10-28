# QA #79 v3 · head `1d1f298`

| AC | Kết quả | Bằng chứng |
|---|---|---|
| AC1 cuts khoảng lặng ±0,15 s | ✅ | `test_silence_cut_matches_the_silent_second_and_skips_speech` |
| AC2 Whisper thật ra words | ✅ | `test_vietnamese_sample_gives_words_with_increasing_stamps_inside_clip` chạy thật (model có cache, không skip) |
| AC3 caption.from_words | ❌ | `test_from_words_pause_after_function_word_never_ends_group` đỏ (2 ca) |
| AC4 cut_ranges dời phụ đề | ✅ | `test_cut_ranges_in_middle_shifts_later_captions_by_cut_length`, `test_cut_ranges_outside_trimmed_clip_never_lengthens_it` |
| AC5 số đo 2 clip thật | ✅ | bảng trong PR body |
| AC6 npm test / check:py / check / smoke | ❌ | npm test 116/116, check 17 file, smoke OK; check:py 274 passed, 2 failed (test AC3 mới) |

Bảng 10 câu của builder và test QA v1/v2 đều xanh. Lỗi chỉ hiện khi chữ có khoảng ngừng
≥ 150 ms (BREAK_GAP), điều Whisper thật hay trả; test cũ dùng mốc đều 50 ms nên không gặp.

## AC3 hỏng
Ngừng ≥ 150 ms ngay sau hư từ giữa câu vẫn để nhóm kết thúc bằng hư từ:

- K02 "Bạn sẽ không tìm được chiếc váy nào", ngừng sau "sẽ" và "không": ra `['Bạn sẽ', 'không tìm được', 'chiếc váy nào']`.
  `close()` (`flowfit/post_analyze.py:211`) tách được "sẽ" ra nhóm lẻ, rồi vòng gộp nhóm 1 âm tiết
  (`flowfit/post_analyze.py:231`) gộp ngược "sẽ" vào nhóm trước mà không kiểm lại luật hư từ.
- K02 "Mặc lên dáng rất là xinh mà lại", ngừng sau "dáng" và "là": ra `['Mặc lên dáng', 'rất là', 'xinh mà lại']`.
  "rất là" là một đơn vị (từ ghép) kết thúc bằng hư từ "là"; `close()` chỉ đẩy khi nhóm có > 1 đơn vị nên nhóm `rất là` đứng riêng.

Đúng là: chỗ ngắt giữa câu không bao giờ sau hư từ (kể cả cụm "rất là"); hư từ lẻ dồn sang nhóm sau cùng câu, không gộp ngược.

## Test gaps (không viết)
- Medium: nhóm 1 âm tiết giữa câu vẫn còn khi nhóm trước đã đầy: K04 "Mặc lên dáng rất là xinh mà lại không bị nóng." ra `['Mặc lên dáng rất là xinh\nmà lại không bị', 'nóng']`; nhóm đầu 1 âm tiết khi ngừng sau chữ đầu: K02 "Mình đã mặc thử rồi" (ngừng sau "đã") ra `['Mình', 'đã mặc thử rồi']`.
- Medium (từ v2): dồn nhiều hư từ liên tiếp có thể vượt giới hạn (fuzz câu vô nghĩa: K02 nhóm 6 âm tiết); câu thật hiếm gặp.
- Low: giới hạn ký tự mỗi dòng (K01 20, K02 18, K04 24) chưa áp.

Dò bằng `probe_real_sentences.py` (300 lượt ghép 15 câu bán hàng thật, khoảng ngừng ngẫu nhiên) (log trên máy QA).
Logs (máy QA, `*.log` bị gitignore): `test_post_analyze.log`, `npm-test.log`, `check-py.log`, `check.log`, `smoke.log`.
