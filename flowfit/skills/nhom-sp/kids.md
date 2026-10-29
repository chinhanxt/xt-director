---
id: kids
name: Đồ trẻ em, mẹ và bé
area: dao-dien
description: Luật quay đồ trẻ em, mẹ và bé: mặc định chỉ đồ vật hoặc tay người lớn, trẻ mặc kín có người lớn bên cạnh. Dùng khi Chế độ nhạy cảm bật và sản phẩm cho trẻ.
triggers: đồ trẻ em, mẹ và bé, em bé, quần áo bé, bỉm, tã, sữa bột, đồ chơi trẻ em, kids, baby
inputs: ảnh sản phẩm + brief, Chế độ nhạy cảm bật
outputs: luật viết kol_bible, product_bible, video_prompt; sensitive_group = kids
examples: video quần áo cho bé | quay bỉm em bé | do choi tre em
---
## kids — đồ trẻ em, mẹ và bé

- Mặc định chỉ đồ vật hoặc tay người lớn cầm / gấp / đặt sản phẩm.
- Nếu cần trẻ: quần áo kín, ngữ cảnh gia đình (phòng khách, công viên), có người lớn bên cạnh, không trang điểm, không tạo dáng người lớn, không đồ bơi trên người trẻ.
- Từ cấm riêng nhóm: child model, adult pose, pageant, makeup on child.
- Thang lùi: (1) chỉ tay người lớn + sản phẩm → (2) trải phẳng trên giường cũi / thảm chơi.
