# Bộ skill tạo ảnh (`flowfit/skills/image/`)

Dùng cho dịch vụ tạo ảnh bằng agy (`flowfit/image_gen.py`, API `/api/images/*`). Sửa file ở đây là đổi prompt thật ngay lần gọi sau, không cần khởi động lại.

| File | Vai trò |
|---|---|
| `_base.md` | luật chung, câu gọi vai trò (`roles`, `roles-vi`), luật cuối prompt (`rules`), chế độ nhạy cảm, định dạng AI trả |
| `_check.md` | tiêu chí tự kiểm sau mỗi ảnh |
| 13 file mẫu | front matter `id, name, group, aspect, needs, desc` + cách viết cảnh + prompt mẫu tiếng Anh + lỗi hay gặp |

## 13 mẫu

| id | Tên | Nhóm | Tỉ lệ | Bắt buộc |
|---|---|---|---|---|
| combo | Kết hợp nhiều ảnh | video | 9:16 | char |
| sheet | Bảng nhân vật nhiều góc | video | 16:9 | char |
| look | Người mẫu mặc sản phẩm | video | 4:5 | char, outfit |
| thumb | Ảnh bìa video | video | 9:16 | char, prod |
| frame | Khung đầu cho clip | video | 9:16 | char |
| bg | Bối cảnh mới | video | 9:16 | char, bg |
| psheet | Bảng sản phẩm nhiều góc | san-pham | 16:9 | prod |
| studio | Ảnh sản phẩm studio | san-pham | 1:1 | prod |
| flat | Flat lay | san-pham | 4:5 | outfit, acc |
| detail | Cận chất liệu / chi tiết | san-pham | 1:1 | prod |
| poster | Poster bán hàng | quang-cao | 4:5 | prod |
| banner | Banner khuyến mãi | quang-cao | 16:9 | prod |
| info | Infographic tính năng | quang-cao | 1:1 | prod |

`banner` và `info` là 2 mẫu lấy cảm hứng từ awesome-gpt-image-2 ("Product Commerce Visual", "Infographic Engine").

Vai trò ảnh: `char` nhân vật · `outfit` trang phục (`mode`: `product` ảnh đồ / `worn` người khác mặc) · `prod` sản phẩm · `acc` phụ kiện · `bg` bối cảnh / phong cách.

Tự chọn mẫu khi không gửi `template`: có ≥ 2 vai trò và có nhân vật thì `combo`; chỉ nhân vật thì `sheet`; có sản phẩm thì `studio`; trang phục + phụ kiện thì `flat`.

## Nguồn và license

Cấu trúc prompt (khối giữ danh tính đặt trước danh sách ô, khoá số mô-đun, "chất liệu và ánh sáng là linh hồn", chữ nguyên văn trong ngoặc kép, không dán kín khuyến mãi) được chắt lọc và viết lại từ:

- awesome-gpt-image-2 — https://github.com/freestylefly/awesome-gpt-image-2 (`docs/templates.md`, `data/style-library.json`, `agents/skills/gpt-image-2-style-library`, một số ca trong `data/cases.json` như #535 lookbook cùng gương mặt, #512 / #439 bảng nhân vật).
- License MIT, Copyright (c) 2026 freestylefly:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

Không chép nguyên văn ca nào; dữ liệu `cases.json` (1,3 MB) không đưa vào repo.
