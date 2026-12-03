# BẢNG CHỌN CÔNG THỨC ÂM THANH

Đọc `_base.md` trước (con số mục tiêu, bộ trộn làm được gì, mã B1–B13). Chọn một công thức nền (dòng đầu bảng 1), rồi cộng thêm công thức xử lý theo tình huống (bảng 2). Mỗi video chỉ một `audio.set` gộp kết quả.

## 1. Công thức nền (chọn đúng một)

| Tình huống | Công thức | `audio.set` khởi đầu |
|---|---|---|
| Thoại ≥ 70% thời lượng (koc-review, review, kol, mẫu koc-noi) | `thoai-la-chinh` | `music: ""` hoặc bài nhẹ `volume_db: -4`, `duck: true`, `whoosh: false`, `chime` theo lời mời |
| Thoại xen hình không lời (sale, thử đồ, unbox, gia dụng, mỹ phẩm) | `nhac-duoi-thoai` | bài theo mood, `volume_db: 0`, `duck: true` |
| Chế độ "Không thoại" (lookbook, giấu mặt, chi tiết phụ kiện, đổi đồ) | `khong-thoai` | bài theo mood, `duck: false`, `chime: false` |
| Clip tắt tiếng / không có track âm thanh | `tat-tieng` | bài theo mood, `duck: false` |

## 2. Theo tình huống

| Tình huống | Công thức | Làm được hôm nay? |
|---|---|---|
| Chọn bài trong nhóm mood | `chon-nhac-theo-nhip` | Có |
| Bài ngắn hơn video | `nhac-ngan-hon-video` | Có (đổi bài); lặp sạch cần B11 |
| Muốn cú cắt ăn nhạc | `cat-theo-phach` | Một phần (tính tay); B3, B4 |
| Nhạc kết cụt / CTA cuối | `ket-nhac` | Một phần (trim đuôi); B3 |
| Nhạc bơm, nuốt chữ đầu | `duck-tinh-chinh` | Một phần; B6 |
| Chuyển cảnh có hiệu ứng chuyển động | `whoosh-chuyen-canh` | Chỉ khi mọi điểm nối có hiệu ứng, ≤ 3 điểm; B1, B2 |
| Cú lộ sản phẩm (unbox, trước/sau, đổi đồ) | `riser-reveal` | Không; B1 |
| Hook chữ đập | `impact-hook` | Không; B1, B3 |
| Sticker, nhãn, mũi tên, checklist bật | `pop-click-chu` | Không; B1 |
| Lời mời mua ở câu cuối | `chime-cta` | Sale: có. Mẫu khác cần B2 |
| Nối mềm tiếng giữa hai clip | `jl-cut` | Gần đúng bằng trim; B9 |
| Tiếng nền hụt ở chỗ cắt | `tieng-phong` | Che bằng nhạc; B8 |
| Ồn, xì, ù dưới giọng | `giam-on` | Che bằng nhạc / cắt; B7 |
| Giọng đục, chìm, xuýt chói | `eq-giong` | Không; B7 |
| Giọng to nhỏ không đều | `nen-giong` | Một phần (voice_lock); B7, B10 |
| Giọng đổi người giữa cảnh / người dùng yêu cầu | `khoa-giong` | Có |
| Nỗi đau → giải pháp, muốn đổi nhạc | `doi-mood-nhac` | Không; B5 |
| QC cuối, nghe như điện thoại | `kiem-tra-dien-thoai` | Có (đo); chi tiết B13 |
| Người dùng chê âm thanh | `sua-theo-gop-y` | Theo bảng |

## 3. Theo mẫu dựng (`templates/`)

| Mẫu | Nền | Thêm |
|---|---|---|
| `koc-noi`, `giai-thich` | `thoai-la-chinh` | `chime-cta` chỉ khi có lời mời |
| `sale-chot-don` | `nhac-duoi-thoai` (bài tươi) | `chime-cta`; `doi-mood-nhac` khi có B5; `whoosh-chuyen-canh` ở chỗ whip (B2) |
| `thu-do`, `my-pham`, `gia-dung-demo` | `nhac-duoi-thoai` | `chime-cta` cần B2 (tiếng nhẹ); không cha-ching |
| `unbox`, `truoc-sau` | `nhac-duoi-thoai` hoặc `khong-thoai` | `riser-reveal` (B1) |
| `lookbook`, `chi-tiet-phu-kien`, `giau-mat`, `doi-do-chop-mat` | `khong-thoai` | `cat-theo-phach`; `ket-nhac` |
| `nhieu-san-pham` | `nhac-duoi-thoai` hoặc `khong-thoai` | `cat-theo-phach`; `pop-click-chu` cho nhãn (B1) |

## 4. Luật chung khi gộp

- Một `audio.set` cuối cùng; sửa sau đó bằng `audio.set` mới chỉ đổi trường bị chê.
- Mỗi video tối đa một tiếng kết (chime hoặc stinger), tối đa một riser, SFX ≤ 1 mỗi 2 s.
- Công thức ghi "cần bổ sung bộ trộn: Bn": làm phần làm được, nói một dòng trong chat phần chưa làm được.
