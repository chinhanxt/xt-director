---
id: R-fix-still-frame
name: Bỏ đoạn đứng hình giữa clip
category: fix
when: auto-editor báo cuts kiểu still giữa clip (hình đứng ≥ 0,4 s), không phải đầu/cuối clip
cost: nhẹ
---

# R-fix-still-frame — Bỏ đứng hình giữa clip

## Khi dùng
- `analysis.clips[i].cuts` có `kind: "still"` nằm giữa clip: Muse đứng hình, hoặc người đứng im như ảnh.

## Không dùng khi
- Đứng hình trùng lúc có lời (lời vẫn chạy): cắt sẽ cụt câu → phủ B-roll (R-broll-detail) hoặc giữ nếu ≤ 0,6 s.
- Đứng yên có chủ đích (tạo dáng cuối lookbook) và là khung đẹp: giữ ≤ 1 s, có thể dùng làm R-text-freeze-label.
- Đầu/cuối clip → R-cut-dead-air.

## Các bước
```json
{"op": "clip.cut_ranges", "index": <i>, "ranges": [[<still.t0 + 0.08>, <still.t1 - 0.04>]]}
```
- Chừa 2 khung đứng đầu để chỗ cắt không thấy "khựng"; chỗ ra bắt vào ngay khi chuyển động lại.
- `cuts` đã thu theo chữ (không cắt vào chữ); vẫn nghe lại chỗ nối.

## Số liệu
- Chỉ cắt still ≥ 0,4 s (bằng ngưỡng `MIN_GAP` của bộ phân tích).

## HyperFrames
Không cần khối.

## Kiểm tra sau khi làm
- Chỗ nối: chuyển động tiếp liền, không giật lùi.
- Không còn đoạn hình đứng > 0,4 s ngoài ý muốn.

## Lỗi hay gặp
- Cắt still ngay giữa cú xoay đang chậm lại → mất đỉnh động tác.
