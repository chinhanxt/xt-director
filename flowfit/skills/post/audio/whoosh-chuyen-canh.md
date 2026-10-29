---
id: whoosh-chuyen-canh
name: Whoosh cho chuyển cảnh có hiệu ứng
area: hau-ky
description: Tiếng vụt (whoosh) ở điểm nối có chuyển cảnh chuyển động (whip, zoom-through, slide, swipe); cắt thẳng hay hoà nhẹ thì không. Dùng khi thêm hoặc bỏ tiếng chuyển cảnh.
triggers: tiếng vụt, tiếng whoosh, tiếng chuyển cảnh, swoosh, transition sfx, whip sound
inputs: các điểm nối có fx.add transition
outputs: audio.set whoosh true / false
examples: chuyển cảnh thêm tiếng vụt | bo tieng whoosh di | tiếng vụt nhiều quá
---

# Whoosh cho chuyển cảnh

## Khi dùng
Chỉ ở điểm nối có hiệu ứng hình chuyển động. Cắt thẳng, nối liền, hoà nhẹ: không whoosh.

## Các bước
1. Đếm điểm nối và điểm nối có hiệu ứng (`fx.add` transition). Bộ trộn hôm nay đặt `whoosh-reverse-1s` ở **mọi** điểm nối, kết thúc tại điểm nối +30 ms, −12 dB so với giọng.
2. Bật khi mọi điểm nối đều có hiệu ứng chuyển động và ≤ 3 điểm: `{"op": "audio.set", "whoosh": true}`.
3. Có điểm nối thẳng lẫn điểm có hiệu ứng → để `whoosh: false`. Whoosh từng điểm và chọn tiếng cần bổ sung bộ trộn: B2/B1.
4. Khi có B1, ghép độ dài tiếng với độ dài chuyển động: hiệu ứng 0,2–0,35 s → `whoosh-short` (0,35 s), `send-whoosh-up`; 0,5–1 s → `whoosh-soft`, `whoosh-medium-1s`, `slide-1`; zoom-through/reverse → `whoosh-reverse-1s`; đổi trang/giấy → `page-turn`, `paper-rip`; glitch → `glitch-soft-1`. Đỉnh tiếng trùng khung giữa của chuyển động; tiếng chính đúng điểm cắt, lớp phụ sớm/muộn vài khung.
5. Whoosh trùng chữ đang nói: dời điểm nối hoặc bỏ whoosh ở điểm đó (lời thắng).

## Kiểm tra
- `job.audio.sfx` chỉ chứa `role: transition` đúng số điểm có hiệu ứng.
- Whoosh không che chữ cuối câu clip trước (whoosh 1,1 s bắt đầu ~1 s trước điểm nối: câu clip trước kết sớm hơn 1 s là an toàn).

## Lỗi hay gặp
- Whoosh mỗi lần cắt → rẻ, mệt tai.
- `whoosh-reverse-1s` dài 1,1 s dưới chuyển cảnh 0,25 s → tiếng tới trước hình rất lâu; cần B2 để chọn tiếng ngắn.
