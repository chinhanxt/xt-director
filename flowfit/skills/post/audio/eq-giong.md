---
id: eq-giong
name: EQ và de-ess cho giọng
area: hau-ky
description: Làm giọng rõ: bớt đục, ù, chìm sau nhạc và giảm tiếng s, x, ch chói. Dùng khi mức nhạc đã đúng mà lời vẫn kém rõ, hoặc phụ âm xuýt chói trên loa điện thoại.
triggers: giọng đục, giọng chìm, tiếng s chói, giọng rõ hơn, EQ giọng, de-ess
inputs: giọng các clip, bài nhạc đang dùng
outputs: audio.set volume_db nhạc giảm hoặc đổi bài ít dải giữa + ghi chú (EQ khi có B7)
examples: giọng nghe đục quá | giong chim trong nhac, cho ro hon | tiếng s nghe chói tai
---

# EQ và de-ess giọng

## Khi dùng
Sau khi mức nhạc đã đúng (`nhac-duoi-thoai.md`) mà lời vẫn kém rõ, hoặc phụ âm xuýt gây chói.

## Các bước
1. Cần bổ sung bộ trộn: B7. Chưa có → giảm nhạc `volume_db` −3, đổi bài ít dải giữa (piano, lofi), báo trong chat "giọng hơi đục, chưa có EQ giọng".
2. Khi có B7, theo thứ tự, mỗi bước chỉ khi nghe ra vấn đề:
   - Cắt thấp (high-pass) 80–100 Hz cho giọng nam, 100–120 Hz giọng nữ, 12–18 dB/oct: bỏ ù, tiếng bàn, gió.
   - Đục / "trong hộp": giảm 250–450 Hz 2–4 dB, Q rộng.
   - Chìm: presence 2–5 kHz +2–3 dB (giọng nữ thiên 3–5 kHz). Không quá +4 dB: chói trên loa điện thoại.
   - Xuýt chói: de-ess 5–8 kHz, giảm 3–4 dB chỉ ở lúc "s, x, ch, tr".
3. Giọng `voice_lock` và giọng gốc ở hai clip khác nhau: EQ cùng một bộ cho cả video, không EQ riêng từng clip trừ khi bù chênh rõ ràng.
4. Khi có B12 (stereo) vẫn giữ giọng ở giữa.

## Kiểm tra
- Nghe trên loa điện thoại (hoặc lọc giả loa: cắt dưới 200 Hz, trên 8 kHz): lời rõ, không chói.
- Thanh điệu tiếng Việt (hỏi, ngã) còn nguyên; EQ không làm giọng mỏng.

## Lỗi hay gặp
- Tăng presence thay vì giảm nhạc → giọng chói mà nhạc vẫn lấn.
- High-pass 150 Hz cho giọng nam trầm → giọng mất thân.
