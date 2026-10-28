---
id: R-color-dark-clip
name: Sửa clip tối / thiếu sáng
category: color
when: Clip tối rõ so với các clip khác, mặt hoặc sản phẩm chìm bóng, chữ trắng đọc được nhưng hình xỉn
cost: vừa
---

# R-color-dark-clip — Sửa clip tối

## Khi dùng
- Một clip tối hơn các clip còn lại (đổi ánh sáng giữa các lần tạo Muse).
- Mặt/sản phẩm nằm trong vùng tối; signalstats YAVG thấp hơn hẳn clip bên cạnh.

## Không dùng khi
- Cảnh cố ý tối (đêm, đèn ấm có chủ đích) và sản phẩm vẫn rõ.
- Tối nặng, nhiễu hạt khi kéo sáng: hậu kỳ chỉ làm lộ nhiễu → báo chinhan làm lại clip.

## Các bước
1. `media-treatment --analyze` clip tối và clip bên cạnh; lấy chênh độ sáng trung bình.
```json
{"op": "fx.add", "t0": <T_dau_clip_i>, "t1": <T_cuoi_clip_i>, "block": "custom:grade", "params": {"clip": <i>, "grading": {"intensity": 0.7, "adjust": {"exposure": <0.04..0.14>, "shadows": <0.06..0.18>, "highlights": -0.08, "blacks": 0.0}}}}
```
- Nâng `shadows` trước, `exposure` sau; giữ `highlights` âm để vùng sáng không cháy.

## Số liệu
- exposure ≤ 0,14 (giới hạn Natural Portrait); shadows ≤ 0,18. Cần nhiều hơn → clip hỏng, báo.
- Mục tiêu: da/sản phẩm ở vùng trung (40–60% waveform), gần độ sáng clip bên cạnh.

## HyperFrames
Grading lõi (`adjust.exposure`, `adjust.shadows`). Schema → `custom:grade`.

## Kiểm tra sau khi làm
- Đặt khung clip đã sửa cạnh khung clip bên cạnh: độ sáng gần nhau.
- Không nhiễu hạt mới, không vùng đen thành xám đục.

## Lỗi hay gặp
- Chỉ tăng exposure → trắng cháy, đen vẫn đục.
