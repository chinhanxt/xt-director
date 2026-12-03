---
id: thoai-la-chinh
name: Thoại là chính (KOC nói, review)
area: hau-ky
description: Trộn cho video thoại dày (KOC nói, review): cắt lặng, giọng rõ như nói chuyện, nhạc rất nhẹ hoặc không nhạc, không whoosh. Dùng khi lời chiếm ≥ 70% thời lượng (koc-review, review, kol, koc-noi).
triggers: thoại là chính, giọng là chính, nhạc rất nhẹ, review nói nhiều, talking head audio, voice first
inputs: clip thoại dày, analysis.cuts
outputs: clip.cut_ranges cắt lặng + audio.set music nhẹ / rỗng, whoosh false
examples: video review này để giọng là chính | nhac nhe thoi, cho nghe ro loi | koc noi nhieu, bo nhac luon
---

# Thoại là chính

## Khi dùng
Lời nói chiếm ≥ 70% thời lượng, khoảng nghỉ giữa clip ngắn. Mục tiêu: giọng rõ như đang nói chuyện trực tiếp, nhạc chỉ là "không khí" hoặc không có.

## Các bước
1. Cắt lặng trước khi trộn: khoảng lặng > 300 ms giữa câu rút còn 120–200 ms (`clip.cut_ranges` từ `analysis.cuts`), giữ hơi thở ngắn.
2. Chọn một trong hai:
   - Không nhạc: `{"op": "audio.set", "music": "", "whoosh": false, "chime": false}`.
   - Nhạc rất nhẹ: `{"op": "audio.set", "music": "music-lofi-chill-loop", "volume_db": -4, "duck": true, "whoosh": false, "chime": false}` (hoặc `music-ambient-piano`, `music-cozy-acoustic`). Nhạc nằm ~−22 dB so với giọng khi nghỉ, ~−31 dB khi nói.
3. Chime chỉ khi câu cuối là lời mời mua: `chime: true` (nhớ: tiếng là cha-ching, hợp sale hơn review; review trung lập thì để `false`).
4. Không whoosh: talking-head nối liền không có hiệu ứng hình.
5. Cần bổ sung bộ trộn: B7 (cắt thấp 100 Hz, nén 3:1 nhẹ, de-ess) và B10 (cân giọng các clip ±1 dB) để giọng đều; hôm nay chưa có.

## Kiểm tra
- Tắt hình, chỉ nghe: hiểu hết từng câu ở âm lượng điện thoại vừa phải.
- Chữ đầu mỗi clip không bị nhạc che (nhạc trồi giữa clip rồi duck lại sau 80 ms: nếu clip mở bằng lời ngay khung đầu, nghe thử chữ đầu).
- `job.audio.voice_db` gần nhau giữa các lần render; master −14 ± 0,5 LUFS.

## Lỗi hay gặp
- Nhạc tươi `music-funky-house` dưới thoại dài → mệt, lấn lời. Đổi bài nhẹ.
- Thêm chime cha-ching cho review trung lập → nghe như quảng cáo; bỏ.
- Cắt sạch hết hơi thở → giọng như máy; giữ 120–200 ms.
