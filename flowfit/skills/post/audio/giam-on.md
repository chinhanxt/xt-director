---
id: giam-on
name: Giảm ồn nền giọng
area: hau-ky
description: Giảm tiếng xì, ù điện, gió, quạt dưới giọng. Dùng khi khoảng nghỉ nghe ồn nền liên tục, clip tải ngoài bị ồn, hoặc Whisper chép sai vì ồn.
triggers: giảm ồn, khử ồn, tiếng xì, tiếng ù, tiếng gió, denoise, noise reduction
inputs: clip có ồn nền, khoảng nghỉ để nghe ồn
outputs: cắt / thay đoạn ồn, nhạc che ồn + ghi chú (denoise khi có B7)
examples: bỏ tiếng xì xì nền đi | giam on clip 2 | nghe tiếng quạt ồn quá
---

# Giảm ồn

## Khi dùng
Nghe được tiếng nền liên tục trong khoảng nghỉ, hoặc Whisper chép sai do ồn. Clip Muse thường sạch; ồn hay đến từ clip tải lên ngoài hoặc từ `voice_lock` ghép tiếng phòng ồn.

## Các bước
1. Cần bổ sung bộ trộn: B7 (`denoise`: ffmpeg `afftdn` nhẹ nr 6–12 dB, hoặc `arnndn`). Chưa có → các cách làm được:
   - Nhạc che ồn: `nhac-duoi-thoai.md`, chọn bài có dải đầy (acoustic, lofi), `volume_db` 0.
   - Cắt bỏ khoảng nghỉ dài nhiều ồn (`clip.cut_ranges`), giữ 120–200 ms.
   - Ồn quá (mất chữ) → báo người dùng cần làm lại clip ở tab Sản xuất.
2. Khi có B7: khử ồn **trước** nén và trước EQ màu; mức nhẹ — khử mạnh làm giọng "dưới nước", méo âm cuối thanh hỏi/ngã.
3. Ù điện 50 Hz (`ambience-office-hvac-45s` cũng có): cắt thấp 80–100 Hz giải quyết, không cần khử ồn.

## Kiểm tra
- Nghe khoảng nghỉ trước/sau xử lý: ồn giảm, giọng không méo, không có "tiếng kim loại" (artifact).
- So lời Whisper trước/sau: không mất chữ.

## Lỗi hay gặp
- Khử ồn sau nén → ồn đã bị nén kéo lên, khó gỡ.
- Khử ồn mạnh trên giọng `voice_lock` (OmniVoice đã denoise) → giọng mỏng.
