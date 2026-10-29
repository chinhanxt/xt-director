---
id: dao-pho
name: Lookbook dạo phố
area: dao-dien
category: Thời trang
description: Outfit đi phố giờ vàng — sải bước về phía máy, ngoái lại cười, gió nhẹ làm vải bay. Ít lời, nhiều hình, hợp highlight thời trang.
triggers: dạo phố, lookbook dạo phố, outfit đi phố, đi phố giờ vàng, khoe outfit ngoài đường, street style, street lookbook, walking outfit
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: quay lookbook dạo phố cái váy này | outfit di pho gio vang, it noi nhieu hinh | làm clip đi phố khoe set đồ, gió bay vải
default_scenes: 3
allow_match_cut: false
---

# Skill: Lookbook dạo phố (street lookbook)

## Khi dùng
Đồ đi chơi, đồ dạo phố, váy bay, set đồ có chuyển động đẹp. Người dùng muốn video "mood", ít nói. Không hợp đồ cần giải thích tính năng.

## Lời hứa cảm xúc
"Mặc bộ này ra phố là thấy mình như đang trong một thước phim."

## Bối cảnh (chọn 1, giữ suốt video)
- **Phố rợp cây giờ vàng**: vỉa hè lát gạch sạch, hàng cây xanh, quán cà phê nhỏ mờ phía sau. `golden-hour sun from behind her, gentle rim light on hair and fabric`.
- **Phố tường vàng kiểu phố cổ**: tường vàng nhạt, cửa gỗ, chậu hoa giấy. `late afternoon soft sun, warm but true-to-life colours`. Chỉ khi brief nhắc phố cổ.
- **Đường ven hồ buổi chiều**: lan can thấp, mặt nước mờ phía sau, trời trong. `soft overcast-to-golden light`.
Người đi đường: `few passers-by, far away, out of focus`.
- **Đồ bơi / bikini**: không quay ngoài phố. Đổi sang lối đi dọc bãi biển ban ngày hoặc hồ bơi resort (Chế độ nhạy cảm bật thì theo nhóm swimwear).

## Khung hình theo nhịp
- `full shot` khi đi, máy ngang hông-ngực, `50mm lens feel`, nền mờ vừa.
- Cảnh chốt có thể còn `medium-full shot` nhờ người mẫu bước lại gần, không đổi tiêu cự.
- Một chuyển động máy xuyên suốt cả video: `slow tracking backwards` — nối cảnh cực mượt.

## Beat sheet
**2 cảnh**
1. Đang sải bước về phía máy, gió nhẹ, nắng xiên. Học: dáng tổng thể và chuyển động vải.
2. Chậm lại, dừng, tạo dáng nhẹ, nhìn máy. Học: chi tiết và màu khi đứng yên.
**3 cảnh (mặc định)**
1. Sải bước chậm về phía máy, máy lùi theo. Học: silhouette và độ bay.
2. Đi chậm lại, ngoái nhìn sang bên rồi nhìn máy, vén tóc. Học: bên hông, cổ áo, chi tiết vai.
3. Dừng, một tay chạm nhẹ túi hoặc tà váy, nhìn máy cười. Học: tổng thể đứng yên, màu thật.
**4 cảnh**: chèn trước cảnh chốt một cảnh đi ngang khung theo hướng cũ (trái sang phải) để thấy dáng nghiêng; cảnh chốt quay mặt lại máy.

## Từ vựng chuyển động
- `walks slowly toward the camera with relaxed confident steps, feet planted naturally on the pavement`
- `a light breeze lifts the hem and a few strands of hair`
- `glances over her shoulder, then back to the lens with a soft smile`
- `tucks a strand of hair behind her ear`
- `slows to a stop, shifts weight to one leg`
- Tránh: chạy, xoay tròn, nhảy, gió mạnh làm tung váy, đi lùi.

## Ngân hàng thoại
Mặc định **không thoại** hoặc chỉ một câu ở cảnh cuối; `video_prompt` cảnh không thoại ghi `She does not speak`.
Hook (nếu có thoại)
- «Outfit cuối tuần của tui nè.»
- «Đi phố giờ này là đẹp nhất á.»
- «Mặc cái này ra đường ai cũng ngó.»
- «Gió nhẹ một cái là váy bay xinh liền.»
- «Ra phố chiều nay nè mọi người.»
Thân
- «Váy nhẹ tênh, đi bộ cả buổi vẫn xinh.»
- «Màu này lên nắng chiều đẹp ghê.»
- «Phom này đi đâu cũng hợp nha.»
- «Chi tiết vai nhìn gần còn xinh hơn.»
- «Đi chậm thôi là thấy vải bay rồi.»
Chốt
- «Xinh không mọi người, giỏ hàng có nha.»
- «Outfit đi chơi chốt liền nè.»
- «Lưu lại cho chuyến đi tới nha.»
- «Ai ưng thì ghé giỏ hàng coi nha.»
- «Cuối tuần này mặc vậy đi chơi nè.»

## Lỗi hay gặp và câu chặn
- Chân trượt, bước lơ lửng → `natural walking steps, each foot lands and pushes off the ground`.
- Nắng vàng làm lệch màu sản phẩm → `true-to-life product colours despite the warm light`.
- Ngược sáng làm tối mặt → `face softly lit, not silhouetted`.
- Người lạ rõ mặt chen vào → `no one else near her`.
- Đổi hướng đi giữa hai cảnh → giữ cùng hướng màn hình (xem mục Dựng và nối cảnh).
