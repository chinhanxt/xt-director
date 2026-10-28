---
id: nhac-ngan-hon-video
name: Bài nhạc ngắn hơn video (lặp)
when: Bài đã chọn ngắn hơn thời lượng video (music-happy-clap-17s, music-energetic-22s, music-tension-22s, music-calm-loop, music-emotional-piano-loop).
---

# Bài ngắn hơn video

## Khi dùng
`duration_s` của bài (trong `catalog.json`) nhỏ hơn thời lượng video sau dựng thô.

## Các bước
1. Ưu tiên đổi sang bài dài cùng mood:
   - `music-happy-clap-17s`, `music-energetic-22s` → `music-funky-house` (68,7 s) hoặc `music-energetic-jazz-funk` (97,4 s).
   - `music-tension-22s` → `music-tension-soft` (127,5 s).
   - `music-calm-loop` → `music-lofi-lobby` (104,7 s), `music-contemplation`.
   - `music-emotional-piano-loop` (27,8 s, nối sạch trong file gốc nhưng MP3 có đệm) → `music-ambient-piano` khi video > 27 s.
2. Chỉ giữ bài ngắn khi video ngắn hơn bài (vd. sale 15 s với `music-happy-clap-17s`).
3. Bộ trộn hôm nay lặp bằng nối thẳng (`np.tile`), không crossfade: chỗ nối có click hoặc hụt nhịp. Lặp sạch cần bổ sung bộ trộn: B11.
4. Muốn chỗ lặp rơi vào điểm nối cảnh (che bằng cắt hình) cần bổ sung bộ trộn: B3 (`music_in`).

## Kiểm tra
- Tính trước: giây lặp = `duration_s` của bài; có trùng lúc đang nói câu quan trọng không? Trùng → đổi bài.
- Nghe chỗ lặp: không click, không khựng phách.

## Lỗi hay gặp
- Dùng `music-energetic-22s` cho video 30 s: bài kết bằng đuôi tắt dần rồi bật lại từ đầu → nghe như hai bài. Đổi bài.
