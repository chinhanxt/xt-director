---
id: R-color-contrast-soft
name: Tăng tương phản nhẹ cho clip phẳng / xỉn
area: hau-ky
description: Tăng tương phản và độ sâu nhẹ cho clip trông phẳng, mờ sương (đen không đen, trắng không trắng), sản phẩm thiếu khối. Dùng khi clip xỉn, đục, sau khi đã cân trắng và kiểm đúng màu sản phẩm.
triggers: hình bị đục, mờ sương, tăng tương phản, hình phẳng xỉn, cho hình có khối, contrast, haze, flat footage
inputs: clip phẳng / xỉn, kết quả đo signalstats (YMIN, YMAX)
outputs: thao tác `clip.grade` (contrast, black point nhẹ)
examples: clip này nhìn đục quá | tang tuong phan nhe cho clip 3 | hình nó bị mờ mờ sao á, cho rõ khối
category: color
cost: vừa
---

# R-color-contrast-soft — Tương phản nhẹ

## Khi dùng
- Muse ra hình hơi "sương", thiếu chiều sâu; nhất là gia dụng, giày, phụ kiện.
- Sau khi đã cân trắng (R-color-wb-skin) và kiểm màu sản phẩm (R-color-product-true).

## Không dùng khi
- Cảnh cố ý mềm (lookbook sương sớm, cozy đèn ấm).
- Da cận mặt nhiều (tương phản làm lộ lỗ chân lông, nếp) → giữ contrast ≤ 0,04.
- Khung có vùng cháy sáng sẵn: tương phản làm cháy thêm.

## Các bước
```json
{"op": "clip.grade", "index": <i>, "contrast": 0.06, "saturation": 0.03}
```
- Nếu clip đã có `grade` (cân trắng), gửi lại `clip.grade` gộp cả trường cũ (một clip một grade, gửi lại là thay cả grade).
```json
{"op": "clip.grade", "index": <i>, "preset": "<preset cũ>", "wb": <wb cũ>, "tint": <tint cũ>, "contrast": 0.06, "saturation": 0.03}
```

## Số liệu
- contrast 0,04–0,08; blacks −0,06…−0,02; whites 0…0,04; highlights giữ ≤ 0 để không cháy.
- Mọi clip trong cùng bối cảnh dùng cùng một payload.

## HyperFrames
Grading lõi (`adjust`). Không `bleach-bypass`. Hạt phim `grain-overlay` không phải cách tăng tương phản.

## Kiểm tra sau khi làm
- Vùng đen sâu hơn nhưng còn chi tiết (tóc, giày đen); vùng trắng không cháy.
- Da không đỏ/không sạm hơn.

## Lỗi hay gặp
- Hai grade chồng trên một clip → kết quả nhân đôi, khó đoán.
