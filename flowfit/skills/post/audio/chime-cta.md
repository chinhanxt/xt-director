---
id: chime-cta
name: Tiếng chốt dưới CTA
area: hau-ky
description: Thêm tiếng ting / cha-ching ngay sau câu mời cuối, nằm dưới chữ CTA, nhỏ hơn giọng. Dùng khi câu thoại cuối là lời mời mua, lưu, bình luận; review trung lập thì không.
triggers: tiếng ting, tiếng chốt đơn, cha ching, ting ting cuối video, chime CTA, cash register
inputs: câu thoại cuối, thời điểm chữ CTA hiện
outputs: audio.set chime true / false
examples: thêm tiếng ting ở chỗ CTA | cuoi video co tieng ting ting nha | bỏ tiếng cha ching đi
---

# Tiếng chốt dưới CTA

## Khi dùng
Video có lời mời ở câu cuối. Review trung lập, study, KOL không ép CTA: không chime.

## Các bước
1. Bộ trộn hôm nay: `chime: true` → `cash-register-cha-ching` (1,69 s) ở 0,1 s sau chữ cuối của câu thoại cuối, −10 dB so với giọng, kẹp ≤ `duration − 0,6`.
2. Sale, chốt đơn, có ưu đãi người dùng đưa: `{"op": "audio.set", "chime": true}`.
3. Mẫu khác (thử đồ, mỹ phẩm, gia dụng, koc nói): cha-ching nghe như ép mua. Tiếng hợp hơn là `success-chime`, `bell-ding`, `stinger-win-piano`: cần bổ sung bộ trộn: B2 (`chime_id`). Chưa có → `chime: false`.
4. Câu cuối không phải lời mời (vd. câu cuối là lợi ích, lời mời chỉ ở chữ) → chime vẫn rơi sau câu cuối; đặt đúng chỗ CTA chữ cần bổ sung bộ trộn: B1.
5. Video không thoại: không có span → không có chime dù bật.

## Kiểm tra
- `job.audio.sfx` có một cue `role: cta`, `at` sau chữ cuối và trước hết video ≥ 0,6 s.
- Chime không đè chữ cuối câu (bộ trộn cộng 0,1 s; Whisper đặt chữ cuối sớm thì nghe chồng: thêm đuôi clip).

## Lỗi hay gặp
- Cha-ching trong review "nói thật" → mất lòng tin; tắt.
- Chime + stinger kết + whoosh trong 2 s cuối → ồn; một tiếng kết.
