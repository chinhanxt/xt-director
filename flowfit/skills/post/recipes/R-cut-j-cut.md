---
id: R-cut-j-cut
name: J-cut — tiếng clip sau vào trước hình
area: hau-ky
description: J-cut: cho tiếng clip sau vào sớm 0,2–0,5 s khi hình clip trước còn, kéo người xem sang cảnh kế. Dùng khi câu nói clip sau bắt đầu ngay đầu clip và chỗ nối cần mềm trong cùng bối cảnh.
triggers: j-cut, j cut, tiếng vào trước hình, nghe trước thấy sau, tiếng clip sau vào sớm, audio leads
inputs: hai clip liền nhau, mốc lời đầu clip sau, khung hình cuối clip trước
outputs: thao tác `clip.audio_offset` (tiếng sớm), `join.set` (kiểu nối)
examples: cho tiếng clip sau vào trước hình chút | lam j cut cho cho noi clip 2 sang 3 | nghe tiếng trước rồi mới thấy hình
category: cut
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
{"op": "join.set", "index": <i>, "type": "cut", "audio_lead": 0.2}
```
- `audio_lead` (0–1,5 s): tiếng clip i+1 bắt đầu sớm hơn hình chừng đó giây (#120; lấy tiếng từ trước `in` của clip i+1, tối đa 1,2 s phần dư — thiếu thì bản xuất tự thu lại). Giữ kiểu nối hình đang có (`cut`, `fade`…), chỉ thêm `audio_lead`.
- Tiếng clip i trong đoạn chồng: hạ dần về 0 trong `lead` giây.

## Số liệu
- `lead` 0,15–0,30 s (4–7 khung ở 24 fps). Lớn hơn 0,4 s trên video ngắn trông như lệch tiếng.
- Đoạn chồng tiếng: crossfade tiếng 20–40 ms ở đầu, không chồng hai giọng nói.

## HyperFrames
Không có khối. Bước trộn tiếng (`post_render.audio_plan`) đặt tiếng theo `audio_lead`; xem trước nghe đúng bản trộn của bản xuất. Cách khác cùng kết quả: `{"op": "clip.audio_offset", "index": <i + 1>, "lead": 0.2}` (giữ nguyên kiểu nối hình).

## Kiểm tra sau khi làm
- Nghe chỗ nối: câu sau vào tự nhiên, không bị cắt phụ âm đầu.
- Xem: hình cắt khi người xem đã "nghe" sang cảnh mới; khẩu hình ở clip sau khớp tiếng (không lệch).
- Phụ đề của câu sau bắt đầu theo **tiếng** (sớm hơn hình), không theo hình.

## Lỗi hay gặp
- Lấy tiếng trước `in` nhưng chỗ đó có tiếng ồn/giọng lấy đà → nghe "ơ" lạ.
- Dùng J-cut ở mọi chỗ nối: chỉ 1–2 chỗ mỗi video, còn lại cắt thẳng.
- Đổi hẳn chủ đề / sản phẩm: cắt thẳng (cả hình lẫn tiếng), J/L-cut chỉ cho chỗ nối trong cùng mạch.

Nguồn tham khảo (viết lại, không chép): OpenMontage `skills/creative/video-editing.md` (J/L-cut, cắt thẳng), giấy phép AGPLv3.
