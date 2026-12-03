---
id: R-fix-crop-foreign
name: Che chữ lạ / logo lạ bằng crop tĩnh
area: hau-ky
description: Che chữ lạ AI vẽ, logo / thương hiệu khác, watermark hoặc vật thừa ở mép khung bằng crop tĩnh (phóng 110–115%). Dùng khi vật lạ nằm trong khoảng 10% mép và cách xa sản phẩm, mặt.
triggers: che logo lạ, có chữ lạ ở góc, xoá watermark, cắt mép khung, logo hãng khác, crop out, remove watermark
inputs: clip có vật lạ ở mép, vị trí vật lạ (px)
outputs: thao tác `clip.crop` hoặc `clip.reframe` (scale, tâm khung)
examples: góc trên có chữ gì lạ hoắc che đi | cai coc co logo hang khac | xoá cái watermark ở mép dưới
category: fix
cost: nhẹ
---

# R-fix-crop-foreign — Che chữ lạ bằng crop

## Khi dùng
- Vật lạ nằm trong ~10% mép khung (≤ 96 px mép trên/dưới hoặc ≤ 54 px mép trái/phải ở 110%; tới 115% được ~144 px / 81 px).
- Logo thương hiệu khác trên đồ vật nền (cốc, túi giấy) — không được để lộ.

## Không dùng khi
- Vật lạ ở giữa khung hoặc trên sản phẩm: crop không che được → cắt đoạn (R-fix-bad-frames) hoặc báo người dùng.
- Clip đã reframe trong 8 s trước (giới hạn đổi cỡ của R-cut-jump-reframe) — trừ khi crop phủ **cả clip** từ khung đầu (khi đó không phải lần đổi cỡ, vì không có lúc nhảy).

## Các bước
```json
{"op": "clip.reframe", "index": <i>, "scale": <1.06..1.15>, "x": <tâm lệch ra xa vật lạ, 0..1>, "y": <0..1>}
```
- Vật lạ sát một mép (logo góc, viền chữ): cắt đúng mép đó thay vì phóng cả khung:
```json
{"op": "clip.crop", "index": <i>, "right": <0.04..0.12>, "top": <0..0.1>}
```
- Áp cho **cả clip** (từ khung đầu), không bật giữa chừng → không có nhịp phóng.
- Dịch tâm (`x`, `y`) về phía ngược vật lạ để đẩy nó ra ngoài khung với cỡ nhỏ nhất.

## Số liệu
- Cỡ nhỏ nhất đủ che; tối đa 1,15. Cần hơn → không dùng recipe này.
- Sau crop, mặt vẫn dưới y 220, sản phẩm còn trọn.

## HyperFrames
Tự dựng bằng HTML/GSAP: `gsap.set` scale + transform-origin trên wrapper video từ khung đầu clip. Làm mờ một vùng (blur cục bộ) cần mặt nạ/tracking (§5b) — chưa có, không dùng blur toàn khung.

## Kiểm tra sau khi làm
- Khung đầu, giữa, cuối clip: vật lạ không còn lộ (kể cả khi người/máy di chuyển).
- Chỗ nối với clip trước/sau: cỡ khác nhau nhẹ không gây cảm giác zoom (nếu là `continue` mà lệch rõ → áp cùng cỡ cho clip bên cạnh).

## Lỗi hay gặp
- Bật crop giữa clip → thành punch-in.
- Vật lạ trôi vào khung ở giữa clip vì máy lia: kiểm mọi 0,5 s.
