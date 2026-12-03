---
id: tieng-phong
name: Tiếng phòng lấp chỗ cắt (room tone)
area: hau-ky
description: Lấp tiếng nền bị hụt ở chỗ cắt bằng tiếng phòng (room tone) hoặc nhạc che. Dùng khi sau clip.cut_ranges tiếng nền nhảy ở chỗ cắt, hoặc video không nhạc có đoạn lặng tuyệt đối.
triggers: tiếng phòng, room tone, tiếng nền bị hụt, chỗ cắt bị hụt tiếng, lặng ngắt, ambience
inputs: chỗ cắt trong clip, có / không nhạc
outputs: clip.cut_ranges giữ 120–200 ms, nhạc che hoặc lớp ambience (khi có B8)
examples: chỗ cắt nghe hụt hụt | tieng nen bi mat o cho cat | đoạn lặng nghe như mất tiếng
---

# Tiếng phòng (room tone)

## Khi dùng
Video thoại không nhạc hoặc nhạc rất nhẹ, nhiều chỗ cắt trong một clip; tiếng nền (điều hoà, đường phố) bật tắt theo từng cú cắt.

## Các bước
1. Hôm nay mép mỗi đoạn có afade 30 ms nên không click, nhưng chỗ cắt vẫn có thể nghe "hụt" tiếng nền. Giảm số chỗ cắt: chỉ cắt khoảng lặng > 300 ms, giữ 120–200 ms (đừng cắt về 0).
2. Có nhạc dưới thoại: nhạc che chỗ hụt tiếng nền — đây là cách rẻ nhất (`nhac-duoi-thoai.md`, `volume_db` −4 cho review).
3. Không nhạc mà vẫn nghe hụt: lớp `ambience-room-tone-30s` (hoặc `ambience-office-hvac-45s` cho cảnh văn phòng) ≥ 30 dB dưới giọng, hoặc tiếng phòng lấy từ phần không nói của chính clip (như `voice_unify.room_tone`): cần bổ sung bộ trộn: B8.
4. `voice_lock` đã tự lấp tiếng phòng của chính clip trong đoạn thay giọng; không cần thêm.

## Kiểm tra
- Nghe chỗ cắt dài nhất: không có cảm giác "tắt tiếng" giữa câu.
- Tiếng phòng không có sự kiện lặp (còi xe, tiếng gõ) — tiếng phòng có sự kiện sẽ lặp ở mọi chỗ lấp.

## Lỗi hay gặp
- Đặt tiếng phòng văn phòng dưới cảnh phòng ngủ → sai không gian.
- Tiếng phòng to (−20 dB) → nghe ồn, không phải lấp.
