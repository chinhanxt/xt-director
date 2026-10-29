---
id: sheet
name: Bảng nhân vật nhiều góc
group: video
aspect: 16:9
needs: char:1
optional:
desc: Trước, nghiêng, ba phần tư, sau, A-pose; cận mặt và chi tiết đồ. Giữ nhân vật đồng nhất giữa các clip.
---
# Bảng nhân vật nhiều góc

Bảng tham chiếu để mọi clip giữ đúng một người. Học từ mẫu "Character Design Sheet" và "identity anchor" của awesome-gpt-image-2: khoá danh tính **trước**, rồi mới liệt kê các ô.

## Bố cục (16:9)

- Hàng trên, toàn thân, cùng chiều cao, cùng mức chân: **FRONT, PROFILE, THREE-QUARTER, BACK, A-POSE**.
- Cột phải: **cận mặt thẳng, mặt ba phần tư, mặt nghiêng**.
- Dải dưới: chi tiết **áo, quần / váy, tay, giày** (nếu có ảnh phụ kiện thì thêm ô phụ kiện).
- Nền xám nhạt trơn liền một mảng, ánh sáng studio đều, không bóng gắt.
- Nhãn chữ in hoa nhỏ, **mỗi ô đúng một nhãn, đặt một lần dưới ô**. Không chữ nào khác.

## Cách viết cảnh

- Câu khoá: "Same person, same face, same hairstyle, same outfit and same proportions in every panel; do not beautify or change age."
- Trang phục: có ảnh trang phục thì mặc đồ đó; không có thì giữ đúng bộ đồ trong ảnh 1.
- Mặt không trang điểm thêm, giữ đúng kiểu trang điểm của ảnh 1.
- Tư thế trung tính, tay buông, mặt không cảm xúc mạnh (bảng để tham chiếu, không phải ảnh quảng cáo).

## Prompt mẫu

```text
Character design reference sheet of the person from reference image 1, photorealistic, plain light grey seamless background, soft even studio light, no harsh shadows.
Identity anchor: same face, facial structure, hairstyle, hair color, skin tone, makeup and body proportions in every panel; same outfit [outfit] in every panel; do not beautify, slim or change age.
Top row, full body, equal height, feet on the same baseline: FRONT, PROFILE, THREE-QUARTER, BACK, A-POSE.
Right column: face close-up, three-quarter face, profile face.
Bottom strip: detail crops of [top], [bottom], hand, [shoes].
Neutral standing pose, arms relaxed, calm neutral expression.
Each panel has one small uppercase label printed once under it; no other text.
```

## Lỗi hay gặp

- Mặt các ô khác nhau: câu khoá phải nằm trước danh sách ô.
- Đồ đổi giữa các góc (khuy, hoạ tiết mất ở góc sau).
- Nhãn lặp hai lần hoặc chữ lạ ở góc ảnh.
- Quá nhiều ô khiến mặt nhỏ, mờ: giữ đúng số ô trên.
