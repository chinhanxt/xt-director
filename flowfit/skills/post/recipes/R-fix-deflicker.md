---
id: R-fix-deflicker
name: Khử nháy sáng
area: hau-ky
description: Khử nháy sáng toàn khung (độ sáng chập chờn từng khung do đèn hoặc AI tạo hình) khi cảnh vật không đổi. Dùng khi YAVG dao động nhanh giữa các khung liền nhau, clip Muse thở sáng lúc máy tĩnh.
triggers: hình bị nháy, chớp chớp, sáng tối chập chờn, khử nháy, deflicker, flicker, brightness flicker
inputs: clip nháy, chuỗi YAVG theo khung
outputs: thao tác `clip.deflicker`
examples: clip 4 bị nháy nháy | hinh cu chop chop sang toi | khử nháy giùm clip đầu
category: fix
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
{"op": "clip.deflicker", "index": <i>, "size": 5, "mode": "am"}
```
- Renderer xử lý trước khi dựng: ffmpeg `deflicker=size=5:mode=am` trên đúng clip đó, lưu bản đã khử vào thư mục bản dựng (không ghi đè file gốc).

## Số liệu
- `size` 5 (khung trung bình); nháy chậm hơn: 7–9. Lớn quá làm mất đổi sáng thật khi người bước qua đèn.
- Chỉ áp cho clip có nháy, không áp toàn video.

## HyperFrames
Không có khối. Tự dựng ở bước tiền xử lý ffmpeg (`deflicker`). Thao tác `clip.deflicker` (#92); `"on": false` để bỏ.

## Kiểm tra sau khi làm
- Đo lại YAVG: dao động khung liền kề < 1%.
- Xem 1×: hết "thở sáng"; chỗ người bước qua vùng sáng vẫn tự nhiên.

## Lỗi hay gặp
- Áp deflicker cho nháy chi tiết AI → tốn render, không đỡ.
