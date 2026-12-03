---
id: truoc-sau
name: Trước / sau (đồ vật, trang phục)
area: hau-ky
description: Mẫu trước / sau: so sánh hai trạng thái thật của đồ vật hoặc trang phục (bừa/gọn, gấp/mở, đồ thường/đồ mới) bằng vạch quét chia đôi. Chỉ dùng khi footage có đủ cả hai trạng thái; không dùng trên da.
triggers: trước sau, so sánh trước và sau, bừa với gọn, vạch quét chia đôi, before after, comparison
inputs: cặp clip hai trạng thái cùng góc máy
outputs: kế hoạch dựng 2–3 clip ~16 s: nhãn Trước / Sau, fx.add vạch quét
examples: làm video trước sau cái tủ này | so sanh truoc va sau khi xep gon | ghép 2 clip kiểu before after
category: Kinh doanh
duration_hint: 12-22
fits_skills: [sale, thu-do, san-pham]
---

# Mẫu: Trước / sau

## Điều kiện bắt buộc
- Footage có **cả hai** trạng thái, cùng góc máy/cỡ cảnh (thường là cặp clip `match_cut`). Thiếu một trạng thái → không dùng mẫu này, không dựng "trước" bằng ảnh khác hay chữ.
- **Không bao giờ trên da, cơ thể, cân nặng, tóc rụng, răng.** Mỹ phẩm, thực phẩm chức năng → dùng `my-pham`.

## Dòng thời gian (2–3 clip, ~16 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook | Khung "sau" đẹp nhất (kết quả trước) | Hook `strikethrough-replace` hoặc K05 |
| 1,5–5 | Trước | Clip trạng thái trước | Nhãn K11 `Trước` góc trên trái (y 240) |
| 5–9 | Quét | Hai trạng thái chồng, vạch quét trái → phải 1,2–1,6 s | `before-after-wipe` hoặc `comparison-split` (bố cục lại 1080×1920, vạch dọc); nhãn `Sau` góc trên phải |
| 9–13 | Sau | Clip trạng thái sau, thao tác thêm | `light-sweep-pass` |
| 13–16 | Chốt | | CTA |

Biến thể chia trên/dưới: `split-tilt-cards` hoặc hai nửa 1080×960, "trước" trên, "sau" dưới, giữ ≥ 2,5 s.

## Phụ đề
K02; trong lúc quét, phụ đề dời lên y 260–420 để không đè vạch quét.

## Hook chữ
- `Trước và sau nè`
- `Khác hẳn luôn`
- `Một món thay đổi cả góc`
- `Coi kỹ bên phải nha`

## Chuyển cảnh
Cắt thẳng; điểm đổi trạng thái theo `doi-do-chop-mat` nếu là đồ mặc.

## Nhạc
`music-tension-soft` cho "trước" chuyển sang `music-funky-house`/`music-energetic-22s` cho "sau" chỉ khi bộ trộn hỗ trợ hai đoạn nhạc; mặc định một bài tươi. Chime khi "sau" lộ trọn.

## CTA
`Bấm giỏ hàng nha` / `Lưu lại làm theo nha`.

## Lỗi hay gặp
- Hai clip lệch góc → vạch quét lộ khung không khớp; căn lại bằng reframe tĩnh hoặc bỏ quét, dùng cắt thẳng.
- Nhãn "Trước/Sau" trên thứ không phải cùng một vật → sai sự thật, bỏ.
