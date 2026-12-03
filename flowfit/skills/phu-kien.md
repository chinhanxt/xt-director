---
id: phu-kien
name: Review phụ kiện
area: dao-dien
category: Phụ kiện
description: Túi, kính, trang sức, mũ, đồng hồ — đeo hoặc cầm trên người, đưa lại gần cho ánh sáng lướt qua chất liệu, rồi lùi lại phối với outfit. Dùng khi sản phẩm là phụ kiện đeo hoặc cầm trên người.
triggers: phụ kiện, túi xách, kính mát, trang sức, dây chuyền, bông tai, đồng hồ, mũ nón, accessories, jewelry
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: quay review cái túi xách da này | khoe dây chuyền bạc lấp lánh dưới nắng | review kinh mat phoi voi outfit
default_scenes: 3
allow_match_cut: false
---

# Skill: Review phụ kiện

## Khi dùng
Đồ nhỏ, chi tiết quyết định giá trị. Người mua cần thấy ba thứ: **kích thước thật trên người, chất liệu cận, độ nâng tầm outfit**.

## Lời hứa cảm xúc
"Thêm đúng một món nhỏ là cả bộ đồ sang lên."

## Theo loại phụ kiện
- **Túi**: đeo vai hoặc cầm tay ở ngang eo; khoe khoá, quai, mở nắp hé ngăn trong. Tả kích thước so với thân người (`fits under her arm`, `the size of an A5 notebook`).
- **Kính**: đeo trên mặt; ánh sáng mềm tránh loá tròng; khoe gọng khi chậm rãi gỡ ra, cầm ngang ngực, rồi đeo lại.
- **Trang sức** (dây chuyền, bông tai, nhẫn, lắc): cận cổ/tai/tay bằng cách người mẫu nghiêng tới gần máy; tóc vén gọn; một điểm lấp lánh nhẹ.
- **Mũ/nón**: đội lên đầu, chỉnh vành bằng hai tay; khung `medium shot`.
- **Đồng hồ**: cổ tay đưa lên ngang ngực, mặt số hướng máy; `the dial stays plain, as described, no invented numbers or text`.
`product_bible` ghi màu kim loại (vàng gold, bạc, vàng hồng), độ bóng, chất liệu dây/quai, kích thước tương đối.

## Bối cảnh (chọn 1)
- **Quán cà phê sáng**: bàn gỗ, cửa kính lớn, nền mờ. `soft daylight from the window, a gentle glint on metal`.
- **Góc bàn trang điểm**: gương tròn, khay sứ trắng, đèn ấm dịu + cửa sổ. Hợp trang sức, kính.
- **Phố giờ vàng**: tường sáng, nắng xiên. Hợp túi, mũ đi chơi.

## Khung hình theo nhịp
- Hook: `medium shot`, phụ kiện nằm vùng nổi bật (ngực, cổ, vai) trong 60% giữa khung.
- Chi tiết: người mẫu đưa phụ kiện lại gần máy hoặc nghiêng người tới; máy chỉ `very slow push-in`. Không cắt cận.
- Phối đồ: người mẫu lùi một bước thành `medium-full shot`.

## Beat sheet
**2 cảnh**
1. Đang đeo/cầm phụ kiện, đưa lại gần cho ánh sáng lướt qua. Học: chất liệu và kích thước.
2. Lùi lại phối outfit, tạo dáng, chốt. Học: hiệu ứng khi đeo cả bộ.
**3 cảnh (mặc định)**
1. Hook: đang đeo/cầm, nhìn máy. Học: món gì, to cỡ nào trên người.
2. Chi tiết: nghiêng chậm cho ánh sáng lướt bề mặt, hoặc mở khoá/nắp túi hé ngăn. Học: chất liệu, khoá, đường may.
3. Lùi lại, tạo dáng nhẹ với outfit. Học: cách phối.
**4 cảnh**: chèn cảnh "dùng thật" (cho điện thoại vào túi, đeo kính đọc menu, xoay cổ tay xem giờ) trước cảnh chốt.

## Từ vựng chuyển động
- `turns it slowly so the light glides across the surface`
- `a small glint travels along the chain as she tilts her head`
- `unclasps the flap and opens it halfway to show the lining, then closes it`
- `slides the glasses off with one hand, holds them at chest height, then puts them back on`
- `raises her wrist to chest height, the dial facing the camera`
- Tránh: lắc phụ kiện nhanh, xoay nhiều vòng, ngón tay đan qua dây chuyền, cận đến mức chỉ thấy kim loại.

## Ngân hàng thoại
Hook
- «Đeo vô cái là sang hẳn luôn á.»
- «Món nhỏ này cứu cả bộ đồ nè.»
- «Ai mê kiểu tối giản thì coi nha.»
- «Nhìn gần mới thấy nó xinh cỡ nào.»
- «Cái túi tui xách hoài mấy bữa nay nè.»
Thân
- «Ánh kim nhẹ, không bị chói nha.»
- «Size vừa xinh, đeo vai rất gọn.»
- «Khoá chắc, mở ra đóng vô êm ru.»
- «Gọng mảnh mà nhìn mặt sáng hẳn.»
- «Ngăn trong gọn, để điện thoại vừa nè.»
Chốt
- «Ai mê kiểu này thì ghé giỏ hàng nha.»
- «Quà tặng bạn thân cũng hợp lắm nha.»
- «Lưu lại phối đồ cho tiện nha.»
- «Mình để ở giỏ hàng rồi đó.»
- «Thích màu nào bình luận cho mình nha.»
Chỉ nói "đựng được nhiều", "không gỉ", "không đen" khi thấy rõ hoặc brief có.

## Lỗi hay gặp và câu chặn
- Chữ/logo vẽ sai → `no text or logos except those on the product as described`.
- Kích thước sai (túi to bất thường, nhẫn khổng lồ) → tả tỉ lệ với tay/người.
- Dây chuyền rối, xuyên qua da → `the chain rests naturally on her collarbone`.
- Kính loá che mắt → `soft frontal light, no strong reflections on the lenses`.
- Mặt số đồng hồ đổi giữa khung → giữ cổ tay yên trong khung cuối.
