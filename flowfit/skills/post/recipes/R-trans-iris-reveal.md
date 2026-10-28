---
id: R-trans-iris-reveal
name: Iris mở từ chỗ sản phẩm (lộ kết quả)
category: transition
when: Lộ món sau khi mở hộp, lộ kết quả trước/sau của đồ vật, mở beat chính sau hook
cost: vừa
---

# R-trans-iris-reveal — Iris mở lộ kết quả

## Khi dùng
- Mẫu `unbox`, `truoc-sau`: khoảnh khắc lộ món là cao trào.
- Clip sau có sản phẩm ở vị trí rõ để làm tâm vòng mở.

## Không dùng khi
- Đã dùng iris hoặc `zoom-through-transition` trong video (1 lần/video cho kiểu lộ lớn).
- Hai clip `continue` (vòng mở trên cùng cảnh nhìn như lỗi).

## Các bước
```json
{"op": "join.set", "index": <i>, "type": "cut"}
{"op": "fx.add", "t0": <T_noi>, "t1": <T_noi + 0.45>, "block": "iris-reveal", "params": {"cx": <x_san_pham>, "cy": <y_san_pham>}}
{"op": "fx.add", "t0": <T_noi - 2.0>, "t1": <T_noi>, "block": "custom:sfx", "params": {"sfx": "riser-short-2s", "rel_voice_db": -16}}
```
- Tâm vòng mở = tâm sản phẩm ở khung đầu clip sau.
- Riser (tuỳ chọn, xem R-sfx-riser-reveal) kết thúc đúng lúc iris bắt đầu mở.

## Số liệu
- Mở 0,4–0,5 s `power3.out`; không đóng lại.
- Không chữ trong 0,5 s đầu sau khi mở (để mắt nhìn món).

## HyperFrames
`iris-reveal` (component), thay thế `sdf-iris` (shader, nặng hơn).

## Kiểm tra sau khi làm
- Vòng mở từ đúng chỗ sản phẩm; sản phẩm trọn trong khung khi mở xong.
- Không khung đen kéo dài trước khi mở (≤ 2 khung).

## Lỗi hay gặp
- Tâm vòng mở ở giữa khung trong khi sản phẩm ở dưới → mắt tìm hai lần.
