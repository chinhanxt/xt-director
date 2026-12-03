---
id: studio
name: Studio
area: tao-anh
description: Ảnh catalogue sạch, ánh sáng softbox, bóng đổ tự nhiên. Dùng khi cần ảnh chính đăng sàn TMĐT (Shopee, TikTok Shop) cho sản phẩm.
triggers: ảnh studio, ảnh catalogue, ảnh chính sàn, ảnh nền trắng, chụp sản phẩm sạch, packshot, studio product shot, ecommerce main image
inputs: ảnh sản phẩm (prod, tối đa 2), bối cảnh tuỳ chọn (bg)
outputs: một ảnh 1:1 sản phẩm kiểu catalogue studio
examples: chụp ảnh studio cho chai serum này | anh chinh dang shopee nen trang | packshot sạch cho cái balo
group: san-pham
aspect: 1:1
needs: prod:2
optional: bg:2
---
# Ảnh sản phẩm studio

## Mục đích

Ảnh chính trên Shopee / TikTok Shop: sản phẩm rõ, nền sạch, trông "đắt". Theo awesome-gpt-image-2: **chất liệu và ánh sáng là linh hồn** của ảnh sản phẩm; thiếu nguồn sáng và chất liệu thì ảnh trông như hàng chợ.

## Bố cục và khung (1:1)

- Sản phẩm chiếm **70–80% khung**, đặt giữa hoặc lệch nhẹ, chừa lề đều.
- Góc: `three-quarter front view, slightly above eye level` mặc định; đồ mỏng (điện thoại, ví, son) nghiêng 15–30° hoặc dựng đứng; đồ cao (chai, nồi) ngang tầm.
- `100mm lens` (không méo hình khối), `f/8` cho toàn bộ sản phẩm nét.
- Đạo cụ tối đa 1–2 món cùng tông, nhỏ hơn sản phẩm, đặt phía sau, không che logo.

## Ánh sáng

- `large softbox key light from upper left, white bounce card fill from the right, thin rim light separating the edges, soft natural contact shadow`.
- Đồ bóng (kính, nhựa bóng, kim loại): thêm `controlled long highlight strip` dọc thân; đồ nhám: ánh sáng xiên nhẹ cho thấy vân.

## Chất liệu bề mặt

- Nói rõ từng bề mặt theo mô tả ảnh: `glossy lacquer`, `matte soft-touch plastic`, `brushed aluminium`, `frosted glass`, `pebbled leather`. Mặt đặt: `matte acrylic`, `travertine stone`, `light oak`, `linen`.

## Màu và tông

- Nền trơn hoặc gradient nhẹ, **cùng họ màu hoặc bổ trợ** sản phẩm (be ấm, xám ấm, pastel); màu sản phẩm đúng như ảnh, không ám màu nền.

## Vai trò từng ảnh tham chiếu

- Sản phẩm: giữ form, tỉ lệ, logo, chữ in nguyên văn, màu; hai ảnh sản phẩm là hai góc của **cùng một** sản phẩm (hoặc bộ), không lai.
- Bối cảnh (nếu có): lấy tông và chất liệu mặt đặt, ánh sáng; bỏ người và chữ.

## Câu chống lỗi

`label text exactly as in the reference, no extra text, no price, no icons, no hands, no reflections containing text`.

## Khung prompt

```text
Premium e-commerce studio photo of the [product] from reference image [N], [three-quarter front view, slightly above eye level], the product fills about 75% of the square frame.
Material: [surface finishes from the description], true colors, crisp edges, logo and label text exactly as in the reference.
Surface and background: [product] on [matte surface], seamless [color] backdrop [with a subtle gradient][, one small prop in the same palette behind it].
Light: large softbox key light from upper left, white bounce fill from the right, thin rim light on the edges, soft natural contact shadow.
100mm lens, f/8, sharp across the whole product. No text, no price, no icons, no hands.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Premium e-commerce studio photo of the red lipstick from reference image 1, standing upright with the cap removed and laid beside it, three-quarter front view slightly above eye level, filling about 75% of the square frame. Glossy black lacquer case with a polished gold band, satin-finish crimson bullet with a crisp angled tip, logo on the band exactly as in the reference. Placed on a matte cream acrylic block in front of a seamless warm cream backdrop with a subtle gradient. Large softbox key light from upper left, white bounce fill from the right, a controlled long highlight strip down the lacquer case, soft contact shadow. 100mm lens, f/8, everything sharp. No text, no price, no icons, no hands.
```

```text
Premium e-commerce studio photo of the silver steel wristwatch from reference image 1, three-quarter view, dial tilted 20 degrees toward the camera, strap curving naturally, filling about 75% of the frame. Brushed steel case with polished bevels, white dial with slim black indices exactly as in the reference, black smooth leather strap. Resting on light grey travertine stone, seamless soft grey backdrop. Softbox key light from upper left, bounce fill, thin rim light tracing the case edge, soft contact shadow. 100mm lens, f/8. No text beyond the dial markings, no hands.
```
