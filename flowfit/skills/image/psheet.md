---
id: psheet
name: Bảng sản phẩm nhiều góc
group: san-pham
aspect: 16:9
needs: prod:2
optional:
desc: Sản phẩm xoay 4 góc trên nền trơn, cùng tỉ lệ, có cận logo; giữ sản phẩm đồng nhất giữa các clip.
---
# Bảng sản phẩm nhiều góc

Bảng tham chiếu sản phẩm cho đạo diễn và Muse: mọi góc **cùng một chiếc**, cùng tỉ lệ, cùng ánh sáng.

## Bố cục (16:9)

- Hàng trên, 4 ô bằng nhau: **FRONT, BACK, SIDE, TOP** (đồ phẳng như túi / hộp) hoặc **FRONT, BACK, SIDE, BOTTOM** (giày, chai, đồ đứng).
- Hàng dưới: 2 ô cận **logo / nhãn** và **chất liệu / khoá / đường may**.
- Cùng thước: sản phẩm cao bằng nhau ở mọi góc, đặt trên cùng mặt phẳng.
- Nền trắng ngà / xám nhạt trơn, bóng đổ mềm ngay dưới sản phẩm.
- Nhãn chữ nhỏ in hoa, mỗi ô một lần. Logo, chữ in trên sản phẩm giữ nguyên, không sửa chính tả theo ý mình.

## Cách viết cảnh

- Câu khoá trước: "The exact same product in every panel — same shape, colors, logo, hardware and proportions."
- Góc khuất trong ảnh gốc (mặt sau, đáy) thì suy luận **đơn giản, nhất quán** với mặt trước; không thêm chi tiết trang trí mới.
- Bảng giấu người: không tay, không người mẫu.

## Prompt mẫu

```text
Product reference sheet of [product] from reference image [N], studio product photography, plain [off-white / light grey] seamless background, soft even light, soft contact shadow under the product.
The exact same product in every panel: same shape, colors, logo, label text, hardware and proportions; do not add decorations.
Top row, four equal panels at the same scale: FRONT, BACK, SIDE, [TOP / BOTTOM].
Bottom row: close-up of the logo or label, close-up of the material and [zipper / stitching / cap].
Each panel has one small uppercase label printed once under it; no other text, no hands, no people.
```

## Lỗi hay gặp

- Mỗi góc ra một màu / một form khác.
- Chữ trên nhãn bị viết lại sai: nhắc "keep label text exactly as in the reference".
