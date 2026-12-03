---
id: unbox
name: Unbox + dùng thử
area: hau-ky
description: Mẫu unbox + dùng thử: mở hộp hàng về, lấy ra, giơ khoe rồi dùng thử; giữ tiếng giấy/hộp thật, lộ sản phẩm bằng iris hoặc vệt sáng. Dùng cho luồng unbox hoặc san-pham có cảnh mở hộp.
triggers: mở hộp, đập hộp, hàng mới về, unbox, unboxing, khui hàng
inputs: clip mở hộp liền mạch, clip dùng thử
outputs: kế hoạch dựng 3 clip ~22 s: fx.add iris / vệt sáng ở cú lộ, text.add
examples: dựng video đập hộp này | lam video unbox hang moi ve | edit clip khui hàng cho hấp dẫn
category: Review
duration_hint: 15-30
fits_skills: [unbox, san-pham]
---

# Mẫu: Unbox

## Khi dùng
Luồng `unbox` (một cú máy liền mạch chia nhiều clip) hoặc `san-pham` có cảnh mở hộp.

## Dòng thời gian (3 clip, ~22 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook | Clip 1: tay đã chạm nắp hộp / xé giấy | Hook `kinetic-center-build`; giữ tiếng giấy thật |
| 1,5–7 | Mở | Clip 1 tiếp, lấy sản phẩm khỏi giấy | K06; không chữ khi tay đang mở (để tiếng và hình nói) |
| 7–9 | Lộ | Sản phẩm giơ lên trọn khung | `light-sweep-pass` hoặc `iris-reveal` từ vị trí sản phẩm; SFX `appear` hoặc không SFX |
| 9–16 | Khoe chi tiết | Clip 2 | `hw-callout-circle` một chi tiết; K03 |
| 16–22 | Dùng thử + chốt | Clip 3 | CTA |

## Phụ đề
K06 (bật nảy) hoặc K02.

## Hook chữ
- `Hàng mới về nè`
- `Mở hộp cùng mình nha`
- `Đoán coi trong này có gì`
- `Đợi món này lâu lắm`

## Chuyển cảnh
Nối liền (một cú máy). Không whip, không glitch. Một `iris-reveal` cho khoảnh khắc lộ (tuỳ chọn).

## Motion graphics
Nhãn K11 tên món khi sản phẩm lộ. `confetti` không dùng (trừ khi người dùng muốn giọng sale).

## Âm thanh
Tiếng giấy, hộp trong clip là chất liệu: nhạc thấp hơn bình thường (`volume_db` −3), duck bật. Nhạc: `music-happy-clap-17s` (≤ 17 s), `music-cozy-acoustic`, `music-lofi-tea`. Chime `success-chime`.

## CTA
`Ghé giỏ hàng coi thử nha` / `Lưu lại nha`.

## Mật độ
Thấp lúc mở, vừa sau khi lộ.

## Lỗi hay gặp
- Cắt mất khoảnh khắc lấy sản phẩm ra → đó là đỉnh của video, giữ trọn.
- Chữ che hộp/tay đang mở → đặt hook trên đầu khung.
- Thêm SFX giấy giả chồng lên tiếng thật → không.
