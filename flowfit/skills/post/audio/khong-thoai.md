---
id: khong-thoai
name: Chế độ Không thoại (nhạc là chính)
area: hau-ky
description: Dựng âm thanh chế độ Không thoại: clip chỉ có tiếng môi trường, nhạc kho CC0 là chính, chữ thay lời. Dùng cho lookbook, giấu mặt, chi tiết phụ kiện, đổi đồ chớp mắt không ai nói.
triggers: không thoại, video không nói, nhạc là chính, chỉ nhạc thôi, no dialogue, music only
inputs: clip không lời, QC audio_ok (không có nhạc sẵn)
outputs: audio.set music, duck false
examples: video này không nói, chỉ nhạc thôi | khong thoai, nhac la chinh | clip không có ai nói, cho nhạc to lên
---

# Không thoại: nhạc là chính

## Khi dùng
Lookbook, giấu mặt, chi tiết phụ kiện, đổi đồ chớp mắt — clip không có ai nói. Muse đã được dặn không nhạc, nên toàn bộ nhạc đến từ kho CC0. Chữ trên màn hình thay lời nói.

## Các bước
1. Kiểm QC clip: `audio_ok` đúng và không có nhạc sẵn trong clip. Có nhạc sẵn → không trộn nhạc, báo người dùng.
2. Đặt nhạc: `{"op": "audio.set", "music": "<id>", "volume_db": 0, "duck": false, "whoosh": false, "chime": false}`.
   - Không có span thoại: bộ trộn đặt nhạc theo mốc −20 dBFS RMS, tiếng môi trường của clip nằm dưới nhạc ~18 dB, master kéo về −14 LUFS.
   - `duck: false` để tránh Whisper bắt nhầm tiếng động thành lời rồi hạ nhạc vô cớ.
3. Bài phải dài hơn video hoặc lặp sạch: video > 17–22 s thì không dùng `music-happy-clap-17s`, `music-energetic-22s`, `music-tension-22s` (seam có click, xem `nhac-ngan-hon-video.md`).
4. Nhạc là xương sống nhịp: điểm nối nên rơi gần phách (xem `cat-theo-phach.md`; khớp chính xác cần bổ sung bộ trộn: B4).
5. Whoosh chỉ khi ≤ 3 điểm nối và mỗi điểm đều có chuyển cảnh hình (`whoosh: true`). Kết thúc: không chime (không có câu mời); muốn tiếng kết cần bổ sung bộ trộn: B1 (`stinger-outro-soft` hoặc `success-chime` ở 2–3 s cuối dưới CTA chữ).
6. Muốn giữ tiếng môi trường của clip rõ hơn (vải sột soạt, nắp mở) → hôm nay `volume_db: -4`; tách mức tiếng clip cần bổ sung bộ trộn: B10.

## Kiểm tra
- Master −14 ± 0,5 LUFS; nhạc không méo (true peak ≤ −1).
- Nhạc kéo dài tới cuối, tắt dần 1,2 s, không cụt giữa câu nhạc ở chỗ lặp.
- Không có giọng nói lạc (Muse lỡ nói): QC clip chặn `spoken_syllables`.

## Lỗi hay gặp
- Bật `chime` → `job.audio.sfx` không có chime vì không có span thoại; đừng hứa tiếng chốt trong chat.
- Chọn bài có lời hát → cấm (kho CC0 không có, đừng lấy ngoài kho).
- Nhạc quá dày cho lookbook sang → chọn `music-ambient-piano`, `music-emotional-piano-loop`.
