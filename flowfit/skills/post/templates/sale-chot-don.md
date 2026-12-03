---
id: sale-chot-don
name: Sale / flash chốt đơn
area: hau-ky
description: Mẫu sale chốt đơn: nỗi đau → giải pháp → bằng chứng → hành động, nhịp nhanh, chữ đập ở hook và chốt, khung giá chỉ khi người dùng đưa giá, CTA rõ có cha-ching. Dùng khi luồng sale hoặc người dùng nói chốt đơn, deal.
triggers: chốt đơn, flash sale, video bán hàng, deal sốc, giảm giá, sale, hard sell
inputs: clip sản phẩm, giá / ưu đãi nguyên văn (nếu có)
outputs: kế hoạch dựng: text.add hook / khung giá, CTA, audio.set chime
examples: dựng video sale chốt đơn | lam video flash sale gia 99k | edit clip này kiểu bán hàng mạnh
category: Kinh doanh
duration_hint: 12-25
fits_skills: [sale, san-pham, thu-do]
---

# Mẫu: Sale / flash chốt đơn

## Khi dùng
Luồng `sale`, hoặc người dùng nói "chốt đơn", "deal", đưa giá/ưu đãi.

## Trước khi dựng
Hỏi người dùng nếu chưa rõ: có giá/ưu đãi không, ghi nguyên văn thế nào. Không có → dựng không khung giá, CTA không nhắc ưu đãi.

## Dòng thời gian (3 clip, ~18 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook nỗi đau / kết quả | Clip 1 khung đầu có sản phẩm | K05 một–hai chữ đập; nhạc `music-tension-22s` 1,5 s đầu (tuỳ chọn) rồi sang nhạc tươi |
| 1,5–6 | Giải pháp | Clip 1 tiếp | K14 hoặc K02 |
| 6–12 | Bằng chứng | Clip 2 thao tác | `hw-arrow`/`cursor-annotate`; `light-sweep-pass` khi kết quả hiện |
| 12–15 | Giá (nếu có) | Dừng hình 0,8 s hoặc trên clip 3 | Khung giá tự dựng (`motion.md` mục 3) vào bằng `spring-pop` |
| 15–18 | Hành động | Clip 3 tay chỉ xuống | `cta-close` + `hw-arrow` xuống giỏ hàng; `cash-register-cha-ching`; `confetti` ≤ 1 s (tuỳ chọn) |

## Phụ đề
K02 hoặc K14 (vệt đỏ `#FF2D55`), K05 cho hook và câu chốt.

## Hook chữ
- `Tủ bừa là do thiếu cái này`
- `Đúng thứ mình cần`
- `Coi cái này nè`
- `Xong trong một nốt nhạc`
Khi người dùng đưa ưu đãi: được dùng nguyên văn (`Đang giảm giá` chỉ khi có).

## Chuyển cảnh
Cắt thẳng là chính; một `whip-pan-cut` hoặc `chromatic-aberration-wipe` khi đổi sang beat bằng chứng (tối đa 1). Whoosh `whoosh-short` ở chỗ đó.

## Nhạc
`music-funky-house`, `music-energetic-jazz-funk`, `music-energetic-22s`. Duck bật.

## CTA
Theo lời chốt: `Bấm giỏ hàng bên dưới nha` / `Lấy ngay ở giỏ hàng nè`. Chữ CTA màu đỏ nhấn, `text-shimmer` một lần.

## Mật độ
Cao nhưng có trật tự: ~1 phần tử mỗi 1,5–2 s; vẫn ≤ 2 lớp chữ cùng lúc. Không zoom nhịp dù nhạc nhanh.

## Lỗi hay gặp
- `Sắp hết hàng`, `Chỉ hôm nay`, `Giá sốc` khi người dùng không đưa → cấm.
- Khung giá đặt dải dưới trùng ghim giỏ hàng → đặt y 300–560.
- Giá viết khác nguyên văn (làm tròn, thêm "chỉ") → chép đúng.
