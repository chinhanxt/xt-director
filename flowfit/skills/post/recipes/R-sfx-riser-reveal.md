---
id: R-sfx-riser-reveal
name: Riser dẫn vào khoảnh khắc lộ món
area: hau-ky
description: Tiếng riser dâng lên dẫn vào khoảnh khắc lộ món (mở hộp, iris mở, mặc đồ mới lần đầu, trước / sau). Dùng khi 1–2 s trước lúc lộ không có lời quan trọng.
triggers: tiếng dâng lên trước khi lộ, hồi hộp trước khi mở hộp, tiếng vút lên, riser, build up, swell
inputs: mốc khoảnh khắc lộ món, đoạn 1–2 s trước đó không lời
outputs: thao tác `fx.add` (custom:sfx riser kết đúng mốc lộ)
examples: trước lúc mở hộp cho tiếng hồi hộp | them riser truoc canh lo do moi | cho tiếng dâng lên rồi bùm ra món
category: sfx
cost: nhẹ
---

# R-sfx-riser-reveal — Riser trước khi lộ

## Khi dùng
- Đi kèm R-trans-iris-reveal, R-hook-result-first, cao trào `unbox`, `truoc-sau`.
- Đoạn 1–2 s trước khi lộ không có lời quan trọng.

## Không dùng khi
- Có thoại liền trong đoạn riser (riser lấn giọng).
- Đã dùng một riser trong video (tối đa 1, mẫu sale tối đa 2).
- Video có nhạc dày (`music-funky-house`) đang lên cao trào sẵn.

## Các bước
```json
{"op": "fx.add", "t0": <T_lo - d>, "t1": <T_lo>, "block": "custom:sfx", "params": {"sfx": "riser-short-2s", "rel_voice_db": -16, "duck_music_db": -4}}
{"op": "fx.add", "t0": <T_lo>, "t1": <T_lo + 0.6>, "block": "custom:sfx", "params": {"sfx": "impact-soft-2", "rel_voice_db": -12}}
```
- Đỉnh (cuối file) của riser rơi **đúng** khung lộ; cắt bớt đầu file để độ dài khớp, không dời đỉnh.
- Impact nhẹ (tuỳ chọn) đúng khung lộ, chỉ mẫu vui/sale.
- Hạ nhạc 3–4 dB trong lúc riser để không bị dày.

## Số liệu
- `riser-short-2s` (1–2 s), `riser-medium-4s` chỉ cho mở đầu dài; không dùng `riser-long-8s` trong video < 30 s.
- Riser thấp hơn giọng 16 dB; impact thấp hơn giọng 12 dB.

## HyperFrames
File SFX kho CC0 (`riser-short-2s`, `riser-medium-4s`, `swell-soft-3s` bản êm, `impact-soft-1..3`), đặt bằng `audio_bed` (`custom:sfx`).

## Kiểm tra sau khi làm
- Đỉnh riser và khung lộ trùng nhau (± 1 khung); lệch thì nghe "hụt".
- Sau impact, nhạc trở lại mức cũ trong 0,3 s.

## Lỗi hay gặp
- Riser kết thúc trước khi hình lộ → khoảng hụt.
- Riser + whoosh + impact cùng một chỗ → quá tay; chọn tối đa 2.
