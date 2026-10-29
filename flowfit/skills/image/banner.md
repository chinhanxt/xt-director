---
id: banner
name: Banner
area: tao-anh
description: Banner ngang 16:9 cho cửa hàng, sàn TMĐT: sản phẩm một bên, chữ một bên. Dùng khi cần ảnh bìa shop, banner chiến dịch hay đầu trang gian hàng. Cảm hứng Product Commerce Visual của awesome-gpt-image-2.
triggers: banner, banner ngang, banner shop, ảnh bìa gian hàng, banner sàn, shop banner, store banner, web banner
inputs: ảnh sản phẩm (prod, tối đa 2), bối cảnh tuỳ chọn (bg)
outputs: một ảnh 16:9 sản phẩm một bên, chừa nửa kia cho chữ
examples: làm banner shop cho đôi giày này | lam banner ngang cho san shopee | banner sale cuối tuần, sản phẩm bên trái
group: video-qc
aspect: 16:9
needs: prod:2
optional: bg:1
---
# Banner khuyến mãi (16:9)

## Mục đích

Banner đầu trang shop / sàn TMĐT / ảnh bìa fanpage. Theo "Product Commerce Visual" của awesome-gpt-image-2: tách rõ **sản phẩm chính, khối chữ, đạo cụ phụ**; chữ ít, một ý.

## Bố cục và khung (16:9)

- Chia đôi: sản phẩm ở **1/2 phải**, khối chữ ở **1/2 trái** (hoặc ngược lại theo mô tả). Sản phẩm chiếm ~70% chiều cao khung, góc ba phần tư.
- Khối chữ: tiêu đề + một dòng phụ + nhãn giá. Chỉ chữ người dùng ghi, nguyên văn; không có thì chừa trống nửa đó bằng nền sạch.
- Vùng an toàn: chữ và sản phẩm cách mép ≥ 8% (banner bị cắt khác nhau trên điện thoại). `85mm` feel, `f/5.6`.

## Ánh sáng

- `studio key light from upper right onto the product, soft fill, rim light`, bóng đổ mềm dưới sản phẩm; nửa chữ sáng đều, không vệt sáng chói.

## Chất liệu bề mặt

- Chất liệu sản phẩm theo mô tả; nền đồ hoạ mịn (`smooth gradient`, `soft paper texture`), khối hình đơn giản.

## Màu và tông

- Nền gradient / mặt phẳng màu hợp dịp (sale cuối tuần, Tết, hè) nếu người dùng nhắc, không thì lấy tông sản phẩm; 1 màu nhấn cho nhãn giá; chữ tương phản cao.

## Vai trò từng ảnh tham chiếu

- Sản phẩm: form, logo, màu, chữ in. Hai ảnh sản phẩm thì hai góc / hai món cạnh nhau, món chính to hơn.
- Bối cảnh (nếu có): chỉ lấy tông và không khí cho nền.

## Câu chống lỗi

`text spelled exactly and nothing else written, all elements 8% from the edges, no extra logos, product not shrunk to an icon`.

## Khung prompt

```text
Wide 16:9 e-commerce promotional banner, clean premium commercial design.
Right half: the [product] from reference image [N] at a three-quarter angle, about 70% of the frame height, sharp, soft studio shadow.
Left half: text area. Text, spelled exactly and nothing else: "[headline]", smaller line "[sub line]", price tag "[price]". [If no text was given: leave the left half as clean empty background for text added later.]
Background: [smooth gradient / flat color] in [palette], one or two simple geometric shapes, no clutter.
Light: key light from upper right on the product, soft fill, rim light. All important elements at least 8% from the edges.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Wide 16:9 e-commerce promotional banner, clean premium commercial design. Right half: the cognac pebbled leather tote from reference image 1 at a three-quarter angle, about 70% of the frame height, brass logo plate facing the camera, sharp, soft shadow on a low cream podium. Left half: text area. Text, spelled exactly and nothing else: "Sale cuối tuần" in large bold dark brown sans-serif, price tag "-50%" in a small rounded terracotta badge below it. Background: smooth warm sand gradient with one soft pale circle behind the bag. Key light from upper right on the bag, soft fill, rim light on the handles. All elements at least 8% from the edges, no extra logos.
```

```text
Wide 16:9 banner. Left half: the matte white air fryer from reference image 1, three-quarter view, large and sharp. Right half left as clean empty mint-green space for text added later, no text at all. Smooth mint to white gradient, soft studio light, soft shadow, 8% safe margins.
```
