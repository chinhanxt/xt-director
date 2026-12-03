---
id: giau-mat
name: Giấu mặt (faceless)
area: hau-ky
description: Mẫu giấu mặt (faceless): không thoại, không lộ mặt, chữ sticker và bong bóng gánh lời, nhạc là chính, không zoom hay hiệu ứng làm lộ mặt. Dùng cho luồng selfie gương che mặt hoặc khung từ cằm xuống.
triggers: giấu mặt, không lộ mặt, che mặt, selfie gương, faceless, no face
inputs: clip không lời, không lộ mặt (khung lộ mặt phải cắt bỏ)
outputs: kế hoạch dựng: clip.trim bỏ khung lộ mặt, text.add sticker, audio.set nhạc
examples: dựng video giấu mặt này | khong lo mat nha, chi chu voi nhac | clip soi gương che mặt, edit giúp
category: Thời trang
duration_hint: 12-22
fits_skills: [giau-mat]
---

# Mẫu: Giấu mặt

## Khi dùng
Luồng `giau-mat` (selfie gương che mặt hoặc khung từ cằm xuống). Clip không có lời.

## Luật riêng
- Kiểm từng clip: khung nào lộ mặt (điện thoại hạ, máy tilt lên) → cắt bỏ khung đó trước mọi việc khác; không che bằng sticker.
- Không reframe phóng to, không spotlight vùng trên (dễ lộ mặt ở mép).
- Chữ thay lời: nêu tình huống mặc và chi tiết đang thấy.

## Dòng thời gian (3 clip, ~16 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook | Clip 1 tạo dáng | Hook K11 hoặc `hw-text-cloud` cạnh gương |
| 1,5–6 | Tổng thể | Clip 1 tiếp | Nhãn K11 tình huống (`Đi cà phê cuối tuần`) |
| 6–11 | Xoay | Clip 2 nối liền trên cú xoay | `light-sweep-pass` một lần |
| 11–16 | Chi tiết + chốt | Clip 3 tay vuốt eo/tà | `hw-arrow` vào chi tiết; CTA K11 |

## Phụ đề
Không phụ đề lời (không có lời). Chữ nhãn tối đa 2 dòng × 16 ký tự, mỗi nhãn ≥ 1,5 s.

## Hook chữ
- `Outfit hôm nay`
- `Mặc đi đâu cũng xinh`
- `Check đồ cùng mình`
- `Đồ mới về nè`

## Chuyển cảnh
Nối liền. Mẫu A (gương) có thể một `organic-light-leak-overlay` lúc mở.

## Nhạc
Nhạc là chính: `music-funky-house`, `music-happy-clap-17s`, `music-lofi-chill-loop` tuỳ giọng người dùng. Duck không cần (không thoại). SFX `pop-1` cho nhãn (tối đa 3 lần).

## CTA
`Xem giỏ hàng nha` dạng K11 + `hw-arrow`; 2–3 s cuối.

## Mật độ
Vừa: một nhãn mỗi 3–4 s, không chồng nhãn.

## Lỗi hay gặp
- Nhãn đặt lên vùng điện thoại/mặt trong gương → kéo mắt vào đó; đặt cạnh thân.
- Phụ đề Whisper bịa từ tiếng môi trường → không chạy phụ đề cho mẫu này.
