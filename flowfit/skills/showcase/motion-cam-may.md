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

Theo mục "Nhiều chuyển động" của `_motion.md`: tay kia luôn làm gì đó, thân luôn xoay hoặc đổi dáng, không nhịp nào chỉ
đứng. Xoay 3/4 hoặc nghiêng sang bên được, máy vẫn che mặt.

- Clip 1: đứng vào vị trí như ảnh gốc, rồi bước nhanh 2–3 bước về phía máy quay, vừa bước vừa vuốt thân áo, tới cỡ
  trung thì dồn trọng tâm sang một chân, xoay hông 3/4 khoe dáng rồi về giữa.
- Clip 2…N: chân gần như tại chỗ (xoay gót, dồn trọng tâm, nhún nhẹ được; không đi lại). Mỗi clip một nhóm, không lặp:
  - Clip 2: tay chạm chi tiết đồ: véo, kéo tay áo, cổ áo, nơ, hàng cúc, kèm xoay thân 3/4 sang trái rồi phải.
  - Clip 3: tạo dáng: chống hông, nghiêng hông, xoay hẳn sang bên khoe dáng nghiêng, tay vuốt vạt áo khi xoay về.
  - Clip 4: vuốt dọc thân áo, chỉnh vạt, kéo nhẹ cạp váy, kèm dồn trọng tâm qua lại và một bước nhỏ sang bên.
  - Clip 5: vuốt tóc, chạm cạp quần hoặc cạp váy, rồi xoay nhanh một vòng tại chỗ (máy vẫn che mặt).
  - Clip 6 trở đi: giơ chữ V, kéo nhẹ vạt áo, xoay 3/4 hai phía, không trùng clip trước.
- Ending Pose mọi clip: xoay về chính diện giữa khung, máy vẫn che mặt, tay kia buông xuống trong lúc vẫn chuyển động
  nhẹ (dồn trọng tâm), gần đúng tư thế ảnh gốc.

## Prompt mẫu (dựa trên prompt chạy thật 31/10, bộ đồ camisole xám + quần short xám; nhịp clip 6 giây)

Mốc giây dưới đây của clip 6 giây; job khác độ dài thì theo đúng nhịp NHIỆM VỤ ghi.

Clip 1:

> <clipSec>-second vertical outfit-check clip. Starting Pose (0:00-0:01): exactly as in the attached image in the bedroom, right hand holds the black smartphone over the face, and she immediately steps forward. Body Movement (0:01-0:04): two quick steps toward the camera while her left hand smooths down the gray camisole, then she shifts her weight to one hip and turns 3/4 to show the side of the gray dolphin shorts. Ending Pose (0:04-0:06): she swivels back to center, left hand dropping to her side, phone still covering the face.

Clip 2:

> <clipSec>-second vertical outfit-check clip. Starting Pose (0:00-0:01): exactly as in the attached image, phone in the right hand fully covering the face, left hand already rising. Hand Actions & Dress Interaction (0:01-0:04): feet stay planted, no walking; she pinches the lace trim and tugs the black ribbon bow at the camisole neckline while turning 3/4 to the left, then to the right, smoothing the fabric over the waist. Ending Pose (0:04-0:06): she turns back to center, weight shifting, hand dropping, phone still covering the face.
