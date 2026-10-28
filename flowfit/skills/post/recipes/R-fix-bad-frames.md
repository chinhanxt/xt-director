---
id: R-fix-bad-frames
name: Cắt bỏ khung lỗi (tay méo, mặt đổi, sản phẩm đổi màu)
category: fix
when: Xem khung thấy tay/ngón méo, mặt đổi người, sản phẩm đổi màu/hoạ tiết, vật mọc ra/biến mất trong một đoạn
cost: nhẹ
---

# R-fix-bad-frames — Cắt bỏ khung lỗi

## Khi dùng
- Lỗi AI kéo dài 0,2–2 s trong clip; phần còn lại dùng được.
- QC (#66) hoặc chinhan báo "cảnh này hỏng ở giây X".

## Không dùng khi
- Lỗi phủ gần hết clip, hoặc chính ở khoảnh khắc chứng minh sản phẩm → báo chinhan làm lại clip ở tab Sản xuất.
- Lỗi chỉ ở mép khung xa sản phẩm và nhỏ → thử R-fix-crop-foreign trước.

## Các bước
1. Tìm biên lỗi: `snapshot --at` mỗi 0,1 s quanh chỗ lỗi; ghi `t_loi_dau`, `t_loi_cuoi` (mốc file gốc).
2. Không có lời trong đoạn lỗi:
```json
{"op": "clip.cut_ranges", "index": <i>, "ranges": [[<t_loi_dau - 0.04>, <t_loi_cuoi + 0.04>]]}
```
3. Có lời trong đoạn lỗi (cắt sẽ cụt câu): giữ tiếng, phủ hình bằng B-roll (R-broll-detail) đúng khoảng lỗi:
```json
{"op": "fx.add", "t0": <T_loi_dau - 0.05>, "t1": <T_loi_cuoi + 0.05>, "block": "custom:broll", "params": {"src": "<src_khac>", "in": <t>, "out": <t + do_dai>, "audio": false}}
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
