# QA v1 · #7 · head 0e6613d

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1. 4 module + 2 test có trong `flowfit/` | ✅ | `source-diff.txt`: 4 module giống hệt `kol-studio/`; 2 test chỉ đổi `sys.path` và giả `post_tools` |
| 2. `npm run check:py` pass (gồm 2 test mới chép) | ✅ | `check-py.txt`: 126 passed · `new-tests.txt`: 2 file mới 69 passed |
| 3. `npm run check`, `npm run smoke` pass | ✅ | `check.txt` (10 file JS hợp lệ), `smoke.txt` (server + UI + /admin/status OK) |

Ràng buộc yt-dlp giữ nguyên: 180 giây, 300 MB, proxy riêng, chặn plugin/lệnh ngoài (`reference_download.py:18,210,242`), có test ở `test_video_references.py:115,133,273,286,313`.
Gộp thử với staging `8dc7a90`: sạch, 147 passed (`merged-staging.txt`).

## Test gaps (not written)
- Medium: `reference_analysis.transcribe` import `post_tools` (đã bỏ ở #5) → gọi thật sẽ ImportError; test dùng module giả. Phải có ASR thay thế trước khi nối tab Video mẫu.
- Low: `yt_dlp` không có trong `flowfit/requirements.txt` (kol-studio cũng không); đường tải thật chưa chạy trong venv này.

Không ảnh chụp: không AC nào đụng UI.
