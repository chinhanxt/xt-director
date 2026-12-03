---
id: R-hook-text
name: Chữ hook 0–1,5 s (8 kiểu H01–H08, có từ nhấn)
area: hau-ky
description: Đặt chữ hook 3–7 âm tiết trên khung 0, có từ nhấn, đọc xong trước 1,5–3 s (8 kiểu H01–H08). Dùng khi mọi video cần giữ người xem ở giây đầu, trừ khi người dùng bảo không chữ.
triggers: chữ hook, hook đầu video, chữ mở đầu, tiêu đề đầu video, câu mở, hook text, opening title
inputs: lời / hình hook của clip 1, mẫu dựng
outputs: thao tác `text.add` vai trò hook (style.preset, style.emph)
examples: chữ hook to hơn chút | thêm hook ở đầu video | doi chu hook thanh Mặc vô là ốm
category: retention
cost: nhẹ
---

# R-hook-text — Chữ hook 0–1,5 s

## Khi dùng
- Luôn, trừ khi người dùng bảo không chữ. Chữ hook nói cùng ý với lời/hình hook, rút còn 3–7 âm tiết.

## Không dùng khi
- Hook là lời nói rất rõ và phụ đề K05 đã đập chữ đó: không chồng thêm chữ hook cùng nội dung.
- Chữ hứa điều footage không chứng minh (## Chọn kiểu (`style.preset`, theo mẫu / ngành hàng)
Bản xuất tự vẽ kiểu (CSS + GSAP trong `post_hf.py`, xem trước giống hệt bản xuất). Mỗi kiểu: một chuyển động vào, đứng yên, mờ ra 0,15 s; không zoom lặp.

| Kiểu | Tên | Trông thế nào | Hợp với mẫu / ngành |
|---|---|---|---|
| `H02` | Vệt dạ quang (**mặc định**) | Chữ trắng viền đen, từ nhấn chữ đen trên vệt vàng quét từ trái | `thu-do`, thời trang, mọi hook câu hỏi |
| `H01` | Nhấn màu | Chữ trắng viền đen, từ nhấn vàng to hơn 12 %, từng chữ nổi lên | `koc-noi`, `giai-thich`, `nhieu-san-pham` |
| `H03` | Hai cỡ chữ | Dòng dẫn nhỏ, cụm nhấn thành dòng chốt to (Anton, màu nhấn) | `truoc-sau`, `gia-dung-demo`, kết quả trước |
| `H04` | Hộp nghiêng | Hộp đỏ đặc nghiêng −3°, từ nhấn vàng | `sale-chot-don`, `giau-mat`, sale / giá |
| `H05` | Từng chữ cái | VIẾT HOA, từng chữ cái hiện từ dưới lên | `unbox`, hàng mới về |
| `H06` | Lướt sáng | Serif Playfair, từ nhấn vàng kim có vệt sáng lướt một lần | `chi-tiet-phu-kien`, trang sức, ánh kim |
| `H07` | Viền dày bóng cứng | VIẾT HOA viền 14 px, bóng đỏ cứng, nghiêng −2° | `doi-do-chop-mat`, chữ đập 1–2 từ |
| `H08` | Sang trọng | Dòng dẫn nhỏ giãn chữ + cụm nhấn serif màu champagne trên nền mờ | `lookbook`, `my-pham` |

## Chọn từ nhấn (`style.emph`)
- 1–2 âm tiết **có trong câu hook**: tên sản phẩm, chất liệu hoặc lợi ích chính ("ánh kim", "tôn dáng", "gọn hẳn", "Sale sốc").
- Không nhấn từ đệm (nè, nha, coi, luôn, quá…). Không chỉ định thì bản xuất tự nhấn 1–2 âm tiết có nghĩa cuối câu.
- `H03`, `H08`: cụm nhấn thành dòng chốt to, nên chọn cụm ngắn ≤ 2 âm tiết.

## Các bước
```json
{"op": "text.add", "t0": 0.0, "t1": <T_het_hook>, "text": "<3-7 âm tiết>", "pos": "top", "style": {"role": "hook", "preset": "H02", "emph": "<từ nhấn>"}}
```
- `t0` = 0,0: chữ **đọc được ngay khung 0** (ảnh bìa); bản xuất chỉ chạy phần nhấn (vệt, màu, vệt sáng) mà không ẩn chữ. Hook vào sau 0 s (`t0` ≥ 0,05) thì chạy đủ chuyển động vào của kiểu.
- Không ghi `size`, `pos` toạ độ: bản xuất tự chia 1–3 dòng cân, không cắt đôi cụm nhấn, tự chọn cỡ chữ vừa khung rộng 930 px (86 %), tâm khối ở 27 % chiều cao (dải 20–34 %, dưới thanh TikTok, trên mặt / sản phẩm). Chỉ ghi `size` cho chữ đập 1–2 từ (`chu-hook-dap`: 130).
- Đổi màu nhấn: `style.accent` (mặc định theo `caption_style.accent`, không có thì vàng `#FFD400`).
- `T_het_hook` = hết beat hook (1,5–3 s).

## Số liệu
- 3–7 âm tiết, tối đa 3 dòng; cỡ chữ tự tính 56–118 px.
- Thời gian đọc: 0,5 s + 0,3 s × số âm tiết ≤ thời lượng hook.

## Thư viện
Tab Chữ, nhóm Hook: `chu-hook` (H02), `chu-hook-h01`, `chu-hook-h03`, `chu-hook-h04`, `chu-hook-h05`, `chu-hook-h06`, `chu-hook-dap` (H07), `chu-hook-h08`. Thả ô rồi đổi `params.text` + `params.style` (giữ `role`, `preset`, ghi lại `emph` theo câu mới).

g Be Vietnam Pro).

## Kiểm tra sau khi làm
- `snapshot --at 0` và `--at 1`: chữ hook đọc được, đủ dấu, từ nhấn đúng từ, khối chữ trong dải 20–34 % chiều cao.
- Chữ hook và phụ đề cùng lúc: phụ đề nhỏ, hook đứng yên (`_base.md` mục 10).

## Lỗi hay gặp
- Hook dài 12 âm tiết: không đọc kịp, rút lại.
- Từ nhấn không có trong câu (đổi chữ mà quên đổi `emph`): bản xuất tự chọn lại, nên ghi lại cho đúng.
- Hook chữ trắng trơn không nhấn: không dùng nữa, luôn có `preset` + `emph`.
