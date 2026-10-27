# QA #9 · v1 · `6bbdfc4`

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1. grep Flow trong `flowfit/server.py` rỗng | ✅ grep exit 1 | `ac1-grep.txt` · `tests/test_server.py:43` |
| 2. `import server` OK; uvicorn cổng ngẫu nhiên, `/api/status` + `/api/skills` 200 | ✅ | `ac2-import.txt` · `ac2-uvicorn-live.txt` (KOL_DATA_DIR=flowfit/data, `/api/flow/accounts` 404) · `tests/test_server.py:147` |
| 3. `npm run check:py` pass, ghép 2 clip giả đúng tổng thời lượng | ✅ 170 passed | `check-py.txt` · `tests/test_server.py:48` (1.0 s + 1.5 s = 2.5 s) |
| 4. `npm run check`, `npm run smoke` pass | ✅ | `check.txt` · `smoke.txt` |

## Test-gap check

| AC | unit | integration | e2e |
|---|---|---|---|
| 1 | `test_server.py:43` | n/a | n/a: không có UI |
| 2 | n/a | `test_server.py:147` (uvicorn thật) | n/a: Electron nối ở GĐ2 |
| 3 | `test_server.py:48` (ffmpeg thật) | n/a | n/a |
| 4 | lệnh dự án | lệnh dự án | `npm run smoke` |

- Kiểm test: đổi vòng ghép thành `range(1, 1)` trong `assemble` → `test_assemble_joins…` đỏ; khôi phục → 10/10 xanh.
- High gap: không có.

## Test gaps (not written)

- Low: `POST /api/flow-import/packages/<slug không có>` trả 404 chưa có test (witness: slug `khong-co`).
- Low: `studio_agent` vẫn chờ `state["flow"]` (Builder đã ghi, ngoài phạm vi #9).

Không có screenshot: các AC đều là API / lệnh, không có giao diện.
