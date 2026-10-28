---
id: R-cta-binh-luan
name: CTA cuối kiểu 3 — hỏi size/màu ở bình luận
category: retention
when: Thời trang, giày, phụ kiện có nhiều size/màu; lời chốt mời bình luận hỏi size, chọn màu
cost: nhẹ
---

# R-cta-binh-luan — CTA bình luận

## Khi dùng
- Lời chốt "hỏi size ở bình luận nha", "thích màu nào comment nha".
- Mẫu `thu-do`, `doi-do-chop-mat`, `chi-tiet-phu-kien`, `nhieu-san-pham` có từ 2 lựa chọn thật đã thấy trong video.

## Không dùng khi
- Chỉ có một màu/size trong video: câu hỏi chọn màu là bịa lựa chọn.
- Mỹ phẩm hỏi "da bạn loại gì" kèm hứa tư vấn công dụng (lệch luật trung thực).

## Các bước
```json
{"op": "text.add", "t0": <T_cau_chot.t0>, "t1": <T_het>, "text": "Hỏi size ở bình luận nha", "style": {"role": "cta", "block": "hw-text-cloud", "size": 64, "weight": 700}, "pos": "520,1040"}
{"op": "text.add", "t0": <T_cau_chot.t0 + 0.5>, "t1": <T_het>, "text": "<Đen hay be?>", "style": {"role": "label", "block": "spring-pop", "size": 56, "weight": 800}, "pos": "540,880"}
```
- Dòng thứ hai (tuỳ chọn) chỉ nêu lựa chọn đã thấy trong video, đúng tên màu chinhan/lời dùng.
- Bong bóng `hw-text-cloud` có đuôi chỉ về người nói.

## Số liệu
- Giữ ≥ 2 s tới hết video. SFX `pop-1` cho dòng lựa chọn, thấp hơn giọng 12 dB.
- Tối đa 2 dòng chữ CTA cùng lúc (cộng phụ đề là 3 — chạm trần mật độ, nên tắt phụ đề sau khi câu chốt hết).

## HyperFrames
`hw-text-cloud`, `spring-pop`, hoặc `lt-soft-pill`.

## Kiểm tra sau khi làm
- Lựa chọn nêu trong chữ khớp hình (đã thấy cả hai màu).
- Không che mặt người nói (bong bóng cạnh đầu, không đè).

## Lỗi hay gặp
- Bong bóng chỉ sai hướng (về phía không có người).
- Ghi tên màu tự đặt ("màu kem sữa") khi lời nói "màu be".
