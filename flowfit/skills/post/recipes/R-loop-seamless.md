---
id: R-loop-seamless
name: Vòng lặp liền — cuối video nối đầu video
area: hau-ky
description: Vòng lặp liền: cắt khung cuối khớp khung đầu và nối tiếng để TikTok phát lại không thấy đường nối. Dùng khi video không / ít thoại, khung cuối gần giống khung đầu, hoặc người dùng yêu cầu video lặp.
triggers: video lặp lại, cuối nối với đầu, xem hoài không thấy hết, loop liền, seamless loop, infinite loop
inputs: khung đầu và khung cuối video, bài nhạc (nếu có)
outputs: thao tác `clip.trim` (khung cuối), `audio.set` (nhạc khớp vòng), `fx.add`
examples: cho video lặp lại liền mạch | cuoi noi voi dau khong thay cho noi | làm loop như mấy video lookbook
category: retention
cost: vừa
---

# R-loop-seamless — Cuối nối đầu

## Khi dùng
- Lookbook, giấu mặt, gia dụng demo: người/vật kết thúc gần chỗ bắt đầu (đặt cốc về chỗ cũ, xoay đủ vòng).
- Người dùng yêu cầu video lặp, hoặc mẫu không CTA (study, review trung lập).

## Không dùng khi
- Có CTA cuối (CTA cần dừng, không nối vòng) — trừ khi CTA đặt giữa video.
- Câu thoại cuối và câu đầu không ghép được thành một câu tự nhiên.
- Khung cuối và khung đầu lệch bối cảnh/ánh sáng rõ.

## Các bước
1. So khung: `snapshot --at 0` và `snapshot --at <T_het - 0.04>`; chọn điểm `out` của clip cuối có tư thế/vị trí gần khung 0 nhất (lệch ≤ 60 px).
```json
{"op": "clip.trim", "index": <n-1>, "out": <t_khop_khung_0>}
{"op": "fx.add", "t0": <T_het - 0.25>, "t1": <T_het>, "block": "fade-through", "params": {"to": "first-frame", "wash": "none"}}
{"op": "audio.set", "music": "<bài lặp được, ví dụ music-lofi-chill-loop>"}
```
2. Chỗ lệch nhỏ còn lại: hoà 0,2–0,3 s cuối sang **khung đầu** của video (không sang đen).
3. Nhạc: chọn bài loop (`*-loop`), cắt video đúng bội số ô nhịp để nhạc lặp cũng liền; bỏ fade ra 1,2 s của nhạc ở cuối.
4. Thoại kiểu câu vòng: câu cuối dở dang nối vào câu đầu ("…và đó là lý do" → "Ai dáng nhỏ coi nè") chỉ khi lời thật cho phép.

## Số liệu
- Hoà cuối 0,2–0,3 s; không dùng khi lệch > 120 px (hoà sẽ thành người "ma").
- Không chữ nào treo qua điểm nối (chữ hook ở khung 0 vẫn được, vì đó là ảnh bìa).

## HyperFrames
`fade-through` (học cách hoà, đổi đích thành ảnh khung đầu, không qua màu nền). Ảnh khung đầu: xuất bằng ffmpeg từ khung 0 của bản dựng.

## Kiểm tra sau khi làm
- Phát nối hai lần liên tiếp (ghép tạm bản nháp ×2): không thấy giật ở điểm nối, tiếng không bụp.
- Nhạc lặp liền, không ngắt phách.

## Lỗi hay gặp
- Giữ fade nhạc 1,2 s ở cuối → lỗ tiếng ở điểm lặp.
- Loop có CTA cuối → CTA bị cắt ngang khi phát lại.
