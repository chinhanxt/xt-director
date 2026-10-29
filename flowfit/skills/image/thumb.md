---
id: thumb
name: Ảnh bìa
area: tao-anh
description: Ảnh bìa video: mặt cảm xúc rõ, sản phẩm nổi bật, chừa chỗ cho tiêu đề lớn. Dùng khi cần thumbnail cho clip TikTok, Reels, YouTube Shorts.
triggers: ảnh bìa, ảnh bìa video, thumbnail, cover video, bìa clip, video cover, thumb
inputs: ảnh nhân vật (char), sản phẩm (prod, tối đa 2), bối cảnh tuỳ chọn (bg)
outputs: một ảnh 9:16 bìa video chừa chỗ tiêu đề lớn
examples: làm ảnh bìa cho clip review son | thumbnail tiktok mat bat ngo | bìa video có chỗ ghi tiêu đề to
group: video-qc
aspect: 9:16
needs: char:1, prod:2
optional: bg:1
---
# Ảnh bìa video (thumbnail 9:16)

## Mục đích

Ảnh bìa TikTok / Reels / Shorts. Người lướt chỉ nhìn nửa giây, ở cỡ ô nhỏ trên lưới: phải đọc ngay được **một gương mặt có cảm xúc + một sản phẩm + một ý**. Ảnh bìa tốt trông như khoảnh khắc thật bị bắt lại, không như poster dàn dựng.

## Bố cục và khung

- Chủ thể (người + sản phẩm) chiếm khoảng **2/3 khung**, đặt ở 2/3 dưới; cỡ cảnh `medium close-up` (đầu đến ngực) hoặc `medium shot` (đầu đến eo) nếu sản phẩm lớn.
- Mặt nằm quanh đường 1/3 trên của phần chủ thể, mắt nhìn thẳng máy. Sản phẩm cầm đưa ra gần máy, hơi phóng theo phối cảnh (`slightly closer to the lens`) nhưng giữ đúng thiết kế, logo quay ra máy.
- **1/4 trên để trống** cho tiêu đề lớn (nền sạch, không chi tiết). Người dùng có ghi chữ thì in nguyên văn trong ngoặc kép, chữ đậm không chân, tối đa 6 từ, trong vùng 1/4 trên; không ghi chữ thì chừa trống, không bịa chữ.
- **1/5 dưới** không có chi tiết quan trọng (thanh chữ và nút của app che).
- Máy ngang tầm mắt hoặc hơi cao, `35mm` (gần, năng động) hoặc `50mm` (tự nhiên); `f/2.8` để nền mờ nhưng mặt + sản phẩm cùng nét.

## Ánh sáng

- Sáng, rõ, tương phản cao: `bright key light from the front-left, soft fill, crisp rim light separating the subject from the background`.
- Mắt có điểm sáng (`catchlight in the eyes`). Không ánh sáng tối, không ngược sáng làm tối mặt.

## Chất liệu bề mặt

- Da thật có lỗ chân lông, không da nhựa. Sản phẩm nói chất liệu theo mô tả (`glossy`, `matte leather`, `brushed metal`) để bắt sáng.

## Màu và tông

- Nền **một màu** trơn hoặc gradient nhẹ, bão hoà vừa, **tương phản với màu sản phẩm** (sản phẩm đen thì nền sáng ấm; sản phẩm sáng thì nền đậm). Tối đa 3 màu chính trong ảnh. Có ảnh bối cảnh thì lấy tông của nó nhưng làm mờ mạnh.

## Vai trò từng ảnh tham chiếu

- Nhân vật: giữ đúng mặt, tóc, màu da; biểu cảm thì đổi theo yêu cầu (ngạc nhiên, cười lớn, "wow") nhưng vẫn là người đó.
- Sản phẩm: giữ form, logo, màu, chữ in; kích thước thật so với tay.
- Bối cảnh (nếu có): chỉ lấy màu và không khí, mờ nhiều, không lấy người / chữ.

## Câu chống lỗi

`natural hands with five fingers, fingers not covering the logo, no extra text, no watermark, no stickers or emoji, the product keeps its exact shape and logo`.

## Khung prompt

```text
Vertical 9:16 social video cover photo, photorealistic, candid moment.
The person from reference image 1, [expression: genuinely surprised and delighted / big open smile], eyes looking straight into the camera, [medium close-up], subject filling the lower two thirds of the frame.
She holds the [product] from reference image [N] toward the camera at [chest height], slightly closer to the lens, logo facing the camera, sharp.
Background: plain [color contrasting with the product] backdrop, softly blurred.
Top quarter: [clean empty space for a big title / bold sans-serif title "[exact text]" spelled exactly]. Bottom fifth free of important details.
Light: bright key light front-left, soft fill, crisp rim light, catchlights in the eyes, high contrast, readable at small size.
35mm lens at eye level, f/2.8. Natural skin texture, natural hands with five fingers, no other text, no stickers.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Vertical 9:16 social video cover photo, photorealistic, candid moment. The woman from reference image 1, keeping her face and shoulder-length dark hair, eyes wide in happy surprise, mouth open in a laugh, looking straight into the camera, medium close-up filling the lower two thirds of the frame. She lifts the black quilted leather handbag from reference image 2 to chest height with her right hand, slightly closer to the lens, gold clasp and logo facing the camera, sharp. Plain warm coral backdrop, softly blurred, strong contrast with the black bag. Top quarter left as clean empty coral space for a title added later; bottom fifth free of important details. Bright key light from the front-left, soft fill, crisp rim light on her hair and the bag edges, catchlights in her eyes. 35mm lens at eye level, f/2.8. Natural skin texture, natural hands with five fingers, fingers off the logo, no text, no stickers.
```

```text
Vertical 9:16 video cover, photorealistic. The man from reference image 1 leaning slightly toward the camera with a confident grin, medium shot, holding the matte white air fryer from reference image 2 in both hands at waist height, control panel facing the camera. Deep teal seamless background, gently blurred. Bold white sans-serif title "NỒI CHIÊN 5 LÍT" in the top quarter, spelled exactly, nothing else written. Bright frontal key light, hard rim light from behind, punchy contrast, 50mm lens at eye level, f/2.8, face and product both sharp. Realistic skin texture, natural hands.
```
