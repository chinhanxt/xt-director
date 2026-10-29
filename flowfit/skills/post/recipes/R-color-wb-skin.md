---
id: R-color-wb-skin
name: Cân trắng theo da (clip ám vàng / ám xanh)
area: hau-ky
description: Cân trắng theo da người khi clip ám vàng cam (đèn vàng) hoặc ám xanh xám (bóng râm, màn hình), để da tự nhiên và vật trắng ra trắng. Dùng khi clip có người mà da ám màu.
triggers: da bị ám vàng, ám xanh, cân trắng, da không tự nhiên, sửa màu da, white balance, skin tone, color cast
inputs: clip có người, vùng da và vật trung tính (tường / áo trắng) trong khung
outputs: thao tác `clip.grade` (temperature, tint)
examples: da bị vàng quá | can trang lai clip 1 | mặt bị ám xanh nhìn như bệnh
category: color
cost: vừa
---

# R-color-wb-skin — Cân trắng theo da

## Khi dùng
- KOC nói, thử đồ: mặt là vùng người xem nhìn nhiều nhất; da ám màu làm video trông rẻ.
- Có vật trung tính trong khung (tường trắng, áo trắng, giấy) mà nhìn ra màu ám.

## Không dùng khi
- Ánh vàng là chủ đích của cảnh (golden hour, đèn ấm buổi tối do Đạo diễn ghi trong prompt).
- Sản phẩm là màu cần giữ (váy vàng, son cam): cân trắng có thể kéo lệch màu sản phẩm → R-color-product-true thắng.
- Footage đã cân đúng: không chỉnh (giữ nguyên là quyết định hợp lệ, ghi lại).

## Các bước
1. Đo: `hyperframes media-treatment --analyze` trên clip (signalstats) + `snapshot` 3 khung (đầu, giữa, cuối).
2. Áp payload `Natural Portrait` (media-use) với điều chỉnh nhỏ:
```json
{"op": "clip.grade", "index": <i>, "preset": "natural-portrait", "wb": <-0.05..0.10>, "tint": <-0.03..0.05>}
```
- Ám vàng: `wb` âm (−0,02 tới −0,05). Ám xanh: dương (0,02 tới 0,08). Ám hồng/lục: `tint`.
- Một clip một grade: gửi lại `clip.grade` cho clip đó là thay cả grade (gửi đủ các trường cần giữ).

## Số liệu (giới hạn Natural Portrait)
- intensity 0,45–0,75; exposure −0,06…0,14; contrast −0,05…0,08; temperature −0,05…0,10; tint −0,03…0,05; vibrance 0…0,06; saturation −0,04…0,06.
- Thứ tự: cân trắng + phơi sáng trước, tương phản sau (R-color-contrast-soft).

## HyperFrames
Grading lõi của HyperFrames (`data-color-grading` trên phần tử `<video>`, preset `skin-soft`, khối `adjust`), áp bằng `hyperframes media-treatment --grading … --apply`. Không cần khối registry. Bản dựng dùng `clip.grade` (#92): ffmpeg `colorchannelmixer` / `colorbalance` / `eq` dựng lại clip, xem trước = bản xuất; `temperature` ở bảng số = `wb`.

## Kiểm tra sau khi làm
- So `grade-compare` trước/sau trên một khung: da tự nhiên, vật trắng gần trắng, không đỏ/không xám.
- Da tối màu không bị làm phẳng, nhạt; quần áo/nền không bị ám theo.
- Màu sản phẩm so với ảnh tham chiếu: không lệch.

## Lỗi hay gặp
- Kéo `temperature` quá −0,05 → da xám như ốm.
- Chỉnh từng clip khác nhau → các clip `continue` lệch màu nhau (R-color-match-clips).
