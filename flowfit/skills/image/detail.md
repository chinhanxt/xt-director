---
id: detail
name: Cận chất liệu / chi tiết
group: san-pham
aspect: 1:1
needs: prod:2
optional:
desc: Macro chất liệu và chi tiết hoàn thiện (vải, đường may, khoá) cho cảnh chèn trong video.
---
# Cận chất liệu / chi tiết

Ảnh macro cho cảnh chèn (b-roll): khách "sờ" được chất liệu qua màn hình.

## Cách viết cảnh

- Chọn **một** chi tiết: sợi vải, đường may, khoá kéo, khuy, logo dập nổi, kết cấu kem, mặt đế giày. Người dùng ghi chi tiết nào thì chọn chi tiết đó; không ghi thì chọn chi tiết đáng tiền nhất nhìn thấy trong ảnh.
- `macro photography, 100mm macro lens, shallow depth of field`, mặt phẳng nét đi qua chi tiết chính.
- Ánh sáng **xiên thấp** (`raking side light`) để nổi kết cấu; màu đúng như ảnh gốc.
- Không chữ mới; chữ trên sản phẩm giữ đúng.

## Prompt mẫu

```text
Macro close-up photo of the [detail: stitching / zipper / fabric weave / embossed logo] of [product] from reference image [N].
100mm macro lens, shallow depth of field, focus plane exactly on the [detail], the rest falls softly out of focus.
Low raking side light revealing the texture of the [material], true-to-reference colors, fine realistic detail.
Clean background, no text, no hands.
```

## Lỗi hay gặp

- Kết cấu bịa (vải trơn thành vải gân), màu ám do ánh sáng.
