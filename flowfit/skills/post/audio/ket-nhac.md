---
id: ket-nhac
name: Kết nhạc ở cuối video
area: hau-ky
description: Cho nhạc kết gọn dưới CTA và giây cuối, fade trùng câu chốt, không cụt không lê thê. Mọi video có nhạc; dùng khi đoạn cuối nghe cụt hoặc kéo dài.
triggers: kết nhạc, nhạc tắt cụt, fade cuối, nhạc cuối video, outro nhạc, music ending
inputs: câu chốt, thời điểm CTA, thời lượng video
outputs: clip.trim đuôi clip cuối, nhạc fade 1,2 s
examples: cuối video nhạc tắt cụt quá | nhac ket muot hon | cắt bớt đuôi cho nhạc hết đúng chỗ CTA
---

# Kết nhạc

## Khi dùng
2–3 giây cuối: CTA đang hiện, câu chốt vừa nói xong. Nhạc kết dở dang làm video "cụt"; kết quá dài làm người xem lướt trước khi thấy CTA.

## Các bước
1. Hôm nay: nhạc luôn fade ra 1,2 s ở cuối video. Đảm bảo video không dài quá câu chốt + 1,5–2 s để fade trùng CTA (`clip.trim` đuôi clip cuối).
2. Câu chốt kết sát cuối (< 0,6 s trước hết video): chime đặt ở `duration − 0,6` (bộ trộn tự kẹp); thêm 0,8–1,2 s hình sau câu chốt bằng `clip.trim` để chime và fade có chỗ.
3. Kết đúng cuối câu nhạc (nốt kết của bài) thay vì fade: cần bổ sung bộ trộn: B3 (`music_end: "phrase"`, hoặc `music_in` sao cho câu nhạc kết đúng giây cuối).
4. Stinger kết (`stinger-outro-soft`, `stinger-win-*`) thay cho fade: cần bổ sung bộ trộn: B1 + B3. Tối đa một tiếng kết: stinger hoặc chime.

## Kiểm tra
- Giây cuối: nhạc đang nhỏ dần, không cắt ngang nốt; không có đuôi đen im lặng.
- CTA chữ còn trên màn hình khi nhạc hết.

## Lỗi hay gặp
- Để 3–4 s hình trống sau câu chốt để "nhạc kết" → người xem lướt; tối đa 2 s.
- Chime + stinger cùng lúc → hai tiếng kết chồng nhau.
