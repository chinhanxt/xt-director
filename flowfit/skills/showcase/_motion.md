# Luật chung prompt chuyển động Khoe đồ nhanh

Nạp kèm `motion-cam-may.md` hoặc `motion-tao-dang.md`. Lấy từ luật phân tích chuyển động của Flow, bỏ phần âm thanh.
Prompt mẫu trong hai file đó đã chạy thật trên Muse ngày 31/10 và ra clip giống video TikTok tham chiếu: bắt chước
đúng độ dài, cấu trúc, cách gọi chi tiết đồ (thay bằng đồ thật trong ảnh gốc).

## Luật

- Prompt tiếng Anh, 400–800 ký tự (tối đa 1500), một clip đúng <clipSec> giây, một người, một bộ đồ, một bối cảnh.
- Mở bằng "<clipSec>-second vertical outfit-check clip." (mẫu tạo dáng: "<clipSec>-second vertical outfit showcase
  clip, face visible"). Số giây luôn bằng độ dài clip của job, không chép số giây từ chỗ khác.
- Chia nhịp theo giây, mỗi mục ghi mốc ngay sau tên, các mốc nối liền nhau, không chồng, không hở, không vượt quá
  <clipSec> giây. Clip 5–6 giây chỉ 3 nhịp: `Starting Pose (0:00-0:01)`, một nhịp động tác
  (`0:01-0:04` với clip 6 giây, `0:01-0:03` với clip 5 giây), `Ending Pose` 2 giây cuối. Clip dài hơn thêm một nhịp
  động tác. Đúng nhịp NHIỆM VỤ ghi.
- Video review TikTok chỉ 15–20 giây: động tác dứt khoát, nhanh gọn, có lực (bước nhanh, xoay dứt khoát), không lề mề,
  không đứng chờ.
- Mỗi prompt có các mục, đúng tên:
  - Starting Pose: đứng đúng như ảnh đính kèm ("exactly as in the attached image").
  - Hand Actions: tay làm gì (gộp được thành "Hand Actions & Dress Interaction").
  - Body Movement: thân, hông, chân; gọn và dứt khoát; ghi rõ "feet stay planted, no walking" khi không bước.
  - Dress Interaction: gọi đúng tên chi tiết đồ thấy trong ảnh (viền ren, nơ cổ, dây rút, cạp quần, hàng cúc, túi ngực…).
  - Ending Pose: quay về giữa khung, gần tư thế bắt đầu, để hòa tan sang clip sau mượt.
- Code tự thêm cuối mọi prompt, không viết lại: "Camera Behavior: static, locked-off, eye-level, no zoom, no pan.",
  "Audio: silent video, no music, no dialogue, no voice." và câu khung đầu (ảnh đính kèm là khung đầu).
- Không chữ, không phụ đề, không đổi đồ, không đổi phòng, không thêm người.
- Mỗi clip một nhóm động tác riêng, không lặp clip khác.
