---
id: R-trans-chon-kieu
name: Chọn kiểu nối cho từng chỗ nối
area: hau-ky
description: Chọn kiểu nối cho từng chỗ nối giữa các clip (cut, fade, liền, kiểu HyperFrames) cho mượt, tiếng không hụt, không lặp kiểu; mặc định fade 0,3 s và crossfade tiếng 0,2 s. Dùng khi bản dựng có từ 2 clip hoặc vừa thêm / xoá / dời clip.
triggers: làm chuyển cảnh mượt hơn, đổi kiểu chuyển cảnh, mờ chéo, kiểu nối clip, transition, crossfade
inputs: danh sách chỗ nối, nội dung hai bên mỗi chỗ nối
outputs: thao tác `join.set` (kiểu nối, độ dài), `clip.trim`
examples: làm chuyển cảnh mượt hơn | doi chuyen canh clip 2 thanh mo cheo | mấy chỗ nối giật quá
category: transition
cost: nhẹ (fade, cut, lien) · vừa (kiểu HyperFrames)
---

# R-trans-chon-kieu — Chọn kiểu nối

## Khi dùng
- Mọi bản dựng nhiều clip. Không chỉ định gì thì chỗ nối mới là `fade` 0,3 s (mờ chéo) và mọi chỗ nối đều có crossfade tiếng 0,2 s.
- Xem lại sau khi thêm / xoá / dời clip: luật không lặp có thể đổi.

## Không dùng khi
- Hai đoạn tách từ cùng một cú máy liền (`clip.split`): giữ `lien`.
- Đoạn bỏ lặng trong một clip (`clip.cut_ranges`): giữ `cut` (jump cut có crossfade tiếng sẵn).

## Các bước
Chọn theo bảng, đi từ trên xuống, dừng ở dòng đầu tiên khớp:

| Tình huống ở chỗ nối | `type` | `dur` |
|---|---|---|
| Hai clip `continue`, cùng cú máy | `lien` | — |
| Cùng bối cảnh / cùng người, đổi góc nhẹ | `fade` hoặc `blur` | 0,3 / 0,35 |
| Đổi bối cảnh / đổi sản phẩm, nhịp chậm | `light-leak` hoặc `flash` | 0,6 / 0,4 |
| Đổi bối cảnh / đổi sản phẩm, nhịp nhanh (clip < 2 s, nhạc dồn) | `whip` | 0,3 |
| Mở / đóng một phần mềm mại (lookbook, cozy) | `fade-through` | 0,5 |
| Lộ kết quả (mở hộp, trước/sau) | `iris` | 0,5 |
| Vào chi tiết sản phẩm, đúng một lần | `zoom` | 0,5 |
| Liệt kê nhiều món / sang bước tiếp (#141) | `push` hoặc `slide` | 0,4 / 0,45 |
| So sánh trước / sau, đổi màu | `wipe` hoặc `mask` | 0,4 / 0,5 |
| Cùng dáng, đổi đồ thật mềm | `morph` | 0,5 |
| Đồ công nghệ, nhịp trẻ (nhẹ, không lạm dụng) | `glitch` | 0,3 |
| Cao trào, đúng một lần | `spin` | 0,5 |

```json
{"op": "join.set", "index": <i>, "type": "<type>", "dur": <dur>}
{"op": "join.set", "index": <i>, "type": "<type>", "audio_lead": 0.2}
{"op": "join.set", "index": <i>, "type": "<type>", "audio_lag": 0.25}
```
- `audio_lead`: câu clip sau bắt đầu ngay đầu clip (J-cut, R-cut-j-cut). `audio_lag`: câu clip trước chưa dứt, hình sau là chi tiết (L-cut, R-cut-l-cut).
- Điểm cắt (`clip.trim`, `clip.add` có `in` / `out`) không rơi giữa chữ Whisper: server trả 422 kèm mốc gợi ý sau câu, đặt lại theo mốc đó hoặc vào khoảng lặng.

## Số liệu
- Không quá 2 lần liền cùng một kiểu chuyển cảnh (`cut`, `lien` không tính): lần thứ 3 bị 422, chọn kiểu khác.
- `zoom` và `spin` tối đa 1 lần mỗi video (người dùng ghét zoom / xoay lặp): lần thứ 2 bị 422.
- `dur` 0,2–0,8 s, mặc định theo bảng. Tổng độ dài video = tổng clip − tổng `dur` các chỗ nối chồng hình.
- Tiếng: crossfade đẳng công suất 0,2 s ở mọi chỗ nối (kể cả `cut`), lấy phần dư tối đa 1,2 s ngoài `in` / `out` của file gốc.

## HyperFrames
Kiểu ngoài `cut` / `lien` / `fade` vẽ trên lớp clip của composition (`post_hf.clip_layer`), xem trước và bản xuất dùng cùng lệnh GSAP:
`blur` (transitions-blur), `fade-through` (component fade-through), `flash` (flash-through-white + khối `editorial-flash-overlay`), `light-leak` (light-leak + khối `organic-light-leak-overlay`), `whip` (component whip-pan-cut), `iris` (component iris-reveal), `zoom` (cinematic-zoom), `push` / `slide` (directional-wipe, page-slide), `wipe` (directional-wipe), `mask` (colorama-wipe), `morph` (morph-swap), `glitch` (chromatic-aberration-wipe), `spin` (xoay nhẹ một lần).
Khối shader gốc (`light-leak`, `flash-through-white`, `cinematic-zoom`, `whip-pan`, `sdf-iris`) chụp DOM tĩnh thành texture một lần nên không lấy được khung video: dựng lại bằng filter / transform / clip-path, chạy được trong `<hyperframes-player>` và khi render.

## Kiểm tra sau khi làm
- Xem trước từng chỗ nối (−0,3 s / +0,3 s): không khung đen, không người "ma" ở hai clip `continue`.
- Tiếng không hụt về im lặng, không lụp bụp ở chỗ nối.

## Lỗi hay gặp
- Cùng một kiểu hiệu ứng ở mọi chỗ nối → rẻ tiền; xen `fade` / `lien`.
- `whip` ngược hướng chuyển động trong khung → mắt bị giật.
- `flash` làm mặc định → chói; chỉ ở chỗ đổi đồ / đổi món.
