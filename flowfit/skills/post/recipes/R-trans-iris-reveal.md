---
id: R-trans-iris-reveal
name: Iris mở từ chỗ sản phẩm (lộ kết quả)
area: hau-ky
description: Chuyển cảnh iris mở vòng tròn từ chỗ sản phẩm để lộ kết quả (mở hộp, trước / sau đồ vật, mở beat chính sau hook). Dùng khi lộ món là cao trào và clip sau có sản phẩm ở vị trí rõ làm tâm vòng.
triggers: mở vòng tròn lộ món, lộ sản phẩm từ giữa, iris, iris reveal, circle reveal
inputs: mốc lộ món, vị trí sản phẩm trong clip sau
outputs: thao tác `join.set` / `fx.add` (iris tâm sản phẩm)
examples: lúc mở hộp cho vòng tròn mở ra lộ món | iris mo tu cho san pham | lộ cái nồi kiểu vòng tròn bung ra
category: transition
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
{"op": "join.set", "index": <i>, "type": "iris", "dur": 0.5}
{"op": "fx.add", "t0": <T_noi - 2.0>, "t1": <T_noi>, "block": "custom:sfx", "params": {"sfx": "riser-short-2s", "rel_voice_db": -16}}
```
- Vòng mở từ giữa khung (`join.set type=iris`); đặt sản phẩm clip sau ở giữa khung.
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
