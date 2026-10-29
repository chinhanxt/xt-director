---
id: R-cut-dead-air
name: Cắt đứng chờ đầu/cuối clip
area: hau-ky
description: Cắt khúc người đứng chờ ở đầu hoặc cuối clip (0,3–1,5 s chưa nói, chưa động, đuôi đứng yên sau câu cuối). Dùng khi clip mở chậm vì nhịp lấy đà của Muse hoặc còn đuôi thừa ở cuối.
triggers: cắt đoạn đứng chờ, đầu clip bị đứng yên, cắt đuôi thừa, vào thẳng luôn, dead air, trim head, trim tail
inputs: analysis.clips[i].cuts (still / silence chạm đầu hoặc cuối clip)
outputs: thao tác `clip.trim` (t_in, t_out)
examples: đầu clip đứng im lâu quá, cắt bớt | vao thang luon dung cho | cuối clip 3 còn đuôi đứng yên, bỏ đi
category: cut
cost: nhẹ
---

# R-cut-dead-air — Cắt đứng chờ đầu/cuối clip

## Khi dùng
- Clip 1 mở bằng 0,3–1,5 s người đứng chờ (Muse hay có nhịp "lấy đà" trước khi nói/động).
- Cuối clip còn đuôi đứng yên sau chữ cuối hoặc sau khi động tác xong.
- `analysis.clips[i].cuts` có khoảng `still` hoặc `silence` chạm đầu (t0 gần 0) hoặc chạm cuối clip.

## Không dùng khi
- Khung đứng yên là khung đẹp nhất để làm ảnh bìa và đã có chữ hook đè lên: giữ tối đa 0,4 s.
- Clip cuối mẫu lookbook/giấu mặt cần giữ hình cho CTA đọc xong (xem R-cta-gio-hang).
- Đầu clip 2..N `continue`: phần đầu là khung nối từ clip trước → dùng R-cut-on-action.

## Các bước
```json
{"op": "clip.trim", "index": <i>, "in": <t_dong_dau - 0.12>}
{"op": "clip.trim", "index": <i>, "out": <t_dong_cuoi + 0.18>}
```
- `t_dong_dau` = min(`words[0].t0`, mốc bắt đầu chuyển động đầu tiên). Không có lời: `in` = `t1` của khoảng `still` chạm đầu.
- `t_dong_cuoi` = max(`words[-1].t1`, mốc kết thúc động tác cuối). Clip cuối video: cộng thêm thời gian giữ CTA (≥ 2 s tính từ lúc CTA lên).
- Làm từ clip cuối về clip đầu.

## Số liệu
- Lùi trước chữ đầu 0,08–0,15 s; sau chữ cuối 0,12–0,20 s (`_base.md` mục 7).
- Khung 0 của video phải có chuyển động hoặc sản phẩm rõ; hook không chờ quá 0,2 s.

## HyperFrames
Không cần khối. Cắt nằm ở bước ghép (ffmpeg).

## Kiểm tra sau khi làm
- Khung 0,0 s: có sản phẩm/mặt, không khung đen, không mắt nhắm.
- Nghe 0,5 s đầu: phụ âm đầu của chữ đầu tiên còn nguyên (không mất "kh", "th", "ch").
- Clip cuối: không cụt thanh điệu chữ cuối; CTA đọc trọn.

## Lỗi hay gặp
- Cắt sát `words[0].t0` → mất hơi đầu chữ vì mốc Whisper lệch 30–200 ms.
- Đem mốc timeline vào `in`/`out` (đây là mốc **file gốc**) → cắt sai ở clip 2..N.
