---
id: edit
name: Sửa ảnh
area: tao-anh
description: Sửa nhanh một chi tiết trên ảnh nhân vật (màu áo, nền, tóc…), giữ nguyên người. Dùng khi chỉ cần chỉnh một điểm nhỏ bằng câu lệnh ngắn; hợp với AIDancing.
triggers: sửa ảnh, chỉnh ảnh, sửa chi tiết, đổi màu áo, đổi màu tóc, edit image, quick edit, retouch
inputs: ảnh nhân vật cần sửa (char) + câu lệnh sửa
outputs: một ảnh 9:16 đã sửa đúng chi tiết, giữ nguyên người
examples: đổi áo sang màu đỏ | sua toc thanh mau nau | bỏ cái cốc trên bàn đi
group: nguoi-mau
aspect: 9:16
needs: char:1
optional:
aidancing: EDIT_IMAGE
short: yes
---
# Sửa ảnh nhân vật (lệnh sửa ngắn)

## Mục đích

Một ảnh nhân vật, sửa đúng một hai chi tiết người dùng nói ở "Mô tả thêm"; mọi thứ khác giữ nguyên. Công cụ sửa ảnh (AIDancing, Muse, agy) hiểu lệnh ngắn tốt hơn đoạn tả dài.

## Cách viết `scene` (mẫu này khác các mẫu khác)

- **Tiếng Việt, 1–2 câu, 8–40 từ**, dạng lệnh: "Đổi … của nhân vật trong ảnh 1 thành …, giữ nguyên …".
- Luôn gọi "ảnh 1". Nói rõ **sửa gì** và **giữ gì** (khuôn mặt, tóc, dáng, nền, phần đồ không sửa).
- Không viết dòng "Reference image N = …", không tả ánh sáng / ống kính, không tỉ lệ khung (code không thêm gì vào lệnh này).
- Người dùng không ghi muốn sửa gì thì làm ảnh sạch hơn: "Làm nét và sáng ảnh 1 tự nhiên, giữ nguyên khuôn mặt, tóc, trang phục và nền."

## Vai trò từng ảnh tham chiếu

- Nhân vật (ảnh 1): giữ mặt, tóc, màu da, dáng; chỉ đổi đúng phần được yêu cầu.

## Khung prompt

```text
Đổi [chi tiết] của nhân vật trong ảnh 1 thành [mới], giữ nguyên khuôn mặt, tóc, dáng và [phần còn lại].
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Đổi màu áo sơ mi của nhân vật trong ảnh 1 thành màu xanh navy, giữ nguyên khuôn mặt, tóc, dáng và nền.
```

```text
Thay nền phía sau nhân vật trong ảnh 1 bằng phòng khách sáng màu kem, giữ nguyên người, trang phục và ánh sáng trên mặt.
```
