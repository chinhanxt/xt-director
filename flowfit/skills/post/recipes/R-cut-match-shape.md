---
id: R-cut-match-shape
name: Match cut theo hình dạng / màu / vị trí
area: hau-ky
description: Match cut theo hình dạng, màu hoặc vị trí: nối hai clip có vật cùng dáng / cùng chỗ trong khung để đổi đồ, đổi màu, đổi món liền mạch. Dùng khi clip match_cut cùng tư thế, cùng bố cục, chỉ đổi một thứ.
triggers: match cut, khớp hình đổi đồ, nối cùng dáng, đổi màu váy liền mạch, morph cut, shape match
inputs: hai clip có vật cùng dáng / màu / vị trí, khung cuối clip trước và khung đầu clip sau
outputs: thao tác `clip.trim` (khớp khung), `join.set` (cut / match)
examples: váy đỏ chuyển sang váy xanh cho khớp | noi 2 doi giay cung goc cho lien | đổi đồ mà hình khớp y chang
category: cut
cost: nhẹ
---

# R-cut-match-shape — Match cut theo hình dạng / màu

## Khi dùng
- Clip `match_cut` của skill Đạo diễn: cùng tư thế, cùng bố cục, chỉ đổi một thứ (váy đỏ → váy xanh, bừa → gọn).
- Hai món cùng dáng (hai đôi giày cùng góc, hai thỏi son) đặt cùng chỗ trong khung.
- Cùng màu/khối lớn ở cùng vị trí (tay giơ túi lên che máy → túi khác hạ xuống).

## Không dùng khi
- Vị trí vật lệch > 120 px hoặc cỡ lệch > 15% giữa hai khung: mắt thấy nhảy, không thấy "khớp" → R-trans-whip-change hoặc R-trans-outfit-flash.
- Hai clip `continue` (đó là cùng một cảnh, dùng R-cut-on-action).

## Các bước
```json
{"op": "clip.trim", "index": <i>, "out": <t_khung_khop_A>}
{"op": "clip.trim", "index": <i+1>, "in": <t_khung_khop_B>}
{"op": "join.set", "index": <i>, "type": "cut"}
```
- Tìm khung khớp: `snapshot --at` 3–5 khung cuối clip i và 3–5 khung đầu clip i+1, chọn cặp có vật trùng chỗ nhất (so tâm và cỡ hộp bao bằng mắt).
- Ưu tiên khớp **trên chuyển động** (cả hai khung đang cùng hướng động) hơn khớp hai khung đứng yên.

## Số liệu
- Lệch vị trí ≤ 60 px là đẹp, ≤ 120 px còn chấp nhận được.
- Chỉ cắt thẳng; thêm `editorial-flash-overlay` 4–6 khung chỉ khi khớp chưa đủ sạch (xem R-trans-outfit-flash).

## HyperFrames
Không cần khối. Học cách khớp từ `match-cut` (vòng tròn trùng khớp) và `text-match-cut`/`type-match-cut` khi khớp chữ; không gắn nguyên khối lên footage.

## Kiểm tra sau khi làm
- Xem chỗ cắt ở 1×: cảm giác "biến" đồ/món, không cảm giác "nhảy" người.
- Màu sản phẩm sau cắt đúng ảnh tham chiếu (match cut hay bị lộ lệch màu → R-color-match-clips).

## Lỗi hay gặp
- Cắt giữa lúc tay đang che mặt → khung đầu clip sau là mặt nửa che, xấu cho đúng chỗ người xem chú ý.
- Thêm whoosh: match cut sạch không cần âm thanh; tối đa một `pop-1` rất nhỏ nếu là mẫu vui.
