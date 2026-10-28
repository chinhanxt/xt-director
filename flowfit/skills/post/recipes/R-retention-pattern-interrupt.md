---
id: R-retention-pattern-interrupt
name: Ngắt nhịp mỗi 2–4 s không dùng zoom
category: retention
when: Có đoạn trên 4 s mà khung không đổi gì (cùng clip, không chữ mới, không cắt)
cost: vừa
---

# R-retention-pattern-interrupt — Ngắt nhịp không zoom

## Khi dùng
- Sau khi đặt phụ đề và chữ, quét timeline: mọi khoảng > 4 s không có thay đổi nào cần một ngắt nhịp.
- Nhịp chuẩn: **thay đổi nhỏ** mỗi 2–4 s; **thay đổi lớn** (đổi clip, B-roll, đổi bố cục) ít nhất mỗi 8 s.

## Không dùng khi
- Đoạn đó đang có hành động đủ mạnh (xoay, mở hộp): chính hành động là ngắt nhịp.
- Mật độ đã chạm `_base.md` mục 10 (3 phần tử cùng lúc, 1 phần tử mới mỗi 1,5 s).

## Thang chọn (đi từ trên xuống, không dùng cùng một cách hai lần liền)
| Ngắt nhịp | Cỡ | Recipe / op |
|---|---|---|
| Chuyển clip kế, cắt trên động tác | lớn | R-cut-on-action |
| Chèn chi tiết 0,8–1,5 s | lớn | R-broll-detail |
| Đổi bố cục (chia đôi, dừng hình) | lớn | R-trans-split-before-after, R-text-freeze-label |
| Một từ khoá đổi màu trong phụ đề | nhỏ | R-text-keyword-caption |
| Nhãn / mũi tên vào | nhỏ | R-text-arrow-product, R-text-label-detail |
| Vệt sáng lướt qua sản phẩm | nhỏ | R-fx-light-sweep |
| Đổi cỡ khung tĩnh (≤ 1 lần/8 s) | nhỏ | R-cut-jump-reframe |
| Một SFX ngắn gắn với phần tử vào | nhỏ | R-sfx-pop-label |

## Các bước
1. Lập danh sách mốc thay đổi đã có (chỗ nối, chữ vào, từ khoá, fx).
2. Tìm khoảng trống > 4 s; chèn ngắt nhịp ở giữa khoảng, trùng một chữ khoá trong lời (± 0,2 s).
```json
{"op": "fx.add", "t0": <T>, "t1": <T + 1.0>, "block": "light-sweep-pass", "params": {}}
```

## Số liệu
- Khoảng trống tối đa 4 s (cảnh đẹp, lookbook: 5 s).
- 3 giây đầu cần ít nhất 2 thay đổi (hook vào + chữ đầu/cắt đầu).

## HyperFrames
Theo từng recipe trong bảng. Cấm: `beat-accent`, `beat-pulse-background`, `camera-shake`, `cursor-zoom-follow`, `ui-focus-zoom`, mọi zoom vào–ra.

## Kiểm tra sau khi làm
- Không khoảng > 4 s trống thay đổi; không hai ngắt nhịp cùng loại liền nhau.
- Không có zoom pulse nào.

## Lỗi hay gặp
- Ngắt nhịp không gắn với lời/hình (nhãn vu vơ) → nhiễu. Mỗi ngắt nhịp phải chỉ vào thứ đang nói.
