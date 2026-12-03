---
id: R-text-mobile
name: Chữ đọc được trên điện thoại
area: hau-ky
description: Kiểm và sửa mọi lớp chữ (hook, nhãn, CTA, phụ đề) để đọc được trên màn điện thoại: cỡ tối thiểu, tương phản, số dòng, ký tự mỗi dòng, thời gian đứng, vùng an toàn. Dùng khi chữ nhỏ, khó đọc, chìm vào nền, hoặc trước khi xuất.
triggers: chữ khó đọc, khó đọc, chữ nhỏ quá, chữ chìm, chữ chìm vào nền, chữ bị che, đọc không kịp, chữ trên điện thoại, mobile text, text readability
inputs: danh sách chữ trong edit.json (texts, kiểu phụ đề), khung hình tại mỗi chữ
outputs: thao tác `text.update` (cỡ, vị trí, thời gian), `caption.style`
examples: chữ nhỏ quá đọc không được | chu bi chim vao nen | chữ hiện nhanh quá không kịp đọc | xem chữ trên điện thoại có rõ không
category: text
cost: nhẹ
---

# R-text-mobile — Chữ đọc được trên điện thoại

Video được xem trên màn ~6 inch, thường tắt tiếng: chữ phải đọc được ở bề rộng 360 px. Luật font, cỡ, vùng an toàn gốc ở `_base.md` mục 3–4; recipe này là vòng kiểm + sửa.

## Khi dùng
- Trước khi xuất (`_base.md` mục 11), sau khi đã có hook, nhãn, CTA, phụ đề.
- Người dùng nói chữ nhỏ, chìm, đọc không kịp.

## Không dùng khi
- Chữ là phụ đề lệch lời (sai mốc): dùng R-caption-sync.
- Chữ che sản phẩm / mặt ở dải dưới: dùng R-fix-caption-cover.

## Các bước
1. Với mỗi chữ: xem khung giữa đoạn `t0–t1` thu nhỏ còn 360 px bề rộng. Không đọc được trong 1 giây → sửa.
2. Nhỏ: tăng cỡ tới sàn bảng dưới (không quá 2 dòng).
```json
{"op": "text.update", "index": <i>, "style": {"size": <px>}}
```
3. Chìm vào nền: thêm viền / hộp tối thay vì đổi màu chữ (nền sáng bắt buộc viền hoặc hộp, `captions.md` mục Vị trí mặc định).
4. Đọc không kịp: kéo `t1` cho đủ thời gian đọc, hoặc rút chữ còn ≤ 6 âm tiết.
```json
{"op": "text.update", "index": <i>, "t1": <t0 + thoi_gian_doc>}
```
5. Ngoài vùng an toàn (chạm cột nút phải, dưới y 1330): dời `pos` vào dải đúng vai trò.

## Số liệu
| Lớp chữ | Cỡ (khung 1080×1920) | Dòng | Ký tự / dòng |
|---|---|---|---|
| Hook | 84–120 px | ≤ 2 | ≤ 18 |
| Phụ đề | 56–72 px (sàn 48) | ≤ 2 | ≤ 20 |
| Nhãn, CTA | 40–60 px | 1 | ≤ 22 |
- Thời gian đứng tối thiểu: 0,5 s + 0,3 s mỗi âm tiết (≈ 13 ký tự / giây); nhãn 4 âm tiết ≥ 1,7 s.
- Tương phản chữ / nền sau chữ ≥ 4,5 : 1; trắng trên hộp đen 70–80% luôn đạt.
- Tối đa 2 lớp chữ cùng lúc (`_base.md` mục 10); chữ vào 0,3–0,5 s, không chạy chữ tuyến tính đều.

## Kiểm tra sau khi làm
- Xem cả video ở 360 px bề rộng, tắt tiếng: đọc được mọi chữ trong lần xem đầu.
- Không chữ nào dưới 40 px, không dòng thứ ba, không chữ trong y 0–220 hoặc y > 1330.

## Lỗi hay gặp
- Tăng cỡ làm chữ xuống 3 dòng: rút chữ thay vì tăng cỡ.
- Đổi màu chữ theo nền từng cảnh: giữ một bảng màu (`_base.md` mục 5), chỉ thêm viền / hộp.

Nguồn tham khảo (viết lại, không chép): OpenMontage `skills/creative/typography.md`, `skills/creative/short-form.md` (vùng an toàn 9:16), giấy phép AGPLv3.
