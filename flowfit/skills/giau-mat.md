---
id: giau-mat
name: KOC giấu mặt
area: dao-dien
category: Thời trang
description: Không lộ mặt — selfie gương điện thoại che mặt, hoặc khung từ cằm trở xuống. Hợp shop không có người mẫu, khoe đồ trên người thật.
triggers: giấu mặt, không lộ mặt, che mặt, quay gương, selfie gương, quay từ cằm xuống, không có người mẫu, faceless, mirror selfie, hide face
inputs: brief người dùng + ảnh sản phẩm (và ảnh người mẫu nếu có)
outputs: storyboard các cảnh theo chủ đề: purpose, video_prompt, end_state, lời thoại
examples: không lộ mặt quay gương khoe cái áo này | koc giau mat, quay tu cam tro xuong | shop ko co mau, selfie guong che mat thoi
default_scenes: 3
allow_match_cut: false
---

# Skill: KOC giấu mặt (faceless)

## Khi dùng
Shop không muốn lộ danh tính người mẫu, hoặc muốn người xem tập trung 100% vào trang phục. Hợp quần áo, túi, giày, phụ kiện đeo trên người.

## Lời hứa cảm xúc
"Không cần biết ai mặc — nhìn bộ đồ là muốn có."

## Quy tắc tuyệt đối
- **Mặt không xuất hiện ở bất kỳ khung nào**, kể cả khi xoay. Mọi `video_prompt` có câu `her face is never visible` + cách che.
- Ảnh người mẫu (nếu có) chỉ lấy **dáng người, màu da, tóc**. Cảnh 1: `the body shape, skin tone and hair of the person in the attached model photo (reference image 1)`; cảnh sau tả lại dáng/da/tóc, không nhắc ảnh.
- `dialogue` rỗng mọi cảnh; `video_prompt` ghi `She does not speak`.
- Chọn một kiểu quay và giữ suốt video.

## Kiểu quay (chọn 1)
- **A. Selfie gương (mặc định)**: đứng trước gương đứng lớn, cầm điện thoại ngang mặt bằng một tay, điện thoại che kín mặt; ta thấy hình phản chiếu toàn thân. `mirror selfie, the phone held in front of her face hides it completely`.
- **B. Cằm trở xuống**: máy ngang ngực, mép trên khung cắt ngay dưới cằm, thấy từ cổ tới đầu gối hoặc bàn chân. `framed from just below the chin down to the knees; the camera never tilts up`.

## Bối cảnh (chọn 1)
- Phòng ngủ sáng, gương đứng viền gỗ, rèm trắng, sàn gỗ sáng, ánh cửa sổ dịu.
- Phòng thay đồ/góc tủ đồ: gương lớn, đèn trần trắng ấm, vài móc đồ trung tính.
- Thang máy gương hoặc hành lang sáng (chỉ kiểu A, khi brief muốn "đi chơi").

## Khung hình theo nhịp
- Kiểu A: hình phản chiếu toàn thân chiếm phần lớn khung; điện thoại và tay ở nửa trên.
- Kiểu B: `medium shot` từ cằm xuống; khi khoe chi tiết thì người bước gần máy, không tilt.

## Beat sheet
**2 cảnh**
1. Tạo dáng khoe tổng thể, dồn trọng tâm một chân. Học: phom và màu.
2. Xoay nửa vòng khoe bên hông/sau rồi chạm chi tiết. Học: phom sau lưng, chất vải.
**3 cảnh (mặc định)**
1. Đứng tạo dáng, hông nghiêng nhẹ. Học: tổng thể.
2. Xoay nửa vòng chậm rồi quay lại, vải chuyển động. Học: bên hông, sau lưng.
3. Tay còn lại vuốt eo/tà/cổ áo, kết bằng tư thế tự tin. Học: chất vải, chi tiết.
**4 cảnh**: thêm cảnh bước hai ba bước trước gương (A) hoặc ngồi nhẹ lên mép giường (B) để thấy độ rủ khi ngồi/đi.

## Từ vựng chuyển động
- `shifts her weight to one leg, hip slightly tilted, outfit-check pose`
- `slow half-turn to show the side and back, then turns back to the mirror`
- `smooths the fabric at her waist with her free hand`
- Kiểu A: `the phone stays in front of her face for the whole shot`
- Kiểu B: `the frame stays cropped below the chin the whole time`
- Tránh: hạ điện thoại, nghiêng đầu ra khỏi điện thoại, máy tilt lên, quay lưng lâu.

## Ngân hàng thoại
Không có — skill này luôn không thoại. Sức nặng nằm ở hình: tư thế, vải chuyển động, chi tiết. `caption` gánh phần lời: nêu tình huống mặc và mời xem giỏ hàng.

## Lỗi hay gặp và câu chặn
- Máy tự vẽ mặt khi xoay → nhắc lại cuối prompt `her face stays hidden behind the phone` (A) hoặc `the face never enters the frame` (B).
- Gương phản chiếu hai người hoặc sai hướng → `a single person, one mirror reflection, consistent with her pose`.
- Điện thoại có logo lạ, ốp màu lạ → `a plain phone with a plain light case`.
- Tay cầm điện thoại biến dạng → `one relaxed hand holds the phone, natural fingers`.
- Tóc rủ che sản phẩm → `hair tucked behind her shoulders`.
