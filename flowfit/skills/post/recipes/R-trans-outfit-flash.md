---
id: R-trans-outfit-flash
name: Đổi đồ trên khung che + chớp nhẹ
area: hau-ky
description: Đổi đồ trên khung che (giơ áo trước người, xoay lưng) kèm chớp sáng nhẹ để giấu chỗ khớp hình chưa sạch (lệch 60–120 px). Dùng khi clip match_cut đổi trang phục / màu mà match cut thẳng không đủ khớp.
triggers: đổi đồ chớp mắt, chớp sáng khi đổi đồ, giơ áo che rồi đổi, outfit change, flash transition, outfit swap
inputs: hai clip đổi đồ, mốc khung che ở cuối clip trước
outputs: thao tác `clip.trim` (đặt điểm nối giữa khung che), `join.set` (flash)
examples: giơ áo lên che rồi đổi đồ cái chớp | doi do chop mat cho muot | đổi váy mà lệch hình, cho chớp sáng che đi
category: transition
cost: vừa
---

# R-trans-outfit-flash — Đổi đồ trên khung che

## Khi dùng
- Mẫu `doi-do-chop-mat`: clip trước kết bằng động tác che khung (giơ áo trước người, xoay lưng).
- R-cut-match-shape không đủ khớp, cần một chút ánh sáng che chỗ đổi.

## Không dùng khi
- Khớp đã sạch (lệch ≤ 60 px): cắt thẳng, không cần chớp.
- Chớp ở mọi chỗ nối (không `flash-through-white` làm mặc định).

## Các bước
```json
{"op": "clip.trim", "index": <i>, "out": <t_khung_che_lon_nhat>}
{"op": "clip.trim", "index": <i+1>, "in": <t_khung_che_tuong_ung>}
{"op": "join.set", "index": <i>, "type": "flash", "dur": 0.4}
```
- Điểm nối = khung vật che chiếm nhiều khung nhất (áo che thân, lưng quay máy).
- Thay thế mềm hơn cho lookbook: `{"op": "join.set", "index": <i>, "type": "light-leak"}`.

## Số liệu
- Chớp 4–6 khung (0,17–0,25 s), độ sáng tối đa ~50%, không trắng xoá.
- SFX: không, hoặc `whoosh-soft` thấp hơn giọng 14 dB khi mẫu vui.

## HyperFrames
`editorial-flash-overlay`, `organic-light-leak-overlay` (CSS, nhẹ). Không `flash-through-white`.

## Kiểm tra sau khi làm
- Xem 1×: cảm giác "chớp mắt là đồ mới", không thấy người nhảy chỗ.
- Màu đồ mới đúng ảnh tham chiếu sau khi chớp tắt.

## Lỗi hay gặp
- Chớp quá dài (> 0,3 s) → như máy ảnh nháy flash.
- Cắt trước khi vật che đủ lớn → thấy hai bộ đồ đổi giữa chừng.
