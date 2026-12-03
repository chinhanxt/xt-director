---
id: nhac-duoi-thoai
name: Nhạc nền dưới thoại (mặc định)
area: hau-ky
description: Đặt nhạc nền mặc định dưới thoại: −18 dB khi nghỉ, tự hạ khi nói, giữ nhịp mà không lấn lời. Dùng cho video bán hàng có thoại xen khoảng không lời (sale, thử đồ, unbox, gia dụng).
triggers: nhạc nền, nhạc dưới lời, nhạc to quá, nhạc nhỏ quá, bỏ nhạc, background music
inputs: mood và nhịp video, bài đã chọn
outputs: audio.set music, volume_db, duck true
examples: thêm nhạc vui nhẹ nhẹ phía sau | nhac to qua nghe ko ro loi | bỏ nhạc
---

# Nhạc nền dưới thoại

## Khi dùng
Mặc định cho hầu hết video bán hàng có thoại. Thoại chiếm 40–70% thời lượng; giữa clip có khoảng hình không lời để nhạc trồi lên.

## Các bước
1. Chọn bài theo mood ở `post/_base.md` mục 8 và nhịp ở `chon-nhac-theo-nhip.md`.
2. Đặt nhạc: `{"op": "audio.set", "music": "music-cozy-acoustic", "volume_db": 0, "duck": true}`.
   - Mức: −18 dB so với giọng khi nghỉ; khi nói hạ thêm 9 dB (attack 80 ms, release 300 ms).
3. Bài nhiều trống/synth sáng (`music-funky-house`, `music-energetic-jazz-funk`, `music-energetic-22s`): bắt đầu `volume_db: -3`.
4. Bài nhẹ không trống (`music-ambient-piano`, `music-contemplation`) có thể `volume_db: +2` để còn nghe thấy trên loa điện thoại.
5. Người dùng chê to / nhỏ → `volume_db` ∓3 mỗi lần; tối đa hai lần rồi đổi bài.
6. Bài dưới thoại: không lời, nhịp đều suốt bài, không đoạn drop / cao trào đột ngột (cú drop đè lên câu nói là nghe thấy ngay). Thoại dày, nội dung cần nghe rõ → chọn bài 60–100 BPM, ít trống; sale / unbox nhịp nhanh → 110–130 BPM.
7. Nghe "vừa" khi trộn thường vẫn to trên loa điện thoại: còn phân vân thì hạ thêm `volume_db` −3.
8. Muốn nhạc trồi giữa hai câu trong cùng một clip, hoặc duck sâu hơn: cần bổ sung bộ trộn: B6.

## Kiểm tra
- Lúc nói: nhạc nghe được nhưng không chen vào phụ âm (s, t, ch).
- Lúc nghỉ giữa clip: nhạc trồi lên mượt, không giật; nếu nghe "bơm" theo từng clip ngắn → giảm `volume_db` −3 (độ chênh trồi/hạ nhỏ hơn về cảm giác).
- `job.audio.duck_db` = 9, `music_under_voice_db` = 18.

## Lỗi hay gặp
- `duck: false` khi có thoại → nhạc lấn lời. Chỉ tắt duck khi video gần như không lời.
- Whisper lỗi → `job.notes` báo bỏ duck: nhạc ở −18 suốt cả lời. Báo người dùng hoặc giảm `volume_db` −6.
- Đổi bài liên tục theo cảm hứng → chọn một lần theo mood, chỉnh mức trước.

Nguồn tham khảo (viết lại, không chép): OpenMontage `skills/creative/sound-design.md` (mức nhạc dưới lời, chọn bài), giấy phép AGPLv3.
