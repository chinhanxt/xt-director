---
id: giai-thich
name: Study / giải thích
area: hau-ky
description: Mẫu study / giải thích: một ý nhỏ, một ví dụ nhìn thấy được, nhịp bình tĩnh, phụ đề gọn, thẻ chữ chia ý, giấy xé chuyển ý, không CTA bán hàng. Dùng cho luồng study giải thích nội dung người dùng đưa.
triggers: video giải thích, video học, chia sẻ kiến thức, study, explainer, educational
inputs: clip người dẫn, nội dung người dùng cung cấp
outputs: kế hoạch dựng: caption, text.add thẻ chia ý, fx.add chuyển ý giấy xé
examples: dựng video giải thích này cho dễ hiểu | lam video study, ko can ban hang | edit clip chia sẻ kiến thức này
category: Giáo dục
duration_hint: 20-45
fits_skills: [study]
---

# Mẫu: Study / giải thích

## Khi dùng
Luồng `study`: người dẫn giải thích nội dung người dùng cung cấp.

## Luật riêng
- Chỉ dùng nội dung người dùng đưa; không thêm nguồn, số liệu, định nghĩa ngoài.
- Thẻ chữ chia ý phải chép đúng ý trong lời, không diễn giải thêm.
- Không CTA mua; được `Lưu lại ôn nha` / `Theo dõi phần sau nha`.

## Dòng thời gian (3 clip, ~32 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–2 | Câu hỏi | Clip 1 | Câu hỏi K07 (đánh máy) trên đầu khung |
| 2–12 | Ý chính | Clip 1 tiếp | K04 hoặc K13; thẻ ý `titlecard-calm` 2 s (bố cục dọc) |
| 12–24 | Ví dụ | Clip 2 | `hw-callout-circle` / `hw-underline` vào ví dụ; `marker-checklist-card` ≤ 3 dòng |
| 24–32 | Tóm lại | Clip 3 | Một dòng tóm tắt `hw-title`; CTA mềm |

## Phụ đề
K04 (gọn 2 dòng) hoặc K13 (viết tay, Pangolin). Câu hỏi K07.

## Hook chữ
- `Bạn có biết vì sao`
- `Hiểu trong một phút`
- `Nhầm hoài chỗ này`
- `Mẹo nhớ nhanh`
(Chỉ khi lời thoại hook đúng ý đó.)

## Chuyển cảnh
Cắt thẳng trong ý; giữa hai ý: `torn-paper-rip` hoặc `hw-scribble-transition` (tối đa 2), `page-turn` SFX.

## Nhạc
`music-lofi-lobby`, `music-lofi-tea`, `music-contemplation`; `volume_db` −3, duck bật. Không chime bán hàng.

## Mật độ
Thấp: một thẻ/nhãn mỗi 5–8 s. Mỗi thẻ đọc đủ 0,5 s + 0,3 s mỗi âm tiết.

## Lỗi hay gặp
- Thẻ chữ dài như slide → tối đa 2 dòng × 18 ký tự; dài hơn thì để lời nói.
- Thêm "theo nghiên cứu" → cấm.
