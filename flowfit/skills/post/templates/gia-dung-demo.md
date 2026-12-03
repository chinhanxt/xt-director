---
id: gia-dung-demo
name: Gia dụng – trình diễn
area: hau-ky
description: Mẫu trình diễn gia dụng: nỗi đau → một thao tác (mở, gấp, xếp gọn, bật) → kết quả, mũi tên chỉ đúng chỗ đang dùng. Dùng cho đồ bếp, đồ sắp xếp, đồ vệ sinh có thao tác thật trong khung.
triggers: video gia dụng, đồ bếp, đồ gia dụng, demo sản phẩm, trình diễn cách dùng, product demo, home gadget
inputs: clip nỗi đau, clip thao tác, clip kết quả
outputs: kế hoạch dựng 3 clip ~20 s: text.add, overlay mũi tên, CTA
examples: dựng video cái kệ gấp gọn này | lam video do bep demo cach dung | edit clip nồi chiên cho thấy tiện
category: Gia dụng
duration_hint: 15-28
fits_skills: [san-pham, sale, review]
---

# Mẫu: Gia dụng – trình diễn

## Khi dùng
Đồ bếp, đồ sắp xếp, đồ vệ sinh, đồ dùng nhỏ; luồng `san-pham`, `sale` hoặc `review` có thao tác thật trong khung.

## Dòng thời gian (3 clip, ~20 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook nỗi đau / kết quả trước | Clip 1: tình huống bừa hoặc sản phẩm đã hoạt động | Hook K05 hoặc `strikethrough-replace` (`bừa` → `gọn`) chỉ khi footage cho thấy cả hai |
| 1,5–7 | Giới thiệu | Clip 1 tiếp, sản phẩm đưa lên ngực | K02; nhãn K11 tên gọi đời thường |
| 7–14 | Thao tác | Clip 2: mở/gấp/xếp | `cursor-annotate` hoặc `hw-arrow` vào chỗ thao tác đúng lúc tay làm; `light-sweep-pass` khi xong |
| 14–20 | Kết quả + chốt | Clip 3: trạng thái sau | `mk-specs-list` ≤ 3 dòng điều vừa thấy (tuỳ chọn); CTA |

## Phụ đề
K02, nhấn K03; đồ vui nhộn dùng K06.

## Hook chữ
- `Bếp chật thì coi nè`
- `Gọn trong một nốt nhạc`
- `Món nhỏ mà đáng tiền` (chỉ khi người dùng muốn giọng sale)
- `Ai hay quên cái này`

## Chuyển cảnh
Nối liền trên thao tác. Đổi trạng thái (match cut bừa → gọn): cắt thẳng + `editorial-flash-overlay` ngắn, hoặc `iris-reveal` mở từ chỗ sản phẩm.

## Motion graphics
Một mũi tên mỗi thao tác. Dừng hình `freeze-frame-dressing` 0,8 s ở khung kết quả đẹp nhất (tuỳ chọn, 1 lần). Khung giá chỉ khi người dùng đưa.

## Nhạc
`music-cozy-acoustic` hoặc `music-lofi-tea`; giọng sale: `music-funky-house` (thoại ít). Chime: `cash-register-cha-ching` nếu mẫu sale, `success-chime` nếu review.

## CTA
`Bấm giỏ hàng bên dưới nha` / `Lưu lại kẻo lạc nha`.

## Mật độ
Vừa: ~1 phần tử mỗi 2–3 s, dồn vào beat thao tác.

## Lỗi hay gặp
- Mũi tên trỏ sai thời điểm (trước khi tay làm) → khớp theo khung, không theo lời.
- Nhãn kích thước/dung tích tự bịa → chỉ ghi khi người dùng đưa.
- Cắt ngang thao tác để rút ngắn → người xem không thấy bằng chứng; rút ở chỗ khác.
