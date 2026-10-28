---
id: R-cut-l-cut
name: L-cut — tiếng clip trước kéo qua hình clip sau
category: cut
when: Câu nói cuối clip trước chưa xong nhưng hình sau (chi tiết, sản phẩm) nên lên ngay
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
{"op": "join.set", "index": <i>, "type": "cut"}
{"op": "fx.add", "t0": <T_noi>, "t1": <T_noi + 0.25>, "block": "custom:split-audio", "params": {"join": <i>, "lead": -0.25}}
```
- `lead` < 0: tiếng clip i kéo dài thêm `|lead|` giây sau khi hình đã sang clip i+1 (cần còn ≥ `|lead|` giây sau `out` của clip i trong file gốc).
- Tiếng clip i+1 trong đoạn chồng: vào dần từ 0 trong `|lead|` giây (thường chỉ là tiếng nền).

## Số liệu
- `|lead|` 0,15–0,30 s; tới 0,6 s khi hình sau không có lời.
- Hình sau phải đứng đủ để đọc: ≥ 0,8 s.

## HyperFrames
Không có khối. Tự dựng ở bước trộn âm như R-cut-j-cut (`custom:split-audio`, renderer phải đọc).

## Kiểm tra sau khi làm
- Câu của clip trước nghe trọn tới thanh điệu cuối.
- Hình sau lên đúng lúc chữ khoá trong câu được nói (± 0,2 s), ví dụ "mềm".
- Phụ đề của câu trước vẫn hiện tới hết tiếng, kể cả khi hình đã đổi.

## Lỗi hay gặp
- Hình sau có khẩu hình người đang nói câu khác → lệch tiếng rõ.
- Kéo tiếng quá dài khiến nhịp chậm lại thay vì nhanh lên.
