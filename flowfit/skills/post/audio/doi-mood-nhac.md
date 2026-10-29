---
id: doi-mood-nhac
name: Đổi mood nhạc giữa video (nỗi đau → giải pháp)
area: hau-ky
description: Đổi nhạc giữa video: nhạc căng ở hook nỗi đau, sang nhạc tươi khi sản phẩm giải quyết. Hợp kịch bản nỗi đau → giải pháp (sale-chot-don, truoc-sau) có điểm lật rõ trên hình.
triggers: đổi nhạc giữa video, nhạc căng rồi vui, chuyển mood nhạc, nỗi đau giải pháp, mood switch, PAS
inputs: điểm lật trên hình, bài căng và bài tươi
outputs: audio.set music (một bài tươi khi chưa có B5) + ghi chú trong chat
examples: đoạn đầu nhạc căng, tới khúc sản phẩm thì vui lên | doi nhac giua video dc ko | nhạc chuyển mood ở chỗ trước sau
---

# Đổi mood nhạc

## Khi dùng
Kịch bản PAS (nỗi đau → giải pháp) có một điểm "lật" rõ trên hình (bừa → gọn, match cut đổi trạng thái).

## Các bước
1. Cần bổ sung bộ trộn: B5. Chưa có → chọn thẳng bài tươi cho cả video; nỗi đau do hình và lời gánh. Báo trong chat: "chưa đổi nhạc giữa video được, dùng một bài tươi".
2. Khi có B5: đoạn 1 `music-tension-22s` hoặc `music-tension-soft` từ 0 tới điểm lật; đoạn 2 bài tươi từ điểm lật. Crossfade 0,3 s nếu lật bằng cắt thẳng; 0,6–0,8 s nếu lật bằng hoà. Đoạn căng ≤ 3 s.
3. Điểm lật ưu tiên trùng một khoảng không lời; có thể thêm `whoosh` (B1) hoặc một nhịp lặng 0,3–0,5 s trước bài tươi để cú lật nổi.
4. Bài tươi vào ở đầu câu nhạc của nó (cần B3 `in`).

## Kiểm tra
- Chỗ đổi bài không có hai phách lệch nhau chồng lên quá 0,3 s.
- Đoạn căng không kéo dài làm người xem khó chịu.

## Lỗi hay gặp
- Ba bài trong 30 s → rối; tối đa hai.
- Nhạc căng dưới lời mời mua → sai cảm xúc.
