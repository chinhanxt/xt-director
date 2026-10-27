# QA v1 · issue #16 · head 7c9ef9f

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 3 clip cắt + nối hòa: thời lượng = tổng − cắt − 0,25 s mỗi mối hòa ±0,1 s | ✅ | `flowfit/tests/test_post_render.py:86` (5,6 s) · mutant bỏ `trim_end` → đỏ (lệch 0,726 s) |
| Nhạc nền: có tiếng, −14 LUFS ±1 LU, clip gốc giữ hash | ✅ | `flowfit/tests/test_post_render.py:103` · mutant bỏ bước trộn nhạc → đỏ (−34,5 LUFS) |
| `npm run check:py` pass | ✅ | 176 passed (`verify.txt`) |

Thêm: `npm run check` + `npm run smoke` xanh (`verify.txt`). Không có UI: không chụp màn hình.

## Test gaps (not written)
- Medium: hai job gửi liền nhau chạy tuần tự (khóa `asyncio.Lock`) chưa có test.
- Medium: kiểu nối `trim` (liền, bỏ 1 khung) chưa có test thời lượng qua API.
- Low: `duck=True` + nhạc gọi Whisper thật; nhánh lỗi Whisper (ghi `notes`) chưa có test.
