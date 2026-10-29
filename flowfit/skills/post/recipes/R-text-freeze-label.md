---
id: R-text-freeze-label
name: Dừng hình + chữ (freeze frame)
category: text
when: Có một khung đẹp nhất (sản phẩm trọn, mặt rõ) cần giữ lại để đặt tên món, giá chinhan đưa, hoặc nhãn
cost: vừa
---

# R-text-freeze-label — Dừng hình + chữ

## Khi dùng
- Khoảnh khắc đẹp trôi quá nhanh (xoay xong, đặt sản phẩm xuống) và cần 0,6–1,2 s để đọc nhãn.
- Mẫu `nhieu-san-pham` (tên từng món), `sale-chot-don` (giá chinhan đưa), `unbox` (lộ món).

## Không dùng khi
- Đã có một dừng hình trong video (tối đa 1 lần/video).
- Đang có lời nói dở câu: dừng hình làm khẩu hình đứng mà tiếng vẫn chạy → chỉ dừng ở khoảng lặng hoặc phủ lời sang L-cut.

## Các bước
```json
{"op": "clip.freeze", "index": <i>, "t": <t_khung_dep>, "dur": 0.9}
{"op": "fx.add", "t0": <T_khung_dep>, "t1": <T_khung_dep + 0.9>, "block": "freeze-frame-dressing", "params": {"tape": true, "flash": "soft"}}
{"op": "text.add", "t0": <T_khung_dep + 0.1>, "t1": <T_khung_dep + 0.9>, "text": "<Tên món>", "style": {"role": "label", "block": "spring-pop", "size": 64, "weight": 800}, "pos": "540,420"}
```
- `clip.freeze` dừng khung tại `t` (mốc file gốc, trong đoạn in–out) thêm `dur` giây (0,2–3; 0 = bỏ), đẩy phần sau lùi `dur` giây; tiếng clip im trong lúc dừng, nhạc vẫn chạy. Không cần `clip.split`.

## Số liệu
- Giữ 0,6–1,2 s. SFX `paper-handle-1` (giấy) hoặc `pop-1` (nhãn), thấp hơn giọng 12 dB.
- Mốc chữ/hiệu ứng phía sau +`dur` giây.

## HyperFrames
`freeze-frame-dressing` (giấy, băng dính, flash nhẹ). Dừng hình: thao tác `clip.freeze` (#92, ffmpeg nhân khung khi dựng lại clip; xem trước = bản xuất).

## Kiểm tra sau khi làm
- Khung dừng nét (không chọn khung nhoè chuyển động), mắt mở.
- Vào/ra dừng hình không giật tiếng; phụ đề không treo trong lúc dừng.

## Lỗi hay gặp
- Dừng hình giữa câu nói → khẩu hình đứng, tiếng chạy.
- Dùng flash trắng mạnh mỗi lần → nhìn rẻ; flash "soft" 4 khung là đủ.
