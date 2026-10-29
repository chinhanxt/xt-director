---
id: bg
name: Bối cảnh mới
group: video
aspect: 9:16
needs: char:1, bg:2
optional:
desc: Đặt nhân vật vào bối cảnh mới, khớp ánh sáng và bóng đổ; giữ nguyên người và đồ.
---
# Bối cảnh mới (đổi nền, giữ người)

Giữ nguyên người, đồ, dáng của ảnh nhân vật; chỉ thay nền theo ảnh bối cảnh. Khó nhất là **ánh sáng khớp**: người phải như đứng thật ở đó.

## Cách viết cảnh

- Giữ: mặt, tóc, đồ đang mặc, tư thế gần như ảnh 1 (được chỉnh nhẹ cho hợp mặt đất mới).
- Lấy từ ảnh bối cảnh: nơi chốn, giờ trong ngày, hướng sáng, tông màu. Người, chữ, biển hiệu trong ảnh bối cảnh bỏ.
- Nói rõ **hướng sáng trên người khớp nền**, có **bóng đổ** và phản chiếu nếu sàn bóng, **tỉ lệ người đúng phối cảnh** (chân chạm đất, không lơ lửng).
- Độ nét: người nét, nền hơi mờ theo tiêu cự (`50mm, f/2.8`).

## Prompt mẫu

```text
Photorealistic photo of the person from reference image 1, keeping her face, hair, outfit and pose, placed naturally into the setting of reference image [N].
Setting: [location, time of day, palette taken from the background reference], no other people.
Light on her matches the background: [direction and color of light], consistent color temperature, soft contact shadow on the ground[, subtle reflection on the floor].
Correct perspective and scale, feet firmly on the ground.
50mm lens feel, f/2.8, subject sharp, background gently out of focus.
```

## Lỗi hay gặp

- Người như cắt dán: thiếu bóng, viền sáng lạ, sáng khác hướng nền.
- Người to / nhỏ sai phối cảnh, chân lơ lửng.
