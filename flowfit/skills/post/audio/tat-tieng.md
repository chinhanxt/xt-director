---
id: tat-tieng
name: Clip tắt tiếng (audio_mode off)
area: hau-ky
description: Lấp clip câm hoặc gần câm bằng nhạc dài hơn video và lớp tiếng phòng để không nghe như mất tiếng. Dùng khi chạy chế độ Tắt tiếng hoặc clip gốc không có track âm thanh.
triggers: tắt tiếng, clip câm, mất tiếng, video không có tiếng, mute, silent clip
inputs: clip câm / không track âm thanh
outputs: audio.set music, duck false, whoosh false, chime false
examples: clip này bị câm, thêm nhạc vào | tat tieng clip goc | video mất tiếng hết rồi
---

# Clip tắt tiếng

## Khi dùng
Luồng chạy chế độ "Tắt tiếng" hoặc clip gốc không có track âm thanh (post_render tự chèn track im lặng `anullsrc`).

## Các bước
1. `{"op": "audio.set", "music": "<id>", "duck": false, "whoosh": false, "chime": false}`; bài dài hơn video.
2. Chuyển cảnh có hiệu ứng hình rõ (whip, zoom-through) mà không có tiếng → nghe trống: `whoosh: true` khi ≤ 3 điểm nối.
3. Không có tiếng phòng thật nên chỗ nhạc fade đầu/cuối là lặng tuyệt đối. Lớp `ambience-room-tone-30s` ≥ 30 dB dưới nhạc cần bổ sung bộ trộn: B8.
4. Hành động có tiếng tự nhiên (đặt cốc, mở hộp) mà clip câm: tiếng tay `impact-wood-light`, `paper-handle-1` đặt đúng khung chạm cần bổ sung bộ trộn: B1. Chưa có → bỏ, không giả.

## Kiểm tra
- Master −14 ± 0,5 LUFS. Đầu video không có > 0,3 s lặng (fade vào 0,3 s là giới hạn).
- Không có tiếng clip lạ (tiếng xì, click) nổi lên sau khi master đẩy gain.

## Lỗi hay gặp
- Bật `duck` trên clip câm: vô hại nhưng vô nghĩa; để `false` cho rõ ý.
- Đẩy `volume_db` +6 để "to hơn": master đã kéo về −14, chỉ làm limiter làm việc nhiều hơn.
