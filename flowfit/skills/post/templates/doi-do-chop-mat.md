---
id: doi-do-chop-mat
name: Chớp mắt đổi đồ (match cut)
area: hau-ky
description: Mẫu chớp mắt đổi đồ: đồ thường đổi sang sản phẩm trong một khung che, cắt thẳng đúng lúc che, vệt sáng ngắn, nhạc tươi. Chỉ dùng khi luồng quay chế độ thay đồ có cặp clip match cut.
triggers: đổi đồ chớp mắt, biến hình thay đồ, thay đồ một phát, match cut, outfit transition, transformation
inputs: cặp clip match_cut cùng tư thế, cùng khung
outputs: kế hoạch dựng 3 clip ~18 s: cắt thẳng ở khung che, fx.add vệt sáng
examples: làm kiểu chớp mắt đổi đồ | dung video bien hinh thay do | 2 clip này ghép kiểu thay đồ cái vèo
category: Thời trang
duration_hint: 12-22
fits_skills: [thu-do, sale]
---

# Mẫu: Chớp mắt đổi đồ

## Khi dùng
Storyboard có cảnh `match_cut` (skill `thu-do` chế độ thay đồ, hoặc `sale` đổi trạng thái). Footage clip 1 kết bằng động tác giơ sản phẩm che thân; clip 2 cùng tư thế, cùng khung, đã mặc sản phẩm.

## Dòng thời gian (3 clip, ~18 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook | Clip 1: đồ thường, cầm sản phẩm ướm trước người | Hook K05 hoặc `kinetic-type-swap` |
| 1,5–5 | Dồn tới khung che | Clip 1 tới đúng khung sản phẩm che kín thân | Không chữ mới; nhạc dâng |
| ~5 | **Đổi** | Cắt thẳng sang clip 2 ở khung khớp tư thế nhất | `editorial-flash-overlay` 4–6 khung hoặc `organic-light-leak-overlay` 0,3 s; SFX `whoosh-short` kết thúc đúng điểm cắt |
| 5–12 | Khoe | Clip 2 (+ clip 3 `continue` xoay nửa vòng) | K02 ngắn; một `light-sweep-pass` |
| 12–18 | Chốt | Cuối clip 3 | CTA + `hw-arrow` |

## Cách tìm điểm cắt
1. Xem 1 giây cuối clip 1 và 1 giây đầu clip 2 theo từng khung (`snapshot --range`).
2. Chọn khung clip 1 sản phẩm che nhiều nhất và khung clip 2 tư thế gần nhất; lệch vị trí > 40 px → thử `cross-warp-morph` 0,3 s thay cho cắt thẳng (tính vào giới hạn 2 shader).
3. Không hoà dài: người "ma" hai bộ đồ chồng nhau là lỗi.

## Phụ đề
Có thoại: K02 hoặc K06. Không thoại: không phụ đề; một chữ K11 sau khi đổi (`Lên đồ`).

## Hook chữ
- `Đồ ngủ hay đồ đi chơi`
- `Chớp mắt là xinh`
- `Đổi một cái thôi nè`
- `Chờ chút nha`

## Nhạc
`music-energetic-22s` hoặc `music-happy-clap-17s` (video ≤ 22 s); dài hơn: `music-funky-house`. Điểm đổi đặt trùng một phách mạnh của nhạc nếu xê dịch ≤ 0,15 s mà không cắt chữ.

## CTA
`Xem giỏ hàng nha` / `Thích màu nào bình luận nha`.

## Mật độ
Thấp trước điểm đổi (dồn chú ý), vừa sau điểm đổi. Chỉ một hiệu ứng ánh sáng ở điểm đổi.

## Lỗi hay gặp
- Đổi ở khung chưa che → thấy rõ hai bộ đồ nhảy.
- Thêm zoom vào lúc đổi → cấm (zoom nhịp).
- Hai lần đổi đồ liên tiếp cùng một hiệu ứng → lần sau dùng cắt thẳng thuần.
