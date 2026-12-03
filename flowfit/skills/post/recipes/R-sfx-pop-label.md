---
id: R-sfx-pop-label
name: Pop / giấy khi nhãn, sticker bật lên
area: hau-ky
description: Tiếng pop / sột giấy nhẹ khi nhãn, sticker, bong bóng, dấu tích bật vào khung. Dùng khi có nhãn kiểu bật (spring-pop, hw-box-label), mẫu vui như unbox, gia dụng demo.
triggers: tiếng pop, tiếng bật nhãn, tiếng sticker hiện ra, tiếng tách, pop sound, bubble pop
inputs: mốc các nhãn / sticker bật lên
outputs: thao tác `fx.add` (custom:sfx pop theo mốc nhãn)
examples: nhãn hiện ra thêm tiếng pop | moi lan sticker bat len co tieng tach | cho tiếng bụp nhỏ lúc dấu tích hiện
category: sfx
cost: nhẹ
---

# R-sfx-pop-label — Tiếng nhãn bật

## Khi dùng
- Đi kèm R-text-label-detail, R-text-freeze-label, R-cta-binh-luan, K11 nhãn sticker.
- Mẫu vui: `unbox`, `gia-dung-demo`, `nhieu-san-pham`.

## Không dùng khi
- Nhãn vào bằng mờ/blur (vào êm thì tiếng êm: không SFX).
- Lookbook sang, mỹ phẩm cao cấp: không pop.
- Đã có SFX trong 2 s quanh đó.

## Chọn tiếng
| Phần tử | SFX |
|---|---|
| Nhãn bật, sticker | `pop-1`, `pop-2` |
| Nhãn giấy, băng dính, dừng hình | `paper-handle-1`, `paper-handle-2` |
| Dấu tích checklist | `check-mark`, `tick-soft` |
| Con trỏ/chạm vào nút CTA | `tap`, `click-soft` |
| Con dấu, thẻ đáp xuống | `stamp-thud`, `impact-soft-1` |

## Các bước
```json
{"op": "fx.add", "t0": <T_nhan_vao>, "t1": <T_nhan_vao + 0.3>, "block": "custom:sfx", "params": {"sfx": "pop-1", "rel_voice_db": -12}}
```
- `t0` = khung nhãn đạt cỡ lớn nhất (đỉnh của `back.out`), không phải lúc bắt đầu vào.

## Số liệu
- Thấp hơn giọng 12 dB. Luân phiên `pop-1`/`pop-2` nếu nhiều nhãn (không cùng một tiếng 3 lần liền).

## HyperFrames
File SFX kho CC0, đặt bằng `audio_bed` (`custom:sfx`).

## Kiểm tra sau khi làm
- Tiếng trùng khung nhãn bật (± 1 khung), không trễ.

## Lỗi hay gặp
- Pop cho từng chữ phụ đề K06 → lộp độp liên tục.
