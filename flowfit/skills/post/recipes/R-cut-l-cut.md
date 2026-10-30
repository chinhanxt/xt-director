---
id: R-cut-l-cut
name: L-cut — tiếng clip trước kéo qua hình clip sau
area: hau-ky
description: L-cut: giữ tiếng câu nói cuối clip trước chạy tiếp sang hình clip sau (chi tiết, sản phẩm) để hình minh hoạ lên ngay mà không cắt lời. Dùng khi câu chưa xong nhưng hình sau nên lên sớm, hoặc người đứng nói quá lâu cùng khung.
triggers: l-cut, l cut, tiếng kéo sang hình sau, hình lên trước khi nói xong, giữ tiếng đè hình sau, audio trails
inputs: hai clip liền nhau, mốc cuối câu clip trước, clip sau là hình minh hoạ
outputs: thao tác `clip.audio_offset` (tiếng kéo dài), `join.set` (kiểu nối)
examples: cho hình vải lên trước khi chị nói xong | lam l cut doan noi vai mem | giữ tiếng nói đè qua cảnh sau
category: cut
cost: vừa
---

# R-cut-l-cut — Tiếng kéo qua hình sau

## Khi dùng
- Người đang nói "…vải này mềm lắm" và clip sau là cận chất vải: cho hình chi tiết lên trước khi câu dứt.
- Chỗ nối người nói → hình minh hoạ cùng bối cảnh.
- Muốn cắt sớm khỏi một khúc người đứng nói lâu (> 4 s cùng khung) mà không cắt lời.

## Không dùng khi
- Clip sau cũng có lời ngay đầu (hai giọng chồng).
- Hình sau là bối cảnh khác hẳn và có tiếng nền to.
- Chỉ cần chèn chi tiết ngắn rồi quay lại người nói → R-broll-detail (đơn giản hơn).

## Các bước
```json
{"op": "join.set", "index": <i>, "type": "cut", "audio_lag": 0.25}
```
- `audio_lag` (0–1,5 s): tiếng clip i kéo dài thêm chừng đó giây sau khi hình đã sang clip i+1 (#120; cần còn phần dư sau `out` của clip i trong file gốc, tối đa 1,2 s — thiếu thì bản xuất tự thu lại).
- Tiếng clip i+1 trong đoạn chồng: vào dần từ 0 trong `|lead|` giây (thường chỉ là tiếng nền).

## Số liệu
- `|lead|` 0,15–0,30 s; tới 0,6 s khi hình sau không có lời.
- Hình sau phải đứng đủ để đọc: ≥ 0,8 s.

## HyperFrames
Không có khối. Bước trộn tiếng đặt tiếng theo `audio_lag` như R-cut-j-cut. Cách khác: `{"op": "clip.audio_offset", "index": <i>, "lag": 0.25}`.

## Kiểm tra sau khi làm
- Câu của clip trước nghe trọn tới thanh điệu cuối.
- Hình sau lên đúng lúc chữ khoá trong câu được nói (± 0,2 s), ví dụ "mềm".
- Phụ đề của câu trước vẫn hiện tới hết tiếng, kể cả khi hình đã đổi.

## Lỗi hay gặp
- Hình sau có khẩu hình người đang nói câu khác → lệch tiếng rõ.
- Kéo tiếng quá dài khiến nhịp chậm lại thay vì nhanh lên.
- Đổi hẳn chủ đề / sản phẩm: cắt thẳng (cả hình lẫn tiếng), J/L-cut chỉ cho chỗ nối trong cùng mạch.

Nguồn tham khảo (viết lại, không chép): OpenMontage `skills/creative/video-editing.md` (J/L-cut, cắt thẳng), giấy phép AGPLv3.
