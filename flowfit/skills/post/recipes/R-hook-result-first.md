---
id: R-hook-result-first
name: Đưa khoảnh khắc kết quả lên đầu (cold open 1 s)
area: hau-ky
description: Đưa khoảnh khắc kết quả đẹp nhất (mặc xong, mở hộp xong, bừa thành gọn) lên 1 s đầu làm cold open, rồi quay lại từ đầu. Dùng khi cái wow nằm ở giữa / cuối video và mở đầu hiện tại chậm.
triggers: đưa kết quả lên đầu, mở đầu bằng cảnh đẹp nhất, cho cái wow lên trước, cold open, flash forward, result first
inputs: mốc khoảnh khắc kết quả trong video, clip 1 hiện tại
outputs: thao tác `clip.add` (đoạn kết quả ở đầu), `join.set`, `text.add`
examples: mở đầu chán quá, đưa cảnh mặc xong lên đầu | cho canh mo hop len truoc | cái đoạn gọn gàng cho lên giây 0
category: retention
cost: nhẹ
---

# R-hook-result-first — Kết quả lên đầu

## Khi dùng
- Mẫu `unbox`, `truoc-sau`, `doi-do-chop-mat`, `gia-dung-demo`: cái "wow" ở giây 10+.
- Clip 1 mở bằng ngữ cảnh/nói dẫn, không có sản phẩm đẹp ở khung 0.

## Không dùng khi
- Hook hiện tại đã có sản phẩm đẹp + chuyển động ở khung 0.
- Video kể theo trình tự chặt (study, hướng dẫn từng bước) mà lộ kết quả làm mất ý.
- Đoạn kết quả có lời quan trọng: trích hình, không trích lời (tắt tiếng đoạn trích, giữ nhạc).

## Các bước
```json
{"op": "clip.add", "src": "<src_clip_ket_qua>", "in": <t_dinh - 0.4>, "out": <t_dinh + 0.6>, "at": 0}
{"op": "join.set", "index": 0, "type": "cut"}
{"op": "text.add", "t0": 0.0, "t1": 1.0, "text": "<chữ hook kiểu kết quả trước>", "pos": "top", "style": {"role": "hook", "preset": "H03", "emph": "<kết quả, vd gọn hẳn>"}}
```
- Đoạn trích 0,8–1,2 s quanh khoảnh khắc đỉnh; sau đó cắt thẳng về clip 1 (đã R-cut-dead-air).
- Schema chưa có cách tắt tiếng riêng một clip, nên chỉ chọn đoạn trích **không lời** (tiếng nền nhẹ chấp nhận được; nhạc phủ lên).

## Số liệu
- Đoạn trích ≤ 1,2 s; không lặp lại lần thứ ba trong video.
- Khi tới đúng chỗ kết quả ở cuối video, giữ bản đầy đủ (người xem đang chờ nó).

## HyperFrames
Không cần khối ngoài chữ hook: `H03` (hai cỡ chữ, kết quả là dòng chốt to) hoặc `H02`; xem `R-hook-text`.

## Kiểm tra sau khi làm
- Khung 0 là khung kết quả đẹp nhất + chữ hook.
- Chỗ cắt từ đoạn trích về clip 1 không làm người xem lạc: chữ hoặc lời câu đầu nối được ý ("Để coi nó từ đâu ra nè" chỉ khi lời có).

## Lỗi hay gặp
- Trích đoạn có lời → câu nghe hai lần, rối.
- Dùng cho trước/sau trên da (cấm, `_base.md` mục 9).
