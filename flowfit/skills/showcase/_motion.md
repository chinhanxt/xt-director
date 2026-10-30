# Luật chung prompt chuyển động Khoe đồ nhanh

Nạp kèm `motion-cam-may.md` hoặc `motion-tao-dang.md`. Lấy từ luật phân tích chuyển động của Flow, bỏ phần âm thanh.
Prompt mẫu trong hai file đó đã chạy thật trên Muse ngày 31/10 và ra clip giống video TikTok tham chiếu: bắt chước
đúng độ dài, cấu trúc, cách gọi chi tiết đồ (thay bằng đồ thật trong ảnh gốc).

## Luật

- Prompt tiếng Anh, 400–800 ký tự (tối đa 1500), một clip đúng `clipSec` giây, một người, một bộ đồ, một bối cảnh.
- Mở bằng "<clipSec>-second vertical outfit-check clip." (mẫu tạo dáng: "outfit showcase clip, face visible").
- Chia nhịp theo giây, mỗi mục ghi mốc ngay sau tên: `Starting Pose (0:00-0:01): ...`, `Body Movement (0:01-0:04): ...`
  tới hết clip; các mốc nối liền nhau, không chồng, không hở.
- Mỗi prompt có các mục, đúng tên:
  - Starting Pose: đứng đúng như ảnh đính kèm ("exactly as in the attached image").
  - Hand Actions: tay làm gì (gộp được thành "Hand Actions & Dress Interaction").
  - Body Movement: thân, hông, chân; nhỏ và chậm; ghi rõ "feet stay planted, no walking" khi không bước.
  - Dress Interaction: gọi đúng tên chi tiết đồ thấy trong ảnh (viền ren, nơ cổ, dây rút, cạp quần, hàng cúc, túi ngực…).
  - Ending Pose: quay về giữa khung, gần tư thế bắt đầu, để hòa tan sang clip sau mượt.
- Code tự thêm cuối mọi prompt, không viết lại: "Camera Behavior: static, locked-off, eye-level, no zoom, no pan.",
  "Audio: silent video, no music, no dialogue, no voice." và câu khung đầu (ảnh đính kèm là khung đầu).
- Không chữ, không phụ đề, không đổi đồ, không đổi phòng, không thêm người.
- Mỗi clip một nhóm động tác riêng, không lặp clip khác.
