---
id: thu-do
name: Thử đồ (try-on)
area: hau-ky
description: Mẫu thử đồ mặc định cho quần áo có thoại: KOC mặc thử, xoay nửa vòng, chạm vải; nhịp vừa, phụ đề karaoke, chữ chỉ phom và chất vải đang thấy. Dùng cho luồng thu-do chế độ thử đồ hoặc kol / koc-review trang phục.
triggers: thử đồ, mặc thử, video quần áo, review đồ, try-on, try on haul
inputs: 2–4 clip thử đồ cùng phòng có thoại
outputs: kế hoạch dựng 3 clip ~24 s: caption karaoke, text.add phom / chất vải
examples: Dựng video thử đồ từ 2 clip này | edit videa thu do nay | làm video mặc thử váy cho mình
category: Thời trang
duration_hint: 18-30
fits_skills: [thu-do, kol, koc-review]
---

# Mẫu: Thử đồ

## Khi dùng
Luồng quay bằng skill `thu-do` chế độ thử đồ (không match cut), hoặc `kol`/`koc-review` có trang phục là sản phẩm. 2–4 clip `continue` trong cùng phòng.

## Dòng thời gian (3 clip, ~24 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook | Clip 1 cắt vào ngay lúc đang vuốt váy | Hook trên đầu khung (`per-word-rise`); phụ đề bắt đầu khi có lời |
| 1,5–8 | Tổng thể | Clip 1 tiếp, push-in có sẵn | K01; một từ khoá K03 (màu, độ dài) |
| 8–15 | Phom | Clip 2 nối liền trên cú xoay nửa vòng | `light-sweep-pass` một lần dọc thân váy khi xoay xong |
| 15–21 | Chất vải | Clip 3, bước lại gần, chạm vải | `hw-arrow` hoặc `hw-callout-circle` vào chỗ tay chạm (chỉ khi lời nói về chi tiết đó) |
| 21–24 | Chốt | Cuối clip 3, nhìn máy | CTA `cta-close` + `hw-arrow` xuống giỏ hàng; `success-chime` |

2 clip: bỏ beat Phom riêng, nhập vào clip 2. 4 clip: beat "đi lại/ngồi" chèn sau Phom, không thêm hiệu ứng.

## Phụ đề
K01 (karaoke viên thuốc), nhấn K03 ≤ 1 từ mỗi câu. Khi người mẫu bước gần máy và váy chiếm dải dưới → dời phụ đề lên y 260–520.

## Hook chữ (chọn một, khớp lời thoại hook)
- `Ai dáng nhỏ coi nè`
- `Mặc lên mới thấy xinh`
- `Đồ mới về, thử liền`
- `Màu ngoài đời nè`
- `Váy ai cũng hỏi`

## Chuyển cảnh
Nối liền (`join.set` = `trim`/`cut`) trên động tác xoay/bước. Không hoà, không whip giữa hai clip cùng phòng. Whoosh tắt.

## Motion graphics
Tối đa: 1 hook, 1 vệt sáng, 1 mũi tên/khoanh, 1 CTA. Không nhãn liệt kê chất liệu nếu người dùng không nói chất liệu.

## Nhạc
`music-cozy-acoustic` (mặc định) hoặc `music-lofi-chill-loop`; váy dự tiệc: `music-ambient-piano`. Duck bật. Chime cuối.

## CTA
Theo lời chốt: `Xem giỏ hàng nha` / `Hỏi size ở bình luận nha` / `Lưu lại lựa màu nha`. Chữ lên khi câu chốt bắt đầu, giữ tới hết.

## Mật độ
Thấp–vừa: ~1 phần tử mới mỗi 3–4 s. Hình người mặc là chính.

## Lỗi hay gặp
- Cắt mất 0,5 s đầu cú xoay → xoay trông giật. Cắt trước khi xoay bắt đầu ≥ 0,2 s hoặc giữa cú xoay.
- Phụ đề đè gấu váy ở `full shot` → dời lên.
- Grade ấm làm lệch màu vải → không grade, hoặc ≤ 0,3 và so ảnh sản phẩm.
- Chữ "che bụng", "tôn dáng" khi lời không nói → bỏ.
