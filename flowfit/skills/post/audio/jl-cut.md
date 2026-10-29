---
id: jl-cut
name: J-cut / L-cut âm thanh
area: hau-ky
description: Cho tiếng clip sau vào trước hình (J-cut) hoặc lời clip trước kéo sang hình sau (L-cut) ở chỗ nối. Dùng khi lời bắt đầu ngay đầu clip sau, hoặc B-roll phủ lên lời còn dang dở.
triggers: J-cut, L-cut, tiếng vào trước hình, lời tràn sang cảnh sau, nối tiếng mềm, split edit
inputs: hai clip nối nhau, mốc lời đầu / cuối
outputs: clip.trim dời điểm nối, B-roll phủ lời (J/L thật khi có B9)
examples: cho tiếng vào trước hình chút | chỗ nối nghe cụt, làm L cut | loi bi cat ngang o cho chuyen canh
---

# J-cut / L-cut

## Khi dùng
Làm chỗ nối mềm: tai nghe tiếp diễn, mắt nhận cảnh mới. Luật dựng ở `post/_base.md` mục 7 (0,15–0,3 s; không J/L giữa hai bối cảnh khác hẳn).

## Các bước
1. Hôm nay không có J/L cho tiếng: tiếng mỗi clip bắt đầu và kết thúc cùng hình (afade 30 ms ở mép). Cần bổ sung bộ trộn: B9.
2. Cách gần đúng làm được hôm nay:
   - Câu clip trước dài quá điểm nối định cắt → dời điểm cắt ra sau chữ cuối +120–200 ms (`clip.trim out`), không cắt câu.
   - B-roll phủ lên lời (L-cut thật): phủ hình chi tiết bằng lớp hình trong HyperFrames trên cùng clip đang nói, tiếng clip đang nói giữ nguyên; đây là thao tác hình, không phải âm thanh.
   - Hai clip cùng bối cảnh, câu sau bắt đầu ngay: `join.set lien` hoặc `cut` sát chữ đầu −80–150 ms.
3. Khi có B9: J = `audio_lead` 0,15–0,3 s (tiếng clip sau vào trước), L = `audio_lag` 0,15–0,3 s; tiếng hai bên hoà 30–60 ms, không chồng hai giọng nói.

## Kiểm tra
- Không có hai giọng nói cùng lúc ở chỗ nối.
- Tiếng phòng hai bên chỗ nối không nhảy mức (khác bối cảnh → không J/L).

## Lỗi hay gặp
- J-cut kéo tiếng clip sau vào khi clip trước còn đang nói → chồng lời.
- Dùng `fade` (hoà 0,25 s) để giả J/L → hình ma người; `fade` chỉ cho đổi bối cảnh mềm.
