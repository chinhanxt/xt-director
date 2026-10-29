---
id: R-fix-still-frame
name: Bỏ đoạn đứng hình giữa clip
area: hau-ky
description: Bỏ đoạn đứng hình giữa clip (hình đứng từ 0,4 s, Muse đơ hoặc người đứng im như ảnh), không phải đầu / cuối clip. Dùng khi auto-editor báo cuts kiểu still nằm giữa clip.
triggers: bị đứng hình, hình bị đơ, khựng giữa clip, freeze giữa chừng, frozen frames, stuck frame
inputs: analysis.clips[i].cuts kind still nằm giữa clip
outputs: thao tác `clip.cut_ranges`
examples: giữa clip 2 hình bị đơ | hinh khung lai 1 giay, bo di | sao chỗ này đứng hình vậy
category: fix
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
