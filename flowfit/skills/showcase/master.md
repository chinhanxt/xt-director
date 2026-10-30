---
id: master
name: Ảnh gốc Khoe đồ nhanh
area: dao-dien
description: Khung prompt ảnh gốc 9:16 cho chế độ Khoe đồ nhanh (4 kiểu sửa tại chỗ, đổi bối cảnh, ghép đồ, ghép đồ + đổi bối cảnh). Dùng khi ảnh vào chưa khớp mẫu cầm máy che mặt / tạo dáng, hoặc cần đổi bối cảnh, ghép trang phục.
triggers: ảnh gốc khoe đồ, sửa tư thế cầm điện thoại, ghép đồ khoe đồ, đổi bối cảnh khoe đồ, showcase master image
inputs: ảnh đã mặc đồ hoặc ảnh nhân vật + 1–3 ảnh trang phục, mẫu (cam-may / tao-dang), đạo cụ, bối cảnh
outputs: một prompt tiếng Anh tạo ảnh gốc dọc 9:16, toàn thân, đúng tư thế mẫu
examples: ảnh chưa cầm điện thoại che mặt | ghép bộ đồ này vào người mẫu | đổi sang phòng ngủ rèm trắng
---
# Ảnh gốc Khoe đồ nhanh

Code (`showcase.py`) chọn một khối `variant-*` theo bảng quyết định, điền `{pose}`, `{background}`, `{negative}`,
`{outfit}` rồi đưa cho AI viết lại cho khớp ảnh thật (gọi đúng màu, chất liệu, chi tiết đồ nhìn thấy). Câu chữ dưới đây
lấy từ hai prompt chạy thật với AGY ngày 31/10 (sửa tại chỗ cầm điện thoại, ghép đồ) và template Flow, đã bỏ phần tên
cửa hàng: ảnh không có chữ, biển hiệu, logo.

## Luật viết

- Tiếng Anh, 80–220 từ, câu ngắn, mệnh lệnh rõ: KEEP, CHANGE, REPLACE, POSE, Do NOT.
- Gọi ảnh theo đúng số `ref-1`, `ref-2`… như danh sách ảnh code đưa.
- Tả đồ cụ thể: kiểu, màu, chất liệu, chi tiết (viền ren, tay phồng, hàng cúc, cạp váy, dây túi…), không khen.
- Ảnh chụp thật bằng điện thoại, ánh sáng nhà ở tự nhiên, không phải studio quảng cáo.
- Không thêm chữ, biển hiệu, tên cửa hàng, logo, gương thật.

## Kiểu ảnh

```variant-fix
Edit the photo (ref-1). KEEP EXACTLY: the same person (body shape, skin tone, hair, accessories), the exact same outfit (design, colors, fabric, every detail), the same background, the same lighting, the same camera angle and framing (full body, vertical 9:16).
CHANGE ONLY THE POSE: {pose}
{negative}
```

```variant-scene
Edit the photo (ref-1). KEEP EXACTLY: the same person (face, hair, body shape, skin tone) and the exact same outfit (design, colors, fabric, every detail).
CHANGE THE BACKGROUND: place her in {background}. Match the light on her body to the new room, natural shadows on the floor, full body, vertical 9:16.
POSE: {pose}
{negative}
```

```variant-swap
OUTFIT SWAP / VIRTUAL TRY-ON. ref-1 is the person, {outfit} the outfit.
KEEP from ref-1: the exact same person (face, hair, accessories, body shape, skin tone), the same background, lighting, camera angle and full-body vertical 9:16 framing.
REPLACE ONLY THE CLOTHING with the exact outfit from the outfit images: match design, fabric texture and colors perfectly, fitted naturally on her body.
POSE: {pose}
{negative}
```

```variant-swap-scene
OUTFIT SWAP / VIRTUAL TRY-ON. ref-1 is the person, {outfit} the outfit.
KEEP from ref-1: the exact same person (face, hair, body shape, skin tone).
REPLACE THE CLOTHING with the exact outfit from the outfit images: match design, fabric texture and colors perfectly, fitted naturally on her body.
CHANGE THE BACKGROUND: place her in {background}. Full body, vertical 9:16, natural light matching the room.
POSE: {pose}
{negative}
```

## Tư thế theo mẫu

```pose-phone
she stands facing the camera holding a modern black smartphone with her right hand directly in front of her face so the phone completely hides her face (TikTok outfit-check style, the back of the phone faces the camera). Her left arm hangs relaxed at her side. Both legs straight, standing firmly, feet about shoulder-width apart.
```

```pose-camera
she stands facing the camera holding a compact digital camera with both hands directly in front of her face, the lens pointing at the viewer, so the camera completely hides her face (TikTok outfit-check style). Both legs straight, standing firmly, feet about shoulder-width apart.
```

```pose-b
she stands facing the camera, full body, face visible and looking at the camera with a soft natural expression, arms relaxed at her sides or one hand resting on her hip. Both legs straight, standing firmly.
```

## Danh sách cấm (Flow)

```negative
Do NOT lift a leg, fold a leg, bend the knees backward, cross the legs, walk, change the outfit, its colors or clothing details, distort the body, blur, lower the quality, or add any text, sign, store name or logo. Photorealistic smartphone photo, natural indoor home light, sharp.
```
