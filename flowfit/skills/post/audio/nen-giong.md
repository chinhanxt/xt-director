---
id: nen-giong
name: Nén và cân mức giọng giữa các clip
area: hau-ky
description: Cân mức giọng to nhỏ không đều giữa câu hoặc giữa các clip Muse tạo khác lượt. Dùng khi người xem phải căng tai câu nhỏ rồi giật mình câu to.
triggers: giọng to nhỏ, giọng không đều, cân giọng, nén giọng, compressor, voice leveling
inputs: mức giọng từng clip, câu quá nhỏ / quá to
outputs: audio.set voice_lock (khi giọng khác người), bỏ câu lệch mức + ghi chú (nén khi có B7)
examples: giọng chỗ to chỗ nhỏ | giong clip 3 nho qua | cân lại giọng cho đều giùm
---

# Nén và cân giọng

## Khi dùng
Người xem phải căng tai ở câu nhỏ rồi giật mình ở câu to. Hay gặp khi các clip được tạo ở các lượt Muse khác nhau.

## Các bước
1. Hôm nay: master chỉ chỉnh gain toàn bài + limiter −1 dBTP; không cân từng clip. Cách làm được:
   - Giọng khác người/khác chất giữa clip → `voice_lock: true` (một giọng cho cả video; mức mỗi đoạn được đặt bằng RMS gốc của clip đó, nên vẫn giữ chênh mức gốc).
   - Câu quá nhỏ, quá xa → bỏ câu đó hoặc làm lại clip.
2. Cân mức từng clip về ±1 dB: cần bổ sung bộ trộn: B10. Nén giọng: cần bổ sung bộ trộn: B7.
3. Khi có B7: nén 2:1–4:1, attack 10–30 ms (giữ đầu phụ âm), release 80–150 ms, giảm 3–6 dB ở câu to nhất; makeup để giọng về mức cũ. Nén sau khử ồn, trước de-ess.
4. Tham khảo: giọng KOC tự nhiên chấp nhận dao động 3–4 dB trong câu; đừng nén phẳng như quảng cáo radio.

## Kiểm tra
- `job.audio` (khi có B13): mức giọng từng clip lệch ≤ 2 dB.
- Nghe câu to nhất: không bị limiter master "bóp" (true peak sát −1 liên tục là dấu hiệu).

## Lỗi hay gặp
- Nén mạnh 8:1 → hơi thở và ồn nền nổi lên giữa câu.
- Bật `voice_lock` chỉ để cân mức → đổi giọng thật; chỉ dùng khi người dùng yêu cầu hoặc giọng các clip khác người.
