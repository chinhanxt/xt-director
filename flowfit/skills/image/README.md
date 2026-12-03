# Bộ skill tạo ảnh (`flowfit/skills/image/`)

Dùng cho dịch vụ tạo ảnh bằng agy (`flowfit/image_gen.py`, API `/api/images/*`). Sửa file ở đây là đổi prompt thật ngay lần gọi sau, không cần khởi động lại.

| File | Vai trò |
|---|---|
| `_base.md` | luật chung, câu gọi vai trò (`roles`, `roles-vi`), lời dặn mô tả ảnh theo vai trò (`describe`), luật cuối prompt (`rules`), chế độ nhạy cảm, định dạng AI trả |
| `_check.md` | tiêu chí tự kiểm sau mỗi ảnh + khối `rubric` AI tự chấm prompt trước khi trả (#152) |
| 15 file mẫu | front matter `id, name, group, aspect, needs, optional, desc` (+ `aidancing`, `short` ở edit / swap) + cấu trúc chung (#152): Mục đích · Bố cục và khung · Ánh sáng · Chất liệu bề mặt · Màu và tông · Vai trò từng ảnh tham chiếu · Câu chống lỗi · Khung prompt (```text) · Ví dụ prompt hay |

Luồng (#152): thả ảnh vào ô là AI xem ảnh ngay ở nền và mô tả theo vai trò (cache theo băm ảnh + vai trò); bấm viết / tạo thì AI viết prompt **chỉ bằng chữ** (mô tả + skill mẫu + rubric) qua phiên agy giữ sẵn. Luôn là AI viết, không có prompt dựng sẵn.

## 15 mẫu (#156: 3 nhóm theo ý định, tên ngắn)

| id | Tên | Nhóm | Tỉ lệ | Bắt buộc | Tùy chọn |
|---|---|---|---|---|---|
| look | Mặc thử | nguoi-mau | 4:5 | char:1, outfit:3 | acc:4, bg:1 |
| swap | Đổi đồ | nguoi-mau | 9:16 | char:1, outfit:1 | — |
| edit | Sửa ảnh | nguoi-mau | 9:16 | char:1 | — |
| sheet | Nhiều góc | nguoi-mau | 16:9 | char:1 | — |
| bg | Đổi nền | nguoi-mau | 9:16 | char:1, bg:2 | — |
| studio | Studio | san-pham | 1:1 | prod:2 | bg:2 |
| flat | Trải phẳng | san-pham | 4:5 | outfit:3, acc:4 | bg:1 |
| detail | Cận chi tiết | san-pham | 1:1 | prod:2 | — |
| psheet | Nhiều góc SP | san-pham | 16:9 | prod:2 | — |
| thumb | Ảnh bìa | video-qc | 9:16 | char:1, prod:2 | bg:1 |
| frame | Khung đầu | video-qc | 9:16 | char:1 | outfit:3, prod:2, bg:1 |
| poster | Poster | video-qc | 4:5 | prod:2 | char:1, bg:1 |
| banner | Banner | video-qc | 16:9 | prod:2 | bg:1 |
| info | Thông tin SP | video-qc | 1:1 | prod:1 | — |
| combo | Ghép ảnh | video-qc | 9:16 | char:1 | outfit:3, prod:2, acc:4, bg:2 |

`swap` và `edit` (#156) có thêm `aidancing: OUTFIT_SWAP | EDIT_IMAGE` (tạo được bằng AIDancing) và `short: yes` (AI viết lệnh sửa ngắn tiếng Việt, prompt gửi đi đúng câu đó, không ghép dòng `Reference image N`).

`banner` và `info` là 2 mẫu lấy cảm hứng từ awesome-gpt-image-2 ("Product Commerce Visual", "Infographic Engine").

Vai trò ảnh: `char` nhân vật · `outfit` trang phục (`mode`: `product` ảnh đồ / `worn` người khác mặc) · `prod` sản phẩm · `acc` phụ kiện · `bg` bối cảnh / phong cách.

`needs` / `optional`: vai trò `vai-trò:số ảnh tối đa`, cách nhau bằng dấu phẩy. Tab Tạo ảnh chọn mẫu trước rồi chỉ hiện đúng các ô này (#134); API từ chối vai trò mẫu không dùng hoặc quá số ảnh.

API gọi không gửi `template` (công cụ khác, không phải UI) thì tự chọn mẫu: có ≥ 2 vai trò và có nhân vật thì `combo`; chỉ nhân vật thì `sheet`; có sản phẩm thì `studio`; trang phục + phụ kiện thì `flat`.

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
