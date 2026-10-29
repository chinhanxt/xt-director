---
id: R-trans-split-before-after
name: Chia đôi màn hình trước / sau
area: hau-ky
description: Chia đôi màn hình trước / sau đặt cạnh nhau để so trực tiếp hai trạng thái thật (bừa → gọn, nhăn → phẳng, chưa mặc → mặc). Dùng khi footage có cả hai đoạn cùng góc, cùng bố cục và người xem đã thấy từng trạng thái riêng.
triggers: chia đôi màn hình, so sánh trước sau, hai bên trái phải, đặt cạnh nhau, split screen, before after
inputs: đoạn trước và đoạn sau quay cùng góc
outputs: thao tác `fx.add` (split màn hình trái / phải)
examples: chia đôi màn hình trước với sau | de canh nhau cho thay khac biet | bên trái nhăn bên phải phẳng
category: transition
cost: vừa
---

# R-trans-split-before-after — Chia đôi trước / sau

## Khi dùng
- Mẫu `truoc-sau`, `gia-dung-demo`, `doi-do-chop-mat`: có một đoạn "trước" và một đoạn "sau" quay cùng góc, cùng bố cục.
- Beat bằng chứng cần so sánh trực tiếp, sau khi người xem đã thấy từng trạng thái riêng.

## Không dùng khi
- Chỉ có một trạng thái trong footage: **không dựng giả** trạng thái kia.
- Trước/sau trên da, mặt, cơ thể (cấm, `_base.md` mục 9).
- Hai đoạn khác góc máy/khác ánh sáng lớn: so sánh sẽ gây hiểu sai.

## Các bước
```json
{"op": "fx.add", "t0": <T>, "t1": <T + 2.5>, "block": "comparison-split", "params": {"a": {"src": "<src_truoc>", "in": <t_a>}, "b": {"src": "<src_sau>", "in": <t_b>}, "axis": "horizontal", "labels": ["Trước", "Sau"]}}
```
- Chia trên/dưới (mỗi nửa 1080×960) cho video dọc; chọn vùng cắt mỗi nửa để vật nằm giữa nửa đó.
- Hoặc vạch chia quét: `before-after-wipe` (một lần quét trái → phải 0,8 s, dừng ở giữa).
- Nhãn "Trước"/"Sau" 44 px, góc trên trái mỗi nửa, chỉ khi không thoại nói rõ.

## Số liệu
- Giữ 2–3 s (đủ so). Vào 0,4 s, ra 0,25 s.
- Tiếng: lời của clip chính chạy tiếp; hai đoạn trong khung chia tắt tiếng.

## HyperFrames
`comparison-split`, `before-after-wipe`, `split-tilt-cards` (hai thẻ mở như sách). Khối thiết kế ngang: bố cục lại 1080×1920, chữ ×1,35.

## Kiểm tra sau khi làm
- Hai nửa là cùng vật, cùng góc; khác nhau đúng ở trạng thái được nói.
- Vật không bị cắt mất ở mép nửa khung; nhãn không che vật.

## Lỗi hay gặp
- Ghép nửa "trước" từ ảnh khác/nguồn khác: không trung thực.
- Để nhãn "Sau" lên nửa trên (người đọc từ trên xuống: trên = trước).
