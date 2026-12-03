---
id: study
name: Study / Học tập
area: dao-dien
category: Giáo dục
description: Giải thích một ý nhỏ bằng một ví dụ nhìn thấy được, nhịp bình tĩnh; chỉ dùng nội dung người dùng cung cấp, không CTA bán hàng. Dùng khi làm video giải thích, dạy mẹo, chia sẻ kiến thức.
triggers: học tập, giải thích, dạy học, mẹo hay, kiến thức, bài học, tutorial, explainer, education
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: làm video giải thích công thức này cho dễ hiểu | day meo hoc tu vung tieng anh | clip chia sẻ kiến thức, không bán hàng
default_scenes: 3
allow_match_cut: true
---

# Skill: Study / Học tập (giải thích một ý)

Skill này **ưu tiên hơn các ví dụ bán hàng** trong sổ tay chung: không CTA giỏ hàng, không bịa sản phẩm, không thúc giục mua.

## Khi dùng
Brief là một ý kiến thức, mẹo, cách làm, từ vựng, công thức ngắn. Video ngắn chỉ dạy **một ý**; ý lớn thì chọn phần quan trọng nhất và nói rõ trong `purpose`.

## Lời hứa cảm xúc
"Xem xong mình hiểu ngay một điều, và nhớ được."

## Nguyên tắc nội dung
- Chỉ dùng kiến thức và nguồn người dùng cung cấp. Thiếu nội dung cụ thể thì giữ câu chung, không tự thêm số liệu, trích dẫn, định nghĩa chưa xác nhận.
- Không dựa vào chữ do máy tạo video vẽ (bảng, sổ, màn hình) để truyền công thức hay từ khoá; chữ để Hậu kỳ thêm. Vật minh hoạ là vật thật, cầm được.
- Không có ảnh sản phẩm là bình thường: người dẫn + đạo cụ trung tính (cốc, sổ trơn, quả táo, khối gỗ).

## Bối cảnh (chọn 1)
- **Góc học tập**: bàn gỗ sáng, đèn bàn ấm bật, sổ trơn mở trang trắng, cây nhỏ, cửa sổ ban ngày. `soft daylight plus a warm desk lamp`.
- **Bảng trắng trơn**: người dẫn đứng cạnh bảng trắng **không chữ**, chỉ tay vào vùng trống; Hậu kỳ sẽ đặt chữ. `bright even classroom light`.
- **Bếp/nơi thực hành**: khi ý cần làm bằng tay (mẹo bếp, gấp đồ).

## Khung hình theo nhịp
- Câu hỏi: `medium shot`, ngang mắt, người dẫn hơi lệch một bên để chừa chỗ cho chữ Hậu kỳ ở nửa kia.
- Minh hoạ: `medium close-up` về tay và đạo cụ nhờ người dẫn nâng vật lên; máy giữ trục.
- Điều cần nhớ: về `medium shot`, nhìn máy.

## Beat sheet
**2 cảnh**
1. Câu hỏi/mục tiêu + bắt đầu minh hoạ. Học: hôm nay biết gì.
2. Kết quả minh hoạ + câu cần nhớ. Học: ý chính.
**3 cảnh (mặc định)**
1. Câu hỏi gợi tò mò hoặc lỗi hay gặp. Học: vấn đề.
2. Minh hoạ bằng một hành động với đạo cụ. Học: cách làm/cách hiểu.
3. Nhắc lại điều cần nhớ một câu. Học: thứ mang về.
**4 cảnh**: chèn "ví dụ thứ hai" hoặc "cách sai và cách đúng" (match cut giữ nguyên khung, chỉ đổi trạng thái đạo cụ).

## Từ vựng chuyển động
- `looks up from the notebook to the camera with a curious expression`
- `holds up two cups side by side at chest height`
- `points gently at the blank area of the whiteboard`
- `folds the paper once, slowly, then shows the result`
- `nods once, calm and confident`
- Tránh: viết chữ lên bảng/sổ (máy vẽ chữ sai), lật nhiều trang, chỉ trỏ liên tục.

## Ngân hàng thoại
Hook
- «Bạn có biết vì sao điều này xảy ra không?»
- «Một mẹo nhỏ mà ít ai để ý nè.»
- «Lỗi này nhiều người mắc lắm á.»
- «Hiểu cái này trong một phút nha.»
- «Thử nghĩ xem, cái nào đúng?»
Thân
- «Nhìn hai cái này đặt cạnh nhau nè.»
- «Gấp lại như vầy là thấy liền.»
- «Bí quyết nằm ở bước đầu tiên.»
- «Chỉ cần đổi thứ tự là khác hẳn.»
- «Để ý chỗ này nha, quan trọng nhất.»
Điều cần nhớ
- «Nhớ nha, làm chậm mà đúng.»
- «Vậy là xong, đơn giản vậy thôi.»
- «Lần sau gặp lại nhớ thử nha.»
- «Lưu lại để ôn cho dễ nha.»
- «Bạn còn thắc mắc gì thì hỏi nha.»
Thay danh từ cho đúng nội dung người dùng đưa; giữ một câu trọn mỗi cảnh.

## Lỗi hay gặp và câu chặn
- Máy vẽ chữ lên bảng/sổ → `the whiteboard and notebook stay blank, no writing`.
- Đạo cụ đổi giữa cảnh → nêu số lượng và màu đạo cụ trong mọi cảnh.
- Người dẫn nói quá nhanh → giữ thoại ≤ 80% ngân sách.
- Minh hoạ rối → một đạo cụ chính, tối đa hai.
