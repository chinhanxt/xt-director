---
id: R-cut-silence-breath
name: Cắt khoảng lặng, giữ hơi thở
area: hau-ky
description: Cắt khoảng lặng giữa hai câu trong cùng clip (trên 300 ms) nhưng chừa lại hơi thở để lời không dính chùm. Dùng khi clip có thoại bị auto-editor báo silence, hoặc video dài hơn khung cần rút gọn trước tiên.
triggers: cắt khoảng lặng, bỏ chỗ im lặng, nói ngắt quãng, giữ hơi thở, silence cut, remove pauses, tighten dialogue
inputs: analysis.clips[i].cuts kind silence, lời chép có mốc từ
outputs: thao tác `clip.cut_ranges`, `caption.from_words`
examples: cắt mấy chỗ im lặng đi | noi bi ngat quang qua, cat bot | bỏ khoảng lặng mà đừng cắt mất hơi thở
category: cut
cost: nhẹ
---

# R-cut-silence-breath — Cắt khoảng lặng, giữ hơi thở

## Khi dùng
- KOC/review có thoại, `analysis.clips[i].cuts` có `kind: "silence"` dài ≥ 0,4 s giữa hai câu.
- Video dài hơn khung người dùng chọn: đây là cách rút gọn đầu tiên, trước khi bỏ beat.

## Không dùng khi
- Khoảng lặng có động tác cần thấy (đang xoay, mở nắp, chạm vải): giữ hình, chỉ rút phần đứng yên.
- Mẫu lookbook, study, giấu mặt: được để 300–500 ms.
- Ngay trước câu chốt: một nhịp ngừng 250–350 ms làm câu chốt nặng hơn; giữ lại.

## Các bước
```json
{"op": "clip.cut_ranges", "index": <i>, "ranges": [[<s1.t0 + 0.06>, <s1.t1 - 0.10>], [<s2.t0 + 0.06>, <s2.t1 - 0.10>]]}
{"op": "caption.from_words", "style": "<Kxx>"}
```
- Lấy khoảng từ `cuts` (đã chừa 50 ms quanh chữ), thu thêm hai đầu để **còn lại 120–200 ms** im lặng mỗi chỗ.
- Mọi khoảng của một clip gửi trong **một** `clip.cut_ranges`. Nhiều clip: làm từ clip cuối về đầu (clip bị tách thành nhiều clip, index phía sau tăng).
- `caption.from_words` sau cùng để nhóm chữ tính lại theo mốc mới.

## Số liệu
- Còn lại giữa hai câu: 120 ms (năng lượng cao) tới 200 ms (trò chuyện).
- Không cắt khoảng < 300 ms. Quá 3 jump cut trong 6 s mà không có gì che → thêm R-broll-detail hoặc R-cut-jump-reframe.

## HyperFrames
Không cần khối. Mỗi khoảng cắt sinh một chỗ nối `cut` (jump cut).

## Kiểm tra sau khi làm
- Nghe mọi chỗ cắt: không tiếng "tặc", không nuốt chữ, vẫn có hơi thở.
- Xem ±0,2 s quanh chỗ cắt: đầu/vai nhảy > 60 px → che bằng R-broll-detail hoặc R-cut-jump-reframe.
- Phụ đề không treo qua chỗ cắt.

## Lỗi hay gặp
- Xoá hết lặng → giọng dồn dập như máy đọc.
- Cắt cả tiếng hít vào trước câu: chừa 80–150 ms trước chữ đầu.
- Tiếng nền đổi đột ngột ở chỗ cắt → R-sfx-room-tone.
