---
id: R-cta-luu-lai
name: CTA cuối kiểu 2 — lưu lại (mềm, không ép mua)
area: hau-ky
description: CTA cuối mềm mời lưu video lại, không ép mua. Dùng khi review trung lập, mẹo gia dụng, lookbook, video giải thích (nội dung để xem lại) hoặc lời chốt "lưu lại kẻo lạc", video không gắn giỏ.
triggers: lưu lại kẻo lạc, mời lưu video, cta lưu lại, nhắc bấm lưu, save this video, save for later
inputs: lời chốt mời lưu hoặc video không gắn giỏ (mẹo, review, lookbook)
outputs: thao tác `text.add` (chữ mời lưu), `fx.add` (biểu tượng lưu)
examples: cuối video nhắc người ta lưu lại | them chu luu lai keo lac | video meo nay ko ban hang, cuoi chi moi luu thoi
category: retention
cost: nhẹ
---

# R-cta-luu-lai — CTA lưu lại

## Khi dùng
- Mẫu `giai-thich`, `lookbook`, `my-pham` (review), `chi-tiet-phu-kien`, video mẹo.
- Lời chốt "lưu lại kẻo lạc", "lưu lại lựa màu nha", hoặc video không thoại không gắn giỏ.

## Không dùng khi
- Sale có giỏ hàng và lời chốt mời mua → R-cta-gio-hang.
- R-loop-seamless đang dùng (CTA cuối phá vòng lặp): đặt CTA lưu ở giữa video, hoặc bỏ.

## Các bước
```json
{"op": "text.add", "t0": <T_cau_chot.t0>, "t1": <T_het>, "text": "Lưu lại xem sau nha", "style": {"role": "cta", "block": "cta-lockup", "size": 72, "weight": 700}, "pos": "540,1080"}
{"op": "fx.add", "t0": <T_cau_chot.t0 + 0.4>, "t1": <T_cau_chot.t0 + 0.8>, "block": "gesture-tap", "params": {"target": "cta-pill"}}
```
- Chữ theo lời thật; không thoại thì dùng một câu mềm ≤ 6 âm tiết.
- Không mũi tên chỉ vào nút "lưu" của TikTok (vị trí nút đổi theo máy, lại nằm ở cột nút).

## Số liệu
- Giữ ≥ 2 s tới hết video. Không chime sale; `bell-ding` hoặc không SFX.

## HyperFrames
`cta-lockup` hoặc `lt-soft-pill` (một viên thuốc chữ), `gesture-tap` một lần.

## Kiểm tra sau khi làm
- Giọng mềm, không thúc; không chữ "mua ngay".
- Vùng an toàn như mọi chữ.

## Lỗi hay gặp
- Thêm cả CTA giỏ hàng lẫn CTA lưu: một CTA mỗi video.
