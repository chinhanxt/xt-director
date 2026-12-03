---
id: R-broll-plan
name: Lập kế hoạch B-roll theo lời
area: hau-ky
description: Đi qua lời từng câu, đánh dấu chỗ cần hình minh hoạ (chi tiết, cách dùng, che jump cut), chọn nguồn có thật trong bản dựng / Thư viện, chấm điểm khớp và chỉ chèn đoạn đạt. Dùng khi bản dựng nhiều đoạn người nói liền, hoặc người dùng muốn thêm cảnh minh hoạ.
triggers: thêm cảnh minh hoạ, kế hoạch b-roll, chèn hình phụ, nhiều đoạn chỉ có người nói, minh hoạ cho lời, b-roll plan, cutaway plan
inputs: lời Whisper có mốc, các đoạn đã cắt bỏ của clip, ảnh / video trong Thư viện
outputs: danh sách chỗ chèn; thao tác `broll.add` (video) hoặc `overlay.add` (ảnh) cho chỗ đạt
examples: thêm mấy cảnh minh hoạ cho đỡ chán | chỗ nào chèn b-roll được | toàn mặt người nói, chèn hình sản phẩm vô | them hinh minh hoa cho loi
category: retention
cost: vừa
---

# R-broll-plan — Kế hoạch B-roll theo lời

Một lần chèn đơn lẻ (lời nói về chi tiết, có sẵn hình) làm theo R-broll-detail. Recipe này lập kế hoạch cho cả video trước khi chèn.

## Khi dùng
- Người nói chiếm > 6 s liền không đổi hình; có jump cut sau khi cắt lặng.
- Người dùng muốn "thêm cảnh minh hoạ" chung chung.

## Không dùng khi
- Không có nguồn hình thật cho ý đó: không chèn hình gần giống, báo người dùng cần thêm clip (`_base.md` mục 1, 9).
- Mẫu giấu mặt / lookbook: cả video đã là hình sản phẩm.

## Các bước
1. Đi từng câu lời, ghi: câu nói về gì · cần thấy gì (chi tiết, cách dùng, kết quả) · cỡ cảnh cần (cận / trung / toàn).
2. Tìm nguồn theo thứ tự: phần đã cắt bỏ của clip trong bản dựng → clip khác cùng sản phẩm → ảnh / video trong Thư viện người dùng đưa.
3. Chấm từng ứng viên 1–5: đúng sản phẩm, đúng màu · đúng cỡ cảnh · không khẩu hình người nói câu khác · không lặp hình vừa chiếu. Chỉ dùng ≥ 4; cỡ cảnh sai quan trọng hơn lệch màu nhẹ.
4. Chèn chỗ đạt, bắt đầu trước chữ khoá 0,1–0,2 s:
```json
{"op": "broll.add", "t0": <T_chu_khoa - 0.15>, "t1": <T_chu_khoa + 1.1>, "src": "<src>", "in": <t_src>}
{"op": "overlay.add", "src": "<anh_thu_vien>", "t0": <T0>, "t1": <T0 + 1.5>, "w": 1}
```
5. Lệch màu với cảnh chính → `clip.grade` nhẹ không áp được lên B-roll: chọn ứng viên cùng tông hoặc bỏ.

## Số liệu
- Mỗi đoạn 0,8–1,5 s; tối đa 1 đoạn mỗi 4 s; B-roll ≤ 40% thời lượng mỗi beat.
- Ít nhất 1 chỗ mỗi 8–10 s người nói liền, nếu có nguồn đạt.
- Hook 0–1,5 s và CTA cuối giữ hình chính (mặt / sản phẩm), không B-roll.

## Kiểm tra sau khi làm
- Hình chèn trùng chữ khoá ± 0,2 s; tiếng lời chính liền mạch qua đoạn chèn.
- Phụ đề không che chi tiết đang chiếu.

## Lỗi hay gặp
- Chèn cho đủ số lượng dù ứng viên chỉ đạt 2–3 điểm: bỏ còn hơn chèn sai.
- Chèn ảnh tĩnh dài > 2 s: nhìn như đứng hình.

Nguồn tham khảo (viết lại, không chép): OpenMontage `skills/creative/broll-planning.md`, giấy phép AGPLv3.
