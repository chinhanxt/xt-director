---
id: lookbook
name: Lookbook điện ảnh
category: Thời trang
desc: Outfit dạo phố, thang cuốn, giờ vàng; ít lời, nhiều hình, cảnh chảy vào nhau bằng nối liền và light leak, chữ mảnh, nhạc chậm.
duration_hint: 12-25
fits_skills: [dao-pho, thang-cuon, thu-do]
---

# Mẫu: Lookbook điện ảnh

## Khi dùng
Luồng `dao-pho`, `thang-cuon`, hoặc thử đồ không thoại; chinhan muốn "sang", "điện ảnh", "highlight".

## Dòng thời gian (3 clip, ~18 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Mở | Clip 1 đã đang sải bước / vải bay | `organic-light-leak-overlay` 0,6 s đầu; hook chữ mảnh `blur-in` |
| 1,5–7 | Dáng | Clip 1 tiếp | Không chữ hoặc một dòng K10 |
| 7–13 | Ngoái lại | Clip 2 nối liền trên bước chân | `light-sweep-pass` qua vải khi ngoái lại |
| 13–18 | Kết | Clip 3 khung cuối đẹp | Tên món K09 + CTA nhỏ; `light-leak` hoặc `fade-through` ra cuối |

## Phụ đề
Không thoại: không phụ đề. Có thoại ngắn: K10 hoặc K09. Chữ sau người K16 chỉ khi có mặt nạ (§5b).

## Hook chữ
- `Outfit đi dạo cuối tuần`
- `Chiều nay mặc gì`
- `Một vòng phố`
- `Giờ vàng nè`

## Chuyển cảnh
Nối liền trên bước chân, cùng hướng đi (người đi trái sang phải thì giữ). Mở và kết bằng light leak; giữa video tối đa một `cross-warp-morph`. Tổng shader ≤ 2.

## Motion graphics
`grain-overlay` ≤ 0,05 và `vignette` ≤ 20% suốt video (tuỳ chọn). Speed ramp một lần 1× → 0,9× ở khoảnh khắc vải bay (clip không thoại). `cinemagraph` cho khung mở (tuỳ chọn).

## Nhạc
`music-ambient-piano`, `music-emotional-piano-loop`, `music-inspiring-orchestral`. Không thoại → nhạc là chính. Không whoosh. Không chime; kết bằng nhạc tắt dần.

## CTA
Nhỏ, cuối 2–3 s: `Xem giỏ hàng nha`. Không mũi tên to.

## Mật độ
Rất thấp. Hình chảy liên tục; mọi hiệu ứng phải phục vụ cảm giác chuyển động.

## Lỗi hay gặp
- Zoom chậm thêm lên clip đã có tracking → hai chuyển động chồng, cấm.
- Chữ đậm to kiểu sale → lệch giọng.
- Grade cam-xanh mạnh làm sai màu đồ → không.
