---
id: R-cut-on-action
name: Cắt trên động tác (nối hai clip continue)
area: hau-ky
description: Cắt trên động tác: đặt điểm nối giữa lúc người đang xoay, bước, đưa sản phẩm lên để hai clip continue liền như một cú máy. Dùng khi nối hai clip chia đoạn hoặc cần giấu chỗ đổi nhỏ (ánh sáng, tóc).
triggers: cắt trên động tác, nối đang lúc xoay, nối liền như một cảnh, ghép 2 đoạn lại mượt mà, cut on action, action match
inputs: hai clip continue liền nhau, mốc động tác quanh ranh giới clip
outputs: thao tác `clip.trim` (điểm cắt giữa động tác), `join.set` (cut / lien)
examples: ghép 2 đoạn lại mượt mà | noi clip 1 voi 2 dang luc xoay | cắt đúng lúc đưa son lên cho liền
category: cut
cost: nhẹ
---

# R-cut-on-action — Cắt trên động tác

## Khi dùng
- Hai clip Muse `continue` liền nhau: clip sau bắt đầu từ khung cuối clip trước.
- Người đang xoay, bước, đưa sản phẩm lên, mở nắp quanh ranh giới clip.
- Cần giấu một chỗ đổi nhỏ (ánh sáng, tóc) giữa hai clip: mắt đang theo chuyển động nên không thấy.

## Không dùng khi
- Hai clip khác bối cảnh/sản phẩm → R-trans-whip-change.
- Đứng yên ở cả hai phía: cắt thẳng ở chỗ lặng, không cần động tác.

## Các bước
```json
{"op": "clip.trim", "index": <i>, "out": <t_mot_phan_ba_dong_tac>}
{"op": "clip.trim", "index": <i+1>, "in": <0.04..0.12>}
{"op": "join.set", "index": <i>, "type": "lien"}
```
- Clip i: ra khi động tác đã đi khoảng 1/3 (thấy rõ hướng), không đợi động tác xong.
- Clip i+1: Muse hay lặp/đứng 1–3 khung đầu (khung nối từ snapshot) → bỏ 0,04–0,12 s đầu.
- Lời chạy qua ranh giới: điểm cắt vẫn phải ở khoảng lặng hoặc giữa hai chữ; lời thắng động tác.

## Số liệu
- 24 fps: 1 khung = 42 ms. Bỏ đầu clip sau 1–3 khung.
- Hướng và tốc độ động tác hai bên giống nhau; vị trí chủ thể lệch ≤ 40 px (Murch: giữ đường mắt).

## HyperFrames
Không cần khối. Không hiệu ứng chuyển cảnh, không hoà, không whoosh.

## Kiểm tra sau khi làm
- Xem từng khung −0,2 s → +0,2 s quanh chỗ nối: không khung lặp, không lùi động tác, không nhảy vị trí.
- Ở tốc độ 1×, động tác trông liên tục.

## Lỗi hay gặp
- Cắt sau khi động tác xong rồi mở clip sau bằng người đứng yên → hai khúc đứng chờ ghép nhau.
- Giữ khung đầu clip sau → giật một nhịp.
- `fade` giữa hai clip `continue` → người chồng hai lớp.
