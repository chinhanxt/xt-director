---
id: frame
name: Khung đầu cho clip
group: video
aspect: 9:16
needs: char:1
optional: outfit:3, prod:2, bg:1
desc: Khung hình đầu tiên đúng bố cục cảnh, dùng làm ảnh tham chiếu gửi Muse khi Sản xuất.
---
# Khung đầu cho clip (ảnh mở cảnh gửi Muse)

Ảnh này là **khung số 0** của clip: Muse sẽ làm chuyển động từ đây. Nó phải giống ảnh chụp từ điện thoại, đúng bố cục cảnh, để clip nối mượt.

## Cách viết cảnh

- Tả đúng **khoảnh khắc trước hành động**: người đã vào vị trí, tay sẵn sàng (cầm sản phẩm ngang ngực, chuẩn bị mở hộp, chuẩn bị bước). Không chụp giữa cú nhảy, không mờ chuyển động.
- Bố cục 9:16: người ở giữa hoặc lệch 1/3, **chừa chỗ cho chuyển động** (hướng người sẽ đi, chỗ sản phẩm sẽ đưa lên).
- Mặt rõ, mắt mở, tay đủ ngón và không che mặt / sản phẩm.
- Kiểu ảnh điện thoại thật: `smartphone photo look, natural daylight, realistic skin texture`, không ánh sáng sân khấu, không ống kính tele quá mờ nền.
- Không chữ, không phụ đề, không logo lạ. Không người thứ hai.
- Mô tả của người dùng là nội dung cảnh (ví dụ "đứng ở bếp, cầm nồi chiên, sắp mở nắp").

## Prompt mẫu

```text
Vertical 9:16 opening frame for a short video, photorealistic smartphone photo look.
The person from reference image 1 [where: in a bright kitchen / on a sunny street], [shot size: medium shot / full body], [position in frame].
The moment just before the action: [she holds the product at chest height, about to open it / she is about to step toward the camera].
Leave room in the frame for the coming movement toward [direction].
Natural daylight from [direction], realistic skin texture, eyes open, hands natural and not covering the face or the product.
Sharp, no motion blur, no text, no other people.
```

## Lỗi hay gặp

- Ảnh đẹp như poster nhưng không nối được clip (người đứng sát mép, tay đã giơ lên hết).
- Chuyển động mờ, mắt nhắm.
