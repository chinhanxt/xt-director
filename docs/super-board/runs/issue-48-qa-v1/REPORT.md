# QA #48 · v1 · head `f9051cb`

Kịch bản AI (provider agy) xếp hàng chung với FlowFit `run_agy`.

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1. Kịch bản AI + storyboard cùng lúc chạy nối tiếp, cả hai đúng | ✅ | `flowfit/tests/test_agy_text_api.py:59` · e2e thật Node → uvicorn FlowFit: `e2e.log` (`serial: true`, storyboard 2 cảnh, script 2 prompt) |
| 2. `--gemini_dir` tạm riêng, workspace bị xóa | ✅ | `flowfit/tests/test_agy_text_api.py:74` · `e2e.log` (`scriptGeminiIsolated`, `workspacesRemoved`) |
| 3. FlowFit tắt: agy tại chỗ vẫn chạy, 2 lệnh nối tiếp | ✅ | `test/script-agy.test.js` "agy dự phòng (FlowFit không chạy)…" |
| 4. Gemini / Claude / Muse-Spark như trước | ✅ | `test/script-agy.test.js` "provider cũ: …" |
| 5. `npm test` · `check:py` · `check` · `smoke` | ✅ | 91/91 · 202 passed · 16 file JS · smoke OK |

Red check (mutation, không commit):
- bỏ `async with _lock` trong `run_agy` → AC1 test đỏ ("hai lệnh agy chồng thời gian")
- `--gemini_dir` trỏ `~/.gemini` → AC2 test đỏ
- bỏ chuỗi `_agyChain` trong Node → AC3 test đỏ

Không có screenshot: không AC nào là giao diện. Tín hiệu "đang xếp hàng" của UI được kiểm qua `/admin/ai/agy-queue` (`e2e.log`: `waiting: true` khi lệnh script đang chờ storyboard).

Chạy lại e2e: `node docs/super-board/runs/issue-48-qa-v1/run.js "$PWD" "$(mktemp -d)"` (cần `flowfit/.venv`).

## Test gaps (not written)
- Medium · FlowFit báo `running` nhưng cổng chết: trả `Lỗi agy: connect ECONNREFUSED 127.0.0.1:<port>` (`refused.log`), không rơi về đường dự phòng, không phải câu tiếng Việt. `src/server.js` `_runScriptAgy`.
- Medium · Lỗi không phải `DirectorError` trong `/api/agy/text` (vd thiếu file agy → `FileNotFoundError`) ra 500 text thô; Node hiện `Lỗi agy: Internal Server Error`. `flowfit/server.py` `agy_text`.
- Medium · Nút "AI đang bận việc khác, đang xếp hàng…" trong `desktop/renderer.js` chưa có test UI.
- Low · Đường dự phòng: lệnh đầu lỗi thì lệnh sau vẫn chạy (`_agyChain = run.catch`) chưa có test riêng.
