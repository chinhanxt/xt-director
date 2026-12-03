---
id: my-pham
name: Mỹ phẩm / chăm sóc da
area: hau-ky
description: Mẫu mỹ phẩm, chăm sóc da: khoe bao bì, kết cấu, cảm giác khi thoa; dựng sạch, sáng, chữ gọn; không nói kết quả trên da, không trước/sau trên da. Dùng cho kem, serum, son, phấn, sữa rửa mặt.
triggers: video mỹ phẩm, skincare, kem dưỡng, son môi, serum, review mỹ phẩm, beauty
inputs: clip bao bì, kết cấu, thao tác thoa
outputs: kế hoạch dựng: text.add chỉ tả bao bì / kết cấu, caption, CTA
examples: dựng video cây son này | lam video serum cho sach sang | edit clip review kem dưỡng
category: Mỹ phẩm
duration_hint: 15-30
fits_skills: [san-pham, koc-review, review, kol]
---

# Mẫu: Mỹ phẩm / chăm sóc da

## Khi dùng
Sản phẩm là kem, serum, son, phấn, sữa rửa mặt, dầu gội… quay bằng `san-pham`, `koc-review`, `review` hoặc `kol`.

## Luật riêng (thắng mọi thứ khác)
- Chữ chỉ tả: bao bì, màu, kết cấu (`kem mỏng`, `thấm nhanh` — chỉ khi lời nói), mùi (chỉ khi người dùng nói), cảm giác khi thoa, cách dùng.
- Cấm chữ: `trị`, `hết mụn`, `trắng da`, `mờ thâm`, `giảm nếp nhăn`, `an toàn tuyệt đối`, `bác sĩ khuyên dùng`, phần trăm, "sau … ngày".
- Không chia đôi trước/sau trên da, không `before-after-wipe`/`comparison-split` với da. Không làm mịn da, không filter làm đẹp da.
- Không `grain-overlay` (làm da sần), không grade đổi tông da.

## Dòng thời gian (3 clip, ~22 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook | Clip 1: sản phẩm trong tay, đang mở nắp | Hook `blur-in` |
| 1,5–8 | Bao bì | Clip 1 tiếp, đưa sản phẩm lại gần | K04; `text-shimmer` hoặc `light-sweep-pass` một lần qua chai/hũ |
| 8–15 | Kết cấu | Clip 2: lấy ra tay, miết kết cấu | `hw-callout-circle` quanh vệt kem (chỉ khi lời nói về kết cấu); nhãn K11 ngắn |
| 15–22 | Cách dùng + chốt | Clip 3: thoa nhẹ / cầm sản phẩm cạnh mặt | CTA mềm |

## Phụ đề
K04 (gọn 2 dòng) hoặc K01; nhấn K03 cho từ tả kết cấu. K09 cho dòng cao cấp.

## Hook chữ
- `Kết cấu nè mọi người`
- `Mở ra coi thử nha`
- `Món mới trong túi đồ`
- `Ai thích kem mỏng nhẹ`

## Chuyển cảnh
Nối liền; một `fade-through` 0,3 s khi đổi từ cận tay sang mặt nếu hai clip khác cỡ cảnh rõ.

## Motion graphics
Spotlight `yt-feather-highlight` lên sản phẩm 1,5 s ở beat bao bì (tuỳ chọn). Không sticker sặc sỡ.

## Nhạc
`music-lofi-chill-loop`, `music-cozy-acoustic`, `music-ambient-piano`. Mức nhẹ, duck bật. Chime `success-chime` hoặc không chime.

## CTA
`Xem giỏ hàng nha` / `Lưu lại xem cách dùng nha`. Không ưu đãi nếu người dùng không đưa.

## Mật độ
Thấp. Hình sạch, ít chữ.

## Lỗi hay gặp
- Phụ đề che sản phẩm cầm ngang cằm → dời phụ đề lên trên hoặc dưới tuỳ khung, kiểm từng nhóm.
- Lời thoại Muse lỡ nói công dụng → báo người dùng, đề xuất cắt câu đó hoặc làm lại clip; không làm phụ đề cho câu vi phạm.
