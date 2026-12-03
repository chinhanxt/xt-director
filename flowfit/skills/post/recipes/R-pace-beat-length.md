---
id: R-pace-beat-length
name: Đặt độ dài từng beat theo lượng thông tin
area: hau-ky
description: Đặt độ dài từng beat theo lượng thông tin (đủ để đọc / nhìn, không lê thê) khi kiểm nhịp cả video sau dựng thô. Dùng khi dựng thô xong, trước phụ đề, hoặc người dùng nói chậm, lê thê, nhanh quá không kịp đọc.
triggers: nhịp chậm quá, video lê thê, nhanh quá không kịp đọc, chỉnh nhịp từng đoạn, pacing, beat length
inputs: timeline dựng thô, lượng chữ / thông tin mỗi beat
outputs: thao tác `clip.trim`, `clip.cut_ranges` (rút / nới từng beat)
examples: video hơi lê thê | doan giua cham qua | khúc đầu nhanh quá không kịp đọc chữ
category: pace
cost: nhẹ
---

# R-pace-beat-length — Độ dài beat

## Khi dùng
- Sau bước dựng thô (`ops.md` mục 1 bước 3), trước phụ đề.
- Người dùng nói "chậm", "lê thê", "nhanh quá không kịp đọc".

## Không dùng khi
- Mẫu lookbook/giấu mặt chạy theo nhạc: dùng R-pace-music-cut.

## Các bước
1. Lập bảng beat: Hook / Ngữ cảnh / Bằng chứng / Chốt, mỗi beat ghi `T_dau`, `T_cuoi`, thông tin duy nhất của beat.
2. So với bảng số liệu dưới; beat dài quá thì cắt lặng, câu lặp, đứng chờ (R-cut-silence-breath, R-cut-retake, R-cut-dead-air) trong beat đó trước.
3. Beat ngắn quá mà thông tin là hình (chi tiết vải): kéo `out` ra cho đủ thời gian nhìn, không thêm chữ.
```json
{"op": "clip.trim", "index": <i>, "out": <out_moi>}
{"op": "clip.cut_ranges", "index": <i>, "ranges": [[<t0>, <t1>]]}
```

## Số liệu
| Beat | Độ dài | Ghi chú |
|---|---|---|
| Hook | 1,5–3 s | Thông điệp chính trong 3 s đầu (TikTok khuyên nêu đề xuất trong 3 s) |
| Mỗi beat bằng chứng | 2–4 s | Một ý; hình chi tiết cần ≥ 1,2 s nhìn được |
| Một khung không đổi gì | ≤ 4 s | Quá 4 s phải có một ngắt nhịp (R-retention-pattern-interrupt) |
| Chốt | ≥ 2 s CTA | Tới hết video |
- Chữ trên màn hình cần 0,5 s + 0,3 s mỗi âm tiết để đọc (`_base.md` mục 2).

## HyperFrames
Không cần khối.

## Kiểm tra sau khi làm
- Tổng độ dài trong khung người dùng chọn.
- Không beat nào chứa hai thông tin; không đoạn > 4 s đứng yên.

## Lỗi hay gặp
- Kéo chậm (speed < 1) để đủ độ dài: cấm, cắt bớt hoặc báo thiếu footage.
- Cắt beat bằng chứng ngắn hơn thời gian đọc nhãn đi kèm.
