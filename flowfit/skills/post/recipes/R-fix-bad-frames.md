---
id: R-fix-bad-frames
name: Cắt bỏ khung lỗi (tay méo, mặt đổi, sản phẩm đổi màu)
area: hau-ky
description: Cắt bỏ hoặc che bằng B-roll đoạn khung lỗi AI 0,2–2 s (tay / ngón méo, mặt đổi người, sản phẩm đổi màu, vật mọc ra hoặc biến mất). Dùng khi xem khung hoặc QC / người dùng báo cảnh hỏng ở giây X.
triggers: tay bị méo, mặt bị đổi người, cảnh này hỏng, khung lỗi ai, vật tự mọc ra, ai artifacts, glitch frames, bad frames
inputs: mốc giây đoạn lỗi (QC hoặc người dùng báo), clip chứa đoạn lỗi
outputs: thao tác `clip.cut_ranges` hoặc `broll.add` che đoạn lỗi
examples: cảnh này hỏng ở giây 6, tay méo | mat doi nguoi o clip 3 cat di | cái túi tự đổi màu giữa chừng
category: fix
cost: nhẹ
---

# R-fix-bad-frames — Cắt bỏ khung lỗi

## Khi dùng
- Lỗi AI kéo dài 0,2–2 s trong clip; phần còn lại dùng được.
- QC (#66) hoặc người dùng báo "cảnh này hỏng ở giây X".

## Không dùng khi
- Lỗi phủ gần hết clip, hoặc chính ở khoảnh khắc chứng minh sản phẩm → báo người dùng làm lại clip ở tab Sản xuất.
- Lỗi chỉ ở mép khung xa sản phẩm và nhỏ → thử R-fix-crop-foreign trước.

## Các bước
1. Tìm biên lỗi: `snapshot --at` mỗi 0,1 s quanh chỗ lỗi; ghi `t_loi_dau`, `t_loi_cuoi` (mốc file gốc).
2. Không có lời trong đoạn lỗi:
```json
{"op": "clip.cut_ranges", "index": <i>, "ranges": [[<t_loi_dau - 0.04>, <t_loi_cuoi + 0.04>]]}
```
3. Có lời trong đoạn lỗi (cắt sẽ cụt câu): giữ tiếng, phủ hình bằng B-roll (R-broll-detail) đúng khoảng lỗi:
```json
{"op": "broll.add", "t0": <T_loi_dau - 0.05>, "t1": <T_loi_cuoi + 0.05>, "src": "<src_khac>", "in": <t>}
```
4. Chat: `Bỏ đoạn tay bị méo ở giây <a>–<b> clip <i+1>.`

## Số liệu
- Chừa 1 khung (42 ms) mỗi bên biên lỗi.
- Đoạn còn lại < 0,2 s sẽ bị bỏ (server `MIN_KEEP`).

## HyperFrames
Không cần khối (B-roll: tự dựng, xem R-broll-detail).

## Kiểm tra sau khi làm
- Xem từng khung ±0,2 s quanh chỗ cắt: không còn khung lỗi nào sót.
- Chỗ cắt mới không tạo jump cut khó chịu (che bằng R-cut-jump-reframe hoặc B-roll nếu cần).

## Lỗi hay gặp
- Chỉ xem ở 1× → sót 1–2 khung tay méo; phải xem từng khung.
- Cắt cả câu nói → mất thông tin; ưu tiên B-roll phủ.
