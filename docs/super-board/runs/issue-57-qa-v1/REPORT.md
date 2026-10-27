# issue-57 QA v1 · head `836feac`

| AC | Kết quả | Bằng chứng |
|---|---|---|
| AC1 cha giả bị SIGKILL, uvicorn tự thoát ≤10 giây | ✅ | `test/flowfit.test.js:176` 5,7 giây · server.py thật: thoát sau 5,08 giây, nhóm tiến trình trống |
| AC2 uvicorn cũ từ pidfile bị kill, còn 1 tiến trình | ✅ | `test/flowfit.test.js:211` |
| AC3 pidfile trỏ tiến trình khác thì không kill | ✅ | `test/flowfit.test.js:232` (`sleep 60`) · thêm `:249` uvicorn server:app của thư mục khác |
| AC4 `npm test` · `check:py` · `check` · `smoke` | ✅ | 102/102 · 207 passed · 16 file JS hợp lệ · server + UI + /admin/status OK |

## Kiểm trên server.py thật
- `FlowfitService` trỏ `flowfit/` thật (`.venv` do `check:py` tạo), `kill -9` tiến trình cha
- uvicorn tự thoát sau 5,08 giây, `pgrep -g <pgid>` trống

## Test QA thêm
- `pidfile trỏ uvicorn server:app của thư mục KHÁC: không bị kill` — xanh; đỏ khi bỏ kiểm `/proc/<pid>/cwd` trong `isOurUvicorn` (máy có uvicorn server:app khác, vd. KOL Studio)

## Test gaps (not written)
- Medium: uvicorn mồ côi sinh trước bản này (không có pidfile, không có `FLOWFIT_PARENT_PID`) không được dọn; phải tắt tay một lần
- Low: hai bản app cùng `dataDir` chạy song song thì bản sau tắt uvicorn đang sống của bản trước
