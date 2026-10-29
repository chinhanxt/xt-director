---
id: thang-cuon
name: Review trên thang cuốn
area: dao-dien
category: Thời trang
description: Trend TikTok — KOC diện đồ đứng thang cuốn trung tâm thương mại, ngoái lại cười, bước xuống sảnh. Sang, sáng, chuyển động tự nhiên. Dùng khi muốn khoe outfit theo trend thang cuốn ở trung tâm thương mại.
triggers: thang cuốn, đứng thang cuốn, trend thang cuốn, trung tâm thương mại, mall, bước xuống sảnh, escalator, escalator trend
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: quay trend thang cuốn khoe đầm | dung thang cuon o mall ngoai lai cuoi | làm clip escalator trung tâm thương mại
default_scenes: 2
allow_match_cut: false
---

# Skill: Review trên thang cuốn (escalator outfit)

## Khi dùng
Outfit đi chơi, đi mall, đồ có phom đẹp nhìn từ phía sau và nghiêng. Thang cuốn tạo chuyển động mượt mà người mẫu gần như không phải làm gì — rất hợp video AI. Mặc định ít hoặc không thoại.

## Lời hứa cảm xúc
"Đi mall với bộ này là thấy mình sang hẳn."

## Bối cảnh (chọn 1, giữ suốt video)
- **Mall hiện đại sáng**: thang cuốn kính trong, tay vịn đen, sàn đá bóng, giếng trời. `bright diffused daylight from a skylight, clean reflections`.
- **Mall tông ấm**: ốp gỗ, đèn hắt vàng nhẹ, cây xanh lớn ở sảnh. `warm ambient lighting, true-to-life product colours`.
- **Ga tàu/toà văn phòng sáng**: thang cuốn kim loại, tường trắng, ít người. Hợp đồ công sở.
Người khác: `few shoppers, far away and blurred`.

## Khung hình theo nhịp
- Máy đứng sau người mẫu vài bậc, cùng đi lên, góc hơi thấp → chân dài, thấy toàn thân. `full shot from a few steps below, slightly low angle`.
- Cảnh sảnh: máy bước theo phía sau rồi người mẫu quay lại → `full shot` chính diện.
- Thang luôn đi lên đều; không cảnh đi xuống trong cùng video.

## Beat sheet
**2 cảnh (mặc định)**
1. Thang đang đi lên; người mẫu quay lưng, rồi ngoái đầu và vai nhìn máy, cười, vuốt tóc. Học: phom sau lưng, phom nghiêng.
2. Tới đầu thang, bước xuống sảnh, đi chậm vài bước, quay lại nhìn máy, tạo dáng nhẹ. Học: phom chính diện, độ rủ khi bước.
**3 cảnh**: chèn giữa một cảnh vẫn trên thang, tay vuốt tà/chỉnh quai túi, khoe chi tiết bên hông. Học: chi tiết.
**4 cảnh**: thêm cảnh chốt đứng ở lan can sảnh, nhìn máy, máy push-in chậm thành `medium-full shot`. Học: màu và chi tiết khi đứng yên.

## Từ vựng chuyển động
- `the escalator moves up smoothly and steadily, the steps stay straight and evenly spaced`
- `she stands still on the step, one hand resting on the black handrail`
- `turns her head and shoulders back toward the camera, smiles, tucks her hair behind one ear`
- `steps off the escalator onto the polished floor with natural steps`
- `the camera rises with the escalator at the same speed, stable`
- Tránh: xoay cả người trên thang, đi ngược thang, buông tay vịn rồi tạo dáng, máy vượt lên trước người mẫu.

## Ngân hàng thoại
Mặc định **không thoại**; `video_prompt` ghi `She does not speak`. Có thoại thì một câu ở cảnh cuối.
Hook
- «Outfit đi mall hôm nay nè.»
- «Lên thang cuốn là phải mặc vầy nè.»
- «Ngoái lại một cái coi xinh hông.»
- «Đi mall cuối tuần với em này nè.»
- «Bộ này nhìn sau lưng mới mê.»
Thân
- «Phom sau lưng gọn ghê luôn.»
- «Bước xuống mà vải vẫn rủ đẹp.»
- «Màu này lên đèn mall sang lắm.»
- «Tà váy bay nhẹ theo từng bước.»
- «Chi tiết bên hông nhìn xinh lắm nè.»
Chốt
- «Xinh hông, giỏ hàng có nha.»
- «Đi chơi cuối tuần chốt bộ này nha.»
- «Lưu lại cho buổi đi mall tới nha.»
- «Ưng thì ghé giỏ hàng nha mọi người.»
- «Bình luận size cho mình tư vấn nha.»

## Lỗi hay gặp và câu chặn
- Thang chạy ngược hoặc bậc biến dạng → `moving up`, `steps stay straight`.
- Người lạ rõ mặt → `background shoppers are few, far away and blurred`.
- Chân xuyên bậc thang → `both feet rest flat on one step`.
- Mặt đổi sau khi ngoái → quay đầu chậm, giữ trong khoảng hai giây.
- Kính phản chiếu thêm người → `reflections are soft and show no one else`.
