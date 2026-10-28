---
id: R-text-checklist
name: Danh sách 2–3 điểm đã thấy (checklist)
category: text
when: Beat tổng kết có 2–3 ý sản phẩm đã được chứng minh bằng hình trong video
cost: nhẹ
---

# R-text-checklist — Danh sách điểm đã thấy

## Khi dùng
- Trước CTA, tóm lại 2–3 ý mà các beat trước đã cho thấy (phom, túi trong, có size M).
- Video không thoại cần chữ thay lời ở beat tổng kết (giấu mặt, gia dụng).

## Không dùng khi
- Ý chưa có hình chứng minh trong video, hoặc chất liệu/công dụng chinhan chưa nói.
- Còn < 3 s trước hết video (không đọc kịp).

## Các bước
```json
{"op": "text.add", "t0": <T>, "t1": <T + 3.0>, "text": "<Có túi trong>\n<Khoá kim loại>\n<Đủ size S-L>", "style": {"role": "label", "block": "marker-checklist-card", "size": 50, "weight": 700, "stagger": 0.5}, "pos": "540,460"}
{"op": "fx.add", "t0": <T>, "t1": <T + 1.5>, "block": "custom:sfx", "params": {"sfx": "check-mark", "rel_voice_db": -14, "repeat_every": 0.5, "count": 3}}
```
- Mỗi dòng ≤ 4 âm tiết, hiện cách nhau 0,5 s.

## Số liệu
- Tối đa 3 dòng; tổng thời gian ≥ 0,5 + 0,3 × tổng âm tiết.
- Đặt y 300–700, tránh mặt; nền thẻ trắng ngà hoặc hộp tối 70%.

## HyperFrames
`marker-checklist-card`, thay thế `mk-specs-list`; dấu tích `success-check` nếu cần.

## Kiểm tra sau khi làm
- Đối chiếu từng dòng với một beat có hình chứng minh.
- Không chồng với phụ đề đang chạy (tắt phụ đề đoạn đó nếu không có lời).

## Lỗi hay gặp
- 5 dòng chữ nhỏ → không ai đọc.
- Gõ "chính hãng", "cotton 100%" khi chinhan không nói.
