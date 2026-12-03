# Chuẩn viết skill cho agent (#161)

Áp cho mọi file trong `flowfit/skills/`. Kiểm bằng `flowfit/tools/skill_lint.py` (chạy trong `npm run check:py` và mỗi lần lưu ở trang Quản lý skill).
Rút từ `anthropics/skills` (skill-creator) và đặc tả https://agentskills.io/specification: **mô tả là cơ chế tìm chính**, thân ngắn, chi tiết tách lớp, không lặp.

## 1. Hai loại file

| Loại | Tên | Nạp thế nào |
|---|---|---|
| Sổ tay | `_*.md` (`_base.md`, `_index.md`, `_qc.md` …) | agent luôn nạp (hoặc mở khi cần). Không front matter, mở bằng `# Tiêu đề`. Không vào bộ chọn. |
| Skill | mọi `*.md` khác | bộ chọn `flowfit/skill_select.py` chọn theo câu của người dùng; agent chỉ nạp skill được chọn + sổ tay `_base`. |

`README.md` là ghi chú cho người, không nạp.

## 2. Front matter (bắt buộc)

Mỗi trường **một dòng** `khoá: giá trị` (các parser cũ đọc từng dòng).

```yaml
---
id: R-hook-text                 # = tên file, không trùng trong khu
name: Chữ hook 1,5 giây đầu     # tên hiện trên UI
area: hau-ky                    # dao-dien | hau-ky | tao-anh | video-mau (khớp thư mục, xem mục 4)
description: Đặt chữ hook 3–7 âm tiết ở đầu video, có từ nhấn. Dùng khi mọi video cần giữ người xem 1,5 giây đầu.
triggers: chữ hook, hook đầu video, tiêu đề đầu, câu mở, hook text, opening title
inputs: lời / hình hook của clip 1, mẫu dựng
outputs: text.add vai trò hook (style.preset, style.emph)
examples: thêm hook ở đầu video | them chu hook cho clip | hook to hon chut
---
```

| Trường | Luật |
|---|---|
| `description` | 40–320 ký tự. **Làm gì + khi nào dùng** ("Dùng khi …", "Hợp …"). Viết cụ thể, không "skill hay", "mẫu chung". Đây là thứ bộ chọn và model đọc đầu tiên. |
| `triggers` | ≥ 3 cụm, tách bằng dấu phẩy. Cụm người dùng hay nói (tiếng Việt) + tên tiếng Anh. Bộ chọn bỏ dấu khi so, nên không cần viết bản không dấu. Tránh cụm quá chung ("video", "đẹp"): lint cảnh báo cụm dùng ở hơn 3 skill cùng khu. |
| `examples` | ≥ 2 câu thật kiểu người dùng (đời thường, có thể gõ tắt / không dấu), tách bằng `\|`. |
| `inputs` / `outputs` | một dòng: skill cần gì, trả ra gì (thao tác, trường JSON, ảnh). |
| tuỳ chọn | `load: always` (luôn nạp, không cần chọn — ví dụ `craft/`), và trường riêng của từng khu (`category`, `default_scenes`, `allow_match_cut`, `group`, `aspect`, `needs`, `optional`, `fits_skills`, `cost`, `duration_hint`). |

Trường cũ `desc` / `when` gộp vào `description` (lint báo lỗi nếu còn).

## 3. Thân

- **Dưới 200 dòng** cả file. Dài hơn thì tách phần tham khảo sang `_ten.md` cùng thư mục và chỉ đường tới nó.
- Mở bằng `# Tên`; các mục `## Khi dùng`, `## Không dùng khi`, `## Các bước`, `## Kiểm tra` khi hợp. Công thức Hậu kỳ giữ đúng các mục mà `skill_router.BRIEF` đọc (`Khi dùng`, `Các bước`, `Số liệu`).
- Mệnh lệnh ngắn, số liệu cụ thể, một ý một dòng. Không lặp luật đã có trong `_base.md` — viết "theo `_base.md` mục 8".
- Chỉ gọi tên có thật: thao tác của `post_edit.py` (`text.add`, `clip.trim` …), mục thư viện `library.json` (`noi-fade` …), công thức `R-*`. Lint báo tên không có.
- Không cookie / token / dữ liệu riêng; UI và lời nói dùng "tài khoản".

## 4. Khu và thư mục

| Khu (`area`) | Thư mục | Agent |
|---|---|---|
| `dao-dien` | `skills/*.md` (chủ đề), `craft/` (`load: always`), `nhom-sp/` (nhóm sản phẩm Chế độ nhạy cảm) | `director.py`, `brief_agent.py` |
| `hau-ky` | `skills/post/` (`recipes/`, `audio/`, `templates/`, `captions.md`, `motion.md`, `ops.md` …) | `post_agent.py` |
| `tao-anh` | `skills/image/` | `image_gen.py` |
| `video-mau` | `skills/post/styles/` | `video_references.py` |

## 5. Bộ chọn (System 1)

`skill_select.select(câu, khu)` → `{picks: [{id, key, area, score, tier, why}], tier, ms}`:

1. **(a) luật** — triggers / tên khớp nguyên cụm trên câu đã bỏ dấu, ~1 ms. Một skill thắng rõ thì dừng.
2. **(b) nhúng** — `multilingual-e5-small` ONNX đang dùng (không tải model mới), mỗi skill nhiều vector: mô tả, triggers, từng ví dụ. Cộng thưởng tầng (a), cổng ngưỡng: điểm thấp → rỗng, agent nạp mặc định (fail-open).
3. **(c) model nhẹ** — chỉ khi hai skill đầu sát điểm và agent cho phép, hỏi xếp lại.

Mỗi lượt chọn ghi `data/flowfit/router-stats.jsonl`. Bộ đánh giá: `flowfit/tests/skill_eval.jsonl`, chạy `.venv/bin/python tools/skill_eval.py`.

## 6. Viết skill mới — các bước

1. Chọn khu, đặt file đúng thư mục, `id` = tên file.
2. Viết `description` trước (làm gì + khi nào), rồi `triggers`, 2–4 `examples` chép từ câu người dùng thật.
3. Thân ngắn theo mục 3.
4. `cd flowfit && .venv/bin/python tools/skill_lint.py` sạch lỗi.
5. Thêm 1–2 câu vào `tests/skill_eval.jsonl`, chạy `tools/skill_eval.py`, top-1 không tụt.
