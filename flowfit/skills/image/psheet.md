---
id: psheet
name: Nhiều góc SP
area: tao-anh
description: Sản phẩm xoay 4 góc trên nền trơn, cùng tỉ lệ, có cận logo. Dùng khi cần giữ sản phẩm đồng nhất giữa các clip, làm ảnh tham chiếu sản phẩm.
triggers: nhiều góc sản phẩm, xoay sản phẩm, 4 góc sản phẩm, tham chiếu sản phẩm, product sheet, product turnaround, multi-angle product
inputs: ảnh sản phẩm (prod, tối đa 2)
outputs: một ảnh 16:9 sản phẩm 4 góc và cận logo trên nền trơn
examples: chụp đôi giày này 4 góc | xoay san pham nhieu goc de giu dong nhat | sheet sản phẩm có cận logo
group: san-pham
aspect: 16:9
needs: prod:2
optional:
---
# Bảng sản phẩm nhiều góc

## Mục đích

Bảng tham chiếu sản phẩm cho đạo diễn và Muse: mọi góc **cùng một chiếc**, cùng tỉ lệ, cùng ánh sáng, để clip nào cũng ra đúng sản phẩm.

## Bố cục và khung (16:9)

- Hàng trên, 4 ô bằng nhau: **FRONT, BACK, SIDE, TOP** (đồ phẳng như túi / hộp) hoặc **FRONT, BACK, SIDE, BOTTOM** (giày, chai, đồ đứng).
- Hàng dưới: 2 ô cận **logo / nhãn** và **chất liệu / khoá / đường may**.
- Cùng thước: sản phẩm cao bằng nhau ở mọi góc, cùng mặt phẳng; `100mm` feel, `f/8`, máy ngang tâm sản phẩm.
- Nhãn chữ nhỏ in hoa, mỗi ô một lần. Không tay, không người.

## Ánh sáng

- `soft even studio light from two large softboxes`, bóng đổ mềm ngay dưới sản phẩm; giống nhau ở mọi ô.

## Chất liệu bề mặt

- Chất liệu từng phần theo mô tả (`knit mesh upper`, `rubber outsole`, `brushed metal buckle`); ô cận dùng ánh sáng xiên để thấy vân.

## Màu và tông

- Nền trắng ngà / xám nhạt trơn; màu sản phẩm đúng như ảnh ở mọi ô.

## Vai trò từng ảnh tham chiếu

- Sản phẩm: form, màu, logo, chữ nhãn nguyên văn, phụ kiện kim loại. Góc khuất trong ảnh gốc (mặt sau, đáy) thì suy luận **đơn giản, nhất quán** với mặt trước, không thêm trang trí mới.

## Câu chống lỗi

`the exact same product in every panel, label text exactly as in the reference, no added decorations, one label per panel, no other text, no hands, no people`.

## Khung prompt

```text
Product reference sheet of the [product] from reference image [N], studio product photography, plain [off-white / light grey] seamless background, soft even light, soft contact shadow under the product.
The exact same product in every panel: same shape, colors, logo, label text, hardware and proportions; do not add decorations.
Top row, four equal panels at the same scale: FRONT, BACK, SIDE, [TOP / BOTTOM].
Bottom row: close-up of the logo or label, close-up of the material and [zipper / stitching / cap] with low raking light.
100mm lens feel, f/8. Each panel has one small uppercase label printed once under it; no other text, no hands, no people.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Product reference sheet of the white running shoe from reference image 1, studio product photography, plain off-white seamless background, soft even light from two large softboxes, soft contact shadow under each shoe. The exact same shoe in every panel: white knit mesh upper, grey suede heel tab, thick white foam midsole, grey rubber outsole and the side logo exactly as in the reference; do not add decorations. Top row, four equal panels at the same scale: FRONT, BACK, SIDE, BOTTOM. Bottom row: close-up of the side logo, close-up of the knit mesh and stitching under low raking light. 100mm lens feel, f/8. One small uppercase label printed once under each panel; no other text, no hands, no people.
```

```text
Product reference sheet of the cognac leather tote from reference image 1, light grey seamless background, even soft light. Same bag in every panel — same pebbled leather, brass hardware, logo plate text unchanged. Top row: FRONT, BACK, SIDE, TOP at one scale. Bottom row: logo plate close-up, handle stitching close-up. One label per panel, no other text, no hands.
```
