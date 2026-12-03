---
id: pop-click-chu
name: Pop, click cho chữ và sticker
area: hau-ky
description: Tiếng pop, click khi nhãn, sticker, mũi tên, khung giá bật lên (không bao giờ cho phụ đề). Dùng khi đồ hoạ bật ở chỗ không lời, nhất là mẫu giải thích có ghi chú, checklist.
triggers: tiếng pop, tiếng click, tiếng bật chữ, tiếng sticker, pop sfx, UI click
inputs: thời điểm đồ hoạ bật (pop, scale-in), khoảng không lời
outputs: chưa có tiếng (cần B1) + báo trong chat; không thêm fx.add
examples: chữ hiện lên thêm tiếng pop | cho tieng click khi hien sticker | mũi tên bật ra có tiếng không
---

# Pop, click cho đồ hoạ

## Khi dùng
Phần tử đồ hoạ xuất hiện bằng chuyển động bật (`pop`, scale-in) ở chỗ không lời hoặc giữa hai câu. Phụ đề chạy theo lời: không bao giờ có tiếng.

## Các bước
1. Cần bổ sung bộ trộn: B1. Chưa có → không có tiếng cho đồ hoạ; đừng thêm `fx.add` mong có tiếng.
2. Khi có B1, ghép tiếng với kiểu phần tử:
   - Sticker, nhãn bật: `pop-1`, `pop-2`, `appear` (−15 dB so với giọng).
   - Mũi tên, con trỏ, chọn: `click-soft`, `select-1`, `tap` (−18 dB; click là transient ngắn, nghe được dù mức thấp).
   - Tick checklist: `check-mark`, `success-3` (−15 dB).
   - Nhãn giấy, ghi chú: `paper-handle-1`, `pencil-write` (viết tay chạy) (−16 dB).
   - Khung giá (chỉ khi người dùng đưa giá): `coin-clink` (−15 dB), chỉ ở sale.
   - Gõ chữ (typewriter): `keyboard-typing-1s`/`-3s` cắt đúng độ dài chữ chạy (−20 dB).
3. Đặt tiếng ở khung phần tử chạm kích thước cuối (sau overshoot), không ở khung bắt đầu.
4. Tối đa một tiếng mỗi 2 s, tối đa 4 tiếng đồ hoạ mỗi 30 s; dưới câu thoại: bỏ, hoặc −22 dB.

## Kiểm tra
- Tiếng trùng chuyển động ±1 khung; không có pop cho phần tử không chuyển động.
- Không lặp cùng một pop quá 3 lần: xen `pop-1` / `pop-2`.

## Lỗi hay gặp
- Pop mỗi chữ phụ đề → mệt tai, nghe như game.
- Click to ngang lời → click ở 2–4 kHz, rất dễ nổi; giữ ≤ −18 dB.
