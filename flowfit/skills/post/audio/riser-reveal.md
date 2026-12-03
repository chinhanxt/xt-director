---
id: riser-reveal
name: Riser dẫn vào cú lộ sản phẩm
area: hau-ky
description: Tiếng riser dâng lên dẫn vào cú lộ sản phẩm quan trọng nhất, tối đa một lần mỗi video. Dùng khi có khoảnh khắc lộ (mở hộp, kết quả sau, đổi đồ, iris-reveal) không có lời chèn.
triggers: tiếng dâng lên, riser, build up, tiếng hồi hộp trước khi lộ, reveal sfx, lộ sản phẩm
inputs: mốc cú lộ sản phẩm, khoảng không lời trước đó
outputs: chưa có riser (cần B1): audio.set whoosh hoặc để nhạc gánh
examples: lúc mở hộp cho tiếng hồi hộp | them riser truoc khi lo san pham | khúc đổi đồ cho tiếng dâng lên
---

# Riser vào cú lộ

## Khi dùng
Tối đa một lần mỗi video, ở cú lộ quan trọng nhất (unbox, trước/sau đồ vật, đổi đồ). Không dùng dưới lời nói.

## Các bước
1. Cần bổ sung bộ trộn: B1. Chưa có → không làm; dùng whoosh toàn cục nếu hợp, hoặc để nhạc tự gánh.
2. Khi có B1: chọn độ dài riser bằng khoảng chờ trước cú lộ: `riser-short-2s` (lộ sau 2 s), `reverse-cymbal-2s`, `swell-soft-3s` (mềm, lookbook), `riser-medium-4s` (chỉ khi đoạn chờ 4 s không lời).
3. Đặt sao cho riser kết thúc đúng khung lộ: `t = t_lộ − duration_s`. Mức −14 dB so với giọng (video không thoại: so với mốc −20 dBFS).
4. Tại khung lộ: một impact nhẹ `impact-soft-1` hoặc `stinger-hit-short` (−10 dB), hoặc không gì — nhạc tiếp tục. Không cả impact lẫn chime.
5. Nếu có B6: nhạc hạ 3–6 dB trong lúc riser để riser nghe rõ, trồi lại ở cú lộ.

## Kiểm tra
- Riser không chồng lên câu thoại; đỉnh riser trùng khung lộ ±1 khung.
- Riser không cao chói trên loa điện thoại (riser dài có nhiều dải cao): giảm 2–3 dB nếu chói.

## Lỗi hay gặp
- Riser ở đầu video trước hook → làm chậm 1,5 s đầu. Hook vào ngay, riser để giữa video.
- Riser + whoosh + impact cùng một chỗ → ồn; chọn hai lớp tối đa.
