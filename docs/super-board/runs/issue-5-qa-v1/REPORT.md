# QA #5 · v1 · head `4680b6f`

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1. 8 module + `skills/` (13 chủ đề + `_base`, `_qc`, `craft/`) + 5 test; không import module đã xóa | ✅ | `diff -rq` skills nguồn = rỗng · 8 module `import` sạch trong venv · mọi `import` trong `flowfit/*.py` đều resolve · grep AC1 rỗng khi chưa có `.venv`; có `.venv` thì chỉ khớp trong scipy (bên thứ ba, gitignore) |
| 2. `npm run check:py` chạy pytest và pass | ✅ | venv mới: 47 passed (1m06s) · lần 2 venv có sẵn: 47 passed · `check-py.txt` |
| 3. `npm run check` + `npm run smoke` pass; Node không bị đụng | ✅ | `check: 9 file JS hợp lệ` exit 0 · smoke OK exit 0 · `git diff ea333c2...4680b6f -- src desktop` = 0 dòng · `check-smoke.txt` |
| 4. `flowfit/.venv/`, `flowfit/data/` trong `.gitignore` | ✅ | `git check-ignore -v` → `.gitignore:3`, `.gitignore:7` |

## So với nguồn
- Module: chỉ `director.py` (bỏ nhánh `editor_skillbank`) và `studio_agent.py` (bỏ `postproduction=True`) khác nguồn.
- Test: chỉ khác đường `syspath_prepend`, đường `cleanup_history.py`, và bỏ đúng các assert gắn với module đã bỏ (`editor-skills.md`, `postproduction`).

## Test gaps (không viết)
- Low: `check-py.sh` không có test riêng; hai lần chạy thật (venv mới, venv có sẵn) đã phủ cả hai nhánh.
- Low: AC1 dùng `grep -r flowfit/` nguyên văn sẽ khớp scipy khi `.venv` tồn tại; nên dùng `--exclude-dir=.venv` hoặc `git grep`.

Không chụp ảnh: không AC nào đụng UI.
