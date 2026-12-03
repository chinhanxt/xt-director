# Luật chung prompt chuyển động Khoe đồ nhanh

Nạp kèm `motion-cam-may.md` hoặc `motion-tao-dang.md`. Lấy từ luật phân tích chuyển động của Flow, bỏ phần âm thanh.
Prompt mẫu trong hai file đó dựa trên prompt đã chạy thật trên Muse ngày 31/10 (ra clip giống video TikTok tham chiếu),
sửa theo #227 cho nhiều chuyển động hơn: bắt chước đúng độ dài, cấu trúc, nhịp chuyển động liên tục, cách gọi chi tiết
đồ (thay bằng đồ thật trong ảnh gốc).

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

## Nhiều chuyển động (#227, người dùng: "ưu tiên nhiều chuyển động, hạn chế để nhân vật đứng yên")

- Nhịp nào cũng có chuyển động thấy rõ. KHÔNG có nhịp nào cô ấy chỉ đứng: không viết "stands still", "holds still",
  "stays still", "motionless", "holds the pose", "for a beat" (code từ chối nhịp đứng yên dài quá 1 giây).
- Starting Pose chỉ 0,5–1 giây: khung đầu đúng như ảnh đính kèm và đã bắt đầu chuyển sang động tác ("and immediately
  starts to…"), không đứng chờ.
- Mỗi clip kết hợp ít nhất HAI trong ba nhóm:
  - Tay chạm đồ: chạm, vuốt, véo, kéo, phủi, nắm từng phần đồ, gọi đúng tên chi tiết thấy trong ảnh (viền ren, nơ cổ,
    tay phồng, hàng cúc, cạp váy, vạt áo, dây túi…).
  - Xoay người: xoay 3/4, nghiêng hẳn sang bên, quay lưng, xoay trọn một vòng.
  - Đổi dáng: chống hông, dồn trọng tâm sang một chân, vuốt tóc, giơ chữ V, bước nhẹ một bước, nghiêng hông.
- Chuyển động liền mạch suốt clip, động tác này nối thẳng sang động tác kia (dùng "then", "while", "flowing into"),
  nhịp nhanh kiểu TikTok.
- Ending Pose về gần giữa khung, gần tư thế bắt đầu, nhưng đi tới bằng chuyển động (xoay về, buông tay, dồn trọng tâm
  về giữa) và vẫn còn chuyển động nhẹ tới giây cuối, không đứng giữ lâu.
- Máy quay vẫn đứng yên tuyệt đối: chỉ người chuyển động.
- Mỗi prompt có các mục, đúng tên:
  - Starting Pose: đúng như ảnh đính kèm ("exactly as in the attached image"), đã bắt đầu chuyển động.
  - Hand Actions: tay làm gì (gộp được thành "Hand Actions & Dress Interaction").
  - Body Movement: thân, hông, chân; gọn và dứt khoát; ghi rõ "feet stay planted, no walking" khi không bước.
  - Dress Interaction: gọi đúng tên chi tiết đồ thấy trong ảnh (viền ren, nơ cổ, dây rút, cạp quần, hàng cúc, túi ngực…).
  - Ending Pose: quay về giữa khung, gần tư thế bắt đầu, tới đó bằng chuyển động, để hòa tan sang clip sau mượt.
- Code tự thêm cuối mọi prompt, không viết lại: "Camera Behavior: static, locked-off, eye-level, no zoom, no pan.",
  "Audio: silent video, no music, no dialogue, no voice." và câu khung đầu (ảnh đính kèm là khung đầu).
- Không chữ, không phụ đề, không đổi đồ, không đổi phòng, không thêm người.
- Mỗi clip một nhóm động tác riêng, không lặp clip khác.
