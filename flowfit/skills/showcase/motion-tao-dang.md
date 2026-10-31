---
id: motion-tao-dang
name: Chuyển động tạo dáng từng góc
area: dao-dien
description: Luật viết N prompt chuyển động cho mẫu B tạo dáng từng góc, lộ mặt, người mẫu tự xoay, máy đứng yên. Dùng khi phân tích chuyển động Khoe đồ nhanh mẫu tạo dáng từng góc.
triggers: tạo dáng từng góc, xoay 360 khoe đồ, khoe lưng áo, model turn around, outfit pose angles
inputs: ảnh gốc 9:16 lộ mặt, số clip N, số giây mỗi clip
outputs: N prompt tiếng Anh theo nhịp giây (đúng số giây mỗi clip), có Ending Pose, giữ đúng khuôn mặt ảnh gốc
examples: khoe váy xoay 360 rồi tạo dáng | mẫu tạo dáng nghiêng, sau lưng, chính diện
---
# Mẫu B · Tạo dáng từng góc

Theo luật chung `_motion.md`. Mặt lộ, biểu cảm nhẹ, giữ đúng khuôn mặt ảnh gốc. Máy quay đứng yên, người mẫu tự xoay.

## Từng clip

- Clip 1: xoay dứt khoát 360° tại chỗ: chính diện, nghiêng, sau lưng, rồi về chính diện.
- Clip 2: quay hẳn ra sau, khoe lưng áo và quần hoặc váy, rồi ngoái lại nhìn máy.
- Clip 3: chính diện tạo dáng: chống hông hoặc vuốt tóc, tay chạm chi tiết đồ (ngực áo, dây buộc, hàng cúc).
- Clip 4: dừng ở góc nghiêng 3/4, một tay chạm eo, khoe dáng đồ bên hông.
- Clip 5: người bước lại gần máy (máy vẫn đứng yên) tới cỡ nửa người, tay chạm chi tiết ngực áo hoặc dây buộc.
- Clip 6 trở đi: lặp lại góc của clip 2–4 nhưng đổi động tác tay, không trùng clip trước.
- Ending Pose mọi clip: đứng chính diện giữa khung, gần đúng tư thế ảnh gốc (clip 5 lùi về chỗ cũ ở cuối clip).

## Prompt mẫu (theo prompt chạy thật 31/10, sơ mi oversize xanh nhạt; nhịp clip 6 giây)

Mốc giây dưới đây của clip 6 giây; job khác độ dài thì theo đúng nhịp NHIỆM VỤ ghi.

Clip 1:

> <clipSec>-second vertical outfit showcase clip, face visible, same woman as the attached image. Starting Pose (0:00-0:01): standing in the bedroom exactly as in the attached image, hands on hips, front view. Body Movement (0:01-0:04): she drops her hands and turns briskly in place a full 360 degrees: front, side profile, back view showing the back of the oversized light-blue shirt, other side, and back to front; feet step lightly in place, no walking forward. Ending Pose (0:04-0:06): facing the camera again, centered, relaxed smile.

Clip 2:

> <clipSec>-second vertical outfit showcase clip, face visible, same woman as the attached image. Starting Pose (0:00-0:01): standing front view exactly as in the attached image. Body Movement (0:01-0:04): she turns around quickly to show her back, the back of the oversized light-blue shirt and its rounded hem, holding the back view for a beat. Ending Pose (0:04-0:06): she looks back over her shoulder with a soft smile, then turns back to face the camera, centered.
