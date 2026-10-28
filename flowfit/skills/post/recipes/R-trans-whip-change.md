---
id: R-trans-whip-change
name: Whip ngang khi đổi bối cảnh / đổi món
category: transition
when: Hai clip khác bối cảnh hoặc khác sản phẩm (carousel nhiều món), không nối liền được bằng động tác
cost: nặng render
---

# R-trans-whip-change — Whip ngang đổi cảnh

## Khi dùng
- Mẫu `nhieu-san-pham`, `lookbook` đổi địa điểm; clip sau không bắt đầu từ khung cuối clip trước.
- Có hướng chuyển động để mượn: người/máy đang đi sang một bên ở cuối clip trước.

## Không dùng khi
- Hai clip `continue` hoặc cùng phòng → R-cut-on-action.
- Đã có 2 chuyển cảnh shader trong video (`_base.md` mục 7).
- Mẫu mỹ phẩm, review trung lập: whip lệch giọng; cắt thẳng.

## Các bước
```json
{"op": "join.set", "index": <i>, "type": "cut"}
{"op": "fx.add", "t0": <T_noi - 0.15>, "t1": <T_noi + 0.15>, "block": "whip-pan-cut", "params": {"direction": "<left|right theo chuyển động>"}}
{"op": "fx.add", "t0": <T_noi - 0.2>, "t1": <T_noi + 0.1>, "block": "custom:sfx", "params": {"sfx": "whoosh-short", "rel_voice_db": -12}}
```
- Hướng whip = hướng chuyển động cuối clip trước (người đi sang phải → whip sang phải).
- Điểm nối giữa khoảng lặng của lời.

## Số liệu
- Dài 0,25–0,35 s, đỉnh nhoè đúng điểm nối. Whoosh đỉnh tại điểm nối, tắt trong 0,15 s sau.
- Tối đa 2 whip mỗi video; ít nhất một nửa chỗ nối vẫn là cắt thẳng/nối liền.

## HyperFrames
`whip-pan-cut` (component, nhoè hướng có giới hạn), thay thế `cut-the-curve` (cắt cứng khớp vận tốc, nhẹ hơn, không shader), `whip-pan` (khối shader, nặng). Ưu tiên `cut-the-curve` khi máy đang bận.

## Kiểm tra sau khi làm
- Chỗ nối: không thấy khung trắng/đen, hướng nhoè trùng hướng chuyển động.
- Whoosh không đè lên chữ đang nói.

## Lỗi hay gặp
- Whip ngược hướng chuyển động → mắt bị giật.
- Whip ở mọi chỗ đổi món (5 lần) → rẻ tiền; xen cắt thẳng.
