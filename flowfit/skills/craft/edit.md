---
id: edit
name: Dựng và nối cảnh
area: dao-dien
load: always
description: Luật nối cảnh: end_state làm hợp đồng giữa hai clip, giữ liên tục người, sản phẩm, ánh sáng giữa các cảnh. Luôn nạp vào sổ tay đạo diễn khi viết storyboard nhiều cảnh.
triggers: nối cảnh, end_state, khung cuối, liên tục giữa các clip, chuyển cảnh mượt, continuity, scene transition
inputs: storyboard nhiều cảnh, end_state cảnh trước
outputs: end_state và câu mở video_prompt khớp nhau giữa các cảnh
examples: nối cảnh cho mượt | canh sau khop canh truoc | khung cuối đừng quay lưng
---
# Dựng và nối cảnh (bổ sung sổ tay, không lặp lại)

## `end_state` là hợp đồng giữa hai clip
- Viết bằng tiếng Anh, 1–2 câu, đủ 6 thứ: vị trí trong khung (`centred`, `slightly left`), cỡ cảnh, tư thế thân, vị trí hai tay, hướng nhìn, trạng thái sản phẩm (đang mặc/cầm ở đâu, nắp mở hay đóng).
- Câu mở `video_prompt` cảnh sau chép lại đúng các ý đó, không thêm vật mới xuất hiện từ hư không.
- Khung cuối tốt: đứng yên tương đối, mặt hướng máy, tay thả lỏng hoặc cầm sản phẩm ngang ngực. Khung cuối xấu: đang quay lưng, đang bước dở, tay che mặt, sản phẩm khuất, nhoè.

## Liên tục giữa các clip
- Hướng màn hình: người đi từ trái sang phải thì clip sau vẫn đi hướng đó; nhìn sang trái thì clip sau bắt đầu nhìn sang trái.
- Tay và đạo cụ: tay nào cầm sản phẩm ở cuối clip trước thì clip sau vẫn tay đó. Nắp đã mở thì vẫn mở. Tóc vén bên nào giữ bên đó.
- Ánh sáng và thời điểm không đổi; không đổi phòng, không đổi trang phục trong cảnh `continue`.
- Cỡ cảnh chỉ thay đổi bằng chuyển động máy chậm có trong prompt (push-in, tilt up), không nhảy cỡ cảnh giữa hai clip.

## `continue` và `match_cut`
- Mặc định `continue`: một cú máy liên tục chia nhiều đoạn.
- `match_cut` chỉ khi skill cho phép và có lý do nội dung (đổi đồ, đổi trạng thái sản phẩm). Clip mới vẫn nối từ snapshot nên **giữ y bố cục, tư thế, cỡ cảnh, phòng, ánh sáng** và chỉ đổi đúng một thứ. Vì không có ảnh kèm, phải tả lại sản phẩm mới đầy đủ theo `product_bible`.
- Clip trước một `match_cut` nên kết bằng động tác che khung nhẹ (giơ sản phẩm lên trước người, xoay nửa vòng) để chỗ đổi trông như chớp mắt.

## Khi sửa một cảnh theo góp ý
- Đổi đúng thứ bị chê, giữ nguyên phần còn lại và `end_state` để cảnh sau vẫn nối được.
- Lỗi lặp lại sau lần sửa trước: đổi cách tiếp cận, đừng nhấn mạnh thêm cùng một câu — đổi tư thế/cỡ cảnh để chi tiết lộ rõ, đưa chi tiết quan trọng lên đầu prompt, bỏ bớt hành động phụ.
