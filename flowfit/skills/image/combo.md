---
id: combo
name: Ghép ảnh
area: tao-anh
description: Ghép nhân vật, trang phục, sản phẩm, phụ kiện, bối cảnh thành một ảnh duy nhất; giữ mặt, đúng thiết kế đồ và sản phẩm. Dùng khi có nhiều ảnh rời cần gộp thành một cảnh người mẫu cầm/mặc đủ món.
triggers: ghép ảnh, ghép đủ món, gộp ảnh, người mẫu cầm sản phẩm, ghép đồ và phụ kiện, combine images, composite, all-in-one shot
inputs: ảnh nhân vật (char), trang phục (outfit), sản phẩm (prod), phụ kiện (acc), bối cảnh (bg) tuỳ chọn
outputs: một ảnh 9:16 nhân vật mặc/cầm đủ các món trong bối cảnh
examples: ghép em mẫu với túi, kính và áo này | ghep anh nguoi mau cam san pham | cho cô này mặc váy, đeo túi, đứng ở phố
group: video-qc
aspect: 9:16
needs: char:1
optional: outfit:3, prod:2, acc:4, bg:2
---
# Kết hợp nhiều ảnh

## Mục đích

Mẫu mặc định khi người dùng điền từ 2 ô trở lên. Ra **một ảnh chụp thật**: nhân vật ảnh 1 mặc đồ các ảnh trang phục, cầm sản phẩm, đeo phụ kiện, đứng trong bối cảnh. Dùng làm khung đầu clip hoặc ảnh tham chiếu cho Sản xuất, nên **đúng người, đúng đồ, đúng sản phẩm** quan trọng hơn kịch tính.

## Bố cục và khung

- 9:16 mặc định `full-body shot` (thấy cả giày); ít đồ mà cần thấy chi tiết sản phẩm / phụ kiện thì `three-quarter body shot` (đầu đến gối).
- Người ở giữa hoặc lệch 1/3, chừa trên đầu ~8% khung, chân chạm sàn.
- Máy ngang ngực, `35mm` (có bối cảnh) hoặc `50mm` (studio), `f/2.8`, mặt và sản phẩm cùng nét.
- Dáng: đứng thả lỏng, bước nhẹ, hoặc nhìn sản phẩm; tay cầm sản phẩm không che logo.

## Ánh sáng

- Khớp nền: ngoài trời thì nêu giờ và hướng nắng (`soft morning sun from the left`); studio thì `large softbox key light, soft fill`. Luôn có **bóng đổ xuống sàn** để không ra ảnh dán.

## Chất liệu bề mặt

- Mỗi món nói chất liệu theo mô tả: vải (`wool blend`, `denim`), da (`smooth matte leather`), kim loại (`polished gold`), nền (`concrete pavement`, `oak floor`).

## Màu và tông

- Màu đồ và sản phẩm đúng mô tả. Bối cảnh cùng họ màu hoặc trung tính để đồ nổi; không để nền cùng màu sản phẩm.

## Vai trò từng ảnh tham chiếu

1. **Một người duy nhất**: câu đầu `scene` là "One photorealistic photo of the character from reference image 1, the only person in the frame." Ảnh "người khác mặc" không góp mặt, tóc, dáng.
2. **Đồ từ trong ra ngoài**: áo trong, áo ngoài, quần / váy, giày; gọi đúng ảnh nguồn từng món.
3. **Sản phẩm chính là nhân vật thứ hai**: tay nào cầm, ở đâu, logo hướng máy, cỡ thật.
4. **Phụ kiện đủ và đúng chỗ**: kính trên mặt, bông tai cả hai tai, giày ở chân đủ đôi, đồng hồ ở cổ tay, cỡ thật.
5. **Bối cảnh**: có ảnh thì "in the setting of reference image N (location, light and palette only)"; không có thì chọn nơi đơn giản hợp sản phẩm, không người khác.

## Câu chống lỗi

`the only person in the frame, natural hands with five fingers, logo not covered by fingers, accessories at true size, pairs complete, no extra text or logos`.

## Khung prompt

```text
One photorealistic [full-body / three-quarter body] photo of the character from reference image 1, the only person in the frame.
She wears [garment] from reference image [N] [over / with] [garment] from reference image [N], fitted naturally with real fabric folds.
She holds [product] from reference image [N] [which hand, where], logo facing the camera, sharp, true-to-life size.
Accessories: [accessory] from reference image [N] [where]; [accessory] from reference image [N] [where].
Setting: [setting of reference image N (location, light and palette only) / simple location that suits the product], [time of day] light matching the background, soft shadow on the ground.
Pose: [natural relaxed stance / mid-stride / looking at the product], [expression].
Camera: [35mm / 50mm] lens at chest height, f/2.8, face and product both sharp. Natural hands with five fingers, no extra text or logos.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
One photorealistic full-body photo of the man from reference image 1, the only person in the frame, keeping his face, short black hair and slim build. He wears his charcoal single-breasted wool blazer over a white crew-neck tee, as in reference image 1. He holds the cognac smooth leather tote bag from reference image 2 in his right hand at hip height, brass logo plate facing the camera, true-to-life size. The silver steel watch with a white dial from reference image 3 sits on his left wrist, visible below the cuff. Setting: pale sky-blue seamless studio, large softbox key light from the left, soft fill, soft shadow on the floor. Pose: relaxed stance, weight on one leg, slight smile toward the camera. 50mm lens at chest height, f/2.8, face, bag and watch sharp. Natural hands with five fingers, no extra text or logos.
```

```text
One photorealistic three-quarter body photo of the woman from reference image 1, the only person in the frame. She wears the oversized cream cable-knit cardigan from reference image 2 over her own outfit, sleeves pushed up, real knit texture. She walks mid-stride on a sunny old-quarter street from reference image 4 (location, light and palette only), white canvas sneakers from reference image 3 on both feet. Soft morning sun from the left matching the street, warm tones, soft shadow on the pavement. Looking ahead with a calm smile. 35mm lens at chest height, f/2.8. No other people, no shop signs readable, natural hands.
```
