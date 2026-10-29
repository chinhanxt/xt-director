---
id: detail
name: Cận chi tiết
area: tao-anh
description: Ảnh macro chất liệu và chi tiết hoàn thiện (vải, đường may, khoá, logo) của sản phẩm. Dùng khi cần cảnh chèn cận cảnh trong video để khoe chất lượng.
triggers: cận chi tiết, chụp cận, macro, cận chất liệu, cận đường may, close-up detail, macro shot, texture close-up
inputs: ảnh sản phẩm (prod, tối đa 2)
outputs: một ảnh 1:1 cận cảnh chất liệu và chi tiết sản phẩm
examples: chụp cận đường may cái túi này | can chat lieu vai cho canh chen | zoom macro cái khoá kéo
group: san-pham
aspect: 1:1
needs: prod:2
optional:
---
# Cận chất liệu / chi tiết

## Mục đích

Ảnh macro cho cảnh chèn (b-roll): khách "sờ" được chất liệu qua màn hình. **Một** chi tiết đáng tiền, nét căng, phần còn lại mờ.

## Bố cục và khung (1:1)

- Chọn một chi tiết: sợi vải, đường may, khoá kéo, khuy, logo dập nổi, kết cấu kem, mặt đế giày. Người dùng ghi chi tiết nào thì chọn chi tiết đó; không ghi thì chọn chi tiết đáng tiền nhất trong mô tả.
- Chi tiết chiếm ~60% khung, đặt theo đường 1/3; `100mm macro lens`, `f/4`, mặt phẳng nét đi qua chi tiết, phần còn lại mờ mềm.

## Ánh sáng

- **Xiên thấp** (`low raking side light`) để nổi kết cấu, thêm `soft fill` nhẹ cho bóng không đen kịt.

## Chất liệu bề mặt

- Tả kết cấu thật theo mô tả: `tight jersey knit loops`, `pebbled grain leather`, `brushed brass teeth`, `whipped cream texture`. Không bịa kết cấu khác.

## Màu và tông

- Màu đúng như ảnh gốc, không ám màu đèn; nền là phần mờ của chính sản phẩm hoặc mặt phẳng trung tính.

## Vai trò từng ảnh tham chiếu

- Sản phẩm: chất liệu, màu, chữ / logo nguyên văn ở chi tiết được chọn. Ảnh có người thì chỉ lấy đồ / sản phẩm, không thấy người.

## Câu chống lỗi

`true-to-reference texture and color, no invented pattern, no new text, logo exactly as in the reference, no hands, no people`.

## Khung prompt

```text
Macro close-up photo of the [detail] of the [product] from reference image [N], the detail fills about 60% of the square frame on a third line.
100mm macro lens, f/4, focus plane exactly on the [detail], the rest falls softly out of focus.
Low raking side light from the [left] revealing the texture of the [material], soft fill, true-to-reference colors, fine realistic detail.
No new text, no hands, no people.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Macro close-up photo of the knit weave of the lilac chunky sweater from reference image 1, only fabric visible, no person, the ribbed cuff and body knit filling about 60% of the square frame on the left third. 100mm macro lens, f/4, focus plane exactly on the raised knit loops of the cuff, the body knit falls softly out of focus. Low raking side light from the left revealing every yarn twist and soft fuzz, gentle fill, true lilac color with no color cast. No text, no hands, no people.
```

```text
Macro close-up of the brass logo plate on the cognac leather tote from reference image 1, logo text exactly as in the reference, pebbled leather grain around it, 100mm macro, f/4, focus on the engraved letters, low raking light from the right, warm true colors, no hands.
```
