---
id: chon-nhac-theo-nhip
name: Chọn nhạc theo mood, nhịp và độ dày
area: hau-ky
description: Chọn bài nhạc trong nhóm mood theo nhịp cắt, độ dày thoại và độ dài video. Dùng khi chọn nhạc nền cho video mới hoặc người dùng muốn đổi bài khác hợp nhịp hơn.
triggers: chọn nhạc, đổi bài nhạc, nhạc hợp nhịp, nhạc sôi hơn, nhạc chậm lại, music pick, tempo
inputs: nhịp cắt, tỉ lệ thoại, thời lượng, mood video
outputs: audio.set music (tên bài trong kho)
examples: đổi bài nhạc khác sôi hơn | nhac cham qua, doi bai nhanh hon | chọn nhạc hợp video thử đồ này
---

# Chọn nhạc theo mood, nhịp, độ dày

## Khi dùng
Trước `audio.set music`. Bảng mood ở `post/_base.md` mục 8 chọn nhóm; file này chọn bài trong nhóm theo ba câu hỏi: nhịp cắt nhanh hay chậm, thoại dày hay thưa, video dài bao nhiêu.

## Các bước
1. **Nhịp cắt → nhịp nhạc.** Đổi hình mỗi 1,5–2,5 s (sale, unbox, carousel) → bài nhanh, phách rõ: `music-funky-house`, `music-energetic-jazz-funk`, `music-happy-clap-17s`, `music-energetic-22s`. Đổi hình 3–5 s (thử đồ, review) → nhịp vừa: `music-cozy-acoustic`, `music-lofi-chill-loop`, `music-lofi-tea`. Đổi hình > 5 s hoặc lookbook → không phách hoặc phách mềm: `music-ambient-piano`, `music-emotional-piano-loop` (138 BPM nhưng nhẹ), `music-contemplation`.
2. **Độ dày dưới lời.** Thoại ≥ 70% → chỉ bài nhẹ (lofi, piano, contemplation). Thoại 40–70% → acoustic, lofi-tea. Thoại < 40% → được bài dày.
3. **Độ dài.** Bài ≥ thời lượng video + 1 s. Bài ngắn hơn → `nhac-ngan-hon-video.md`.
4. **Mood phải khớp lời hứa cảm xúc của skill đạo diễn** (dòng "Lời hứa cảm xúc"): "bạn bè nói thật" → ấm, ít trống; "lấy ngay thì tiện" → tươi; "sang" → piano.
5. Một bài cho cả video. Mở bằng nhạc căng (`music-tension-*`) rồi sang nhạc tươi như mẫu `sale-chot-don` gợi ý: cần bổ sung bộ trộn: B5. Hôm nay chọn thẳng bài tươi.
6. Báo trong chat tên bài và lý do một dòng: `Đặt nhạc acoustic ấm, hợp review có nhiều lời.`

## Kiểm tra
- Nghe 3 s đầu bài: bài bắt đầu bằng intro im/lặng dài (`music-tension-soft` đã cắt) hay vào ngay? Hook cần nhạc có mặt từ giây 0; bài intro chậm dùng cho video không gấp. Chọn điểm vào giữa bài cần bổ sung bộ trộn: B3.
- Bài có dải giữa (guitar, piano, clap) để còn nghe trên loa điện thoại.

## Lỗi hay gặp
- Chọn theo tên bài nghe "vui" mà không nghe thử bài → dùng `/api/post/music/{id}` nghe trước nếu được.
- Bài tension cho cả video sale → không khí căng, người xem khó chịu; tension chỉ cho vài giây hook (cần B5).
- Cùng một bài cho mọi video của shop → nghe lặp trên trang cá nhân; xoay vòng trong nhóm mood.
