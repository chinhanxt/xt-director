---
id: R-color-product-true
name: Giữ đúng màu sản phẩm
category: color
when: Màu sản phẩm trong clip khác ảnh tham chiếu (đỏ thành cam, be thành hồng, đen thành xám) hoặc trước khi áp bất kỳ grade nào
cost: vừa
---

# R-color-product-true — Giữ đúng màu sản phẩm

## Khi dùng
- Luôn kiểm trước khi áp grade (R-color-wb-skin, R-color-contrast-soft) cho thời trang, mỹ phẩm, phụ kiện.
- Muse làm lệch màu sản phẩm nhẹ so với ảnh tham chiếu (hay gặp: đỏ trôi sang cam, xanh pastel trôi sang xám).

## Không dùng khi
- Lệch màu lớn (đổi hẳn màu, đổi hoạ tiết): hậu kỳ không sửa được trung thực → báo chinhan làm lại clip (tab Sản xuất).
- Không có ảnh tham chiếu sản phẩm và không có vật trung tính để so: không đoán màu, giữ nguyên.

## Các bước
1. `snapshot` khung sản phẩm rõ nhất; đặt cạnh ảnh tham chiếu (ảnh chinhan đưa cho luồng).
2. Lệch nhỏ do ám màu toàn cảnh → áp payload `Product Polish`:
```json
{"op": "fx.add", "t0": <T_dau_clip_i>, "t1": <T_cuoi_clip_i>, "block": "custom:grade", "params": {"clip": <i>, "grading": {"intensity": 0.7, "adjust": {"exposure": 0.01, "contrast": 0.06, "highlights": -0.1, "shadows": 0.04, "whites": 0.02, "blacks": -0.03, "vibrance": 0.03, "saturation": 0.02, "temperature": <0 trừ khi có ám>, "tint": <0 trừ khi có ám>}}}}
```
3. So lại; lệch vẫn rõ → bỏ grade (`fx.remove`), báo: `Màu váy clip 2 lệch sang cam so với ảnh, hậu kỳ không sửa đúng được; nên làm lại clip.`

## Số liệu (giới hạn Product Polish)
- intensity 0,45–0,8; exposure −0,08…0,1; contrast 0…0,1; highlights −0,16…0; shadows 0…0,12; whites −0,08…0,05; blacks −0,06…0,04; temperature/tint −0,05…0,05 (mặc định 0); vibrance 0…0,06; saturation −0,04…0,05.
- Không LUT điện ảnh (`teal-orange-blockbuster`, `bleach-bypass`, `film-fade`) trên thời trang/mỹ phẩm.

## HyperFrames
Grading lõi (`data-color-grading`, khối `adjust`), so bằng `hyperframes grade-compare`. Schema → `custom:grade`.

## Kiểm tra sau khi làm
- Sản phẩm trắng không cháy; sản phẩm đen không đục xám; chữ/nhãn trên sản phẩm đọc rõ; kết cấu vải còn.
- Màu nhấn của chữ không trùng màu sản phẩm cạnh nó.

## Lỗi hay gặp
- Tăng saturation cho "tươi" → đỏ chói, lệch hàng thật, khách đổi trả.
- Grade ấm toàn video cho "ấm áp" → váy trắng thành kem.
