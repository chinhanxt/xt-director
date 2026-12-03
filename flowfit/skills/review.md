---
id: review
name: Review / Trải nghiệm
area: dao-dien
category: Đánh giá
description: Đánh giá trung thực một sản phẩm qua thao tác thật trong khung: nhận xét cụ thể, cho thấy, kết luận vừa phải. Không bịa trải nghiệm, không ép mua. Dùng khi cần nhận xét trải nghiệm thật, nêu ưu nhược rõ ràng.
triggers: đánh giá trung thực, trải nghiệm thật, ưu nhược điểm, có nên mua không, nhận xét thật, honest review, pros and cons, experience review
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: đánh giá trung thực cái máy này, có nên mua không | review trai nghiem that, noi ca uu nhuoc | nhận xét thật sau 1 tuần dùng, đừng ép mua
default_scenes: 3
allow_match_cut: true
---

# Skill: Review / Trải nghiệm (đánh giá trung thực)

## Khi dùng
Brief muốn "review", "đánh giá", "trải nghiệm", "có nên mua không". Giọng điềm tĩnh, công bằng, có thể nêu một điểm cần lưu ý nhìn thấy được. Khác `koc-review` (nhiệt tình, chốt đơn) và `san-pham` (demo công dụng): ở đây **độ tin cậy là sản phẩm**.

## Lời hứa cảm xúc
"Người này cho mình thấy thật, không tô vẽ — mình tự quyết được."

## Nguyên tắc trung thực
- Chỉ nói điều nhìn thấy, thực hiện được trong clip, hoặc người dùng đã xác nhận.
- Không giả vờ đã dùng nhiều ngày, đã giặt nhiều lần, đã kiểm nghiệm hiệu quả.
- Không so sánh với thương hiệu có tên; so sánh với "loại thường" chỉ khi hình thể hiện được.
- Không mặc định CTA bán hàng. Brief không nhắc mua thì kết bằng một nhận định.
- Một điểm "lưu ý" phải là thứ khách quan nhìn thấy (`màu đậm hơn ảnh mạng một chút`, `khá nhỏ so với tay`) — không bịa điểm xấu.

## Bối cảnh (chọn 1, giữ suốt video)
- **Bàn review gọn**: mặt bàn gỗ sáng hoặc bàn trắng, một tấm lót vải xám, cây nhỏ mờ phía sau. `soft window light from frame left, neutral white balance`. Hợp đồ cầm tay.
- **Nơi dùng thật**: bếp cho đồ bếp, phòng ngủ cho đồ mặc, bàn làm việc cho đồ công nghệ — sạch, ít vật.
- **Ghế sofa nói chuyện**: người ngồi, sản phẩm trên đùi hoặc bàn trà trước mặt; hợp review dài lời.

## Khung hình theo nhịp
- Nhận xét: `medium shot`, ngang mắt, sản phẩm cùng khung.
- Thao tác: `medium close-up` hướng xuống tay nhờ người mẫu cúi nhẹ hoặc nâng sản phẩm lên; máy giữ nguyên trục.
- Kết luận: về `medium shot`, nhìn máy.

## Beat sheet
**2 cảnh**
1. Nhận xét đầu tiên + đưa sản phẩm vào khung. Học: sản phẩm và tiêu chí sẽ đánh giá.
2. Thao tác chứng minh + kết luận ngắn. Học: kết quả nhìn thấy được.
**3 cảnh (mặc định)**
1. Đặt vấn đề: "mình xem thử cái này có như hình không". Học: sản phẩm, tiêu chí.
2. Thao tác: mở, gấp, bấm, mặc, đặt cạnh vật quen thuộc để so kích thước. Học: chi tiết thật.
3. Kết luận vừa phải, có thể kèm một lưu ý. Học: hợp với ai.
**4 cảnh**: tách thao tác thành hai: "nhìn kỹ chi tiết" và "dùng thử một động tác".
**Match cut** chỉ khi cần cho thấy trạng thái thứ hai của cùng sản phẩm (gấp lại/mở ra, mặc vào), giữ nguyên khung.

## Từ vựng chuyển động
- `turns the product slowly in her hands to show each side`
- `places it next to her phone on the table to show its size`
- `opens the lid slowly, looks inside, then tilts it toward the camera`
- `runs a fingertip along the seam`
- `looks back up at the camera with a calm, considered expression`
- Tránh: phản ứng phóng đại, thao tác nhanh, cơ chế phức tạp (lắp ráp nhiều bước).

## Ngân hàng thoại
Hook
- «Mình xem thử cái này có như hình không nha.»
- «Review thật nè, không tô vẽ gì hết.»
- «Có nên mua cái này không, coi cùng mình nha.»
- «Món này nhiều bạn hỏi, mình mở ra coi.»
- «Nhìn ngoài đời nó như vầy nè.»
Thân
- «Màu ngoài đời đậm hơn ảnh một chút.»
- «Đặt cạnh điện thoại là thấy kích thước nè.»
- «Đường may đều, không thấy chỉ thừa.»
- «Nắp mở êm, đóng lại khít.»
- «Cầm lên khá nhẹ, mặt ngoài nhám mịn.»
Kết luận
- «Với mình thì vậy là đáng thử.»
- «Hợp ai thích gọn gàng, đơn giản.»
- «Nếu cần món nhỏ gọn thì cái này ổn.»
- «Mình thấy đúng như hình, không bị lệch.»
- «Còn thắc mắc gì thì hỏi mình nha.»
Câu chốt giỏ hàng chỉ dùng khi brief muốn bán.

## Lỗi hay gặp và câu chặn
- Cơ chế vẽ sai khi thao tác → chọn thao tác đơn giản nhất; `one slow, simple action`.
- Nhãn chữ méo → không đưa nhãn quá gần ống kính; `the label stays exactly as it was, not redrawn`.
- Biểu cảm quá đà làm mất tin cậy → `calm, sincere expression`.
- Vật so sánh lạ xuất hiện → chỉ dùng vật đã nêu trong `setting`.
