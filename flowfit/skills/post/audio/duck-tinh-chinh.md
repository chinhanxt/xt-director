---
id: duck-tinh-chinh
name: Tinh chỉnh tự hạ nhạc (ducking)
area: hau-ky
description: Chỉnh tự hạ nhạc khi có lời: sửa nhạc bơm lên xuống, nuốt chữ đầu câu, hoặc không trồi lên ở khoảng nghỉ dài. Dùng khi nghe bản nháp thấy nhạc nhấp nhô hay che lời.
triggers: ducking, nhạc bơm, nhạc nhấp nhô, nhạc nuốt chữ, tự hạ nhạc, sidechain
inputs: bản nháp, mốc lời từng clip
outputs: audio.set duck, volume_db
examples: nhạc cứ to nhỏ lên xuống khó chịu | nhac nuot chu dau cau | chỗ không nói sao nhạc vẫn nhỏ
---

# Tinh chỉnh ducking

## Khi dùng
Sau render nháp, nghe/đo thấy một trong ba lỗi: chữ đầu bị nhạc che; nhạc nhấp nhô theo từng clip ngắn; khoảng nghỉ dài trong một clip mà nhạc vẫn nằm thấp.

## Các bước
1. Hiểu cơ chế hôm nay: mặt nạ thoại = [chữ đầu − 80 ms, chữ cuối + 300 ms] **mỗi clip**, làm mượt 60 ms, hạ 9 dB. Không có tham số khác ngoài `duck` và `volume_db`.
2. Chữ đầu bị che: thường do Whisper đặt chữ đầu trễ. Kiểm `analysis.words` của clip; nếu clip mở bằng lời ngay khung 0 thì nhạc ở giây đó đã được hạ. Còn che → `volume_db: -3`.
3. Nhạc bơm theo clip (clip 5 s, nghỉ 0,5 s giữa clip): nhạc trồi 9 dB trong 0,5 s rồi hạ. Giảm cảm giác bằng `volume_db: -3` hoặc nối liền clip (`join.set lien`) để rút khoảng nghỉ; hoặc tắt duck và đặt `volume_db: -9` (nhạc đứng yên ở −27 dB so với giọng).
4. Muốn nhạc trồi trong khoảng lặng ≥ 600 ms giữa câu trong cùng clip, đổi độ sâu 6–15 dB, attack 10–50 ms, release 300–700 ms: cần bổ sung bộ trộn: B6.
5. Tham khảo nghề: duck nhẹ 6 dB cho nhạc mỏng, 9–12 dB cho nhạc dày; release dưới 200 ms nghe bơm, trên 700 ms nghe nhạc "chậm tỉnh".

## Kiểm tra
- Nghe 3 chỗ: chữ đầu clip 1, chỗ nối clip ngắn nhất, khoảng nghỉ dài nhất.
- So `job.audio.speech` với mốc lời thật: lệch > 150 ms → báo trong chat, không đoán.

## Lỗi hay gặp
- Tắt duck mà không hạ `volume_db` → nhạc −18 dB đè lên lời.
- Sửa bơm bằng tăng nhạc → càng bơm.
