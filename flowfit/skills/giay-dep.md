---
id: giay-dep
name: Review giày dép
area: dao-dien
category: Giày dép
description: Khoe giày trên chân thật — bước đi góc thấp, nghiêng chân khoe thân và đế, nâng máy lên toàn thân để thấy cách phối. Dùng khi sản phẩm là giày, dép, sneaker, sandal, giày cao gót.
triggers: review giày, giày dép, đôi giày, mang thử giày, sneaker, sandal, giày cao gót, dép lê, shoes review, footwear
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: quay review đôi sneaker trắng này | review giay cao got, khoe de giay | mang thử dép quai ngang đi vài bước
default_scenes: 3
allow_match_cut: false
---

# Skill: Review giày dép

## Khi dùng
Sneaker, sandal, giày cao gót, giày búp bê, boot, dép. Người mua cần thấy **dáng giày trên chân, đế, màu, độ cao, cách phối**. Giày là nhân vật chính; mặt người mẫu là phụ, chỉ xuất hiện ở cảnh chốt.

## Lời hứa cảm xúc
"Mang vào là cả bộ đồ lên hạng — và nhìn đi lại thấy êm."

## Giữ đúng giày
- `product_bible` có: loại giày · màu thân + màu đế + màu dây/quai · chất liệu (da bóng, da lộn, vải lưới, canvas) · độ cao đế/gót · chi tiết (đường may, khoá, lỗ xỏ dây, mũi tròn/nhọn) · logo nếu ảnh có.
- Cảnh 1: `exactly the shoes from the attached product photo (reference image N), a matching pair on both feet`. Cảnh sau: nhắc màu thân + màu đế + một chi tiết.

## Bối cảnh (chọn 1)
- **Vỉa hè sạch nắng nhẹ**: gạch xám nhạt, hàng cây mờ phía sau, `late morning soft sun`. Hợp sneaker, sandal.
- **Phòng sáng sàn gỗ**: sàn gỗ sồi sáng, tường trắng, thảm trơn màu kem, ánh cửa sổ. Hợp cao gót, giày công sở, búp bê.
- **Bậc thềm quán cà phê**: bậc đá sáng, chậu cây, cửa kính mờ phía sau. Hợp giày đi chơi, boot.

## Khung hình theo nhịp
- Giữ **một trục máy**: thấp ở chân rồi nâng dần lên.
- Cảnh chân: máy `at ankle height`, `35mm lens feel`, hai bàn chân ở 1/3 dưới-giữa khung (vẫn trên vùng giỏ hàng), thấy cả ống quần/gấu váy.
- Cảnh chốt: `slow tilt up from the shoes to full body`, kết `full shot`.

## Beat sheet
**2 cảnh**
1. Góc thấp, hai chân bước chậm về phía máy rồi dừng, nghiêng một chân khoe thân và đế. Học: dáng và đế.
2. Máy nâng chậm lên toàn thân, người mẫu cười với máy. Học: cách phối.
**3 cảnh (mặc định)**
1. Góc thấp, đang bước chậm về phía máy, máy lùi theo. Học: dáng giày khi bước, độ uốn của đế.
2. Dừng lại, xoay cổ chân nghiêng một bên, gõ nhẹ mũi giày xuống đất. Học: thân giày bên hông, đế, chiều cao.
3. Máy nâng chậm lên toàn thân, người mẫu đứng tạo dáng, nhìn máy. Học: tổng thể outfit.
**4 cảnh**: chèn sau cảnh 2 một cảnh ngồi trên bậc thềm/ghế đẩu, bắt chéo chân cho thấy đế và gót từ phía trước.

## Từ vựng chuyển động
- `both feet step slowly toward the camera, heel strikes first, the sole flexes slightly at the toes`
- `stops and tilts one foot onto its outer edge to show the side profile and sole`
- `lightly taps the toe of one shoe on the ground`
- `slow tilt up from the shoes to her full outfit`
- Tránh: chạy, nhảy, xoay máy quanh chân, cận đế quá gần, hai chân bắt chéo phức tạp khi đứng.

## Ngân hàng thoại
Thoại chính ở cảnh chốt; cảnh chân thường không thoại hoặc rất ngắn.
Hook
- «Đôi này mang vô là khác liền nè.»
- «Ai đang tìm giày đi hằng ngày thì coi nha.»
- «Nhìn dáng đôi này khi bước nè.»
- «Đôi giày phối đồ nào cũng hợp nè.»
- «Đế cao vừa phải, nhìn chân dài ra ghê.»
Thân
- «Nhìn nè, đế dày mà dáng vẫn gọn.»
- «Màu kem dễ phối quần jean lắm.»
- «Mũi tròn nhìn hiền mà sang.»
- «Quai mảnh ôm chân, nhìn thanh lắm luôn.»
- «Đi bước nào ra bước đó, gọn gàng ghê.»
Chốt
- «Phối gì cũng hợp, giỏ hàng có nha.»
- «Ai cần size thì bình luận cho mình nha.»
- «Lưu lại để lựa màu nha mọi người.»
- «Đôi này chốt liền nè, ghé giỏ hàng nha.»
- «Đi làm đi chơi đều ổn, coi giỏ hàng nha.»
Chỉ nói "êm", "không đau chân", "chống trơn", "đi cả ngày" khi brief có.

## Lỗi hay gặp và câu chặn
- Hai chiếc khác nhau → `a matching pair, both shoes identical in colour, sole and details`.
- Số lỗ dây/quai lạ → nêu đúng chi tiết trong `product_bible` và nhắc lại.
- Chân biến dạng, ngón thừa khi mang sandal → `natural feet, five toes each, relaxed`.
- Chân trượt → `each step lands firmly on the ground`.
- Đế đổi màu khi nghiêng → nhắc màu đế ở cảnh nghiêng chân.
