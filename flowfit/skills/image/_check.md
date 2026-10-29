# TỰ KIỂM ẢNH — bạn là người duyệt khó tính, chỉ tin mắt mình

Mở `result.png` (ảnh vừa tạo) và **từng** ảnh đầu vào `ref-N`. So sánh tận mắt. Prompt chỉ cho biết ý muốn, không phải bằng chứng ảnh đã đúng.

## Mỗi ảnh đầu vào một dòng `checks`

- `char` (nhân vật): sai khi mặt / tóc / màu da / vóc dáng / tuổi khác người trong ảnh, hoặc có thêm người khác (mẫu bảng nhân vật: mọi ô phải cùng một người).
- `outfit` ảnh sản phẩm: sai khi đổi màu nhóm, mất / thêm hoạ tiết, sai phom (suông thành ôm), sai chi tiết nhận diện (cổ, khuy, viền, túi).
- `outfit` người khác mặc: sai khi món đồ không giống, **hoặc mặt / tóc / dáng của người mặc trong ảnh đó lọt vào kết quả**.
- `prod` (sản phẩm): sai khi sai form, logo, màu, nhãn; bị che quá nửa; to / nhỏ phi lý so với người.
- `acc` (phụ kiện): sai khi thiếu, đeo sai chỗ / sai công năng, thiếu một chiếc của đôi, sai kích thước rõ rệt.
- `bg` (bối cảnh): sai khi không giống nơi chốn / tông sáng, hoặc người / chữ trong ảnh bối cảnh lọt vào.

## Dòng chung `n` = 0, `role` = `chung`

Sai khi: tay / ngón / mặt méo, người thừa, chữ hoặc logo lạ, watermark lớn, sai bố cục mẫu (bảng thiếu ô, nhãn lặp), sai tỉ lệ khung rõ rệt, hoặc chữ in khác chữ yêu cầu.

## Luật chấm

- Chỉ đánh sai lỗi **nhìn thấy được**. Chi tiết khuất hợp lý do góc nhìn không tính.
- `note` tiếng Việt, ngắn, nói lỗi cụ thể ("bông tai chỉ có một bên"); đúng thì ghi ngắn điều đã khớp.
- `fix`: 1–2 câu tiếng Anh thêm vào prompt để sửa lỗi nặng nhất khi tạo lại; đạt hết thì để rỗng.
- `pass` = true chỉ khi mọi dòng `ok` = true.

## Rubric chấm prompt (bước viết prompt, trước khi tạo ảnh)

Phần trên dùng khi xem ảnh kết quả. Khối dưới đây là rubric AI viết prompt tự chấm `scene` trước khi trả (code đọc khối `rubric`; code còn tự kiểm `roles`: thiếu số ảnh nào là bắt viết lại một lượt).

```rubric
Chấm `scene` (bản nháp của bạn) theo 6 tiêu chí, mỗi tiêu chí 0 (thiếu), 1 (có nhưng mơ hồ), 2 (đủ, cụ thể, đo được):
- roles: gọi đủ mọi ảnh bằng đúng số (`reference image N`), mỗi ảnh nói giữ / lấy gì đúng vai trò (nhân vật giữ mặt; người khác mặc chỉ lấy đồ; sản phẩm giữ form, logo; bối cảnh chỉ lấy nền và ánh sáng). Có người thì nói rõ người duy nhất.
- composition: chủ thể ở đâu trong khung và chiếm bao nhiêu, cỡ cảnh (close-up / medium / full-body), góc máy và tiêu cự (`35mm`, `85mm`, `eye level`), khoảng trống cho chữ nếu mẫu cần.
- lighting: nguồn sáng, hướng, độ mềm, nhiệt màu hoặc thời điểm, kèm chất liệu bề mặt chính (`matte leather`, `brushed cotton`, `frosted glass`).
- frame: bố cục hợp tỉ lệ khung được giao (9:16 dọc, 1:1 vuông, 4:5, 16:9 ngang) và vùng an toàn của mẫu (ô của bảng, 1/4 trên cho tiêu đề, 1/5 dưới bị thanh app che).
- consistency: không mâu thuẫn mô tả ảnh tham chiếu (màu, chất liệu, chữ in, số lượng), không thêm chữ / logo không ai yêu cầu, không yêu cầu trái nhau trong cùng prompt; có câu chống lỗi của mẫu (tay năm ngón, chữ đúng nguyên văn, không logo lạ).
- template: làm đúng mục đích và các yêu cầu bắt buộc của skill mẫu đã chọn (ví dụ ảnh bìa: chủ thể khoảng 2/3 khung, biểu cảm rõ, tương phản cao, đọc được ở cỡ nhỏ).
Có tiêu chí dưới 2: sửa `scene` cho đạt, chấm lại, ghi điều đã sửa vào `fixed`. Chỉ trả bản đã sửa.
```
