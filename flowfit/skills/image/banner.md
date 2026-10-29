---
id: banner
name: Banner khuyến mãi
group: quang-cao
aspect: 16:9
needs: prod:2
optional: bg:1
desc: Banner ngang cho cửa hàng, sàn TMĐT; sản phẩm một bên, chữ một bên. Lấy cảm hứng từ Product Commerce Visual của awesome-gpt-image-2.
---
# Banner khuyến mãi (16:9)

Banner đầu trang shop / sàn TMĐT / ảnh bìa fanpage. Lấy cảm hứng từ mẫu "Product Commerce Visual" (awesome-gpt-image-2): tách rõ **sản phẩm chính, khối lợi ích, đạo cụ phụ**.

## Bố cục

- Chia đôi: sản phẩm (có thể 1–2 góc hoặc kèm phụ kiện) ở **1/2 phải**, khối chữ ở **1/2 trái** (hoặc ngược lại theo mô tả).
- Khối chữ: tiêu đề + một dòng phụ + nút / nhãn giá. Chỉ chữ người dùng ghi, nguyên văn; không có thì chừa trống nửa đó bằng nền sạch.
- Vùng an toàn: chữ và sản phẩm cách mép ≥ 8%, vì banner bị cắt khác nhau trên điện thoại.
- Nền: gradient hoặc mặt phẳng màu hợp mùa / dịp (sale cuối tuần, Tết, hè) nếu người dùng nhắc, không thì lấy tông sản phẩm.

## Prompt mẫu

```text
Wide 16:9 e-commerce promotional banner, clean premium commercial design.
Right half: [product] from reference image [N] [at a three-quarter angle][, with [accessory] from reference image [N] beside it], large and sharp, soft studio shadow.
Left half: text area. Text, spelled exactly and nothing else: "[headline]", smaller line "[sub line]", price tag "[price]". [If no text was given: leave the left half as clean empty background for text added later.]
Background: [smooth gradient / flat color] in [palette from the product or the occasion], subtle geometric shapes, no clutter.
Keep all important elements at least 8% away from the edges.
```

## Lỗi hay gặp

- Chữ tràn sát mép; sản phẩm nhỏ như icon; đạo cụ làm mất nhận diện.
