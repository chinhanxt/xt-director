---
id: R-fx-light-sweep
name: Vệt sáng lướt qua sản phẩm (ngắt nhịp thay cho zoom)
category: retention
when: Đoạn > 3 s cùng khung, sản phẩm đã vào vị trí đẹp (xoay xong, đặt xuống), cần một ngắt nhịp không phóng hình
cost: vừa
---

# R-fx-light-sweep — Vệt sáng lướt qua

## Khi dùng
- Sau cú xoay, khi váy/sản phẩm đứng yên đẹp; khi nói tên sản phẩm; mở lookbook.
- Thay cho punch-in/zoom ở mẫu thời trang, phụ kiện, giày.

## Không dùng khi
- Mỹ phẩm, da mặt cận: vệt sáng làm da trông bóng dầu.
- Đã có vệt sáng trong 8 s trước.
- Sản phẩm màu trắng/bạc đã gần cháy sáng.

## Các bước
```json
{"op": "fx.add", "t0": <T>, "t1": <T + 1.0>, "block": "light-sweep-pass", "params": {"angle": 25, "opacity": 0.35, "region": [<x0>, <y0>, <x1>, <y1>]}}
```
- `region` = hộp bao sản phẩm (khung đầu đoạn); vệt chạy chéo dọc theo thân sản phẩm.
- Đặt trùng chữ khoá trong lời (± 0,2 s) hoặc trùng phách mạnh khi không thoại.

## Số liệu
- 0,8–1,2 s, một lần; độ mạnh ≤ 0,4. Tối đa 3 lần/video, cách nhau ≥ 8 s.
- Với CTA/tên sản phẩm (chữ): `text-shimmer` một lần thay vì vệt trên hình.

## HyperFrames
`light-sweep-pass`; chữ: `text-shimmer`, `shimmer-sweep`; thẻ: `gloss-sweep`.

## Kiểm tra sau khi làm
- Vệt không làm cháy sáng chi tiết sản phẩm; màu sản phẩm không đổi sau vệt.
- Không lặp vệt liên tục (không "lấp lánh" chạy vòng).

## Lỗi hay gặp
- Vệt phủ cả khung thay vì vùng sản phẩm → như lỗi phơi sáng.
