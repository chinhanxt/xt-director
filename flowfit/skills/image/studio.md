---
id: studio
name: Ảnh sản phẩm studio
group: san-pham
aspect: 1:1
needs: prod:2
optional: bg:2
desc: Ảnh catalogue sạch, ánh sáng softbox, bóng đổ tự nhiên; dùng làm ảnh chính sàn TMĐT.
---
# Ảnh sản phẩm studio

Ảnh chính trên Shopee / TikTok Shop: sản phẩm chiếm 70–80% khung, nền sạch, **ánh sáng và chất liệu là linh hồn** (bài học "材质和光影是灵魂" của awesome-gpt-image-2).

## Cách viết cảnh

- Góc: `three-quarter front view, slightly above eye level` mặc định; đồ mỏng (điện thoại, ví) nghiêng 15°; đồ cao (chai) ngang tầm.
- Nền: một màu trơn hoặc gradient nhẹ hợp tông sản phẩm (be, xám ấm, pastel cùng họ màu). Có ảnh bối cảnh thì lấy tông và chất liệu mặt đặt (đá, gỗ, vải lanh).
- Ánh sáng: `large softbox key light from upper left, white bounce fill, subtle rim light separating edges`.
- Chất liệu nói rõ: `matte`, `glossy`, `brushed metal`, `frosted glass`, `soft-touch plastic`.
- Đạo cụ tối đa 1–2 món cùng tông, nhỏ hơn sản phẩm, không che logo. Không đạo cụ ngẫu nhiên làm loãng nhận diện.
- Không chữ, không giá, không icon (ảnh sạch; chữ để mẫu poster).

## Prompt mẫu

```text
Premium e-commerce studio photo of [product] from reference image [N], [three-quarter front view, slightly above eye level], the product fills about 75% of the frame.
Material: [matte / glossy / brushed metal / frosted glass], true colors, crisp edges, label and logo exactly as in the reference.
Background: seamless [color] backdrop [with a subtle gradient], [optional: one small prop in the same palette, behind and smaller than the product].
Lighting: large softbox key light from upper left, white bounce fill, subtle rim light on the edges, soft natural contact shadow.
Commercial product photography, sharp focus across the whole product, no text, no price, no icons.
```

## Lỗi hay gặp

- Ảnh "rẻ" vì thiếu nguồn sáng và chất liệu.
- Đạo cụ lấn sản phẩm; phản chiếu lạ có chữ.
