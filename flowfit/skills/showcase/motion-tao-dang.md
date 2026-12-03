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

Theo mục "Nhiều chuyển động" của `_motion.md`: lúc xoay thì tay vẫn chạm đồ hoặc tạo dáng, lúc tạo dáng thì thân vẫn xoay
hoặc dồn trọng tâm, không nhịp nào chỉ đứng.

- Clip 1: xoay dứt khoát 360° tại chỗ: chính diện, nghiêng, sau lưng, rồi về chính diện; tay vuốt tóc hoặc vuốt vạt
  áo trong lúc xoay.
- Clip 2: quay hẳn ra sau, khoe lưng áo và quần hoặc váy, tay chạm hoặc kéo chi tiết sau lưng, rồi ngoái lại nhìn máy
  và xoay về.
- Clip 3: chính diện tạo dáng: chống hông, vuốt tóc, tay chạm chi tiết đồ (ngực áo, dây buộc, hàng cúc), đổi dáng 2–3
  lần liền nhau.
- Clip 4: xoay sang góc nghiêng 3/4, một tay chạm eo, nghiêng hông khoe dáng đồ bên hông, rồi xoay sang 3/4 phía kia.
- Clip 5: người bước lại gần máy (máy vẫn đứng yên) tới cỡ nửa người, tay chạm chi tiết ngực áo hoặc dây buộc, rồi lùi
  về chỗ cũ.
- Clip 6 trở đi: lặp lại góc của clip 2–4 nhưng đổi động tác tay, không trùng clip trước.
- Ending Pose mọi clip: xoay hoặc bước về chính diện giữa khung, gần đúng tư thế ảnh gốc, vẫn chuyển động nhẹ tới giây
  cuối (clip 5 lùi về chỗ cũ ở cuối clip).

## Prompt mẫu (dựa trên prompt chạy thật 31/10, sơ mi oversize xanh nhạt; nhịp clip 6 giây)

Mốc giây dưới đây của clip 6 giây; job khác độ dài thì theo đúng nhịp NHIỆM VỤ ghi.

Clip 1:

> <clipSec>-second vertical outfit showcase clip, face visible, same woman as the attached image. Starting Pose (0:00-0:01): exactly as in the attached image in the bedroom, hands on hips, already dropping her hands to turn. Body Movement (0:01-0:04): she spins briskly a full 360 degrees in place: side profile, back view of the oversized light-blue shirt, other side, front, her right hand brushing the shirt hem as she turns. Ending Pose (0:04-0:06): she lands facing the camera, centered, tucks her hair behind one ear and shifts her weight with a relaxed smile.

Clip 2:

> <clipSec>-second vertical outfit showcase clip, face visible, same woman as the attached image. Starting Pose (0:00-0:01): front view exactly as in the attached image, already starting to turn. Body Movement (0:01-0:04): she turns around quickly to show the back of the oversized light-blue shirt, both hands tugging the rounded hem down, then sways her hips side to side. Ending Pose (0:04-0:06): she glances back over her shoulder with a soft smile and turns back to face the camera, hands sliding to her hips, centered.
