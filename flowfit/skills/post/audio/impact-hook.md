---
id: impact-hook
name: Điểm nhấn âm thanh cho hook
area: hau-ky
description: Điểm nhấn âm thanh (tiếng đập, bùm) khi chữ hook đập vào 1,5 giây đầu. Dùng khi hook chữ 1–2 từ chưa có lời, nhất là sale và video không thoại.
triggers: tiếng đập hook, tiếng bùm đầu video, nhấn âm hook, impact, hit sfx, boom
inputs: chữ hook 0–1,5 s, thời điểm lời đầu tiên
outputs: audio.set music vào ngay giây 0 (impact riêng khi có B1)
examples: đầu video cho tiếng bùm cho mạnh | them tieng dap luc hien chu hook | hook nghe nhạt quá
---

# Điểm nhấn cho hook

## Khi dùng
Khung 0–1,5 s có chữ hook đập vào màn hình và chưa có lời, hoặc lời bắt đầu sau ≥ 0,4 s.

## Các bước
1. Cần bổ sung bộ trộn: B1. Hôm nay: nhạc vào từ giây 0 (fade 0,3 s) là điểm nhấn duy nhất; chọn bài vào ngay, không intro chậm (`chon-nhac-theo-nhip.md`).
2. Khi có B1: chữ đập → `impact-soft-2` hoặc `dry-thud` đúng khung chữ chạm vị trí cuối (không phải khung chữ bắt đầu bay), −10 dB so với giọng; sale năng lượng cao → `stinger-energetic-hit` (riser 1,2 s rồi hit: chỉ khi chữ hook vào ở giây ≥ 1,2, nên thường không hợp hook 0 s).
3. Hook có lời ngay khung đầu: không impact (che chữ đầu câu).
4. Fade vào 0,3 s của nhạc làm nhạc chưa đủ mức ở giây đầu; muốn nhạc vào đủ mức ngay khung 0 cần bổ sung bộ trộn: B3 (`fade_in`).

## Kiểm tra
- Impact trùng khung chữ đập ±1 khung; không nghe "bùm" trên lời.
- Giây đầu không có lặng tuyệt đối.

## Lỗi hay gặp
- Impact trầm (`dry-thud`) nghe mất trên loa điện thoại → chọn tiếng có dải giữa (`impact-soft-2`, `impact-wood-light`).
- Impact cho mọi chữ trong video → chỉ hook.
