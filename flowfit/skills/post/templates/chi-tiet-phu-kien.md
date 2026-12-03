---
id: chi-tiet-phu-kien
name: Chi tiết phụ kiện / giày
area: hau-ky
description: Mẫu dựng phụ kiện, giày: cận chất liệu với ánh sáng lướt rồi lùi ra phối đồ, spotlight và vệt sáng thay zoom, chữ cao cấp gọn. Dùng cho túi, kính, trang sức, đồng hồ, giày.
triggers: video phụ kiện, video giày, cận chất liệu, túi xách, trang sức, đồng hồ, accessory, product detail
inputs: clip cận sản phẩm ánh kim, clip toàn thân phối đồ
outputs: kế hoạch dựng 3 clip ~20 s: clip.trim, text.add, fx.add vệt sáng
examples: dựng video cái túi này cho sang | lam video giay, can chat lieu | edit clip đồng hồ nhìn cao cấp
category: Phụ kiện
duration_hint: 15-25
fits_skills: [phu-kien, giay-dep]
---

# Mẫu: Chi tiết phụ kiện / giày

## Khi dùng
Luồng `phu-kien` hoặc `giay-dep`: có cảnh đưa sản phẩm lại gần/ánh kim, và cảnh toàn thân phối đồ.

## Dòng thời gian (3 clip, ~20 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook | Clip 1 sản phẩm đang được đưa lại gần / bước chân đang chạm đất | Hook `blur-in` hoặc `text-shimmer` |
| 1,5–8 | Chất liệu | Clip 1 tiếp, ánh sáng lướt có sẵn | `yt-feather-highlight` 1,5–2 s quanh sản phẩm; `hw-callout-circle` khoá/quai/đế khi lời nhắc |
| 8–14 | Trên người | Clip 2 đeo/mang | K09; `light-sweep-pass` một lần |
| 14–20 | Phối + chốt | Clip 3 toàn thân | Nhãn K11 tình huống phối (chỉ khi lời nói); CTA |

## Phụ đề
K09 (quét lộ) hoặc K01. Giày: phụ đề dời lên trên khi chân ở dải dưới (thường cả clip góc thấp).

## Hook chữ
- `Nhìn gần nè`
- `Chi tiết nhỏ mà sang`
- `Mang lên chân mới thấy`
- `Phối gì cũng hợp` (chỉ khi footage cho thấy ≥ 2 cách phối)

## Chuyển cảnh
Nối liền; đổi từ cận sang toàn thân: cắt thẳng trên động tác, hoặc `fade-through` 0,3 s (không zoom rút ra). Tối đa một shader `light-leak`.

## Nhạc
`music-ambient-piano`, `music-cozy-acoustic`; giày năng động: `music-funky-house`. Chime `success-bell`.

## CTA
`Xem giỏ hàng nha` / `Hỏi size ở bình luận nha` (giày).

## Mật độ
Thấp–vừa. Ánh sáng là hiệu ứng chính.

## Lỗi hay gặp
- Thêm zoom vào chi tiết thay vì dùng cảnh cận có sẵn → cấm zoom nhịp; dùng spotlight.
- Ghi "da thật", "bạc 925", "chống nước" khi người dùng không nói → cấm.
- Mũi tên trên đế giày ở dải dưới (vùng UI) → đặt mũi tên từ trên xuống, đầu mũi tên ≤ y 1330.
