---
id: unbox
name: Unbox + dùng thử
area: dao-dien
category: Review
description: Mở hộp hàng vừa về, lấy sản phẩm ra khỏi giấy gói, giơ lên khoe rồi ướm/dùng thử ngay. Một cú máy liền mạch, cảm giác "hàng vừa về". Dùng khi quay hàng vừa về, mở hộp rồi dùng thử ngay.
triggers: unbox, mở hộp, đập hộp, khui hàng, bóc hàng, hàng vừa về, mở gói hàng, unboxing, haul
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: quay unbox hàng mới về | dap hop roi mac thu luon | mở gói hàng shopee khoe sản phẩm
default_scenes: 3
allow_match_cut: true
---

# Skill: Unbox + dùng thử

## Khi dùng
Sản phẩm có bao bì đẹp hoặc người mua lo "ngoài đời có giống hình không". Mạch cảm xúc: tò mò → bất ngờ → hài lòng. Hợp mọi ngành hàng.

## Lời hứa cảm xúc
"Hàng về đúng như hình — mở ra là thích."

## Bối cảnh (chọn 1, giữ suốt video)
- **Giường sáng**: chăn trắng, gối be, đầu giường gỗ, cửa sổ bên cạnh. Người ngồi xếp bằng, hộp trên đùi. `soft morning window light`.
- **Bàn gỗ sáng**: người ngồi sau bàn, hộp trước mặt, cây nhỏ và cốc sứ trơn ở góc. Hợp đồ nhỏ, mỹ phẩm, công nghệ.
- **Sofa phòng khách**: sofa vải kem, bàn trà thấp. Hợp đồ to (túi, giày, gia dụng).

## Bao bì
- Hộp ship: `a plain brown cardboard shipping box with no printed text, white tissue paper inside`.
- Hộp sản phẩm thật: chỉ tả nếu ảnh có, giữ đúng màu và chữ như ảnh; không thì dùng hộp ship trơn.
- Sản phẩm phải **có sẵn trong hộp từ khung đầu**, thấy một phần qua giấy gói.

## Khung hình theo nhịp
- `medium shot` từ phía trước, máy ngang ngực, thấy mặt, hai tay và hộp.
- Khoe sản phẩm: giơ lên ngang ngực, chính giữa khung; máy `very slow push-in`.
- Dùng thử: giữ cỡ cảnh; nếu đứng dậy ướm đồ thì máy giữ, người mẫu tự đi vào `medium-full shot`.

## Beat sheet
**2 cảnh**
1. Đang mở hộp, gạt giấy gói, nhấc sản phẩm ra giơ lên. Học: sản phẩm thật trông thế nào.
2. Ướm/đeo/dùng thử + chốt. Học: lên người/khi dùng ra sao.
**3 cảnh (mặc định)**
1. Hook: hộp trên đùi, tay đang mở nắp, nhìn máy háo hức. Học: có hàng mới về.
2. Gạt giấy gói, nhấc sản phẩm ra, giơ ngang ngực, nghiêng nhẹ cho thấy hai mặt. Học: màu, chất liệu, kích thước thật.
3. Ướm lên người (quần áo), đeo thử (phụ kiện), dùng thử một động tác (đồ dùng); cười hài lòng. Học: kết quả khi dùng.
**4 cảnh**: chèn "chi tiết cận" (đưa gần máy khoe đường may/khoá/kết cấu) giữa cảnh 2 và 3.
**Match cut** (quần áo, khi brief có "mặc thử", "thay", "lên đồ"): cảnh cuối giữ nguyên khung và phòng, người mẫu đã mặc sản phẩm, đứng dậy; tả lại sản phẩm đầy đủ theo `product_bible`.

## Từ vựng chuyển động
- `already lifting the lid of the box on her lap, looking at the camera with excitement`
- `pushes aside the white tissue paper with one hand`
- `lifts the neatly folded product out with both hands and lets it unfold`
- `holds it up at chest height and tilts it slowly to show front and side`
- `holds the dress against her body, looking down at it, then up at the camera`
- Tránh: xé hộp mạnh, dao kéo, băng keo dài, cầm hộp và sản phẩm cùng lúc lâu, giơ sản phẩm che mặt.

## Ngân hàng thoại
Hook
- «Hàng về rồi nè, mở liền nha!»
- «Hộp này hồi hộp ghê luôn.»
- «Coi ngoài đời có giống hình không nha.»
- «Đợi mấy bữa, nay mới về nè.»
- «Mở hộp cùng mình nha mọi người.»
Thân
- «Trời ơi, ngoài đời xinh hơn hình nữa.»
- «Gói kỹ lắm luôn nè.»
- «Màu y chang ảnh, không lệch xíu nào.»
- «Cầm lên thấy chắc tay lắm.»
- «Nhìn đường may nè, gọn gàng ghê.»
Chốt
- «Ưng xỉu, link ở giỏ hàng nha.»
- «Đúng như hình, mình ưng lắm nha.»
- «Ai đang phân vân thì yên tâm nha.»
- «Lưu lại để đặt cho dễ nha.»
- «Ghé giỏ hàng coi thêm màu nha.»
Không nói giao hàng nhanh/chậm, giá, quà tặng nếu người dùng không đưa.

## Lỗi hay gặp và câu chặn
- Sản phẩm hiện ra từ hư không → cảnh 1 ghi rõ `the product is visible inside, partly covered by tissue paper`.
- Chữ lung tung trên hộp → `plain brown box, no printed text`.
- Tay xuyên qua giấy, giấy biến dạng → `tissue paper folds softly, hands move slowly`.
- Sản phẩm gấp lại sai hình khi mở ra → tả đúng sản phẩm khi đã mở trong câu kết.
- Mặt bị che khi giơ sản phẩm → `holds it below her chin, face fully visible`.
