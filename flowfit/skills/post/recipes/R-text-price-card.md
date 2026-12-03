---
id: R-text-price-card
name: Thẻ giá / ưu đãi (chỉ khi người dùng đưa)
area: hau-ky
description: Thẻ giá / ưu đãi chỉ dùng giá người dùng đưa nguyên văn (giá bán, giá gốc gạch, một dòng ưu đãi). Dùng khi người dùng đưa giá trong chat / brief và lời chốt nhắc giá; không bao giờ tự bịa giá.
triggers: thẻ giá, hiện giá tiền, giá gốc gạch ngang, ghi giá sale, price tag, price card, discount badge
inputs: giá nguyên văn người dùng đưa (meta.price), mốc lời nhắc giá
outputs: thao tác `meta.price`, `text.add` (thẻ giá), `fx.add`
examples: hiện giá 129k ở cuối | them the gia goc 199k gach con 129k | ghi giá sale lên lúc chị nói giá
category: text
cost: nhẹ
---

# R-text-price-card — Thẻ giá

## Khi dùng
- Có giá nguyên văn từ người dùng (`129.000đ`), có thể kèm giá gốc và một dòng ưu đãi người dùng đưa.
- Mẫu `sale-chot-don`, `nhieu-san-pham`.

## Không dùng khi
- Không có giá từ người dùng: **không có thẻ này**, không chữ "giá tốt", "giá sốc", "rẻ nhất".
- Giá gạch khi người dùng chỉ đưa một số.

## Các bước
```json
{"op": "meta.price", "price": "<129.000đ>", "price_old": "<giá gốc người dùng đưa hoặc rỗng>"}
{"op": "text.add", "t0": <T_noi_gia - 0.1>, "t1": <T_noi_gia + 2.4>, "text": "<129.000đ>", "style": {"role": "price", "block": "custom:price-card"}}
{"op": "fx.add", "t0": <T_noi_gia + 0.3>, "t1": <T_noi_gia + 1.1>, "block": "text-shimmer", "params": {"once": true}}
```
- `meta.price` ghi giá nguyên văn người dùng đưa (bỏ qua nếu bản dựng đã có `meta.price` đúng). `text.add` thẻ giá phải có `text` đúng bằng `meta.price`, khác hoặc chưa có giá → server từ chối (422).
- Thẻ vẽ bằng nhãn giá có sẵn (role `price`): giá to nền màu nhấn, giá gạch tự lấy từ `price_old` (không tự ghi `style.old`). Dòng ưu đãi người dùng đưa: `text.add` riêng `role: "note"`, chép nguyên văn.
- Số chép nguyên văn, không làm tròn, không đổi đơn vị.
- Số chạy: `number-wheel` hoặc `number-pop-in` 0,4–0,6 s — không đếm từ 0 lên.

## Số liệu
- Giữ ≥ 2 s; đặt y 300–560 hoặc cạnh sản phẩm, không ở dải dưới (trùng ghim giỏ hàng).
- Thẻ bo 20 px, giá 72–96 px Be Vietnam Pro Black; dòng phụ 40 px.

## HyperFrames
Thẻ tự dựng bằng HTML/GSAP (`motion.md` mục 3); vào bằng `spring-pop` hoặc `gloss-sweep`; số bằng `number-wheel`/`number-pop-in`; một vệt `text-shimmer`.

## Kiểm tra sau khi làm
- Số trên thẻ khớp từng ký tự với tin nhắn người dùng.
- Không có chữ ưu đãi nào người dùng không đưa.

## Lỗi hay gặp
- Dùng `count-up` đếm từ 0 → nhìn như máy đánh bạc, và có nhịp phóng ở cuối.
- Thẻ đè sản phẩm.
