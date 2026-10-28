---
id: R-cut-j-cut
name: J-cut — tiếng clip sau vào trước hình
category: cut
when: Câu nói của clip sau bắt đầu ngay đầu clip, cần chỗ nối mềm và kéo người xem sang cảnh kế
cost: vừa
---

# R-cut-j-cut — Tiếng vào trước hình

## Khi dùng
- Clip i+1 có lời bắt đầu trong 0,3 s đầu; clip i kết thúc bằng hình đẹp (sản phẩm, xoay xong) không lời.
- Chỗ nối giữa hai beat trong **cùng bối cảnh** (cùng phòng, cùng người).
- Mở beat chốt: nghe "Xem giỏ hàng nha" trong khi hình cuối beat trước còn 0,2 s.

## Không dùng khi
- Hai clip khác hẳn bối cảnh (tiếng phòng khác nhau sẽ lộ).
- Clip i còn lời ở 0,3 s cuối (hai giọng chồng nhau).
- Clip `continue` cắt trên động tác: dùng R-cut-on-action, tiếng tự liền.

## Các bước
```json
{"op": "join.set", "index": <i>, "type": "cut"}
{"op": "fx.add", "t0": <T_noi - 0.2>, "t1": <T_noi>, "block": "custom:split-audio", "params": {"join": <i>, "lead": 0.2}}
```
- `lead` > 0: tiếng clip i+1 bắt đầu sớm hơn hình `lead` giây (lấy tiếng từ trước `in` của clip i+1; cần còn ≥ `lead` giây trước `in` trong file gốc — không có thì giảm `lead` hoặc bỏ recipe).
- Tiếng clip i trong đoạn chồng: hạ dần về 0 trong `lead` giây.

## Số liệu
- `lead` 0,15–0,30 s (4–7 khung ở 24 fps). Lớn hơn 0,4 s trên video ngắn trông như lệch tiếng.
- Đoạn chồng tiếng: crossfade tiếng 20–40 ms ở đầu, không chồng hai giọng nói.

## HyperFrames
Không có khối. Tự dựng ở bước trộn âm (ffmpeg/`audio_bed`): tách tiếng khỏi hình tại chỗ nối. Schema `join.set` chưa có trường lệch tiếng, nên ghi bằng `fx.add` `custom:split-audio` (renderer phải đọc).

## Kiểm tra sau khi làm
- Nghe chỗ nối: câu sau vào tự nhiên, không bị cắt phụ âm đầu.
- Xem: hình cắt khi người xem đã "nghe" sang cảnh mới; khẩu hình ở clip sau khớp tiếng (không lệch).
- Phụ đề của câu sau bắt đầu theo **tiếng** (sớm hơn hình), không theo hình.

## Lỗi hay gặp
- Lấy tiếng trước `in` nhưng chỗ đó có tiếng ồn/giọng lấy đà → nghe "ơ" lạ.
- Dùng J-cut ở mọi chỗ nối: chỉ 1–2 chỗ mỗi video, còn lại cắt thẳng.
