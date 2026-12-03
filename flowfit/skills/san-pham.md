---
id: san-pham
name: Review sản phẩm (đa năng)
area: dao-dien
category: Review
description: Mọi sản phẩm không phải thời trang — gia dụng, mỹ phẩm, đồ ăn uống, đồ công nghệ, đồ chơi. KOC cầm, thao tác một động tác rõ, nói lợi ích nhìn thấy được. Dùng khi sản phẩm không mặc lên người được.
triggers: đồ gia dụng, nồi chiên, mỹ phẩm, son kem, đồ ăn uống, đồ công nghệ, tai nghe, đồ chơi, đồ bếp, product demo, household
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: quay video review nồi chiên không dầu | review son, quet len tay cho thay mau | clip tai nghe bluetooth cam tay thao tac
default_scenes: 3
allow_match_cut: false
---

# Skill: Review sản phẩm đa năng (demo)

## Khi dùng
Sản phẩm cần **được dùng trong khung** mới bán được: gia dụng, mỹ phẩm, đồ ăn uống, đồ công nghệ, đồ chơi, đồ nhà cửa. Xác định loại từ ảnh, chọn đúng mục bên dưới.

## Lời hứa cảm xúc
"Nhìn người ta dùng dễ vậy, mình cũng muốn có một cái."

## Theo loại sản phẩm (bối cảnh + thao tác + giới hạn)
- **Gia dụng bếp**: bếp sáng, mặt đá trắng hoặc gỗ sáng, ít đồ, cửa sổ bên cạnh. Thao tác: mở nắp, bấm nút, rót, đặt vào. Không tả cơ chế bên trong.
- **Mỹ phẩm/chăm sóc da**: bàn trang điểm, khay sứ trắng, gương tròn, ánh cửa sổ mềm. Thao tác: mở nắp, lấy một ít ra mu bàn tay, miết cho thấy kết cấu (`a small swatch on the back of her hand shows a smooth creamy texture`). **Không** cảnh thoa lên mặt rồi "da đẹp hơn", không trước/sau, không nói trị/chữa/trắng/hết mụn.
- **Đồ ăn/đồ uống**: bàn gỗ sáng hoặc quầy bếp, khăn vải trơn, ánh sáng ấm nhẹ nhưng đúng màu. Thao tác: xé gói, rót ra ly, bẻ đôi cho thấy bên trong, cắn một miếng nhỏ rồi gật đầu. Không nói công dụng sức khoẻ, giảm cân; không bịa vị nếu brief không nói (tả cái thấy: giòn, sánh, nhiều lớp).
- **Đồ công nghệ/phụ kiện điện thoại**: bàn làm việc gọn, laptop đóng, ánh trắng trung tính. Thao tác: cắm, gập, đặt điện thoại lên. Màn hình nếu có: tối hoặc một màu trơn, không giao diện chữ.
- **Đồ nhà cửa**: đúng phòng dùng, sạch, sáng. Thao tác: đặt vào chỗ, treo lên, gấp lại.
- **Đồ chơi**: phòng khách sáng, thảm trơn; **chỉ người lớn cầm chơi thử**, không tạo trẻ em.

## Khung hình theo nhịp
- `medium shot`, người và sản phẩm cùng khung; sản phẩm ở vùng giữa, không để ở 1/5 dưới.
- Thao tác: người mẫu nâng sản phẩm lên ngang ngực hoặc cúi tới mặt bàn; máy `very slow push-in` về phía tay, không cắt cận.
- Kết quả: người mẫu ngẩng lên nhìn máy, sản phẩm vẫn trong khung.

## Beat sheet
**2 cảnh**
1. Hook + cầm sản phẩm, bắt đầu thao tác chính. Học: nó là gì, dùng thế nào.
2. Kết quả thấy được + chốt. Học: lợi ích.
**3 cảnh (mặc định)**
1. Hook: cầm sản phẩm ngang ngực, nêu vấn đề hoặc sự tò mò. Học: sản phẩm và tình huống dùng.
2. Dùng thử: **một** thao tác đơn giản, chậm, rõ. Học: cách dùng, kết cấu, kích thước.
3. Kết quả + chốt: thứ thấy được sau thao tác (nước đã rót, đồ đã gọn, kết cấu trên tay). Học: được gì.
**4 cảnh**: chèn "chi tiết cận" (nắp, vòi, nút, kết cấu) trước cảnh kết quả.

## Từ vựng chuyển động
- `twists the lid open slowly and sets it on the table`
- `presses the single button once; a soft click`
- `pours slowly into a clear glass, the liquid catches the light`
- `scoops a small amount with a fingertip and spreads it on the back of her hand`
- `breaks it in half to show the inside, crumbs fall lightly`
- `places the phone onto the stand, it sits steady`
- Tránh: thao tác nhiều bước, lắp ráp, cầm hai vật cùng lúc, đổ tràn, tay xoay nhanh.

## Ngân hàng thoại
Hook
- «Bếp nhà ai cũng nên có một cái nè.»
- «Mở ra thử liền cho mọi người coi nha.»
- «Món nhỏ mà làm mình bất ngờ ghê.»
- «Nhìn kết cấu này nè mọi người.»
- «Bàn làm việc gọn hẳn nhờ cái này.»
Thân
- «Bấm một cái là xong luôn.»
- «Kết cấu mịn, miết ra tán đều ghê.»
- «Nhỏ gọn, để đâu cũng vừa.»
- «Rót ra nhìn sánh mịn chưa nè.»
- «Đặt điện thoại lên là đứng vững luôn.»
Chốt
- «Nhà nào cũng nên có, giỏ hàng có nha.»
- «Ai cần thì ghé giỏ hàng nha.»
- «Mua tặng mẹ cũng hợp lắm nè.»
- «Lưu lại kẻo quên nha mọi người.»
- «Có gì thắc mắc thì bình luận nha.»
Chỉ nói công dụng người dùng nêu hoặc hiển nhiên từ ảnh. Không số liệu, không cam kết hiệu quả.

## Lỗi hay gặp và câu chặn
- Cơ chế vẽ sai khi thao tác → chọn thao tác đơn giản nhất, `one slow, simple action`.
- Chữ trên nhãn méo → không đưa nhãn quá gần; `the label stays exactly as it was, not redrawn`.
- Chất lỏng, thức ăn biến dạng phi vật lý → `realistic liquid behaviour, a slow steady pour`.
- Nắp/bao bì đổi hình giữa clip → nhắc hình dạng và màu nắp ở mọi cảnh.
- Màn hình hiện chữ lạ → `the screen stays dark` hoặc `plain solid colour on the screen`.
