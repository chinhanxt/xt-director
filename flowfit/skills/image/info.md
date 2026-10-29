---
id: info
name: Infographic tính năng
group: quang-cao
aspect: 1:1
needs: prod:1
optional:
desc: Sản phẩm ở giữa, đường chỉ tới 3–4 điểm nổi bật. Lấy cảm hứng từ Infographic Engine của awesome-gpt-image-2.
---
# Infographic tính năng

Ảnh giải thích sản phẩm cho slide / bài đăng: sản phẩm giữa, **3–4 điểm nổi bật** có đường chỉ. Lấy cảm hứng từ "Infographic Engine" (awesome-gpt-image-2): **khoá số mô-đun trước rồi mới thêm chi tiết**, chữ ngắn, không đoạn văn.

## Bố cục (1:1)

- Sản phẩm ở giữa, chiếm ~45%, góc ba phần tư.
- 3–4 nhãn quanh sản phẩm, mỗi nhãn: icon đơn tuyến + **2–4 chữ**, đường chỉ mảnh nối tới đúng chỗ trên sản phẩm (khoá, đế, chất liệu, ngăn).
- Chữ nhãn lấy từ mô tả của người dùng, nguyên văn. Người dùng không ghi thì để **nhãn trống** (ô + đường chỉ, không chữ) để thêm ở Hậu kỳ; không tự bịa tính năng.
- Nền sáng trơn, một màu nhấn cho icon / đường chỉ.

## Prompt mẫu

```text
Square 1:1 product feature infographic, clean modern layout.
Center: [product] from reference image [N], three-quarter view, about 45% of the frame, sharp and true to the reference.
[3-4] callouts around it, each a thin line pointing to the exact part: [part 1], [part 2], [part 3][, part 4].
Callout text, spelled exactly, 2-4 words each: "[label 1]", "[label 2]", "[label 3]". [If no labels were given: empty rounded label boxes with no text.]
Simple line icons, one accent color [color] for lines and icons, plain light background, generous spacing, no paragraphs, no other text.
```

## Lỗi hay gặp

- Quá nhiều nhãn, chữ dài thành đoạn văn ("文案克制").
- Đường chỉ trỏ sai chỗ; tính năng bịa.
