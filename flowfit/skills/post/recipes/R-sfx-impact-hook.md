---
id: R-sfx-impact-hook
name: Impact nhẹ cho chữ hook đập (sale / unbox)
area: hau-ky
description: Tiếng impact / thịch nhẹ khớp chữ hook đập (headline-slam, K05 một chữ) ở 0–1,5 s. Dùng khi mẫu năng lượng cao (sale, unbox, nhiều sản phẩm) có chữ hook kiểu đập.
triggers: tiếng đập chữ hook, tiếng bụp khi chữ hiện, tiếng thịch đầu video, impact sound, hit sfx, boom
inputs: mốc chữ hook kiểu đập
outputs: thao tác `fx.add` (custom:sfx impact)
examples: chữ hook hiện ra thêm tiếng bụp | them tieng dap luc chu sale hien | đầu video nghe cho có lực
category: sfx
cost: nhẹ
---

# R-sfx-impact-hook — Impact cho hook đập

## Khi dùng
- Mẫu `sale-chot-don`, `unbox`, `nhieu-san-pham` có R-hook-text kiểu một chữ đập.

## Không dùng khi
- Hook kiểu mềm (`per-word-rise`, `blur-in`, `typewriter`).
- Lời đầu tiên bắt đầu ngay khung 0 (impact đè lên chữ đầu) — dời impact về đúng khoảng giữa hai chữ hoặc bỏ.
- Lookbook, mỹ phẩm, review trung lập.

## Các bước
```json
{"op": "fx.add", "t0": <T_slam_cham>, "t1": <T_slam_cham + 0.5>, "block": "custom:sfx", "params": {"sfx": "<impact-soft-1|stinger-hit-short>", "rel_voice_db": -12}}
```
- `T_slam_cham` = khung chữ đập chạm cỡ cuối (thường 0,2–0,25 s sau khi bắt đầu vào).

## Số liệu
- Một lần trong video. Thấp hơn giọng 12 dB; không thoại: ngang nhạc.

## HyperFrames
Hình: `headline-slam` (rung 3 khung một lần). Tiếng: kho CC0 `impact-soft-1..3`, `stinger-hit-short`, `stinger-energetic-hit`, đặt bằng `audio_bed` (`custom:sfx`).

## Kiểm tra sau khi làm
- Impact trùng khung chạm (± 1 khung).
- Không chồng với chữ đầu tiên của lời.

## Lỗi hay gặp
- Impact cho mỗi chữ đập của K05 trong 4 s → như trống, mệt tai.
