# QA v2 · #5 · head eb1abf2 (sau rebase lên staging 300af25)

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1. 8 module + `skills/` + 5 test, không import module đã xóa | ✅ | `flowfit/tests/test_package_imports.py` (8 module import sạch trong venv mới, 13 chủ đề + `_base` + `_qc` + `craft/`, quét chuỗi module đã xóa) · `grep-removed.txt` |
| 2. `npm run check:py` chạy pytest và pass | ✅ | `check-py.txt`: venv tạo mới từ đầu, 57 passed (47 cũ + 10 mới) |
| 3. `npm run check`, `npm run smoke` pass; Node không bị đụng | ✅ | `check.txt`, `smoke.txt`, `node-test.txt` (10/10) · diff Node chỉ thêm 1 dòng `check:py` trong `package.json` |
| 4. `flowfit/.venv/`, `flowfit/data/` trong `.gitignore` | ✅ | `gitignore.txt` (`.gitignore:3`, `.gitignore:7`) |

Test mới thấy đỏ trước: chèn `import crew_runtime` vào `continuity.py` thì 2 test fail, gỡ ra thì xanh (không commit đột biến).

## Test gaps (not written)
- Low: lệnh grep trong AC1 chạy trên checkout có `flowfit/.venv/` sẽ khớp file của pygments trong venv (bị gitignore). Cây được track sạch: `git grep` rỗng.
- Low: `continuity.py` chỉ được kiểm import, chưa có test hành vi (nằm ngoài AC #5).

Không ảnh chụp: không AC nào đụng UI.
