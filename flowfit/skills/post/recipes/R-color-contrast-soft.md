---
id: R-color-contrast-soft
name: Tăng tương phản nhẹ cho clip phẳng / xỉn
category: color
when: Clip trông phẳng, mờ sương (đen không đen, trắng không trắng), sản phẩm thiếu khối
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
{"op": "fx.add", "t0": <T_dau_clip_i>, "t1": <T_cuoi_clip_i>, "block": "custom:grade", "params": {"clip": <i>, "grading": {"intensity": 0.6, "adjust": {"contrast": 0.06, "blacks": -0.04, "whites": 0.03, "highlights": -0.06, "vibrance": 0.03}}}}
```
- Nếu clip đã có `custom:grade` (cân trắng), sửa chính hiệu ứng đó bằng `fx.update` (một clip một grade), không thêm grade thứ hai.
```json
{"op": "fx.update", "index": <fx_grade_cua_clip>, "params": {"clip": <i>, "grading": {"...": "payload gộp"}}}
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
