---
id: swap
name: Đổi đồ
area: tao-anh
description: Mặc bộ đồ ở ảnh 2 cho nhân vật ở ảnh 1, giữ mặt, dáng, nền. Dùng khi chỉ muốn thay quần áo trên ảnh có sẵn; hợp với AIDancing.
triggers: đổi đồ, thay đồ, thay quần áo, mặc đồ ảnh kia, outfit swap, clothes swap, virtual try-on
inputs: ảnh nhân vật (char), ảnh bộ đồ cần mặc (outfit)
outputs: một ảnh 9:16 nhân vật cũ mặc bộ đồ mới, giữ dáng và nền
examples: thay bộ này cho em mẫu | doi do anh 2 sang anh 1 | giữ nguyên dáng, chỉ đổi áo thành áo khoác
group: nguoi-mau
aspect: 9:16
needs: char:1, outfit:1
optional:
aidancing: OUTFIT_SWAP
short: yes
---
# Đổi trang phục (lệnh sửa ngắn)

## Mục đích

Ảnh 1 là người, ảnh 2 là trang phục (ảnh sản phẩm hoặc người khác đang mặc). Thay đồ trên người ở ảnh 1 bằng đúng bộ ở ảnh 2; người, dáng, nền giữ nguyên.

## Cách viết `scene` (mẫu này khác các mẫu khác)

- **Tiếng Việt, 1–2 câu, 8–40 từ**, dạng lệnh. Gọi "ảnh 1" (người) và "ảnh 2" (trang phục).
- Câu gốc công cụ hiểu tốt: "Thay thế trang phục của nhân vật trong ảnh 1 bằng trang phục trong ảnh 2". Thêm ngắn tên món đồ (theo mô tả ảnh 2) và phần giữ nguyên.
- Ảnh 2 có người khác mặc: thêm "chỉ lấy trang phục, không lấy người trong ảnh 2".
- Không viết dòng "Reference image N = …", không tả ánh sáng / ống kính, không tỉ lệ khung.

## Vai trò từng ảnh tham chiếu

- Nhân vật (ảnh 1): mặt, tóc, màu da, dáng, nền.
- Trang phục (ảnh 2): đúng kiểu, màu, chất liệu, chi tiết (cổ, túi, cúc).

## Khung prompt

```text
Thay thế trang phục của nhân vật trong ảnh 1 bằng [món đồ] trong ảnh 2, giữ nguyên khuôn mặt, tóc, dáng và nền.
```

## Ví dụ prompt hay (học cách viết, không chép)

```text
Thay thế trang phục của nhân vật trong ảnh 1 bằng chiếc áo sơ mi oxford xanh nhạt có túi ngực trong ảnh 2, giữ nguyên khuôn mặt, tóc, dáng, quần và nền.
```
