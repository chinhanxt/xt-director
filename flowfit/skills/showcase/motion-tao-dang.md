---
id: motion-tao-dang
name: Chuyển động tạo dáng từng góc
area: dao-dien
description: Luật viết N prompt chuyển động cho mẫu B tạo dáng từng góc, lộ mặt, người mẫu tự xoay, máy đứng yên. Dùng khi phân tích chuyển động Khoe đồ nhanh mẫu tạo dáng từng góc.
triggers: tạo dáng từng góc, xoay 360 khoe đồ, khoe lưng áo, model turn around, outfit pose angles
inputs: ảnh gốc 9:16 lộ mặt, số clip N, số giây mỗi clip
outputs: N prompt tiếng Anh theo nhịp giây, có Ending Pose, giữ đúng khuôn mặt ảnh gốc
examples: khoe váy xoay 360 rồi tạo dáng | mẫu tạo dáng nghiêng, sau lưng, chính diện
---
# Mẫu B · Tạo dáng từng góc

Theo luật chung `_motion.md`. Mặt lộ, biểu cảm nhẹ, giữ đúng khuôn mặt ảnh gốc. Máy quay đứng yên, người mẫu tự xoay.

## Từng clip

- Clip 1: xoay chậm 360° tại chỗ: chính diện, nghiêng, sau lưng, rồi về chính diện.
- Clip 2: dừng ở góc nghiêng 3/4, một tay chạm eo, khoe dáng đồ bên hông.
- Clip 3: quay hẳn ra sau, khoe lưng áo và quần hoặc váy, rồi ngoái lại nhìn máy.
- Clip 4: chính diện tạo dáng: vuốt tóc, chống hông.
- Clip 5: người bước lại gần máy (máy vẫn đứng yên) tới cỡ nửa người, tay chạm chi tiết ngực áo hoặc dây buộc.
- Clip 6 trở đi: lặp lại góc của clip 2–4 nhưng đổi động tác tay, không trùng clip trước.
- Ending Pose mọi clip: đứng chính diện giữa khung, gần đúng tư thế ảnh gốc (clip 5 lùi về chỗ cũ ở cuối clip).

## Prompt mẫu (chạy thật 31/10, sơ mi oversize xanh nhạt)

Clip 1:

> 8-second vertical outfit showcase clip, face visible, same woman as the attached image. Starting Pose (0:00-0:01): standing in the bedroom exactly as in the attached image, hands on hips, front view. Body Movement (0:01-0:07): she drops her hands and slowly turns in place a full 360 degrees: front, side profile, back view showing the back of the oversized light-blue shirt, other side, and back to front; feet step lightly in place, no walking forward. Ending Pose (0:07-0:08): facing the camera again, centered, relaxed smile.

Clip 3:

> 8-second vertical outfit showcase clip, face visible, same woman as the attached image. Starting Pose (0:00-0:01): standing front view exactly as in the attached image. Body Movement (0:01-0:05): she slowly turns around to show her back, the back of the oversized light-blue shirt and its rounded hem, holding the back view for a moment. Ending Pose (0:05-0:08): she looks back over her shoulder with a soft smile, then turns back to face the camera, centered.
