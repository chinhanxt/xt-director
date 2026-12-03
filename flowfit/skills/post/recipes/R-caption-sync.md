---
id: R-caption-sync
name: Phụ đề khớp lời (mốc chữ, độ dài nhóm)
area: hau-ky
description: Kiểm và sửa phụ đề khớp lời nói: nhóm bắt đầu đúng lúc chữ đầu được nói, tắt sau chữ cuối ~0,2 s, nhóm ngắn cho khung dọc, không treo qua chỗ cắt. Dùng khi phụ đề hiện sớm / trễ, lệch tiếng, còn chữ đã cắt, hoặc sau khi đổi cắt / nối.
triggers: phụ đề lệch, sub lệch tiếng, sub chạy trễ, sub chạy trước, phụ đề hiện sớm, phụ đề hiện trễ, phụ đề không khớp lời, caption sync, subtitle timing
inputs: lời Whisper từng chữ (mốc timeline), track phụ đề hiện có, các chỗ cắt / nối
outputs: thao tác `caption.from_words` (tạo lại nhóm), `caption.set` (sửa từng nhóm)
examples: phụ đề lệch tiếng | sub hien truoc khi noi | phụ đề còn chữ đoạn đã cắt | chỗ nối phụ đề bị trễ
category: text
cost: nhẹ
---

# R-caption-sync — Phụ đề khớp lời

Luật nhóm chữ, ngắt dòng tiếng Việt và các kiểu K01–K16 ở `captions.md`; recipe này chỉ lo **mốc giờ**.

## Khi dùng
- Sau mọi thay đổi cắt / nối / tốc độ (`clip.trim`, `clip.cut_ranges`, `join.set`, `clip.audio_offset`, `clip.speed`).
- Người dùng nói phụ đề lệch, hiện sớm / trễ, còn chữ của đoạn đã cắt.

## Không dùng khi
- Sai chữ (Whisper nghe nhầm): sửa chữ bằng `caption.set`, giữ mốc (`ops.md` mục 4).
- Video không thoại: không phụ đề lời.

## Các bước
1. Đổi cắt / nối xong → tạo lại cả track từ lời đang dùng (server tự lấy mốc trên timeline mới):
```json
{"op": "caption.from_words", "style": "<Kxx đang dùng>"}
```
2. So từng nhóm với lời: `t0` nhóm = `t0` chữ đầu (sớm hơn ≤ 0,05 s), `t1` nhóm = `t1` chữ cuối + 0,1–0,2 s, không chạm nhóm sau.
3. J-cut (`audio_lead`): nhóm đầu của clip sau theo **tiếng**, tức sớm hơn hình; L-cut: nhóm cuối clip trước kéo qua chỗ nối theo tiếng.
4. Nhóm lệch còn lại → sửa đúng nhóm đó trong `caption.set` (gửi cả track, chỉ đổi mốc nhóm lệch).

## Số liệu
- Lệch cho phép ≤ 0,15 s so với tiếng (≈ 3–4 khung); chữ karaoke đổi trạng thái ≤ 1 khung.
- Khung dọc: nhóm 3–6 âm tiết, ≤ 20 ký tự mỗi dòng, ≤ 2 dòng; nhóm đứng 0,5–5 s.
- Không nhóm nào treo sau khi lời đã dứt > 0,3 s; không nhóm bắc qua chỗ nối có lặng.
- Khoảng trống giữa hai nhóm liền: ≥ 2 khung, hoặc nối sát nếu lời liền.

## Kiểm tra sau khi làm
- Xem có tiếng từng chỗ nối ± 1 s: phụ đề đổi cùng lúc tiếng đổi.
- Không còn chữ của đoạn đã cắt; mọi chữ nghe được đều có trên phụ đề.

## Lỗi hay gặp
- Tạo phụ đề trước rồi mới đổi kiểu nối → phụ đề lệch ở chỗ nối; luôn tạo lại sau bước cắt / nối.
- Kéo `t1` cho "dễ đọc" sang tận lời câu sau → hai câu lẫn nhau.

Nguồn tham khảo (viết lại, không chép): OpenMontage `skills/core/subtitle-sync.md`, `skills/creative/typography.md` (thời gian phụ đề), giấy phép AGPLv3.
