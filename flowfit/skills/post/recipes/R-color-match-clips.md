---
id: R-color-match-clips
name: Đồng màu giữa các clip
category: color
when: Các clip continue/match_cut nối nhau nhưng nhảy màu ở chỗ nối (ấm → lạnh, sáng → tối)
cost: vừa
---

# R-color-match-clips — Đồng màu giữa các clip

## Khi dùng
- Clip Muse tạo lần lượt hay trôi màu nhẹ; chỗ nối thấy "đổi đèn".
- Sau match cut đổi đồ, ánh sáng phòng khác clip trước.

## Không dùng khi
- Đổi bối cảnh có chủ đích (trong nhà → ngoài trời).
- Chênh do sản phẩm khác màu (đổi đồ) chứ không phải ánh sáng: không chỉnh.

## Các bước
1. Chọn **clip chuẩn** = clip có da và sản phẩm đúng nhất (thường clip 1, đã qua R-color-wb-skin).
2. `snapshot` khung cuối clip i và khung đầu clip i+1; so vùng trung tính (tường, nền) chứ không so sản phẩm.
3. Chỉnh clip lệch về phía clip chuẩn chỉ bằng `temperature`, `tint`, `exposure`:
```json
{"op": "fx.add", "t0": <T_dau_clip_j>, "t1": <T_cuoi_clip_j>, "block": "custom:grade", "params": {"clip": <j>, "grading": {"intensity": 0.6, "adjust": {"temperature": <±0.05>, "tint": <±0.03>, "exposure": <±0.08>}}}}
```

## Số liệu
- Chỉnh tối đa ±0,05 temperature, ±0,03 tint, ±0,08 exposure. Lệch hơn → che chỗ nối bằng chuyển cảnh mềm (`fade-through` 0,3 s chỉ khi không phải `continue`) hoặc báo.

## HyperFrames
Grading lõi. So bằng `grade-compare` hai khung cạnh nhau.

## Kiểm tra sau khi làm
- Xem chỗ nối ở 1×: không thấy "đổi đèn".
- Màu sản phẩm trong clip đã chỉnh vẫn đúng ảnh tham chiếu.

## Lỗi hay gặp
- So bằng vùng da/sản phẩm (đang chuyển động, đổi góc) → chỉnh sai hướng.
