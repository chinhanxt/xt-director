---
id: frame
name: Khung đầu
area: tao-anh
description: Khung hình đầu tiên đúng bố cục cảnh, dùng làm ảnh tham chiếu gửi Muse khi Sản xuất. Dùng khi chuẩn bị cảnh mở cho clip video, không phải ảnh đăng bán.
triggers: khung đầu, khung hình đầu, ảnh mở cảnh, ảnh tham chiếu cảnh, first frame, start frame, keyframe
inputs: ảnh nhân vật (char), trang phục (outfit), sản phẩm (prod), bối cảnh (bg) tuỳ chọn
outputs: một ảnh 9:16 khung đầu của cảnh, làm tham chiếu cho Muse
examples: tạo khung đầu cho cảnh 2 | lam frame dau cho clip nay | ảnh mở cảnh em mẫu bước vào shop
group: video-qc
aspect: 9:16
needs: char:1
optional: outfit:3, prod:2, bg:1
---
# Khung đầu cho clip (ảnh mở cảnh gửi Muse)

## Mục đích

Ảnh này là **khung số 0** của clip: Muse làm chuyển động từ đây. Phải giống ảnh chụp từ điện thoại, đúng bố cục cảnh, tả **khoảnh khắc ngay trước hành động** để clip nối mượt.

## Bố cục và khung (9:16)

- Người ở giữa hoặc lệch 1/3, **chừa chỗ cho chuyển động** (hướng người sẽ đi, chỗ sản phẩm sẽ đưa lên).
- `medium shot` (đầu đến eo) cho cảnh cầm / mở sản phẩm, `full body` cho cảnh đi; máy ngang ngực, `26mm smartphone main camera` feel, không tele mờ nền quá.
- Người đã vào vị trí, tay sẵn sàng; không chụp giữa cú nhảy, không mờ chuyển động.

## Ánh sáng

- `natural daylight from a window / the sun at [direction]`, mềm, như quay điện thoại thật. Không ánh sáng sân khấu.

## Chất liệu bề mặt

- Da thật, vải đúng chất, bề mặt bối cảnh cụ thể (`white tiled kitchen counter`, `light oak floor`).

## Màu và tông

- Tự nhiên, cân bằng trắng trung tính, không filter mạnh; tông hợp bối cảnh người dùng tả.

## Vai trò từng ảnh tham chiếu

- Nhân vật: mặt, tóc, màu da, vóc dáng; người duy nhất.
- Trang phục / sản phẩm (nếu có): mặc / cầm đúng thiết kế, logo hướng máy.
- Bối cảnh (nếu có): nơi chốn, ánh sáng, tông; bỏ người và chữ.

## Câu chống lỗi

`sharp, no motion blur, eyes open, hands natural with five fingers and not covering the face or the product, no text, no subtitles, no other people`.

## Khung prompt

```text
Vertical 9:16 opening frame for a short video, photorealistic smartphone photo look.
The person from reference image 1 [where], [shot size], [position in frame], the only person.
The moment just before the action: [she holds the product at chest height, about to open it / about to step toward the camera].
Leave room in the frame for the coming movement toward [direction].
Natural daylight from [direction], realistic skin texture, eyes open, hands natural and not covering the face or the product.
26mm smartphone camera feel at chest height. Sharp, no motion blur, no text, no other people.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Vertical 9:16 opening frame for a short video, photorealistic smartphone photo look. The woman from reference image 1, keeping her face and long dark hair, wearing her lilac knit sweater, stands in a bright studio corner with a pale oak stool and a potted green plant, medium shot, slightly left of center, the only person. The moment just before the action: she holds a matte white ceramic mug in both hands at chest height, weight on her back foot, about to step toward the camera. Empty space on the right side of the frame for the coming movement. Soft daylight from a large window on the left, realistic skin texture, eyes open, natural hands. 26mm smartphone camera feel at chest height. Sharp, no motion blur, no text, no other people.
```

```text
Vertical 9:16 first frame, smartphone photo look. The man from reference image 1 at a white tiled kitchen counter, medium shot, centered, the black air fryer from reference image 2 in front of him, one hand on its handle about to pull the basket out. Room above the fryer for the basket to rise. Morning daylight from a window behind the camera, true colors, sharp, no text, no other people.
```
