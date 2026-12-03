---
id: R-hook-3s
name: Ba giây đầu — khung 0 động, lời vào ngay, chữ trước 0,5 s
area: hau-ky
description: Dựng ba giây đầu giữ người xem: khung 0 có sản phẩm và chuyển động, lời vào trong 0,3 s, chữ hook lên trước 0,5 s, chọn một kiểu mở theo lời. Dùng khi mở đầu chậm, người xem lướt qua, hoặc kiểm hook trước khi xuất.
triggers: ba giây đầu, 3 giây đầu, mở đầu chán, người xem lướt qua, giữ chân giây đầu, khung đầu tiên, scroll stop, first 3 seconds
inputs: lời Whisper clip 1, `cuts` đầu clip, khung 0 và khung 1,5 s
outputs: thao tác `clip.trim` (đầu clip 1), `text.add` hook, tuỳ chọn `clip.add` đoạn kết quả lên đầu
examples: 3 giây đầu chán quá | người ta lướt qua hết | mo dau cho cuon hon | kiểm tra hook đầu video giúp
category: retention
cost: nhẹ
---

# R-hook-3s — Ba giây đầu

Người xem quyết định ở lại hay lướt trong khoảng 1,5–3 s đầu; khung 0 còn là ảnh bìa. Recipe này kiểm và sửa cả cụm 0–3 s; chữ hook chi tiết ở R-hook-text.

## Khi dùng
- Mọi video trước khi xuất (bước tự kiểm), và khi người dùng nói "mở đầu chán", "người ta lướt qua".
- Clip 1 mở bằng đứng chờ, chào hỏi, khung trống hoặc hình tĩnh.

## Không dùng khi
- Mẫu lookbook / giấu mặt không lời: mở bằng cú máy đẹp nhất + nhạc (R-pace-music-cut), không cần lời ở 0,3 s.

## Các bước
1. **Lời vào ngay:** chữ đầu tiên phải bắt đầu ≤ 0,3 s. Đứng chờ / chào trống ở đầu → R-cut-dead-air, giữ 0,1 s trước chữ đầu.
```json
{"op": "clip.trim", "index": 0, "in": <t0_chu_dau - 0.1>, "out": <out>}
```
2. **Khung 0 có hình đáng xem:** sản phẩm hoặc mặt đã trong khung và đang chuyển động. Khung 0 trống / tĩnh mà cú đẹp nằm giữa video → R-hook-result-first.
3. **Chữ hook lên trước 0,5 s** (`t0` 0–0,1), đứng tới hết câu đầu (1,5–3 s), một chữ hook duy nhất (R-hook-text).
4. **Chọn đúng một kiểu mở**, theo cái lời và hình có thật:

| Kiểu mở | Khi lời / hình có | Chữ hook mẫu |
|---|---|---|
| Kết quả trước | Cú "wow" (mặc vào, mở hộp, sạch bong) | "Mặc vô gọn hẳn" |
| Câu hỏi đúng nỗi lo | Lời nhắc vấn đề ("ai bắp tay to…") | "Bắp tay to mặc gì?" |
| Lợi ích cụ thể | Lời nêu chất liệu / phom / công dụng | "Vải rủ, mặc mát cả ngày" |
| Ngắt mẫu bằng hình | Động tác mạnh ở khung 0 (xoay, quăng vải) | 3–4 âm tiết, H05 / H03 |

5. Tiếng: nhạc vào cùng khung 0, không lặng mở đầu (`audio.set` mặc định đã fade vào 0,3 s).

## Số liệu
- Chữ đầu tiên ≤ 0,3 s; chữ hook `t0` ≤ 0,1 s; hook đọc xong trước 1,5–3 s.
- Không logo, khung đen, "xin chào mọi người" trong 3 s đầu.
- Hook nằm dải y 384–653 (`_base.md` mục 3), không đè phụ đề.

## Kiểm tra sau khi làm
- Xem khung 0 như ảnh bìa: có sản phẩm + chữ hook, không mờ, không khung chuyển cảnh.
- Tắt tiếng xem 3 s đầu: vẫn hiểu video bán gì.
- Chữ hook không hứa điều lời / hình không có (`_base.md` mục 9).

## Lỗi hay gặp
- Cắt mất phụ âm đầu khi trim sát chữ đầu: giữ 0,1 s.
- Hai kiểu mở cùng lúc (câu hỏi + kết quả + chữ đập): chọn một.

Nguồn tham khảo (viết lại, không chép): OpenMontage `skills/creative/short-form.md` (mục hook), `skills/creative/storytelling.md` (kiểu hook), giấy phép AGPLv3.
