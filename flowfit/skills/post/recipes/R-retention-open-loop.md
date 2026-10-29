---
id: R-retention-open-loop
name: Vòng mở — hé trước, trả lời sau
area: hau-ky
description: Vòng mở: hé trước một chi tiết hoặc câu hỏi ở đầu, trả lời ở nửa sau video để người xem chờ. Dùng khi video từ 20 s có câu trả lời thật ở nửa sau (màu thứ hai, mặt trong túi, lúc mặc lên).
triggers: hé trước trả lời sau, giữ tò mò, đợi tới cuối mới biết, gây tò mò, open loop, curiosity gap, tease
inputs: mốc câu trả lời ở nửa sau video, hook kiểu tò mò
outputs: thao tác `text.add` (câu hé ở đầu, chữ trả lời ở mốc sau)
examples: làm sao cho người ta xem tới cuối | he truoc mau thu 2 o dau video | đầu video gợi tò mò mặt trong túi
category: retention
cost: nhẹ
---

# R-retention-open-loop — Vòng mở

## Khi dùng
- Có một câu trả lời **thật** ở nửa sau video: màu thứ hai, mặt trong, cách gấp gọn, lúc mặc lên.
- Hook kiểu tò mò của Đạo diễn ("hé một chi tiết, hứa trả lời ở cảnh sau").

## Không dùng khi
- Nửa sau không có thứ được hứa: chữ hứa suông là vi phạm trung thực (`_base.md` mục 9).
- Video < 15 s: không đủ chỗ cho vòng mở.

## Các bước
```json
{"op": "text.add", "t0": <T_cuoi_hook - 0.2>, "t1": <T_cuoi_hook + 1.6>, "text": "<Coi tới màu thứ hai nha>", "style": {"role": "label", "block": "per-word-rise", "size": 52, "weight": 700}, "pos": "540,440"}
{"op": "text.add", "t0": <T_tra_loi>, "t1": <T_tra_loi + 1.5>, "text": "<Màu thứ hai nè>", "style": {"role": "label", "block": "spring-pop", "size": 56, "weight": 800}, "pos": "540,400"}
```
- Câu mở đặt cuối beat hook, khi người xem có thể lướt đi.
- Câu đóng đặt đúng lúc thứ được hứa xuất hiện (± 0,2 s).

## Số liệu
- Câu mở ≤ 7 âm tiết, hiện 1,5–2 s.
- Khoảng cách mở → đóng: 6–20 s. Mỗi video tối đa một vòng mở.

## HyperFrames
`per-word-rise` (câu mở), `spring-pop` hoặc `hw-box-label` (câu đóng).

## Kiểm tra sau khi làm
- Thứ được hứa thật sự xuất hiện, rõ, đủ ≥ 1,2 s.
- Câu mở và câu đóng cùng lời lẽ (người xem nhận ra là trả lời).

## Lỗi hay gặp
- Hứa "bí mật cuối video" chung chung → giọng clickbait, lệch giọng shop.
- Đóng vòng ở CTA, chồng hai chữ cùng lúc.
