---
id: R-text-keyword-caption
name: Nhấn từ khoá trong phụ đề
area: hau-ky
description: Nhấn một từ khoá mỗi câu trong phụ đề (màu, cỡ) khi từ đó gắn với hình đang thấy (vải rủ, che bụng, giỏ hàng). Dùng khi phụ đề đã có từ caption.from_words và cần ngắt nhịp nhỏ rẻ nhất.
triggers: tô màu từ khoá phụ đề, nhấn chữ trong sub, làm nổi từ quan trọng, highlight keyword, emphasis caption
inputs: phụ đề đã có (caption.from_words), từ khoá có hình chứng minh
outputs: thao tác `caption.style` (từ nhấn theo câu)
examples: trong phụ đề tô màu chữ che bụng | nhan tu khoa trong sub | chữ giỏ hàng trong phụ đề cho nổi lên
category: text
cost: nhẹ
---

# R-text-keyword-caption — Nhấn từ khoá phụ đề

## Khi dùng
- Sau `caption.from_words`; mỗi câu chọn tối đa **một** từ khoá có hình chứng minh trong cùng khung.
- Ngắt nhịp nhỏ rẻ nhất (R-retention-pattern-interrupt).

## Không dùng khi
- Từ khoá là tính từ rỗng: `đẹp`, `xinh`, `xịn`, `siêu`.
- Từ khoá là lời khẳng định chưa chứng minh (`chính hãng`, `trị mụn`).
- Phụ đề K05 (một chữ đập) — mỗi nhóm đã là một từ.

## Các bước
```json
{"op": "caption.from_words", "style": "K01"}
{"op": "caption.style", "style": {"style": "K01", "accent": "#FFD400", "keywords": ["vải rủ", "che bụng", "giỏ hàng"], "emphasis": "K03", "raise": [<giữ các khoảng đang có>]}}
```
- `keywords` ghi **từ ghép đầy đủ** (gộp âm tiết Whisper: `giỏ hàng`, không `giỏ`).
- `emphasis`: `K03` (đổi màu + to 1,15–1,25×), hoặc `inline-highlight`/`K14` (vệt nền) cho sale.

## Số liệu
- ≤ 1 từ khoá mỗi 2 s; ≤ 1 mỗi câu.
- Vào `scale 0.9→1` 0,18 s `back.out(1.4)` đúng `t0` âm tiết đầu; đứng yên tới hết nhóm.

## HyperFrames
`caption-editorial-emphasis` (bỏ font serif) hoặc `inline-highlight`; `caption-highlight` cho K14.

## Kiểm tra sau khi làm
- Từ khoá đổi màu đúng lúc nói (sai ≤ 1 khung).
- Từ khoá to hơn không làm dòng tràn x 60–920; nếu tràn, `fitTextFontSize` với `maxWidth` chia hệ số phóng.
- Màu nhấn không trùng màu sản phẩm ngay cạnh.

## Lỗi hay gặp
- Nhấn âm tiết lẻ (`hàng`) vì quên gộp từ.
- Mỗi câu nhấn 2–3 từ → mất tác dụng nhấn.
