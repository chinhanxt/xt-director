---
id: R-pace-rule-of-six
name: Chọn điểm cắt khi phân vân (luật sáu của Murch)
area: hau-ky
description: Chọn điểm cắt khi phân vân giữa hai ba điểm cùng hợp lệ bằng luật sáu của Murch (cảm xúc, câu chuyện, nhịp, hướng nhìn, mặt phẳng 2D, không gian 3D). Dùng khi các ứng viên cách nhau 0,1–0,6 s và phải hy sinh một thứ.
triggers: cắt chỗ nào hợp hơn, phân vân điểm cắt, chọn điểm cắt, luật sáu murch, rule of six, cut point
inputs: 2–3 ứng viên điểm cắt (mốc giây), lời chép và động tác quanh đó
outputs: thao tác `clip.trim` (điểm cắt đã chọn)
examples: nên cắt ở giây 4.2 hay 4.6 | cat cho nao hop hon | chỗ nối này chọn điểm nào cho đỡ vấp
category: pace
cost: nhẹ
---

# R-pace-rule-of-six — Chọn điểm cắt khi phân vân

## Khi dùng
- Hai ứng viên điểm cắt cách nhau 0,1–0,6 s và cả hai đều không cắt giữa chữ.
- Phải hy sinh một thứ (động tác liền hay lời liền, nhịp nhạc hay vị trí sản phẩm).

## Không dùng khi
- Đã có recipe cụ thể cho tình huống (cắt lặng, cắt trên động tác): làm theo recipe đó.

## Các bước
Chấm từng ứng viên theo thứ tự dưới. Thua ở mục trên thì loại, không bù bằng mục dưới. Murch đặt trọng số: cảm xúc 51%, câu chuyện 23%, nhịp 10%, đường mắt 7%, mặt phẳng 2D 5%, không gian 3D 4%.

| Thứ tự | Câu hỏi (bán hàng TikTok) | Cách đo |
|---|---|---|
| 1. Cảm xúc | Khoảnh khắc đẹp nhất (cười, vải bay, nắp bật) có còn nguyên? | Xem 0,5 s quanh điểm cắt |
| 2. Câu chuyện | Thông tin sản phẩm của beat có trọn (câu nói, hình chứng minh)? | Đọc phụ đề trước/sau cắt |
| 3. Nhịp | Beat dài 2–4 s; không hai khúc đứng chờ liền nhau? | Đếm thời lượng đoạn |
| 4. Đường mắt | Vật người xem đang nhìn ở cùng vùng khung hai bên điểm cắt (lệch ≤ 200 px)? | So khung −1 / +1 |
| 5. Mặt phẳng 2D | Hướng nhìn/hướng đi giữ nguyên bên trái/phải? | So khung |
| 6. Không gian 3D | Người/vật không nhảy chỗ trong phòng? | So khung |

```json
{"op": "clip.trim", "index": <i>, "out": <ung_vien_thang>}
```

## Số liệu
- Đường mắt: tâm vật chú ý lệch ≤ 200 px giữa khung cuối và khung đầu; > 400 px cần thứ dẫn mắt (mũi tên, động tác).

## HyperFrames
Không cần khối.

## Kiểm tra sau khi làm
- Ghi một dòng chat lý do chọn khi người dùng hỏi ("giữ trọn cú xoay, bỏ 0,2 s lời đệm").

## Lỗi hay gặp
- Ưu tiên khớp phách nhạc hơn khoảnh khắc sản phẩm: nhịp đứng thứ 3.
- Giữ liền không gian (mục 6) bằng cách để đứng chờ lâu: thà jump cut còn hơn chết nhịp.
