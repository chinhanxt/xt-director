---
id: koc-noi
name: KOC nói vào máy (talking-head review)
area: hau-ky
description: Mẫu KOC nói vào máy như bạn bè: giọng là chính, phụ đề karaoke, B-roll chi tiết phủ lên lời, nhạc rất nhẹ hoặc không. Dùng cho luồng koc-review, kol, review có người nói nhìn máy.
triggers: KOC nói, nói vào camera, review nói chuyện, người nói nhìn máy, talking head, KOC review
inputs: clip người nói nhìn máy, ít nhất một clip cận sản phẩm
outputs: kế hoạch dựng 4 clip ~32 s: caption karaoke, broll phủ lời
examples: dựng video review mình nói vào máy | koc noi, them phu de karaoke | edit clip review này chèn cận sản phẩm
category: Review
duration_hint: 20-45
fits_skills: [koc-review, kol, review]
---

# Mẫu: KOC nói vào máy

## Khi dùng
Luồng `koc-review`, `kol`, `review`: phần lớn thời lượng là người nói nhìn máy, có ít nhất một clip cận sản phẩm hoặc thao tác.

## Dòng thời gian (4 clip, ~32 s)
| Giây | Beat | Hình | Chữ / hiệu ứng |
|---|---|---|---|
| 0–1,5 | Hook | Clip 1 cắt vào giữa câu hook (không chào hỏi) | Hook `per-word-rise` trên đầu; K01 |
| 1,5–10 | Lý do 1 | Clip 1–2 | K01 + K03; B-roll 1–1,5 s từ clip cận phủ lên lời đúng lúc nhắc chi tiết (L-cut) |
| 10–22 | Lý do 2 / thao tác | Clip 3 | `hw-arrow` vào chi tiết; nhãn K11 tên tính năng đã thấy |
| 22–32 | Kết luận + chốt | Clip 4 nhìn máy | CTA mềm; review trung lập: kết luận vừa phải, không ép mua |

## Phụ đề
K01 bắt buộc (người xem tắt tiếng). Nói nhanh > 4 âm tiết/giây → nhóm 3–4 âm tiết.

## Hook chữ
Lấy từ chính câu hook, rút gọn:
- `Thật lòng nha`
- `Dùng thử rồi nè`
- `Ưng nhất chỗ này`
- `Điều mình không ngờ`

## Cắt
- Rút hơi giữa câu > 300 ms còn 150 ms; câu lặp/nói vấp: cắt câu lỗi, giữ câu sau.
- Hai đoạn cùng khung cùng người cắt sát nhau sẽ nhảy hình: phủ B-roll lên chỗ nối, hoặc reframe tĩnh 100% → 110% một lần (không đổi qua lại, không chạy hiệu ứng).

## Chuyển cảnh
Cắt thẳng trên câu; B-roll vào/ra cắt thẳng. Không hiệu ứng chuyển cảnh nào là được.

## Motion graphics
Tối đa 1 phần tử đồ hoạ mỗi 4 s. Tên KOC `lt-soft-pill` chỉ khi người dùng đưa tên.

## Nhạc
Không nhạc, hoặc `music-lofi-chill-loop`/`music-ambient-piano` `volume_db` −4, duck bật. Không whoosh. Chime chỉ khi có lời mời mua.

## CTA
`Ai cần thì ghé giỏ hàng nha` / `Bình luận hỏi mình nha`. Review trung lập: `Lưu lại tham khảo nha` hoặc không CTA.

## Lỗi hay gặp
- Phụ đề chép theo kịch bản thay vì lời thật → luôn theo Whisper.
- Cắt giữa chữ để ép nhịp → chừa 30–200 ms.
- Nhạc to làm khó nghe → review ưu tiên giọng.
