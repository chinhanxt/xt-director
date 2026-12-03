---
id: R-pace-speed-ramp-twirl
name: Speed ramp một lần cho khoảnh khắc xoay váy
area: hau-ky
description: Speed ramp một lần (chậm lại rồi trả tốc) cho đúng khoảnh khắc xoay váy, vải bay đẹp nhất trong đoạn không thoại. Dùng khi lookbook / thử đồ không lời có một cú xoay đỉnh; không dùng cho đoạn có lời.
triggers: quay chậm lúc xoay váy, slow motion, làm chậm khoảnh khắc, xoay váy chậm lại, speed ramp, slowmo
inputs: mốc cú xoay đỉnh trong đoạn không thoại
outputs: thao tác `clip.speed` (ramp), `audio.set`
examples: lúc xoay váy cho chậm lại | slow mo doan vay bay | làm chậm cú xoay một chút thôi
category: pace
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
{"op": "clip.speed", "index": <i>, "t0": <t_bat_dau_xoe>, "t1": <t_bat_dau_xoe + d>, "rate": 0.6, "audio": "mute"}
{"op": "audio.set", "duck": true}
```
- `t0`, `t1` = mốc **file gốc** của phần chậm; `d` = độ dài phần chậm trên file gốc (0,6–1,0 s). Một đoạn chậm mỗi clip, gửi lại là thay; `rate` 1 = bỏ.
- Tiếng gốc trong đoạn chậm: `audio: "mute"` (không kéo giãn tiếng); `keep` chỉ khi không có lời (giữ cao độ). Nhạc chạy bình thường.
- Đặt đỉnh chậm trùng lúc vải xoè rộng nhất; phần nhanh trở lại trước khi người dừng.

## Số liệu
- Tốc độ thấp nhất 0,6× (footage Muse ~24 fps). Đổi tốc độ là một bậc: đặt `t0` / `t1` ở lúc chuyển động chậm sẵn (đầu xoè, cuối xoè) để bậc không lộ.
- Tổng thời gian timeline tăng thêm d × (1/rate − 1); tính lại mốc chữ/hiệu ứng phía sau.
- Không ramp lên nhanh (> 1,15×) có người trong khung.

## HyperFrames
`beat-freeze-cut` có speed ramp nhưng là khối dựng montage theo phách, không áp lên footage: chỉ học đường cong. Tự dựng: renderer xuất đoạn ramp bằng ffmpeg (`setpts` theo từng đoạn tốc độ, `minterpolate` chỉ khi cần, nặng) rồi ghép lại. Bản dựng dùng `clip.speed` (#92): ffmpeg `setpts` / `atempo` khi dựng lại clip, xem trước = bản xuất.

## Kiểm tra sau khi làm
- Xem ở 1×: không thấy khung lặp/giật ở phần 0,6×; chuyển tốc độ mượt.
- Không có lời bị kéo giãn; nhạc không lệch.
- Toàn video chỉ có một ramp và không có zoom kèm.

## Lỗi hay gặp
- Ghép thêm zoom vào lúc chậm → thành beat-zoom (cấm).
- Ramp xuống 0,3× trên clip 24 fps → nhoè và giật.
