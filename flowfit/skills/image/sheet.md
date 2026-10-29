---
id: sheet
name: Nhiều góc
area: tao-anh
description: Bảng nhân vật: trước, nghiêng, ba phần tư, sau, A-pose; cận mặt và chi tiết đồ. Dùng khi cần giữ nhân vật đồng nhất giữa các clip.
triggers: nhiều góc nhân vật, bảng nhân vật, xoay nhân vật, giữ mặt đồng nhất, character sheet, turnaround, model sheet
inputs: ảnh nhân vật (char)
outputs: một ảnh 16:9 nhân vật nhiều góc kèm cận mặt và chi tiết đồ
examples: làm character sheet cho em này | tao bang nhan vat nhieu goc | xoay nhân vật trước sau để giữ mặt
group: nguoi-mau
aspect: 16:9
needs: char:1
optional:
---
# Bảng nhân vật nhiều góc

## Mục đích

Bảng tham chiếu để mọi clip giữ đúng một người. Theo "Character Design Sheet" và "identity anchor" của awesome-gpt-image-2: khoá danh tính **trước**, rồi mới liệt kê các ô; bảng để tham chiếu, không phải ảnh quảng cáo.

## Bố cục và khung (16:9)

- Hàng trên, toàn thân, cùng chiều cao, chân cùng một đường: **FRONT, PROFILE, THREE-QUARTER, BACK, A-POSE**.
- Cột phải: **cận mặt thẳng, mặt ba phần tư, mặt nghiêng**.
- Dải dưới: chi tiết **áo, quần / váy, tay, giày**.
- Máy ngang tầm ngực ở mọi ô toàn thân, `85mm` feel (không méo); cận mặt `85mm` ngang mắt.
- Nhãn chữ in hoa nhỏ, **mỗi ô đúng một nhãn, một lần dưới ô**. Không chữ nào khác.

## Ánh sáng

- `soft even studio light, large overhead softbox, no harsh shadows`, giống nhau ở mọi ô.

## Chất liệu bề mặt

- Da thật (`natural skin texture`), vải đúng chất của bộ đồ trong ảnh 1 hoặc ảnh trang phục.

## Màu và tông

- Nền xám nhạt trơn liền một mảng; màu da, tóc, đồ đúng mô tả, không chỉnh màu.

## Vai trò từng ảnh tham chiếu

- Nhân vật: mặt, tóc, màu da, trang điểm, vóc dáng, tuổi giữ ở **mọi ô**; mặc đúng bộ đồ của ảnh 1.

## Câu chống lỗi

`same face in every panel, do not beautify, slim or change age, natural hands with five fingers, one label per panel printed once, no other text`.

## Khung prompt

```text
Character design reference sheet of the person from reference image 1, photorealistic, plain light grey seamless background, soft even studio light, no harsh shadows.
Identity anchor: same face, facial structure, hairstyle, hair color, skin tone, makeup and body proportions in every panel; same outfit [outfit] in every panel; do not beautify, slim or change age.
Top row, full body, equal height, feet on the same baseline: FRONT, PROFILE, THREE-QUARTER, BACK, A-POSE.
Right column: face close-up, three-quarter face, profile face.
Bottom strip: detail crops of [top], [bottom], hand, [shoes].
Neutral standing pose, arms relaxed, calm neutral expression. 85mm lens feel at chest height.
Each panel has one small uppercase label printed once under it; no other text.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Character design reference sheet of the woman from reference image 1, photorealistic, plain light grey seamless background, soft even studio light, no harsh shadows. Identity anchor: same oval face, dark brown shoulder-length hair with a side part, light warm skin tone, natural makeup and slim build in every panel; same outfit in every panel — the sage green midi wrap dress and white low sneakers from reference image 1; do not beautify, slim or change age. Top row, full body, equal height, feet on the same baseline: FRONT, PROFILE, THREE-QUARTER, BACK, A-POSE. Right column: face close-up, three-quarter face, profile face. Bottom strip: detail crops of the wrap neckline, the dress hem, her right hand, the sneakers. Neutral standing pose, arms relaxed, calm expression, 85mm lens feel at chest height. One small uppercase label printed once under each panel; no other text.
```

```text
Character reference sheet of the man from reference image 1, photorealistic, light grey seamless background, even softbox light. Identity anchor first: same face, short black hair, tan skin tone and athletic build in every panel, same charcoal blazer, white tee and dark trousers; no beautifying. Top row full body: FRONT, PROFILE, THREE-QUARTER, BACK, A-POSE on one baseline. Right column: three face close-ups. Bottom strip: blazer lapel, trouser hem, hand, shoes. Neutral pose, one uppercase label under each panel, no other text.
```
