---
id: R-trans-outfit-flash
name: Đổi đồ trên khung che + chớp nhẹ
category: transition
when: Clip match_cut đổi trang phục/màu, khớp hình chưa sạch (lệch 60–120 px) hoặc có khung che (sản phẩm giơ trước người, xoay nửa vòng)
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
{"op": "join.set", "index": <i>, "type": "cut"}
{"op": "fx.add", "t0": <T_noi - 0.08>, "t1": <T_noi + 0.17>, "block": "editorial-flash-overlay", "params": {"intensity": 0.5}}
```
- Điểm nối = khung vật che chiếm nhiều khung nhất (áo che thân, lưng quay máy).
- Thay thế mềm hơn: `organic-light-leak-overlay` 0,4 s cho lookbook.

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
