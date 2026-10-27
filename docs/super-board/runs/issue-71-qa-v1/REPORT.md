# QA #71 · v1 · head `856d578`

| AC | Kết quả | Bằng chứng |
|---|---|---|
| AC1 Muse giả: `nodialogue` có "no music", không còn "background music"; `on` / `off` giống hệt | ✅ | `test/engine-clip-plan.test.js:265`; snapshot `30s-thoai-anh-sp`, `20s-im-lang`, `20s-api`, `15s-co-tieng-tu-thoai` khớp byte với `staging` ở cả 2 fixture |
| AC2 QC `nodialogue` + `music=true` thì `audio_ok=false` | ✅ | `flowfit/tests/test_qc_api.py:347` |
| AC3 QC `off` + transcript chỉ `[nhạc nền]` thì `dialogue_ok=true` | ✅ | `flowfit/tests/test_qc_api.py:393` (4 transcript × `off`/`nodialogue`) |
| AC4 4 lệnh kiểm | ✅ | npm test 115/115 · check:py 245 passed · check 17 file JS hợp lệ · smoke server + UI + /admin/status OK (log `*.log` bị .gitignore, chỉ giữ local) |

## Thử đột biến (chỉ chạy local, không commit)
- Bỏ dòng `data["audio_ok"] = False`: 3 test nhạc đỏ
- `spoken_syllables` đổi lại `count_syllables`: 6 test chú thích đỏ
- Trả `AUDIO_NODIALOGUE_INSTRUCTION` về bản cũ: test #71 + 2 snapshot đỏ

## Lỗ hổng test (chưa viết, Medium/Low)
- Medium · `asks_for_music` coi là "có xin nhạc" với `music-free`, `không dùng nhạc`, `nhạc cụ truyền thống` → clip có nhạc vẫn `audio_ok` đúng (lỏng, không đánh trượt oan)
- Low · `spoken_syllables`: ngoặc không đóng `[nhạc nền` vẫn tính 2 âm tiết; `*music*` tính 1

Không có ảnh chụp: không AC nào là giao diện (đổi duy nhất ở UI là chữ `title` của ô Âm thanh, `desktop/index.html:329`).
