# QA #29 · v1 · head 3185423

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1. API giả: payload đổi thứ tự / cắt / nối / âm thanh; tiến độ + file | ✅ | `test/post-ui.test.js` (payload, dB, tổng thời lượng, upload) · e2e giả 11/11 `e2e-fake.txt` |
| 2. Ghép thật 2 clip ffmpeg ra MP4 trong Thư viện | ✅ | e2e `--real`: `hau-ky-*.mp4` 3,75 s (2 + 2 − 0,25 hòa) · `e2e-real.txt`, `real/real-hau-ky-xuat.png` |
| 3. Ảnh cạnh 07 / 07b; npm test / check / smoke | ✅ | `fake/07-hau-ky.png`, `fake/07b-hau-ky-mo.png` · 63/63 · 13 file · smoke OK · pytest 177 passed |

Test gaps (not written):
- Medium: job render trả `error` → UI hiện lỗi, nút Xuất bật lại: chưa test nào giả job lỗi.
- Low: thanh cắt chặn ở MIN_KEEP 0,2 s (`desktop/assets/post.js:431`) chưa có test biên.
