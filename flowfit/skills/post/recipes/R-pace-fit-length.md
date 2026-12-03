---
id: R-pace-fit-length
name: Rút về đúng độ dài người dùng chọn
area: hau-ky
description: Rút tổng thời lượng về đúng khung người dùng chọn (ví dụ cần 25 s đang 31 s) theo thứ tự: cắt lặng, cắt đuôi, rồi mới bỏ beat yếu. Dùng khi dựng thô dài hơn khung hoặc người dùng nói ngắn lại.
triggers: ngắn lại, rút còn 30 giây, dài quá, cắt cho đủ thời lượng, trim to length, shorten video
inputs: tổng thời lượng hiện tại, khung độ dài người dùng chọn / mặc định mẫu
outputs: thao tác `clip.remove`, `clip.trim`, `clip.cut_ranges`
examples: rút còn 25 giây thôi | video dai qua cat ngan lai | cho gọn dưới 30s
category: pace
cost: nhẹ
---

# R-pace-fit-length — Rút về đúng độ dài

## Khi dùng
- Tổng timeline vượt khung người dùng chọn hoặc mặc định của mẫu (`_base.md` mục 2).

## Không dùng khi
- Video ngắn hơn khung: không kéo chậm, không lặp cảnh; báo người dùng thiếu bao nhiêu giây.

## Các bước (dừng ngay khi đủ)
1. Đứng chờ đầu/cuối clip → R-cut-dead-air.
2. Khoảng lặng > 300 ms → R-cut-silence-breath (còn 120 ms ở bước này).
3. Câu lặp, ừm/à → R-cut-retake.
4. Rút phần đầu mỗi beat bằng chứng tới lúc thông tin bắt đầu (bỏ câu dẫn "thì là", "nói chung là").
5. Vẫn dài: bỏ cả beat yếu nhất (beat có thông tin trùng beat khác hoặc không có hình chứng minh):
```json
{"op": "clip.remove", "index": <i>}
```
6. Báo chat: `Bỏ beat <tên> (clip <i+1>) cho đủ <N> giây.`

## Số liệu
- Không bao giờ bỏ: hook, beat có sản phẩm rõ nhất, câu chốt.
- Sau mỗi bước, tính lại tổng: Σ(out − in) trừ phần chồng của nối `fade`.

## HyperFrames
Không cần khối.

## Kiểm tra sau khi làm
- Độ dài trong khung ± 0,5 s.
- Mạch Hook → Ngữ cảnh → Bằng chứng → Chốt vẫn đủ; không câu cụt.

## Lỗi hay gặp
- Tăng tốc toàn video 1,1× có thoại: giọng méo, cấm.
- Bỏ beat giữa làm câu sau mở bằng "còn nữa nè" không có gì trước nó: sửa phụ đề không được (chép đúng lời), nên chọn beat khác để bỏ.
