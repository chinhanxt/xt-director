---
id: flat
name: Trải phẳng
area: tao-anh
description: Trải phẳng trang phục và phụ kiện, chụp từ trên xuống, sắp gọn gàng trên nền vải. Dùng khi cần ảnh flat lay khoe cả bộ đồ, không người mẫu.
triggers: trải phẳng, chụp từ trên xuống, xếp đồ, bày đồ trên nền, flat lay, flatlay, top-down outfit
inputs: ảnh trang phục (outfit, tối đa 3), phụ kiện (acc, tối đa 4), nền tuỳ chọn (bg)
outputs: một ảnh 4:5 flat lay trang phục và phụ kiện nhìn từ trên
examples: trải phẳng cả set đồ này | chup flat lay ao quan voi tui | xếp đồ chụp từ trên xuống nền vải lanh
group: san-pham
aspect: 4:5
needs: outfit:3, acc:4
optional: bg:1
---
# Flat lay (chụp từ trên xuống)

## Mục đích

Gợi ý phối đồ: trang phục trải phẳng ở giữa, phụ kiện xếp quanh như một bộ hoàn chỉnh, gọn và có nhịp như ảnh tạp chí.

## Bố cục và khung (4:5)

- Góc máy **thẳng từ trên xuống 90°**, không phối cảnh nghiêng; `50mm` feel, `f/8`, mọi món nét.
- Trang phục ở giữa, là phẳng, tay áo gập tự nhiên; áo trên, quần / váy dưới như đang mặc.
- Phụ kiện xếp quanh theo **lưới lỏng**, khoảng cách đều, chừa lề ~8%; đúng tỉ lệ thật với nhau (kính nhỏ hơn túi, bông tai nhỏ nhất). Đủ số lượng, đôi thì đủ đôi.

## Ánh sáng

- `soft daylight from the upper left, short soft shadows`, một hướng sáng cho mọi món.

## Chất liệu bề mặt

- Mặt nền: `natural beige linen`, `light oak wood`, `off-white paper`; vải đồ đúng chất (`crisp cotton`, `chunky knit`), da / kim loại phụ kiện bắt sáng nhẹ.

## Màu và tông

- Nền trung tính sáng, tông ấm nhẹ; màu từng món đúng mô tả, cả bộ cùng một bảng màu.

## Vai trò từng ảnh tham chiếu

- Trang phục: chép thiết kế; ảnh "người khác mặc" chỉ lấy đồ, **không có người**.
- Phụ kiện: mỗi ảnh một món, đủ, đúng cỡ.
- Bối cảnh (nếu có): lấy chất liệu mặt nền và tông.

## Câu chống lỗi

`strict top-down view, true relative sizes, pairs complete, no people, no hands, no text, no extra items`.

## Khung prompt

```text
Top-down 90-degree flat lay photo, fashion styling layout, photorealistic, 4:5.
Center: [garment] from reference image [N] laid flat and neatly arranged[, with [garment] from reference image [N] below it as if worn together].
Around it in a loose even grid with 8% margins: [accessory] from reference image [N], [accessory] from reference image [N], each at true relative size, pairs complete.
Surface: [natural beige linen / light oak wood / off-white paper], soft daylight from the upper left, short soft shadows.
50mm lens feel, f/8, everything sharp. No people, no hands, no text, no extra items.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Top-down 90-degree flat lay photo, fashion styling layout, photorealistic. Center: the white cotton oxford shirt from reference image 1 laid flat, collar open, sleeves folded softly inward. Around it in a loose even grid with 8% margins: the cognac leather tote from reference image 2 at upper right, the silver steel watch with a white dial from reference image 3 at lower left, both at true relative size. Surface: natural cream linen with a fine weave, soft daylight from the upper left, short soft shadows. 50mm lens feel, f/8, everything sharp. No people, no hands, no text, no extra items.
```

```text
Top-down flat lay, photorealistic. The lilac knit sweater from reference image 1 in the center above the light blue jeans from reference image 2, as if worn together; white sneakers from reference image 3 as a complete pair at the bottom, tortoiseshell sunglasses from reference image 4 at the top right. Light oak surface, soft side daylight, short shadows, true sizes, no people, no text.
```
