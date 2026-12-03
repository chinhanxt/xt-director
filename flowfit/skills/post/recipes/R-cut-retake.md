---
id: R-cut-retake
name: Bỏ câu nói vấp / câu lặp / tiếng ừm à
area: hau-ky
description: Bỏ câu nói vấp, câu lặp (nói lại lần hai) và tiếng ừm / à dài trên 0,4 s, giữ lần nói tốt nhất. Dùng khi lời chép có cụm lặp liền nhau, câu bỏ dở rồi nói lại.
triggers: bỏ câu nói vấp, câu bị lặp, bỏ ừm à, nói lại hai lần, cắt chỗ nói hỏng, retake, filler words, stutter
inputs: lời chép whisper có mốc từ, cụm lặp / ừm à
outputs: thao tác `clip.cut_ranges`, `caption.from_words` (dựng lại phụ đề)
examples: chỗ chị nói lặp 2 lần bỏ 1 | bo may tieng um a di | câu đầu nói vấp cắt giùm
category: cut
cost: nhẹ
---

# R-cut-retake — Bỏ câu nói vấp / câu lặp

## Khi dùng
- Whisper có hai đoạn gần giống nhau liền nhau ("chất vải này... chất vải này mềm lắm").
- Ừm/à dài > 0,4 s giữa câu, hoặc câu bị bỏ dở.

## Không dùng khi
- Lặp có chủ đích để nhấn ("đẹp, đẹp lắm luôn"): nghe ngữ điệu trước khi bỏ.
- Bỏ xong câu còn lại mất thông tin sản phẩm → giữ, hoặc báo người dùng.

## Các bước
```json
{"op": "clip.cut_ranges", "index": <i>, "ranges": [[<lan_dau.words[0].t0 - 0.10>, <lan_sau.words[0].t0 - 0.10>]]}
{"op": "caption.from_words", "style": "<Kxx>"}
```
- Giữ **lần nói sau** (thường trôi hơn); bỏ từ đầu lần nói trước tới ngay trước lần nói sau.
- Ừm/à: bỏ từ `t1` chữ trước + 0,05 tới `t0` chữ sau − 0,10.

## Số liệu
- Ranh giới đặt trong khoảng lặng nếu có (≥ 80 ms); không có lặng thì cắt ngay trước phụ âm đầu chữ (chỗ sóng thấp nhất trong 60 ms trước `t0`).

## HyperFrames
Không cần khối.

## Kiểm tra sau khi làm
- Đọc phụ đề quanh chỗ cắt: câu liền nghĩa, không lặp chữ.
- Nghe: ngữ điệu nối được; lần nói sau không bắt đầu bằng giọng cao bất thường.
- Hình nhảy lớn → che bằng R-broll-detail.

## Lỗi hay gặp
- Ghép chữ theo nội dung nên lấy nhầm mốc lần nói đầu (`captions.md`: ghép theo vị trí).
- Giữ lần nói đầu vì "đúng kịch bản": phụ đề chép lời nghe được, không theo kịch bản.
