---
id: R-color-match-clips
name: Đồng màu giữa các clip
area: hau-ky
description: Đồng màu giữa các clip nối nhau (continue / match cut) để chỗ nối không nhảy ấm sang lạnh, sáng sang tối. Dùng khi các clip Muse trôi màu và chỗ nối thấy như đổi đèn.
triggers: đồng màu các clip, màu không đều, nhảy màu chỗ nối, cho các clip cùng tông, match color, color matching, shot matching
inputs: hai clip liền nhau, số đo màu / độ sáng ở khung cuối clip trước và khung đầu clip sau
outputs: thao tác `clip.grade` (chỉnh clip sau theo clip trước)
examples: mấy clip màu không đều nhau | chỗ nối clip 2 sang 3 bị đổi màu | cho tat ca cung tong mau
category: color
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
3. Thứ tự sửa, mỗi lần một bước: cân trắng (`wb`, `tint`) → độ sáng (`exposure`) → tương phản → bão hoà. Sửa bước sau trước bước trước là đuổi theo lỗi.
4. Chỉnh clip lệch về phía clip chuẩn chỉ bằng `temperature`, `tint`, `exposure`:
```json
{"op": "clip.grade", "index": <j>, "wb": <±0.05>, "tint": <±0.03>, "exposure": <±0.08>}
```

## Số liệu
- Một tông cho cả video: cùng `preset` (hoặc không preset) ở mọi clip; không đổi look giữa chừng.
- Bước nhỏ: ±0,05 mỗi lần chỉnh rồi xem lại, không nhảy một lần ±0,2.
- Có người trong khung: `saturation` ≤ +0,2; da ngả cam / xanh / tím sau chỉnh → lùi lại.
- Chỉnh tối đa ±0,05 temperature, ±0,03 tint, ±0,08 exposure. Lệch hơn → che chỗ nối bằng chuyển cảnh mềm (`fade-through` 0,3 s chỉ khi không phải `continue`) hoặc báo.

## HyperFrames
Grading lõi. So bằng `grade-compare` hai khung cạnh nhau.

## Kiểm tra sau khi làm
- Xem chỗ nối ở 1×: không thấy "đổi đèn".
- Màu sản phẩm trong clip đã chỉnh vẫn đúng ảnh tham chiếu.

## Lỗi hay gặp
- So bằng vùng da/sản phẩm (đang chuyển động, đổi góc) → chỉnh sai hướng.
- Áp `preset` cho một clip mà không áp cho clip kia → chính preset tạo ra chỗ "đổi đèn".

Nguồn tham khảo (viết lại, không chép): OpenMontage `skills/core/color-grading.md` (thứ tự sửa, một tông, bảo vệ da), giấy phép AGPLv3.
