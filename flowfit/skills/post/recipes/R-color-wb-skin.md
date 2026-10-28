---
id: R-color-wb-skin
name: Cân trắng theo da (clip ám vàng / ám xanh)
category: color
when: Clip có người, da ám vàng cam (đèn vàng) hoặc ám xanh/xám (bóng râm, màn hình), vật trắng trong khung không trắng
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
{"op": "fx.add", "t0": <T_dau_clip_i>, "t1": <T_cuoi_clip_i>, "block": "custom:grade", "params": {"clip": <i>, "grading": {"preset": "skin-soft", "intensity": 0.55, "adjust": {"temperature": <-0.05..0.10>, "tint": <-0.03..0.05>, "shadows": 0.06, "highlights": -0.06}}}}
```
- Ám vàng: `temperature` âm (−0,02 tới −0,05). Ám xanh: dương (0,02 tới 0,08). Ám hồng/lục: `tint`.

## Số liệu (giới hạn Natural Portrait)
- intensity 0,45–0,75; exposure −0,06…0,14; contrast −0,05…0,08; temperature −0,05…0,10; tint −0,03…0,05; vibrance 0…0,06; saturation −0,04…0,06.
- Thứ tự: cân trắng + phơi sáng trước, tương phản sau (R-color-contrast-soft).

## HyperFrames
Grading lõi của HyperFrames (`data-color-grading` trên phần tử `<video>`, preset `skin-soft`, khối `adjust`), áp bằng `hyperframes media-treatment --grading … --apply`. Không cần khối registry. Schema chưa có trường màu → ghi `custom:grade`.

## Kiểm tra sau khi làm
- So `grade-compare` trước/sau trên một khung: da tự nhiên, vật trắng gần trắng, không đỏ/không xám.
- Da tối màu không bị làm phẳng, nhạt; quần áo/nền không bị ám theo.
- Màu sản phẩm so với ảnh tham chiếu: không lệch.

## Lỗi hay gặp
- Kéo `temperature` quá −0,05 → da xám như ốm.
- Chỉnh từng clip khác nhau → các clip `continue` lệch màu nhau (R-color-match-clips).
