---
id: kiem-tra-dien-thoai
name: Kiểm tra trên loa điện thoại và chuẩn nền tảng
when: Bước QC âm thanh cuối trước khi báo xong; hoặc chinhan nói "nghe trên điện thoại khác máy tính".
---

# Kiểm tra loa điện thoại và nền tảng

## Khi dùng
Mọi bản xuất 1080×1920. Bổ sung QC `_base.md` mục 7.

## Các bước
1. Đọc `job.audio.master`: −14 ± 0,5 LUFS, true peak ≤ −1. Lệch → bộ trộn đã tự bù lượt 2; vẫn lệch thì báo lỗi, không tự đẩy gain.
2. Nền tảng: TikTok/Reels/Shorts đều giảm mức file to hơn mức của chúng; file −14 không bị kéo xuống trên YouTube, có thể nghe nhỏ hơn chút so với video bị master to trên TikTok — không đổi mục tiêu, vì to hơn đổi lấy méo.
3. Nghe như loa điện thoại (nếu agent nghe được): bản lọc dải 200 Hz–8 kHz, mono. Ví dụ lệnh chỉ để nghe, không ghi đè bản xuất: `ffmpeg -i hau_ky.mp4 -af "highpass=f=200,lowpass=f=8000" -ac 1 /tmp/loa.wav`.
4. Ba câu hỏi: lời có rõ từng chữ không; nhạc còn nghe ra không (bài sub-bass sẽ mất); SFX có chói không.
5. Agent không nghe được → ghi "đã đo, chưa nghe bằng tai"; chi tiết chênh giọng/nhạc cần bổ sung bộ trộn: B13.

## Kiểm tra
- Ba câu hỏi ở bước 4 đều "có / có / không".
- Không lặng tuyệt đối đầu/cuối; không click ở mép clip.

## Lỗi hay gặp
- Chỉ nghe trên tai nghe → bass đẹp nhưng trên loa điện thoại nhạc biến mất.
- Tự đẩy `volume_db` để "to bằng video khác" → master vẫn −14; chỉ đổi tỷ lệ nhạc/giọng.
