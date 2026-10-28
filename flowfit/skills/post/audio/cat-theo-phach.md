---
id: cat-theo-phach
name: Cắt hình theo phách và câu nhạc
when: Video nhạc là chính hoặc nhiều đoạn không lời (lookbook, carousel nhiều sản phẩm, đổi đồ, không thoại); muốn cú cắt "ăn" nhạc.
---

# Cắt theo phách và câu nhạc

## Khi dùng
Đoạn không lời dài ≥ 4 s, hoặc chuỗi cảnh chỉ có nhạc. Không dùng cho đoạn đang nói: lời quyết định điểm cắt (`post/_base.md` mục 7), không phải phách.

## Các bước
1. Luật nghề: không cắt mọi cú vào phách (nghe như MV). Chỉ 1–2 khoảnh khắc chính khớp phách mạnh: cú lộ sản phẩm, cú đổi đồ, cú vào CTA. Các cú khác lệch vài khung so với phách nghe tự nhiên hơn.
2. Ưu tiên đầu ô nhịp và cuối câu nhạc (4 hoặc 8 ô nhịp) hơn phách lẻ. Ở 120 BPM: phách 0,5 s, ô nhịp 2 s, câu 8 s.
3. Hôm nay không có lưới phách: ước lượng BPM bằng tai hoặc đếm (bài `music-emotional-piano-loop` 138 BPM, phách ~0,435 s). Đặt điểm cắt bằng `clip.trim` sao cho thời điểm nối = k × phách tính từ giây 0 (nhạc luôn bắt đầu từ giây 0 của bài ở giây 0 video).
4. Cú lộ quan trọng: chuẩn bị nửa ô nhịp trước (riser, cần B1), cắt đúng phách mạnh.
5. Đo phách tự động và dời cắt về phách gần nhất ±120 ms: cần bổ sung bộ trộn: B4. Dời điểm vào bài để phách mạnh trùng cú lộ: cần bổ sung bộ trộn: B3.

## Kiểm tra
- Xem lại cú cắt chính ±0,2 s: hình đổi cùng lúc với phách mạnh (lệch ≤ 2 khung ở 24 fps là ổn).
- Không có cú cắt giữa động tác chỉ để khớp phách (cắt trên động tác vẫn thắng).

## Lỗi hay gặp
- Cắt hết vào phách → video máy móc, mỗi cảnh dài bằng nhau.
- Cắt đúng phách nhưng giữa chữ thoại → vi phạm luật không cắt giữa chữ; lời thắng.
- Tính phách khi nhạc đã lặp (bài ngắn): chỗ lặp làm lệch lưới; tính lại từ giây lặp.
