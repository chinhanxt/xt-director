---
id: kol
name: KOL / Người giới thiệu
area: dao-dien
category: Nhân vật
description: Người mẫu hoặc người dẫn giữ đúng nhận diện, có thần thái, giới thiệu sản phẩm hoặc nội dung theo brief. Hợp khi người dùng có ảnh người mẫu riêng.
triggers: kol, người mẫu riêng, ảnh người mẫu, người dẫn, gương mặt đại diện, giữ đúng mặt mẫu, model, presenter, brand ambassador
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: dùng ảnh người mẫu của shop giới thiệu sản phẩm | kol gioi thieu, giu dung mat mau | làm video người dẫn có thần thái theo brief
default_scenes: 3
allow_match_cut: true
---

# Skill: KOL / Người giới thiệu

## Khi dùng
Brief xoay quanh **một nhân vật cụ thể** (người mẫu của shop, chủ shop, gương mặt thương hiệu) giới thiệu sản phẩm hoặc thông điệp. Khác `koc-review`: ở đây thần thái và hình ảnh người dẫn là tài sản, giọng có thể chỉn chu hơn, không bắt buộc "nói như bạn bè". Brief nói gì về giọng, phong cách thì theo đúng.

## Lời hứa cảm xúc
"Người này đáng tin và có gu — họ chọn thì mình yên tâm."

## Nhận diện
- Ảnh người mẫu là nguồn nhận diện ưu tiên: giữ khuôn mặt, kiểu tóc, màu tóc, màu da, dáng người. Không tự đổi sang người khác, không làm đẹp quá tay.
- `kol_bible` chi tiết: dáng mặt, mắt, lông mày, tóc (độ dài, mái, màu), màu da, vóc dáng, phong cách trang phục khi không mặc sản phẩm.
- Chưa có ảnh: thiết kế một người trưởng thành hợp tệp khách của sản phẩm; giữ một nhân vật xuyên suốt.
- Không giả danh người nổi tiếng, chuyên gia, không lời bảo chứng bịa ("được bác sĩ khuyên dùng").

## Bối cảnh (chọn 1, giữ suốt video)
- **Studio tối giản**: phông nền màu be hoặc xám ấm liền mạch, một ghế đẩu gỗ. `large soft key light from frame left, gentle fill, clean background`. Hợp thần thái chỉn chu.
- **Phòng khách sáng có gu**: sofa vải kem, kệ sách gọn, cây lớn, nắng xiên qua rèm. Hợp giọng gần gũi.
- **Không gian làm việc/cửa hàng**: kệ trưng sản phẩm mờ phía sau, đèn trần ấm + cửa kính. Hợp chủ shop giới thiệu hàng.

## Khung hình theo nhịp
- Mở: `medium shot`, ngang mắt, `50mm lens feel`, người mẫu hơi lệch giữa để sản phẩm có chỗ.
- Minh hoạ: `medium-full shot` nếu sản phẩm là trang phục; `medium close-up` nếu là đồ cầm tay đưa lại gần.
- Kết: về lại cỡ cảnh mở để khung cuối gọn.

## Beat sheet
**2 cảnh**
1. Mở lời + sản phẩm đã trong khung. Học: ai đang nói, sản phẩm là gì.
2. Minh hoạ một điểm + kết. Học: điểm nổi bật nhất.
**3 cảnh (mặc định)**
1. Mở lời có thần thái: bước vào giữa khung hoặc ngẩng lên từ sản phẩm. Học: nhân vật và sản phẩm.
2. Minh hoạ: dùng/mặc/cầm sản phẩm với một hành động rõ. Học: điểm nổi bật.
3. Kết: nhìn thẳng máy, câu kết theo brief (mời xem giỏ hàng hoặc chỉ một thông điệp). Học: vì sao nên chọn.
**4 cảnh**: thêm cảnh "chi tiết cận" (đưa sản phẩm gần ống kính) giữa minh hoạ và kết.
**Match cut** chỉ khi brief cần đổi trang phục/trạng thái sản phẩm trên cùng nhân vật: giữ nguyên tư thế, khung, phòng, ánh sáng; tả lại sản phẩm mới đầy đủ.

## Từ vựng chuyển động
- `steps into the centre of the frame and settles, then looks into the lens`
- `looks up from the product to the camera with a calm confident smile`
- `speaks to the camera with poised, natural lip movement and small hand gestures below the chest`
- `turns her shoulders slightly toward the product, then back to the lens`
- Nghiêng nhẹ thì ghi góc nhỏ: `turns about a quarter toward frame left`. Không xoay quá 90 độ nếu brief chỉ muốn nghiêng nhẹ.
- Tránh: tạo dáng gắt kiểu sàn diễn, cử chỉ tay rộng, quay lưng.

## Ngân hàng thoại
Hook
- «Hôm nay mình giới thiệu một món mình rất thích.»
- «Có một thứ mình muốn mọi người thấy tận mắt.»
- «Mình chọn món này vì một lý do rất đơn giản.»
- «Đây là món mình mang theo gần như mỗi ngày.»
- «Nhìn kỹ nè, chi tiết này mới đáng nói.»
Thân
- «Đường nét gọn gàng, nhìn là thấy chỉn chu.»
- «Màu trung tính, phối kiểu nào cũng ổn.»
- «Cầm lên vừa tay, nhìn rất chắc chắn.»
- «Chi tiết nhỏ nhưng làm rất kỹ.»
- «Mặc lên đứng dáng mà vẫn thoải mái.»
Chốt
- «Mình để ở giỏ hàng cho mọi người nha.»
- «Nếu thích phong cách này thì lưu lại nha.»
- «Có câu hỏi gì cứ để lại bình luận nha.»
- «Hẹn gặp mọi người ở video sau nha.»
- «Ai cần thì ghé giỏ hàng xem thêm nha.»

## Lỗi hay gặp và câu chặn
- Mặt trôi sang người khác giữa clip → cảnh 1 tả kỹ đặc điểm mặt; cảnh sau `the same woman, face unchanged and sharp`.
- Trang điểm/kiểu tóc tự đổi → nhắc kiểu tóc trong mọi cảnh.
- Biểu cảm cứng như mannequin → `relaxed natural expression, blinks naturally`.
- Tay cử chỉ biến dạng → `hands move slowly and stay below the chest`.
