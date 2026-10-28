---
id: R-fx-spotlight
name: Spotlight sản phẩm (làm tối xung quanh)
category: retention
when: Bối cảnh rối (bếp, phòng nhiều đồ) làm sản phẩm chìm, cần kéo mắt về sản phẩm 1,5–2,5 s
cost: vừa
---

# R-fx-spotlight — Spotlight sản phẩm

## Khi dùng
- Mẫu `gia-dung-demo`, `unbox`, `chi-tiet-phu-kien`: sản phẩm nhỏ giữa nền rối.
- Đúng lúc lời giới thiệu sản phẩm/tính năng.

## Không dùng khi
- Sản phẩm chiếm > 50% khung (không cần).
- Sản phẩm di chuyển > 200 px trong đoạn (elip không theo kịp, chờ `track.json`).
- Mẫu thời trang toàn thân: làm tối quanh người trông như sân khấu.

## Các bước
```json
{"op": "fx.add", "t0": <T_chu_khoa - 0.1>, "t1": <T_chu_khoa + 2.0>, "block": "yt-feather-highlight", "params": {"cx": <x>, "cy": <y>, "rx": <rx>, "ry": <ry>, "dim": 0.4, "feather": 80}}
```

## Số liệu
- Làm tối 30–45%; viền mềm 60–100 px; vào 0,3 s, ra 0,25 s; giữ 1,5–2,5 s.
- Elip lớn hơn sản phẩm 20–30%.

## HyperFrames
`yt-feather-highlight`; thay thế nhẹ cả khung: `vignette` ≤ 25% suốt cảnh.

## Kiểm tra sau khi làm
- Sản phẩm trong vùng sáng ở khung đầu, giữa, cuối.
- Phụ đề vẫn đọc được trên vùng tối (viền chữ đủ).

## Lỗi hay gặp
- Làm tối 70% → nhìn như lỗi phơi sáng.
- Spotlight cùng lúc với mũi tên và nhãn: quá 3 phần tử.
