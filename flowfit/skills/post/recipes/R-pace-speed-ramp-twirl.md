---
id: R-pace-speed-ramp-twirl
name: Speed ramp một lần cho khoảnh khắc xoay váy
category: pace
when: Lookbook / thử đồ không thoại có một cú xoay, vải bay đẹp nhất video
cost: nặng render
---

# R-pace-speed-ramp-twirl — Speed ramp một lần

## Khi dùng
- Có đúng một khoảnh khắc đỉnh (váy xoè khi xoay, tóc bay, áo khoác tung) trong đoạn **không thoại**.
- Mẫu `lookbook`, `doi-do-chop-mat`, `thu-do` khi đoạn đó không có lời.

## Không dùng khi
- Có lời trong đoạn ramp (giọng méo) — `_base.md` mục 7.
- Đã dùng một speed ramp trong video (tối đa 1 lần/video).
- Clip 24–30 fps và cú xoay nhanh: chậm dưới 0,6× sẽ giật/nhân khung; khi đó chỉ ramp nhẹ hoặc bỏ.
- Mẫu sale/review: không cần, dùng cắt trên động tác.

## Các bước
```json
{"op": "fx.add", "t0": <T_bat_dau_xoay - 0.2>, "t1": <T_ket_thuc_xoay + 0.2>, "block": "custom:speed", "params": {"ramp": [[0.0, 1.0], [0.2, 0.6], [<0.2 + d>, 0.6], [<0.4 + d>, 1.0]], "ease": "power2.inOut"}}
{"op": "audio.set", "duck": true}
```
- `ramp` = các cặp [giây tính từ `t0` của đoạn, tốc độ]. `d` = độ dài phần chậm (0,6–1,0 s).
- Tiếng gốc trong đoạn ramp: tắt (không kéo giãn tiếng). Nhạc chạy bình thường.
- Đặt đỉnh chậm trùng lúc vải xoè rộng nhất; phần nhanh trở lại trước khi người dừng.

## Số liệu
- Tốc độ thấp nhất 0,6× (footage Muse ~24 fps). Vào/ra mỗi bên 0,2 s, có ease, không nhảy bậc.
- Tổng thời gian timeline tăng thêm ~ d × (1/0,6 − 1); tính lại mốc chữ/hiệu ứng phía sau.
- Không ramp lên nhanh (> 1,15×) có người trong khung.

## HyperFrames
`beat-freeze-cut` có speed ramp nhưng là khối dựng montage theo phách, không áp lên footage: chỉ học đường cong. Tự dựng: renderer xuất đoạn ramp bằng ffmpeg (`setpts` theo từng đoạn tốc độ, `minterpolate` chỉ khi cần, nặng) rồi ghép lại. Chưa có trường tốc độ trong `Clip` → ghi bằng `custom:speed`.

## Kiểm tra sau khi làm
- Xem ở 1×: không thấy khung lặp/giật ở phần 0,6×; chuyển tốc độ mượt.
- Không có lời bị kéo giãn; nhạc không lệch.
- Toàn video chỉ có một ramp và không có zoom kèm.

## Lỗi hay gặp
- Ghép thêm zoom vào lúc chậm → thành beat-zoom (cấm).
- Ramp xuống 0,3× trên clip 24 fps → nhoè và giật.
