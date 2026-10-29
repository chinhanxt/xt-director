---
id: R-cut-jump-reframe
name: Jump cut talking-head có reframe tĩnh 100→110%
category: cut
when: Sau khi cắt lặng/câu lặp trong cùng một clip nói, đầu người nhảy chỗ ở điểm cắt
cost: nhẹ
---

# R-cut-jump-reframe — Jump cut có đổi cỡ khung tĩnh

## Khi dùng
- Một clip KOC nói liền, vừa cắt lặng (R-cut-silence-breath) hoặc bỏ câu lặp (R-cut-retake), chỗ cắt thấy đầu/vai nhảy.
- Không có B-roll phù hợp để che (R-broll-detail luôn được ưu tiên trước nếu có hình chi tiết đúng lời).
- Cần một lần đổi nhịp hình mà không thêm đồ hoạ.

## Không dùng khi
- Lần đổi cỡ trước cách chưa đủ 8 s.
- Clip đã có chuyển động máy (push-in Muse): đổi cỡ chồng lên chuyển động thành nhảy kép.
- Khung 110% làm mặt chạm vùng y < 220 hoặc cắt mất sản phẩm đang khoe.
- Mẫu giấu mặt: không phóng vào vùng mặt.

## Các bước
```json
{"op": "clip.reframe", "index": <i_doan_sau>, "scale": 1.10, "x": <x_tam_mat / 1080>, "y": <y_tam_mat / 1920>}
```
- `i_doan_sau` = clip của đoạn sau chỗ cắt (sau `clip.cut_ranges` / `clip.split` mỗi đoạn là một clip riêng). Reframe áp cho cả clip đó, từ khung đầu.
- Đổi cỡ **tức thì** tại chỗ cắt (không tween, không ease). Đây không phải zoom.
- `x`, `y` = tâm khung mới, tỉ lệ 0–1 của khung gốc (0,5 = giữa), đặt sao cho mặt ở 1/3 trên và sản phẩm còn trọn.

## Số liệu
- Cỡ: 1,10 (chuẩn), tối đa 1,15 (ảnh 1080 phóng hơn nữa bị mềm).
- Tối đa **1 lần đổi cỡ mỗi 8 s**. Không đổi 100 → 110 → 100 trong cùng một clip; về 100% chỉ khi sang clip Muse khác.
- Ở 110%: mất ~49 px mỗi mép ngang, ~96 px mỗi mép dọc — kiểm chữ hook/sản phẩm gần mép.

## HyperFrames
Thao tác `clip.reframe` (#92): server dựng lại clip bằng ffmpeg (crop + scale tĩnh), xem trước và bản xuất cùng đọc file đó. Không dùng `yt-camera-move`, `push-in`, `ui-focus-zoom` cho việc này (đó là chuyển động).

## Kiểm tra sau khi làm
- Khung trước và sau chỗ cắt: mặt khác cỡ rõ (cảm giác đổi góc máy), không còn cảm giác "giật đầu".
- Đếm toàn video: không có hai lần đổi cỡ cách nhau < 8 s; không có đổi qua lại.
- Ảnh 110% không vỡ hạt rõ ở 1080p.

## Lỗi hay gặp
- Dùng tween 0,3 s cho "mượt" → thành zoom pulse (chinhan ghét).
- Mỗi jump cut một lần đổi cỡ → nhịp đập phóng to thu nhỏ. Các jump cut khác trong 8 s: để cắt thẳng hoặc che bằng B-roll/chữ.
