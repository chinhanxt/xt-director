---
id: nhieu-san-pham
name: Nhiều món (carousel)
area: hau-ky
description: Mẫu nhiều món (carousel): ghép 2–5 món thành video "top món nên có", mỗi món một beat ngắn có nhãn tên, nối whip theo hướng chuyển động, nhịp đều. Dùng khi người dùng chọn clip của nhiều sản phẩm hoặc nhiều màu.
triggers: nhiều món, nhiều sản phẩm, top món nên có, tổng hợp sản phẩm, carousel, product roundup
inputs: clip của 2–5 món hoặc nhiều màu một món
outputs: kế hoạch dựng 4 món ~28 s: text.add nhãn tên, fx.add whip
examples: ghép 4 món này thành 1 video top nên mua | lam video tong hop may mon nay | gộp mấy màu áo vào một clip
category: Tổng hợp
duration_hint: 15-40
fits_skills: [phu-kien, san-pham, thu-do, giay-dep]
---

# Mẫu: Nhiều món

## Khi dùng
Người dùng chọn clip của nhiều sản phẩm (hoặc nhiều màu một sản phẩm) và muốn một video tổng hợp.

## Dòng thời gian (4 món, ~28 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–2 | Hook tổng | Lưới các món 0,8–1,2 s (`mk-placeholder-grid` dùng khung đẹp nhất của từng món) hoặc món đẹp nhất | Hook K05 / `kinetic-center-build` |
| 2–8 | Món 1 | Clip món 1, phần bằng chứng tốt nhất (4–6 s) | Nhãn tên món K11 trên trái; K02 phụ đề |
| 8–14 | Món 2 | | `whip-pan-cut` theo hướng chuyển động; nhãn mới |
| 14–20 | Món 3 | | Cắt thẳng (xen kẽ kiểu nối) |
| 20–25 | Món 4 | | `whip-pan-cut` |
| 25–28 | Chốt | Lưới lại hoặc món đẹp nhất | CTA `Đủ cả ở giỏ hàng nha` (chỉ khi các món đều có trong giỏ) |

Mỗi món cùng độ dài ± 1 s; món mạnh nhất đặt đầu hoặc cuối.

## Phụ đề
K02, nhãn K11 tên món giữ suốt beat của món đó.

## Hook chữ
Không chữ số nếu người dùng không đưa số món.
- `Mấy món nên có`
- `Lựa giùm mình món nào`
- `Đồ mới về cả loạt`
- `Đi chơi mang gì`

## Chuyển cảnh
Xen kẽ whip và cắt thẳng; whip luôn cùng hướng (trái → phải). Tối đa 2 `whip-pan` shader; còn lại dùng `whip-pan-cut` (component, nhẹ) hoặc `directional-wipe`. `whoosh-short` chỉ ở whip.

## Motion graphics
Dải tiến độ nhỏ trên đầu khung (y 230) hiện món thứ mấy / tổng: tự dựng bằng HTML/GSAP, chỉ chấm tròn, không chữ số nếu người dùng không muốn. Carousel 3D `carousel-*` chỉ ở hook, ≤ 3 s.

## Nhạc
Một bài cho cả video: `music-funky-house`, `music-energetic-jazz-funk`, `music-cozy-acoustic`. Cắt món trên phách khi xê dịch ≤ 0,15 s.

## CTA
Theo món: `Món nào cũng ở giỏ hàng nha` / `Bình luận món bạn thích nha`.

## Lỗi hay gặp
- Mỗi món một kiểu phụ đề, một màu nhấn → không; một bộ cho cả video.
- Ánh sáng lệch nhau giữa các luồng → cân sáng nhẹ, không đổi màu sản phẩm.
- Câu thoại món trước tràn sang hình món sau → cắt ở cuối câu, L-cut ≤ 0,2 s.
