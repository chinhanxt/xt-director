---
id: R-pace-music-cut
name: Cắt theo phách nhạc (video không thoại)
area: hau-ky
description: Cắt và nối các clip ngắn đúng phách nhạc cho video không thoại, giấu mặt, nhạc là chính. Dùng khi lookbook, nhiều sản phẩm, đổi đồ không thoại đã có bài nhạc chọn từ kho CC0.
triggers: cắt theo nhạc, khớp nhịp nhạc, chuyển cảnh theo beat, nhảy cảnh theo phách, beat sync, cut to music
inputs: bài nhạc đã chọn (mốc phách), danh sách clip ngắn
outputs: thao tác `audio.set`, `clip.trim` (khớp phách), `join.set`
examples: cắt theo nhịp nhạc giùm | chuyen canh khop beat | lookbook này cho nhảy cảnh theo nhạc
category: pace
cost: nhẹ
---

# R-pace-music-cut — Cắt theo phách nhạc

## Khi dùng
- Mẫu `lookbook`, `giau-mat`, `nhieu-san-pham`, `doi-do-chop-mat` không thoại.
- Có bài nhạc đã chọn từ kho CC0 (`_base.md` mục 8).

## Không dùng khi
- Có thoại: lời quyết định điểm cắt, không phải phách.
- Muốn "nhấn phách" bằng phóng to hình: cấm. Chỉ đặt **điểm cắt** lên phách.

## Các bước
1. Lấy mốc phách: `npx hyperframes beats --json` trên file nhạc (hoặc tính từ BPM: phách = 60/BPM s).
2. Chọn điểm cắt trên phách mạnh (phách 1 của ô nhịp) cho chỗ đổi clip; phách thường cho chữ/nhãn vào.
3. Trim từng clip để chỗ nối rơi đúng phách:
```json
{"op": "audio.set", "music": "<music-id>", "duck": false}
{"op": "clip.trim", "index": <i>, "out": <in_i + (T_phach_k - T_dau_clip_i)>}
{"op": "join.set", "index": <i>, "type": "lien"}
```

## Số liệu
- Độ dài mỗi clip = bội số của 2 hoặc 4 phách (ví dụ 100 BPM: 2,4 s hoặc 4,8 s).
- Điểm cắt sớm hơn phách 1 khung (≈ 40 ms) cho cảm giác "vào phách" (mắt chậm hơn tai).
- Không đổi clip mỗi phách quá 4 lần liền (mệt mắt); xen một clip dài 4–8 phách.

## HyperFrames
Không cần khối. Không dùng `beat-accent`, `beat-pulse-background` (phóng theo nhịp — cấm).

## Kiểm tra sau khi làm
- Nghe + xem: chỗ đổi clip rơi đúng phách, không lệch nửa phách.
- Không có chuyển động phóng to theo nhịp nào.
- Kết thúc video ở cuối câu nhạc, nhạc fade 1,2 s.

## Lỗi hay gặp
- Cắt đúng phách nhưng giữa động tác dở → đặt điểm cắt ở phách gần nhất có động tác đang chạy (R-cut-on-action thắng phách).
- Bài nhạc ngắn hơn video, nối lặp làm lệch phách ở chỗ nối.
