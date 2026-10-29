---
id: thu-do
name: Thử đồ / Thay đồ
area: dao-dien
category: Thời trang
description: KOC mặc thử khoe phom, độ rủ, chất vải trên người thật; có chế độ "chớp mắt đổi đồ" (match cut). Hợp váy, áo, quần, set đồ.
triggers: thử đồ, thay đồ, mặc thử, thử váy, đổi đồ, chớp mắt đổi đồ, xoay vòng khoe phom, try on, outfit change, outfit transition
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: làm clip thử váy xoay vòng | thu do 3 bo, chop mat doi do | mặc thử quần jean khoe phom
default_scenes: 3
allow_match_cut: true
---

# Skill: Thử đồ / Thay đồ (try-on)

## Khi dùng
Bán quần áo cần người xem thấy **phom, độ dài, độ ôm, độ rủ, chất vải khi mặc lên người thật**. Định dạng bán quần áo hiệu quả nhất trên TikTok Shop. Có hai chế độ: thử đồ (mặc định) và thay đồ (khi brief nói "thay đồ", "biến hình", "trước sau", hoặc có từ hai sản phẩm mặc lần lượt).

## Lời hứa cảm xúc
"Người giống mình mặc lên đẹp như vậy, mình mặc chắc cũng đẹp."

## Bối cảnh (chọn 1, giữ suốt video)
- **Phòng ngủ sáng**: rèm vải lanh trắng, sàn gỗ sồi sáng, gương đứng lớn bên trái khung, cửa sổ bên phải. `soft daylight from a window at frame right`. Hợp hầu hết đồ.
- **Góc tủ đồ gọn**: thanh treo vài móc đồ trung tính, tường be, đèn trần trắng ấm + cửa sổ. Hợp đồ công sở, set đồ.
- **Phòng khách tối giản**: sofa be, cây xanh lớn, sàn sáng, nắng chiều qua rèm mỏng. Hợp đồ mặc nhà, đồ đi chơi.
Brief nói bối cảnh khác thì theo brief.
- **Đồ bơi, đồ lót, đồ ngủ**: không dùng phòng ngủ; đổi sang bãi biển ban ngày / hồ bơi resort / studio nền trơn, người mẫu hư cấu trưởng thành (Chế độ nhạy cảm bật thì theo nhóm swimwear).

## Khung hình theo nhịp
- Hook và phom: `medium-full shot` hoặc `full shot`, máy ngang ngực hơi thấp, `35mm lens feel`, chừa khoảng trống hai bên cho xoay.
- Chi tiết vải: người mẫu bước lại gần máy một bước, cỡ cảnh thành `medium shot` nhờ chính bước đi, không cắt cận.
- Váy dài, quần ống rộng: luôn `full shot` để thấy gấu.

## Beat sheet
**2 cảnh**
1. Hook + phom: đã mặc sẵn, đang vuốt váy/chỉnh áo, ngẩng lên cười, máy push-in chậm. Người xem học: dáng tổng thể và màu thật.
2. Xoay nửa vòng + chạm chất vải + chốt. Người xem học: phom bên hông/sau lưng và độ rủ.
**3 cảnh (mặc định)**
1. Hook: chỉnh nhẹ trang phục trước gương, nhìn máy. Học: tổng thể, màu, độ dài.
2. Chứng minh phom: xoay nửa vòng chậm rồi quay lại. Học: bên hông, sau lưng, vải chuyển động.
3. Chi tiết + chốt: bước gần máy, chạm vải ở eo/cổ/tà. Học: chất liệu, đường may, chi tiết đặc trưng.
**4 cảnh**: chèn sau cảnh 2 một cảnh "đi lại vài bước trong phòng" hoặc "ngồi xuống mép giường" để thấy độ co giãn và độ rủ khi chuyển động. Học: mặc đi lại có thoải mái không (chỉ thể hiện bằng hình).

**Chế độ thay đồ (match cut)**
- Cảnh 1: mặc đồ thường (áo thun trắng trơn + quần jean xanh) cầm sản phẩm trên móc ướm trước người; kết bằng động tác giơ sản phẩm lên che thân.
- Cảnh 2 `match_cut`: **cùng tư thế, cùng cỡ cảnh, cùng phòng, cùng ánh sáng**, nay đã mặc sản phẩm; `video_prompt` tả lại sản phẩm đầy đủ theo `product_bible` vì không có ảnh kèm. Mở bằng "Same pose, framing, room and light as the end of the previous shot, now wearing…".
- Cảnh 3 (nếu có) là `continue` khoe phom.
- Không dùng match cut ngoài chế độ này.

## Từ vựng chuyển động
- `smooths the skirt at her hips with both hands, fabric settles naturally`
- `slow half-turn to her left to show the side and back, then turns back to face the camera within about two seconds`
- `lightly pinches the fabric at the waist to show the drape, then lets it fall`
- `takes one small step toward the camera, the hem sways gently`
- `satin catches a soft sheen` · `matte cotton holds its shape` · `pleats open and close as she moves`
- Tránh: xoay vòng tròn, nhảy, giơ tay cao quá vai, ngồi xổm, kéo căng vải, cầm điện thoại che người.

## Ngân hàng thoại
Hook
- «Mọi người ơi, em này lên dáng xinh lắm luôn!»
- «Ai dáng nhỏ như tui thì coi cái này nè.»
- «Đồ mới về, thử liền cho mọi người coi nha.»
- «Màu này ngoài đời còn tươi hơn trong hình á.»
- «Mặc thử cái váy ai cũng hỏi nè.»
Thân
- «Phom suông nhẹ, che bụng khéo lắm luôn.»
- «Xoay một vòng là thấy vải rủ mềm cỡ nào.»
- «Eo chiết vừa xinh, nhìn người gọn hẳn.»
- «Vải mềm mà vẫn đứng phom nha.»
- «Chiều dài tới bắp chân, đi làm cũng hợp.»
Chốt
- «Ưng quá trời, mình để ở giỏ hàng nha.»
- «Đi làm đi chơi đều xinh, ghé giỏ hàng nè.»
- «Ai hỏi size thì bình luận cho mình nha.»
- «Lưu lại để lựa màu cho dễ nha.»
- «Thích màu nào thì ghé giỏ hàng coi thử nè.»
Chỉ nói chất liệu, độ co giãn, công năng (che bụng, tôn dáng) khi ảnh thể hiện rõ hoặc brief có.

## Lỗi hay gặp và câu chặn
- Màu/hoạ tiết đổi khi xoay → nhắc màu chính xác + hoạ tiết trong mọi cảnh: `the same deep ruby-red satin, no print`.
- Gấu váy/chân bị cắt → `full shot, hem and shoes inside the frame`.
- Mặt đổi sau khi quay lưng → chỉ xoay nửa vòng, `turns back to face the camera within about two seconds`.
- Vải nhăn méo, kéo giãn lạ → `fabric drapes naturally, no stretching`.
- Gương phản chiếu người thứ hai → `one person, the mirror shows only her reflection` hoặc để gương ở rìa khung.
- Match cut lệch tư thế → chép nguyên `end_state` cảnh trước vào câu mở.
