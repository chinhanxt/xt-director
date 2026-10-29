---
id: thumb
name: Ảnh bìa video
group: video
aspect: 9:16
needs: char:1, prod:2
optional: bg:1
desc: Mặt cảm xúc rõ, sản phẩm nổi bật, chừa chỗ cho tiêu đề lớn.
---
# Ảnh bìa video (thumbnail 9:16)

Ảnh bìa TikTok / Reels / Shorts: lướt qua trong nửa giây vẫn thấy **mặt + sản phẩm + một ý**.

## Bố cục

- Mặt nhân vật ở 1/3 trên hoặc giữa, cảm xúc rõ (ngạc nhiên, cười lớn, "wow"), mắt nhìn máy.
- Sản phẩm to, gần máy, cầm đưa ra trước (hơi phóng theo phối cảnh nhưng vẫn đúng thiết kế).
- Chừa **khoảng trống ở 1/4 trên** cho tiêu đề lớn. Có chữ trong mô tả thì in nguyên văn, chữ đậm, tương phản cao, tối đa 6 từ; không có chữ thì chừa trống, không bịa.
- Nền đơn giản, một màu nổi hợp sản phẩm, hơi mờ. Tránh vùng 1/5 dưới (thanh UI của app che).

## Prompt mẫu

```text
Vertical 9:16 social video cover photo, photorealistic.
The person from reference image 1, [emotion: surprised and delighted / big genuine smile], looking straight at the camera, face in the upper-middle of the frame.
She holds [product] from reference image [N] toward the camera, large and in sharp focus, logo readable.
Background: simple [color] backdrop matching the product, softly blurred, high contrast with the subject.
Leave clear empty space in the top quarter for a big title [or: bold title text "[exact title]" in the top quarter, high contrast, spelled exactly].
Keep the bottom fifth free of important details.
Bright punchy light, crisp detail.
```

## Lỗi hay gặp

- Chữ bịa hoặc sai chính tả: chỉ in chữ người dùng ghi.
- Sản phẩm bị biến dạng do phóng phối cảnh quá tay.
