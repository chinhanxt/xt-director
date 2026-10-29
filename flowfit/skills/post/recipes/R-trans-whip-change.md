---
id: R-trans-whip-change
name: Whip ngang khi đổi bối cảnh / đổi món
area: hau-ky
description: Whip ngang (lia nhanh có nhoè chuyển động) khi đổi bối cảnh hoặc đổi món trong carousel nhiều sản phẩm. Dùng khi hai clip khác bối cảnh / sản phẩm, không nối liền bằng động tác được.
triggers: lia nhanh qua cảnh khác, quẹt ngang đổi món, whip pan, whip, swipe transition
inputs: hai clip khác bối cảnh / món, hướng chuyển động cuối clip trước
outputs: thao tác `join.set` / `fx.add` (whip ngang)
examples: đổi sang món khác cho lia nhanh qua | whip ngang qua dia diem moi | quẹt cái vèo sang sản phẩm 2
category: transition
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
{"op": "join.set", "index": <i>, "type": "whip", "dur": 0.3}
{"op": "fx.add", "t0": <T_noi - 0.2>, "t1": <T_noi + 0.1>, "block": "custom:sfx", "params": {"sfx": "whoosh-short", "rel_voice_db": -12}}
```
- Whip lia sang trái (hình trước ra trái, hình sau vào từ phải); chọn chỗ nối có chuyển động cùng hướng.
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
