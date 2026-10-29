---
id: R-sfx-room-tone
name: Lấp lỗ tiếng nền ở chỗ cắt (room tone)
area: hau-ky
description: Lót room tone (tiếng nền phòng CC0, lặp nhỏ) để lấp chỗ tiếng nền tắt bụp hoặc đổi đột ngột ở các điểm cắt. Dùng khi review / KOL không nhạc nhiều chỗ cắt, hoặc nghe chân không giữa câu.
triggers: tiếng nền bị mất, chỗ cắt nghe bụp, nghe chân không, lót tiếng phòng, room tone, ambience, background noise gap
inputs: các chỗ cut_ranges, video không nhạc hoặc nhạc rất nhẹ
outputs: thao tác `fx.add` (custom:sfx ambience-room-tone-30s, lặp)
examples: chỗ cắt nghe tiếng nền tắt bụp | giua cau nghe tro troi qua | lot tieng phong cho do hut
category: sfx
cost: nhẹ
---

# R-sfx-room-tone — Lấp tiếng nền

## Khi dùng
- Review/KOL không nhạc hoặc nhạc rất nhẹ, nhiều chỗ `cut_ranges`; nghe thấy tiếng nền nhảy ở từng chỗ cắt.
- J/L-cut làm lộ khác biệt tiếng nền hai clip.

## Không dùng khi
- Có nhạc nền ở mức bình thường: nhạc đã che.
- Tiếng nền gốc to (quạt, đường phố): thêm room tone làm dày thêm; thay vào đó crossfade tiếng ngắn ở chỗ cắt.

## Các bước
```json
{"op": "fx.add", "t0": 0.0, "t1": <T_het>, "block": "custom:sfx", "params": {"sfx": "ambience-room-tone-30s", "rel_voice_db": -30, "loop": true, "fade_in": 0.3, "fade_out": 1.2}}
```
- Một lớp nền suốt video, rất nhỏ; đủ để chỗ cắt không rơi về im tuyệt đối.
- Ở từng chỗ cắt: renderer crossfade tiếng 10–20 ms (tránh tiếng "tặc").

## Số liệu
- Thấp hơn giọng 28–32 dB (gần như không nghe thấy khi có lời).
- Nền văn phòng (`ambience-office-hvac-45s`) chỉ khi bối cảnh là văn phòng.

## HyperFrames
File kho CC0 `ambience-room-tone-30s`, đặt và lặp bằng `audio_bed` (`custom:sfx`).

## Kiểm tra sau khi làm
- Nghe tai nghe ở các chỗ cắt: không còn lỗ im tuyệt đối, không tiếng "tặc".
- Đo lại loudness; room tone không làm tăng mức tích hợp quá 0,2 LU.

## Lỗi hay gặp
- Room tone to → nghe như ù tai, lộ vòng lặp 30 s.
