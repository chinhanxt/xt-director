---
id: R-text-arrow-product
name: Mũi tên chỉ sản phẩm / chi tiết
area: hau-ky
description: Mũi tên chỉ đúng chi tiết sản phẩm đang có trong khung (cổ áo, khoá, đế giày, vòi xịt) khi lời nhắc tới nó. Dùng khi vật gần như đứng yên (lệch dưới 200 px) trong lúc mũi tên hiện.
triggers: mũi tên chỉ vào, chỉ vào cái khoá, chỉ chỗ này nè, mũi tên sản phẩm, pointer arrow, callout arrow
inputs: mốc lời nhắc chi tiết, vị trí chi tiết (track.json nếu cần)
outputs: thao tác `fx.add` (mũi tên), `text.add` (chữ ngắn kèm, nếu có)
examples: thêm mũi tên chỉ cái khoá túi | chi vao de giay luc noi | chỗ cổ áo cho cái mũi tên vô
category: text
cost: nhẹ
---

# R-text-arrow-product — Mũi tên chỉ sản phẩm

## Khi dùng
- Chi tiết nhỏ dễ bị bỏ qua; lời nhắc tới nó ("cái khoá này nè").
- Vật gần như đứng yên (lệch < 200 px) trong suốt thời gian mũi tên hiện.

## Không dùng khi
- Vật di chuyển > 200 px: dùng nhãn cố định ở vùng trống (R-text-label-detail) hoặc chờ `track.json` (§5b).
- Đã có một mũi tên/khoanh khác đang hiện.
- Chi tiết ở cột nút phải (x > 940, y 760–1700): mũi tên sẽ lẫn vào nút.

## Các bước
1. `snapshot --at <T>` , `<T+0.5>`, `<T+1.0>`: ghi toạ độ mép chi tiết.
```json
{"op": "fx.add", "t0": <T_chu_khoa - 0.1>, "t1": <T_chu_khoa + 1.6>, "block": "hw-arrow", "params": {"from": [<x_trong>, <y_trong>], "to": [<x_mep - 30>, <y_mep>], "pose": "gentle"}}
{"op": "text.add", "t0": <T_chu_khoa + 0.2>, "t1": <T_chu_khoa + 1.6>, "text": "<Khoá kim loại>", "style": {"role": "label", "block": "hw-box-label", "size": 44, "weight": 700}, "pos": "<x_trong>,<y_trong - 60>"}
```
- Thân mũi tên đi từ vùng trống, đầu mũi tên cách mép chi tiết 20–40 px (không chạm).
- Nhãn kèm ≤ 4 âm tiết và chỉ khi lời/người dùng nói ra chi tiết đó.

## Số liệu
- Vẽ 0,4–0,6 s; đứng yên; ra 0,2 s. Tổng 1,2–2 s.
- Đúng lúc nói chữ khoá ± 0,2 s.

## HyperFrames
`hw-arrow` (vẽ tay), thay thế `arc-motion-path` (bay theo cung), `cursor-annotate` (bút vẽ mũi tên). Màu mũi tên = màu nhấn.

## Kiểm tra sau khi làm
- Ở cả 3 khung đã chụp, đầu mũi tên vẫn chỉ đúng chi tiết.
- Không che mặt/tay đang thao tác; trong vùng an toàn.

## Lỗi hay gặp
- Mũi tên chỉ vào chỗ chi tiết **đã rời đi** (quên kiểm khung giữa/cuối).
- Mũi tên trắng trên nền sáng: thêm viền đen 3–4 px.
