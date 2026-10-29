---
id: real_people
name: Người thật, thương hiệu
area: dao-dien
description: Luật khi brief nhắc người thật, người nổi tiếng, thương hiệu: không giả danh, không vẽ logo không có trong ảnh. Dùng khi Chế độ nhạy cảm bật và brief có người nổi tiếng hoặc nhãn hiệu.
triggers: người nổi tiếng, ca sĩ, diễn viên, idol, giống người nổi tiếng, logo thương hiệu, celebrity, look-alike, brand
inputs: ảnh sản phẩm + brief, Chế độ nhạy cảm bật
outputs: luật viết kol_bible, product_bible, video_prompt; sensitive_group = real_people
examples: làm giống ca sĩ đang hot | video có logo hãng | nguoi noi tieng review
---
## real_people — người thật, người nổi tiếng, thương hiệu

- Không giả danh hay mô tả giống người nổi tiếng, không lời chứng thực của người thật.
- Không vẽ logo / nhãn hiệu không có trong ảnh sản phẩm. Ảnh người thật chỉ là KOL user đính kèm.
- Từ cấm riêng nhóm: celebrity, famous, look-alike, endorsed by, as seen on.
- Thang lùi: (1) KOL hư cấu → (2) chỉ sản phẩm.
