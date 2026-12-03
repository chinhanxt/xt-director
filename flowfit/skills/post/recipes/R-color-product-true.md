---
id: R-color-product-true
name: Giữ đúng màu sản phẩm
area: hau-ky
description: Kiểm và giữ đúng màu sản phẩm theo ảnh tham chiếu (đỏ không thành cam, be không thành hồng, đen không thành xám) trước mọi grade. Dùng khi màu sản phẩm trong clip lệch ảnh gốc hoặc trước khi áp bất kỳ chỉnh màu nào.
triggers: sai màu sản phẩm, màu áo bị lệch, giữ đúng màu sản phẩm, màu không giống ảnh gốc, product color accuracy, true color
inputs: clip có sản phẩm, ảnh tham chiếu sản phẩm
outputs: thao tác `clip.grade` (chỉnh hue / sat cục bộ, hoặc bỏ grade gây lệch)
examples: cái váy đỏ mà lên video thành cam | mau ao bi lech so voi anh that | giữ đúng màu son giùm
category: color
cost: vừa
---

# R-color-product-true — Giữ đúng màu sản phẩm

## Khi dùng
- Luôn kiểm trước khi áp grade (R-color-wb-skin, R-color-contrast-soft) cho thời trang, mỹ phẩm, phụ kiện.
- Muse làm lệch màu sản phẩm nhẹ so với ảnh tham chiếu (hay gặp: đỏ trôi sang cam, xanh pastel trôi sang xám).

## Không dùng khi
- Lệch màu lớn (đổi hẳn màu, đổi hoạ tiết): hậu kỳ không sửa được trung thực → báo người dùng làm lại clip (tab Sản xuất).
- Không có ảnh tham chiếu sản phẩm và không có vật trung tính để so: không đoán màu, giữ nguyên.

## Các bước
1. `snapshot` khung sản phẩm rõ nhất; đặt cạnh ảnh tham chiếu (ảnh người dùng đưa cho luồng).
2. Lệch nhỏ do ám màu toàn cảnh → áp payload `Product Polish`:
```json
{"op": "clip.grade", "index": <i>, "preset": "product-polish", "wb": <0 trừ khi có ám>, "tint": <0 trừ khi có ám>}
```
3. So lại; lệch vẫn rõ → bỏ grade (`clip.grade` mọi trường 0, không preset), báo: `Màu váy clip 2 lệch sang cam so với ảnh, hậu kỳ không sửa đúng được; nên làm lại clip.`

## Số liệu (giới hạn Product Polish)
- intensity 0,45–0,8; exposure −0,08…0,1; contrast 0…0,1; highlights −0,16…0; shadows 0…0,12; whites −0,08…0,05; blacks −0,06…0,04; temperature/tint −0,05…0,05 (mặc định 0); vibrance 0…0,06; saturation −0,04…0,05.
- Không LUT điện ảnh (`teal-orange-blockbuster`, `bleach-bypass`, `film-fade`) trên thời trang/mỹ phẩm.

## HyperFrames
Grading lõi (`data-color-grading`, khối `adjust`), so bằng `hyperframes grade-compare`. Bản dựng dùng `clip.grade` preset `product-polish` (#92); `temperature` ở bảng số = `wb`.

## Kiểm tra sau khi làm
- Sản phẩm trắng không cháy; sản phẩm đen không đục xám; chữ/nhãn trên sản phẩm đọc rõ; kết cấu vải còn.
- Màu nhấn của chữ không trùng màu sản phẩm cạnh nó.

## Lỗi hay gặp
- Tăng saturation cho "tươi" → đỏ chói, lệch hàng thật, khách đổi trả.
- Grade ấm toàn video cho "ấm áp" → váy trắng thành kem.
