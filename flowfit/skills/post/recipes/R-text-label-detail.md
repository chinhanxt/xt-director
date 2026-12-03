---
id: R-text-label-detail
name: Khoanh vùng + nhãn chi tiết
area: hau-ky
description: Khoanh một vùng nhỏ (đường may, logo khắc, kết cấu) và đặt nhãn tên ngắn cạnh đó, mỗi lần một khoanh. Dùng khi chi tiết rõ hình, nhỏ hơn 30% bề ngang khung và lời nói tới nó.
triggers: khoanh vùng chi tiết, khoanh tròn đường may, ghi chú chi tiết, nhãn chỉ chi tiết, circle highlight, annotation label
inputs: vùng chi tiết (khung hình), mốc lời, tên ngắn cho nhãn
outputs: thao tác `fx.add` (khoanh), `text.add` (nhãn)
examples: khoanh chỗ đường may ghi chú nhỏ | khoanh logo khac tren nap | cho cái vòng tròn quanh chỗ khoá kèm chữ
category: text
cost: nhẹ
---

# R-text-label-detail — Khoanh vùng + nhãn

## Khi dùng
- Chi tiết có hình rõ, vùng nhỏ (< 30% bề ngang khung) và lời nói tới nó.
- Nhiều chi tiết lần lượt: mỗi lần một khoanh, cách nhau ≥ 1,5 s.

## Không dùng khi
- Vật đang chuyển động lớn (> 200 px).
- Muốn làm tối phần còn lại cho nổi sản phẩm cả khung → R-fx-spotlight.

## Các bước
```json
{"op": "fx.add", "t0": <T_chu_khoa - 0.1>, "t1": <T_chu_khoa + 1.8>, "block": "hw-callout-circle", "params": {"cx": <x>, "cy": <y>, "rx": <rong_vat * 0.6>, "ry": <cao_vat * 0.6>}}
{"op": "text.add", "t0": <T_chu_khoa + 0.3>, "t1": <T_chu_khoa + 1.8>, "text": "<Đường may đôi>", "style": {"role": "label", "block": "hw-box-label", "size": 44, "weight": 700}, "pos": "<x_vung_trong>,<y_vung_trong>"}
```

## Số liệu
- Elip lớn hơn vật 15–25%. Vẽ 0,5 s, đứng yên, ra 0,2 s.
- Nhãn ≤ 4 âm tiết, 40–52 px; đặt ở phía có nhiều khoảng trống, cách elip 24 px.

## HyperFrames
`hw-callout-circle`, `outline-draw` (khung bo tròn gọn hơn cho mỹ phẩm/phụ kiện), `cursor-annotate` (bút vẽ vòng), nhãn `hw-box-label` hoặc `lt-soft-pill`.

## Kiểm tra sau khi làm
- Elip ôm đúng vật ở khung đầu, giữa, cuối của đoạn.
- Nhãn gọi đúng tên lời nói dùng; không ghi chất liệu người dùng chưa nói.

## Lỗi hay gặp
- Elip vẽ đè lên mặt người.
- Nhãn và phụ đề cùng màu nhấn, cùng chỗ → đọc lẫn.
