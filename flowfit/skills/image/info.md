---
id: info
name: Thông tin SP
area: tao-anh
description: Sản phẩm ở giữa, đường chỉ tới 3–4 điểm nổi bật kèm nhãn ngắn. Dùng khi cần ảnh giới thiệu tính năng, thông số sản phẩm. Cảm hứng Infographic Engine của awesome-gpt-image-2.
triggers: thông tin sản phẩm, ảnh tính năng, chú thích điểm nổi bật, ảnh thông số, infographic, feature callout, product infographic
inputs: ảnh sản phẩm (prod)
outputs: một ảnh 1:1 sản phẩm giữa và 3–4 chú thích điểm nổi bật
examples: làm ảnh chỉ ra 4 điểm nổi bật của nồi này | anh thong tin san pham co chu thich | infographic tính năng cái tai nghe
group: video-qc
aspect: 1:1
needs: prod:1
optional:
---
# Infographic tính năng

## Mục đích

Ảnh giải thích sản phẩm cho slide / bài đăng: sản phẩm giữa, **3–4 điểm nổi bật** có đường chỉ. Theo "Infographic Engine" của awesome-gpt-image-2: **khoá số mô-đun trước rồi mới thêm chi tiết**, chữ ngắn, không đoạn văn.

## Bố cục và khung (1:1)

- Sản phẩm ở giữa, chiếm ~45%, góc ba phần tư; `100mm` feel, `f/8`.
- 3–4 nhãn quanh sản phẩm, cân hai bên, mỗi nhãn: icon đơn tuyến + **2–4 chữ**, đường chỉ mảnh nối tới đúng bộ phận (khoá, đế, chất liệu, ngăn).
- Chữ nhãn lấy từ mô tả của người dùng, nguyên văn. Không ghi thì để **nhãn trống** (ô + đường chỉ, không chữ) để thêm ở Hậu kỳ; không tự bịa tính năng. Lề an toàn 6%.

## Ánh sáng

- `soft even studio light, gentle top-left key, soft contact shadow`, sản phẩm rõ khối, nền không có vệt sáng.

## Chất liệu bề mặt

- Chất liệu bộ phận được chỉ phải thấy rõ (`brushed steel case`, `soft leather strap`).

## Màu và tông

- Nền sáng trơn; **một màu nhấn** cho icon và đường chỉ; chữ tối trên nền sáng.

## Vai trò từng ảnh tham chiếu

- Sản phẩm: form, màu, logo, chữ in nguyên văn; đường chỉ trỏ vào bộ phận có thật trong mô tả.

## Câu chống lỗi

`exactly [3-4] callouts, labels spelled exactly, no paragraphs, no invented features, no other text, product unchanged`.

## Khung prompt

```text
Square 1:1 product feature infographic, clean modern layout, 6% margins.
Center: the [product] from reference image [N], three-quarter view, about 45% of the frame, sharp and true to the reference.
Exactly [3-4] callouts around it, balanced on both sides, each a thin line pointing to the exact part: [part 1], [part 2], [part 3][, part 4].
Callout text, spelled exactly, 2-4 words each: "[label 1]", "[label 2]", "[label 3]". [If no labels were given: empty rounded label boxes with no text.]
Simple line icons, one accent color [color] for lines and icons, plain light background, soft even studio light, no paragraphs, no other text.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Square 1:1 product feature infographic, clean modern layout, 6% margins. Center: the silver steel watch with a white dial and black leather strap from reference image 1, three-quarter view, about 45% of the frame, sharp, dial markings exactly as in the reference. Exactly three callouts, balanced left and right, each a thin navy line pointing to the exact part: the crystal, the strap, the case back. Callout text, spelled exactly: "Mặt kính mỏng", "Dây da mềm", "Chống nước", each with a simple navy line icon. Plain off-white background, soft even studio light with a gentle top-left key, soft contact shadow. No paragraphs, no other text.
```

```text
Square product infographic. The matte white air fryer from reference image 1 in the center, three-quarter view, about 45% of the frame. Four thin teal callout lines to the control panel, basket handle, air vents and base, each ending in an empty rounded label box with no text. Light grey background, soft studio light, no other text.
```
