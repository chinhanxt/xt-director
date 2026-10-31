---
id: motion-cam-may
name: Chuyển động cầm máy che mặt
area: dao-dien
description: Luật viết N prompt chuyển động cho mẫu A cầm điện thoại hoặc máy ảnh che mặt (kiểu chụp gương TikTok, máy đứng yên). Dùng khi phân tích chuyển động Khoe đồ nhanh mẫu cầm máy che mặt.
triggers: cầm điện thoại che mặt, cầm máy ảnh che mặt, outfit check che mặt, phone covering face, mirror selfie pose
inputs: ảnh gốc 9:16, số clip N, số giây mỗi clip, đạo cụ (phone / camera)
outputs: N prompt tiếng Anh theo nhịp giây (đúng số giây mỗi clip), có Ending Pose, mặt luôn bị che
examples: khoe váy cầm điện thoại che mặt 5 clip | mẫu cầm máy ảnh che mặt khoe áo
---
# Mẫu A · Cầm máy che mặt

Theo luật chung `_motion.md`. Đạo cụ là điện thoại (smartphone) hoặc máy ảnh compact, giơ trước mặt, giả kiểu chụp
gương nhưng không có gương thật.

## Luật cứng (nhắc ở đầu và cuối mỗi prompt)

"Phone/camera stays locked in front of the face, face 100% hidden at all times."
Đổi chữ Phone/camera thành đúng đạo cụ của job. Tay cầm máy không rời khỏi mặt trong cả clip; mục nào cũng nhắc
"phone (still) covering the face".

## Từng clip

- Clip 1: đứng vào vị trí như ảnh gốc, rồi bước nhanh 2–3 bước về phía máy quay, dừng ở cỡ trung và đứng yên.
- Clip 2…N: KHÔNG bước, hai chân đứng yên tại chỗ. Mỗi clip một nhóm động tác của tay còn lại, không lặp:
  - Clip 2: tay chạm chi tiết đồ: véo, khoe tay áo, cổ áo, nơ, hàng cúc.
  - Clip 3: tạo dáng: chống hông, xoay nhẹ thân trái-phải khoe dáng.
  - Clip 4: vuốt dọc thân áo, chỉnh vạt.
  - Clip 5: vuốt tóc, chạm cạp quần hoặc cạp váy.
  - Clip 6 trở đi: giơ chữ V, kéo nhẹ vạt áo.
- Ending Pose mọi clip: đứng chính diện giữa khung, máy vẫn che mặt, tay kia buông, gần đúng tư thế ảnh gốc.

## Prompt mẫu (theo prompt chạy thật 31/10, bộ đồ camisole xám + quần short xám; nhịp clip 6 giây)

Mốc giây dưới đây của clip 6 giây; job khác độ dài thì theo đúng nhịp NHIỆM VỤ ghi.

Clip 1:

> <clipSec>-second vertical outfit-check clip. Starting Pose (0:00-0:01): standing in the bedroom exactly as in the attached image, right hand holds the black smartphone in front of the face, fully hiding it, left arm relaxed. Body Movement (0:01-0:04): she takes two quick, confident steps toward the camera, the gray camisole and gray dolphin shorts swinging with each step, phone stays locked over the face. Ending Pose (0:04-0:06): she stops in a slightly closer full-body framing, weight on one leg, left hand resting at her side, phone still covering the face.

Clip 2:

> <clipSec>-second vertical outfit-check clip. Starting Pose (0:00-0:01): standing still exactly as in the attached image, phone in the right hand fully covering the face. Hand Actions & Dress Interaction (0:01-0:04): feet stay planted, no walking; left hand rises briskly to touch the lace trim and the black ribbon bow at the neckline of the gray camisole, then smooths the fabric down over the waist. Ending Pose (0:04-0:06): left hand drops naturally to the side, standing centered, phone still covering the face.
