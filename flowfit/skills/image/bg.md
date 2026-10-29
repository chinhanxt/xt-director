---
id: bg
name: Đổi nền
area: tao-anh
description: Đặt nhân vật vào bối cảnh mới, khớp ánh sáng và bóng đổ; giữ nguyên người và đồ đang mặc. Dùng khi chỉ muốn đổi nền, đổi địa điểm mà không đổi người hay trang phục.
triggers: đổi nền, thay nền, đổi bối cảnh, đổi phông, ghép nền, background swap, change background, replace background
inputs: ảnh nhân vật (char), ảnh bối cảnh mới (bg, tối đa 2)
outputs: một ảnh 9:16 nhân vật cũ trong bối cảnh mới
examples: đổi nền sang quán cà phê | doi nen cho em nay ra bien | giữ nguyên người, thay phông phía sau
group: nguoi-mau
aspect: 9:16
needs: char:1, bg:2
optional:
---
# Bối cảnh mới (đổi nền, giữ người)

## Mục đích

Giữ nguyên người, đồ, dáng của ảnh nhân vật; chỉ thay nền theo ảnh bối cảnh. Khó nhất là **ánh sáng khớp**: người phải như đứng thật ở đó, không như cắt dán.

## Bố cục và khung (9:16)

- Giữ cỡ cảnh và tư thế gần như ảnh 1 (chỉnh nhẹ cho hợp mặt đất mới); người ở giữa hoặc lệch 1/3, chân chạm đất.
- **Tỉ lệ người đúng phối cảnh** của nền: đường chân trời ngang tầm máy, `50mm`, `f/2.8`, người nét, nền hơi mờ.

## Ánh sáng

- Lấy hướng, màu, độ cứng ánh sáng từ ảnh bối cảnh và áp lên người: `warm morning sun from the left`, `overcast soft light`. Có **bóng đổ chạm đất** cùng hướng; sàn bóng thì có phản chiếu nhẹ. Nhiệt màu trên da khớp nền.

## Chất liệu bề mặt

- Bề mặt nền cụ thể theo mô tả (`worn brick wall`, `wet asphalt`, `terrazzo floor`); vải và da người giữ như ảnh 1.

## Màu và tông

- Tông lấy từ ảnh bối cảnh; người hơi ám theo tông đó cho liền mạch nhưng màu đồ vẫn nhận ra.

## Vai trò từng ảnh tham chiếu

- Nhân vật: mặt, tóc, màu da, đồ đang mặc, tư thế.
- Bối cảnh: nơi chốn, giờ, hướng sáng, tông; **người, chữ, biển hiệu trong ảnh bối cảnh bỏ**. Hai ảnh bối cảnh thì lấy nơi chốn ảnh đầu, không khí ảnh sau.

## Câu chống lỗi

`no cut-out look, no glowing edges, consistent light direction, feet firmly on the ground, no other people, no readable signs or text`.

## Khung prompt

```text
Photorealistic photo of the person from reference image 1, keeping her face, hair, outfit and pose, placed naturally into the setting of reference image [N].
Setting: [location, time of day, surfaces, palette from the background description], no other people, no readable signs.
Light on her matches the background: [direction and color of light], consistent color temperature, soft contact shadow on the ground[, subtle reflection on the floor].
Correct perspective and scale, feet firmly on the ground, horizon at camera height.
50mm lens, f/2.8, subject sharp, background gently out of focus. No cut-out look.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Photorealistic photo of the woman from reference image 1, keeping her face, dark hair, sage green midi dress and relaxed standing pose, placed naturally into the setting of reference image 2: a narrow old-quarter street in front of a small cafe with yellow walls, potted plants and a tiled sidewalk, early morning, no other people, no readable signs. Warm low morning sun from the left lights her face and dress the same way it lights the walls, consistent warm color temperature, soft contact shadow stretching right across the tiles. Correct perspective, feet firmly on the sidewalk, horizon at chest height. 50mm lens, f/2.8, she is sharp, the street gently out of focus. No cut-out look, no glowing edges.
```

```text
Photorealistic photo of the man from reference image 1, same face, blazer and stance, standing in the minimal concrete lobby of reference image 2, overcast daylight through tall windows on the right, cool neutral tones, soft shadow and faint reflection on the polished floor, correct scale, 50mm, f/2.8, no other people.
```
