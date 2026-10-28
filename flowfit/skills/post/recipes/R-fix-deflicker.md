---
id: R-fix-deflicker
name: Khử nháy sáng
category: fix
when: Độ sáng cả khung nhấp nháy từng khung (đèn, AI tạo hình chập chờn); YAVG dao động nhanh giữa các khung liền nhau
cost: vừa
---

# R-fix-deflicker — Khử nháy sáng

## Khi dùng
- Nháy **độ sáng toàn khung** nhanh (vài khung một lần), cảnh vật không đổi.
- Muse cho clip "thở sáng" nhẹ khi máy tĩnh.

## Không dùng khi
- Nháy là **chi tiết đổi hình** (vân vải, chữ trên hộp biến dạng từng khung): khử nháy sáng không sửa được → cắt bỏ đoạn đó (R-fix-bad-frames) hoặc che bằng B-roll.
- Đổi sáng chậm có chủ đích (mây che nắng).

## Các bước
1. Đo: ffmpeg `signalstats` theo khung (YAVG); nháy = YAVG dao động > 2% giữa khung liền kề, lặp lại nhiều lần.
```json
{"op": "fx.add", "t0": <T_dau_clip_i>, "t1": <T_cuoi_clip_i>, "block": "custom:deflicker", "params": {"clip": <i>, "size": 5, "mode": "am"}}
```
- Renderer xử lý trước khi dựng: ffmpeg `deflicker=size=5:mode=am` trên đúng clip đó, lưu bản đã khử vào thư mục bản dựng (không ghi đè file gốc).

## Số liệu
- `size` 5 (khung trung bình); nháy chậm hơn: 7–9. Lớn quá làm mất đổi sáng thật khi người bước qua đèn.
- Chỉ áp cho clip có nháy, không áp toàn video.

## HyperFrames
Không có khối. Tự dựng ở bước tiền xử lý ffmpeg (`deflicker`). Schema → `custom:deflicker`.

## Kiểm tra sau khi làm
- Đo lại YAVG: dao động khung liền kề < 1%.
- Xem 1×: hết "thở sáng"; chỗ người bước qua vùng sáng vẫn tự nhiên.

## Lỗi hay gặp
- Áp deflicker cho nháy chi tiết AI → tốn render, không đỡ.
