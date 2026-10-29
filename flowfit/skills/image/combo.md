---
id: combo
name: Kết hợp nhiều ảnh
group: video
aspect: 9:16
needs: char:1
optional: outfit:3, prod:2, acc:4, bg:2
desc: Ghép nhân vật, trang phục, sản phẩm, phụ kiện, bối cảnh thành một ảnh. Giữ mặt, đúng thiết kế đồ và sản phẩm.
---
# Kết hợp nhiều ảnh

Mẫu mặc định khi người dùng điền từ 2 ô trở lên. Ra **một ảnh chụp thật**: nhân vật ảnh 1 mặc đồ các ảnh trang phục, cầm sản phẩm, đeo phụ kiện, đứng trong bối cảnh. Dùng làm khung đầu clip hoặc ảnh tham chiếu cho Sản xuất.

## Cách viết cảnh

1. **Một người duy nhất.** Câu đầu của `scene`: "One photorealistic photo of the character from reference image 1, the only person in the frame." Ảnh "người khác mặc" không được góp mặt, tóc, dáng.
2. **Mặc đồ theo thứ tự từ trong ra ngoài**: áo trong, áo ngoài, quần / váy, giày. Gọi ảnh nguồn của từng món ("wearing the cardigan from reference image 2 over the trousers from reference image 3").
3. **Sản phẩm chính là nhân vật thứ hai**: nói rõ tay nào cầm, ở đâu, hướng logo ra máy ("holds the bag from reference image 4 at her right hip, logo facing the camera, in sharp focus").
4. **Phụ kiện liệt kê đủ và đặt đúng chỗ**: "sunglasses from reference image 5 on her face, gold hoop earrings from reference image 6 on both ears, heels from reference image 7 on her feet". Đúng kích thước thật.
5. **Bối cảnh**: có ảnh bối cảnh thì "in the setting of reference image N (location, light and palette only)". Không có thì chọn bối cảnh hợp sản phẩm, đơn giản, không người khác.
6. **Khung + dáng**: 9:16 mặc định `full-body shot`, đứng thả lỏng hoặc bước nhẹ, mặt nhìn máy hoặc nhìn sản phẩm. Ít phụ kiện mà cần thấy chi tiết thì `three-quarter body shot`.
7. **Ánh sáng khớp nền** + bóng đổ xuống sàn, để không ra ảnh "dán".

## Prompt mẫu

```text
One photorealistic [full-body / three-quarter] photo of the character from reference image 1, the only person in the frame.
She wears [garment] from reference image [N] [over / with] [garment] from reference image [N], fitted naturally with real fabric folds.
She holds [product] from reference image [N] [where, which hand], logo facing the camera, in sharp focus, true-to-life size.
Accessories: [accessory] from reference image [N] [where]; [accessory] from reference image [N] [where].
Setting: [setting from reference image N, or a simple location that suits the product], [time of day] light matching the background, soft shadow on the ground.
Pose: [natural relaxed pose / mid-stride / looking at the product], [expression].
Camera: [35mm / 50mm] lens feel at chest height, shallow depth of field, product and face both sharp.
```

## Lỗi hay gặp

- Mặt người trong ảnh "người khác mặc" lọt vào kết quả, hoặc ra hai người: luôn nhắc "the only person".
- Lai hai món đồ thành một: mỗi món gọi đúng một ảnh.
- Phụ kiện phóng to (túi to như vali, bông tai to như vòng tay) hoặc thiếu một chiếc của đôi giày / bông tai.
- Tay che logo sản phẩm.
