---
id: R-fix-caption-cover
name: Dời phụ đề khi che sản phẩm / mặt
area: hau-ky
description: Dời phụ đề lên cao hoặc sang vị trí khác trong đoạn mà sản phẩm, tay thao tác hay mặt nằm ở dải dưới khung và bị chữ đè. Dùng khi QC / người dùng báo phụ đề che túi, che mặt, che sản phẩm.
triggers: phụ đề che sản phẩm, phụ đề che mặt, dời phụ đề lên, sub đè lên túi, caption overlap, move subtitles
inputs: đoạn bị che (t0–t1), vị trí sản phẩm / tay trong khung
outputs: thao tác `caption.style` (vị trí y theo đoạn)
examples: phụ đề che mất cái túi | doi sub len cao chut | đoạn giây 5 tới 8 chữ đè lên tay, dời đi
category: fix
cost: nhẹ
---

# R-fix-caption-cover — Dời phụ đề khi che

## Khi dùng
- Cầm sản phẩm ngang bụng, gấu váy ở `full shot`, tay demo gia dụng ở dưới khung.
- QC/người dùng báo "phụ đề che túi/che mặt".

## Không dùng khi
- Vùng trên (y 260–520) đang có chữ hook/nhãn: dời phụ đề lên sẽ chồng; khi đó rút gọn nhóm chữ phụ đề hoặc dời nhãn.

## Các bước
```json
{"op": "caption.style", "style": {"style": "<Kxx>", "accent": "<màu>", "keywords": ["..."], "raise": [[<T_a>, <T_b>], [<T_c>, <T_d>]]}}
```
- `raise` = danh sách khoảng timeline phụ đề dời lên y 260–520. Mở rộng mỗi khoảng ra tới biên nhóm chữ (không đổi chỗ giữa một nhóm).
- Gửi `caption.style` đầy đủ (ghi đè cả dict), giữ các khoá đang có.

## Số liệu
- Không thu nhỏ chữ để né (giữ ≥ 56 px).
- Khoảng `raise` ngắn hơn 1 s mà nằm giữa hai đoạn thường → gộp với đoạn bên cạnh, tránh phụ đề nhảy lên xuống liên tục.

## HyperFrames
Không cần khối; vị trí phụ đề theo `captions.md`.

## Kiểm tra sau khi làm
- Khung đầu, giữa, cuối từng khoảng: phụ đề không chạm sản phẩm/mặt/tay.
- Không chồng với chữ hook/nhãn trên.

## Lỗi hay gặp
- Gửi `caption.style` chỉ có `raise` → mất kiểu và từ khoá (op ghi đè cả dict).
