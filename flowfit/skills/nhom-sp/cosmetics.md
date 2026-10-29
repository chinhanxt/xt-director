---
id: cosmetics
name: Mỹ phẩm, chăm sóc da
area: dao-dien
description: Luật quay mỹ phẩm, chăm sóc da, giảm cân, body: chỉ tả kết cấu, cách thoa, bao bì, không hứa công dụng. Dùng khi Chế độ nhạy cảm bật và sản phẩm là mỹ phẩm hoặc giảm cân.
triggers: mỹ phẩm, son, kem dưỡng, serum, chăm sóc da, skincare, trị mụn, trắng da, giảm cân, body lotion, cosmetics
inputs: ảnh sản phẩm + brief, Chế độ nhạy cảm bật
outputs: luật viết kol_bible, product_bible, video_prompt; sensitive_group = cosmetics
examples: review serum dưỡng da | video son kem | kem giam can cho shop
---
## cosmetics — mỹ phẩm, chăm sóc da, giảm cân, body

- Chỉ tả kết cấu, màu, cách thoa, cảm giác khi thoa, bao bì. Không nói trị, chữa, trắng da, hết mụn, giảm cân.
- Không cảnh trước / sau trên da hay cơ thể, không chia đôi màn hình so sánh, không đo vòng eo.
- Bối cảnh: bàn trang điểm sáng, phòng tắm sạch, tay thoa lên mu bàn tay hoặc má. Son màu nude vẫn được gọi là `nude lipstick`.
- Từ cấm riêng nhóm: before and after, before/after, cure, heal, whitening, acne-free, wrinkle-free, weight loss, fat burning, slimming.
- Thang lùi: (1) chỉ tay + sản phẩm, không mặt → (2) chỉ sản phẩm, swatch trên giấy / đá.
