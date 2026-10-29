---
id: R-sfx-whoosh-transition
name: Whoosh ở chuyển cảnh có hiệu ứng
area: hau-ky
description: Tiếng whoosh / vút khớp chuyển cảnh có chuyển động (whip, đổi chương, carousel), không dùng cho cắt thẳng. Dùng khi chỗ nối là whip, directional-wipe hoặc velocity-throw-snap.
triggers: tiếng vút khi chuyển cảnh, tiếng gió lướt, whoosh, swoosh, transition sound
inputs: mốc các chuyển cảnh có chuyển động
outputs: thao tác `fx.add` (custom:sfx whoosh), `audio.set`
examples: chuyển cảnh thêm tiếng vút | cho tieng whoosh cho whip | lúc lướt qua món khác nghe tiếng gió
category: sfx
cost: nhẹ
---

# R-sfx-whoosh-transition — Whoosh đúng điểm nối

## Khi dùng
- Đi kèm R-trans-whip-change, đổi chương bằng `directional-wipe`, carousel `velocity-throw-snap`.

## Không dùng khi
- Cắt thẳng, nối liền, match cut, J/L-cut (âm thanh lộ chỗ cắt mà lẽ ra phải giấu).
- Đã có SFX khác trong 2 s quanh đó (tối đa 1 SFX mỗi 2 s).
- Mẫu review trung lập/mỹ phẩm êm: `whoosh-soft` hoặc không.

## Các bước
```json
{"op": "fx.add", "t0": <T_noi - 0.7 * d>, "t1": <T_noi + 0.3 * d>, "block": "custom:sfx", "params": {"sfx": "<whoosh-short|whoosh-soft|whoosh-medium-1s>", "rel_voice_db": -12}}
```
- `d` = độ dài file SFX. Đỉnh tiếng (thường ở 60–70% file) rơi đúng điểm nối; đuôi tắt ≤ 0,15 s sau.
- Chọn độ dài whoosh ≈ độ dài chuyển cảnh: chuyển cảnh 0,3 s → `whoosh-short`; 0,5–1 s → `whoosh-medium-1s`.
- Cách cũ (bật tự động mọi chuyển cảnh): `{"op": "audio.set", "whoosh": true}` — chỉ khi mọi chuyển cảnh có hiệu ứng đều cần whoosh.

## Số liệu
- Thấp hơn giọng 12 dB (không thoại: thấp hơn nhạc 3–6 dB). Tối đa 1 SFX mỗi 2 s.
- Không whoosh đè lên chữ khoá đang nói: dời điểm nối vào khoảng lặng trước.

## HyperFrames
Không phải khối hình. File từ kho `flowfit/assets/audio/cc0/sfx/` (`whoosh-short`, `whoosh-soft`, `whoosh-medium-1s`, `whoosh-long-2s`, `whoosh-reverse-1s`); đặt bằng bộ trộn `audio_bed`. Schema chưa có SFX theo mốc → `custom:sfx`.

## Kiểm tra sau khi làm
- Nghe: whoosh đi cùng hướng nhoè, kết đúng lúc hình mới ổn định.
- `audio_bed.loudness` vẫn −14 ± 0,5 LUFS, peak ≤ −1 dBTP.

## Lỗi hay gặp
- Whoosh mọi lần cắt → mệt tai, lộ mọi chỗ cắt.
- Whoosh dài 2 s cho chuyển cảnh 0,3 s → tiếng kéo lê.
