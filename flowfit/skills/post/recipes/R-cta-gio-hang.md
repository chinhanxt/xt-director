---
id: R-cta-gio-hang
name: CTA cuối kiểu 1 — xem giỏ hàng (chữ + mũi tên xuống ghim)
area: hau-ky
description: CTA cuối mời xem giỏ hàng: chữ kèm mũi tên chỉ xuống chỗ ghim giỏ TikTok Shop, 2–3 s cuối. Dùng khi video bán hàng có sản phẩm gắn giỏ và lời chốt kiểu "xem giỏ hàng nha", "bấm giỏ hàng".
triggers: xem giỏ hàng, bấm giỏ hàng, mũi tên chỉ giỏ hàng, chốt đơn cuối video, cta giỏ hàng, shop now, tiktok shop cart
inputs: lời chốt mời mua, video có sản phẩm gắn giỏ TikTok Shop
outputs: thao tác `text.add` (chữ CTA), `fx.add` (mũi tên chỉ xuống)
examples: thêm CTA mời xem giỏ hàng ở cuối video | đổi chữ CTA thành Bấm giỏ hàng ngay | cuoi video them mui ten chi gio hang
category: retention
cost: nhẹ
---

# R-cta-gio-hang — CTA giỏ hàng

## Khi dùng
- Mẫu `sale-chot-don`, `thu-do`, `unbox`, `koc-noi`, `gia-dung-demo`, `my-pham` có lời chốt kiểu "xem giỏ hàng nha", "bấm giỏ hàng".
- Video không thoại bán hàng: CTA chiếm 2–3 s cuối.

## Không dùng khi
- Review trung lập, study → R-cta-luu-lai hoặc không CTA.
- Người dùng nói sản phẩm chưa gắn giỏ.

## Các bước
```json
{"op": "text.add", "t0": <T_cau_chot.t0>, "t1": <T_het>, "text": "Xem giỏ hàng nha", "style": {"role": "cta", "block": "cta-close", "size": 84, "weight": 800, "accent": "<màu nhấn>"}, "pos": "540,1060"}
{"op": "fx.add", "t0": <T_cau_chot.t0 + 0.4>, "t1": <T_het>, "block": "hw-arrow", "params": {"from": [300, 1180], "to": [180, 1320], "pose": "swoop"}}
{"op": "audio.set", "chime": true}
```
- Chữ CTA lên **cùng lúc** câu chốt bắt đầu; mũi tên vào sau 0,4 s, chỉ xuống trái về phía ghim giỏ hàng (~y 1400) nhưng thân mũi tên ở trong y ≤ 1330.
- Chữ theo đúng lời chốt nghe được ("Bấm giỏ hàng nha" nếu lời nói vậy).

## Số liệu
- CTA giữ ≥ 2 s và tới hết video; không khung "cảm ơn đã xem" sau.
- Chime (`success-chime`, sale dùng `cash-register-cha-ching`) sau câu thoại cuối 0,1 s, thấp hơn giọng 10 dB.
- Vệt bóng `text-shimmer` một lần trên chữ CTA (tuỳ chọn), không lặp.

## HyperFrames
`cta-close` hoặc `cta-lockup` (chữ + viên thuốc), `hw-arrow`, tuỳ chọn `text-shimmer`, `gesture-tap` (một lần chạm 0,4 s lên viên thuốc).

## Kiểm tra sau khi làm
- Chữ CTA trong dải y 220–1330, mép phải ≤ x 920 (cột nút).
- Không vẽ biểu tượng giỏ hàng giả; không chữ ưu đãi người dùng chưa đưa.
- Nhạc tắt dần, không cụt; CTA còn trên khung cuối.

## Lỗi hay gặp
- CTA vào sau khi câu chốt đã xong → mất nhịp.
- Mũi tên chỉ vào cột nút phải thay vì ghim giỏ hàng bên trái dưới.
