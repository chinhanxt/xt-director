---
id: captions
name: Thư viện kiểu phụ đề
area: hau-ky
description: Chọn và đặt phụ đề lời nói thật (Whisper) theo 16 kiểu K01–K16: nhóm chữ, ngắt dòng, tô từ khoá. Dùng khi video có lời và cần thêm hoặc đổi kiểu phụ đề.
triggers: phụ đề, kiểu phụ đề, sub, chữ chạy theo lời, tô từ khoá, karaoke, subtitles, captions
inputs: lời Whisper từng chữ, kiểu phụ đề muốn dùng
outputs: caption.set với kiểu K01–K16
examples: thêm phụ đề cho video | doi kieu sub karaoke | phụ đề to hơn, tô màu từ khoá
---
# THƯ VIỆN KIỂU PHỤ ĐỀ (16 kiểu)

Phụ đề là lời thật nghe được (Whisper), không phải chữ chèn. Chữ hook, nhãn, CTA xem `motion.md`. Mỗi video chọn **một** kiểu phụ đề chính, tối đa thêm **một** kiểu nhấn (ví dụ K03 từ khoá đổi màu trên nền K02). Gọi bằng id `K01`…`K16` trong `caption.set`.

## Luật chung cho mọi kiểu

### Dữ liệu và nhóm chữ
- Nguồn: Whisper từng chữ `[{text, start, end}]`. Tiếng Việt Whisper trả theo **âm tiết** ("giỏ", "hàng"); khi tô/nhấn từ khoá, gộp âm tiết thành từ ghép (`giỏ hàng`, `chất liệu`) và lấy `start` âm tiết đầu, `end` âm tiết cuối.
- Bỏ chữ Whisper bịa trong khoảng lặng cuối ("cảm ơn các bạn đã xem" khi không ai nói), bỏ token ký hiệu nhạc và ký tự lỗi. Hơn 20% token rác → chép lại bằng model lớn hơn hoặc báo người dùng.
- Ghép chữ Whisper với chữ phụ đề **theo vị trí**, không theo nội dung (chữ lặp sẽ lấy nhầm mốc).
- Nhóm: 2–4 âm tiết (năng lượng cao), 4–7 (trò chuyện), 6–10 trên 2 dòng (bình tĩnh). Ngắt nhóm ở cuối câu, ở khoảng lặng ≥ 150 ms, hoặc khi chạm giới hạn ký tự.
- Mỗi lúc chỉ **một nhóm** trên màn hình. Nhóm hiện tại hoặc trước `start` chữ đầu ≤ 50 ms, tắt ở hoặc sau `end` chữ cuối; có lệnh tắt cứng sau khi ra (`opacity 0` + `visibility hidden`). Nhóm đầu không hiện đúng 0,0 s: bắt đầu từ 0,1 s.
- Đường chữ: Be Vietnam Pro (xem `_base.md` mục 4). Kiểu nào trong kho dùng font khác → đổi font, giữ chuyển động.

### Ngắt dòng tiếng Việt
- Không tách **từ ghép / cụm cố định** qua hai dòng hoặc hai nhóm: `giỏ hàng`, `mọi người`, `chất liệu`, `váy lụa`, `đi làm`, `đi chơi`, `màu đen`, `size M`, `không phải`, `rất là`.
- Không để dòng/nhóm **kết thúc bằng hư từ**: `của, và, với, thì, là, mà, cho, để, những, các, một, cái, chiếc, rất, quá, đã, đang, sẽ, không`. Lượng từ đi cùng danh từ (`cái váy`, `chiếc túi`, `đôi giày`).
- Tiểu từ cuối câu `nè, nha, á, luôn, nhé, ha, đó` dính vào chữ trước, không đứng một mình đầu dòng.
- Số + đơn vị, giá người dùng đưa (`một trăm hai mươi chín nghìn`, `129.000đ`) ở cùng một dòng.
- Ngắt sau dấu phẩy hoặc chỗ ngừng tự nhiên trước; hai dòng cân nhau, dòng dưới không dài hơn dòng trên quá 1,3 lần (hình chóp ngược nhẹ đọc nhanh hơn).
- Không dấu chấm cuối phụ đề; giữ dấu hỏi, dấu chấm than nếu lời có. Không viết tắt (k, ko, dc), không teencode.

### Vị trí mặc định
- Dải phụ đề: đáy dòng cuối ở y 1180–1300, bề ngang chữ x 60–920 (tránh cột nút phải). Hộp chứa chiếm trọn bề ngang, căn giữa bằng `text-align`, không dùng `left:50%; translateX(-50%)`; `overflow: visible`.
- Sản phẩm/tay ở dải dưới trong đoạn đó → dời lên y 260–520 cho riêng các nhóm đó.
- Cỡ chữ: dùng `window.__hyperframes.fitTextFontSize(text, { fontFamily, fontWeight, maxWidth: 860 })`, nền 64 px, sàn 48 px; chữ phóng to để nhấn thì chia `maxWidth` cho hệ số phóng.
- Nền sáng (độ sáng sau chữ > 180): bắt buộc viền hoặc hộp; nền 60–180: viền + bóng; không bao giờ dải nền tối chạy hết khung.

### Mốc hiệu chỉnh
- Chữ đang nói (karaoke) đổi trạng thái tại `start` của chữ đó, sai số ≤ 1 khung (42 ms ở 24 fps).
- Chuyển động vào của nhóm ≤ 0,2 s; nhóm ra ≤ 0,12 s; không vừa làm mờ cả nhóm vừa làm mờ từng chữ (độ trong nhân nhau, nhìn như giật).

---

## K01. Karaoke viên thuốc (pill)
- **Khi dùng:** KOC nói nhiều, review, thử đồ có thoại. Kiểu an toàn nhất, mặc định khi người dùng không chọn.
- **Hình:** hộp bo tròn `rgba(17,17,17,.72)`, bo 28 px, đệm 18×30 px; chữ Be Vietnam Pro Bold 60–66 px, trắng `#FFFFFF`; chữ đang nói đổi màu nhấn `#FFD400`; chữ đã nói giữ trắng.
- **Nhóm:** 3–6 âm tiết, 1 dòng (tối đa 2 dòng × 20 ký tự).
- **Chuyển động:** hộp vào `opacity 0→1` + `y 12→0` 0,15 s `power3.out`; đổi màu chữ tức thì tại `start`; ra 0,1 s.
- **Khối:** `caption-pill-karaoke` (đổi font, đổi màu nhấn).

## K02. Viền đậm TikTok
- **Khi dùng:** sale, unbox, gia dụng; footage nhiều màu, sáng.
- **Hình:** Be Vietnam Pro ExtraBold 64–72 px, trắng, viền đen 8–10 px (`-webkit-text-stroke` + `paint-order: stroke fill`), bóng `0 4px 14px rgba(0,0,0,.45)`; không hộp.
- **Nhóm:** 2–5 âm tiết, 1–2 dòng, tối đa 18 ký tự/dòng.
- **Chuyển động:** từng chữ hiện đúng lúc nói (`opacity 0→1`, 0,06 s), không nảy. Nhóm ra 0,1 s.
- **Khối:** tự dựng bằng HTML/GSAP (lấy cách vẽ viền của `caption-emoji-pop`, bỏ emoji).

## K03. Từ khoá đổi màu (keyword pop)
- **Khi dùng:** lớp nhấn trên K01/K02/K04 — mỗi câu tối đa một từ khoá gắn với hình đang thấy (`vải rủ`, `che bụng`, `gọn`, `giỏ hàng`). Không nhấn tính từ rỗng (`đẹp`, `xinh`).
- **Hình:** từ khoá đổi màu nhấn, to hơn 1,15–1,25 lần, cùng font, đậm hơn một bậc; phần còn lại giữ kiểu gốc.
- **Chuyển động:** từ khoá vào `scale 0.9→1` 0,18 s `back.out(1.4)` đúng `start`; đứng yên tới hết nhóm. Không lặp lại nảy.
- **Khối:** `caption-editorial-emphasis` (giữ ý tương phản cỡ chữ, bỏ font serif) hoặc `inline-highlight` (vệt nền sau từ khoá).
- **Giới hạn:** ≤ 1 từ khoá mỗi 2 giây.

## K04. Gọn 2 dòng (clean)
- **Khi dùng:** lookbook, mỹ phẩm, study, review trung lập — khi hình đẹp và cần yên.
- **Hình:** Be Vietnam Pro SemiBold 54–58 px, trắng, bóng mềm `0 2px 10px rgba(0,0,0,.55)`, không viền; tối đa 2 dòng × 24 ký tự; căn giữa.
- **Nhóm:** theo câu hoặc vế câu, 6–12 âm tiết.
- **Chuyển động:** cả nhóm `opacity` + `blur 6→0 px` 0,15 s; ra 0,12 s. Không hiệu ứng từng chữ.
- **Khối:** `soft-blur-in` hoặc `per-word-crossfade` (bản mềm).

## K05. Một chữ đập (single-word punch)
- **Khi dùng:** hook 1,5 s đầu, câu chốt ngắn, mẫu sale năng lượng cao; nói nhanh 2–3 âm tiết mỗi nhịp.
- **Hình:** Be Vietnam Pro Black 110–150 px, VIẾT HOA cho ≤ 2 âm tiết, viền đen 10 px; giữa khung theo chiều ngang, y 900–1100 **chỉ khi không che mặt/sản phẩm**, ngược lại đặt y 300–520.
- **Nhóm:** 1–2 âm tiết (một từ ghép).
- **Chuyển động:** vào `y 30→0` + `opacity` 0,12 s, hướng vào luân phiên trái/phải; không phóng to thu nhỏ, không rung.
- **Khối:** `caption-kinetic-slam` (bỏ phần đổi cỡ), `headline-slam` cho một chữ hook duy nhất.
- **Giới hạn:** chỉ trong tối đa 4 giây liên tục; sau đó chuyển về K02.

## K06. Bật nảy từng chữ (bouncy pop-in)
- **Khi dùng:** unbox, đồ chơi, gia dụng vui, KOC trẻ.
- **Hình:** như K02 nhưng 60–66 px, chữ đang nói màu nhấn.
- **Chuyển động:** mỗi chữ `scale 0.6→1` 0,2 s `back.out(1.6)`, so le theo `start`; không nảy lại khi đã hiện.
- **Khối:** `spring-pop` (cho từng chữ), hoặc `caption-gradient-fill` bỏ gradient, giữ kiểu vào đàn hồi.

## K07. Đánh máy (typewriter)
- **Khi dùng:** câu hỏi mở đầu, "POV", tin nhắn, study; giọng đều, không vội.
- **Hình:** Be Vietnam Pro Medium 54 px hoặc JetBrains Mono 46 px, trắng trên hộp `rgba(17,17,17,.7)`; con trỏ nháy màu nhấn.
- **Chuyển động:** ký tự hiện dần sao cho chữ cuối của nhóm hiện xong đúng `end` của nó (tốc độ tính theo độ dài, không cố định); con trỏ nháy 0,5 s.
- **Khối:** `typewriter`, `typed-prompt` (nhịp gõ người thật).
- **Lưu ý:** dấu tiếng Việt là ký tự tổ hợp: đếm theo grapheme (chuỗi đã chuẩn hoá NFC), không theo code unit.

## K08. Hộp nền từng dòng (boxed highlight)
- **Khi dùng:** footage rất rối/sáng (bếp, ngoài trời), người xem tắt tiếng.
- **Hình:** mỗi dòng một hộp trắng `#FFFFFF` bo 14 px, chữ đen `#111111` Be Vietnam Pro Bold 58 px; hoặc hộp màu nhấn + chữ đen cho từ khoá.
- **Chuyển động:** hộp quét từ trái sang phải `scaleX 0→1` 0,18 s, chữ hiện theo sau 0,05 s.
- **Khối:** `caption-highlight` (vệt nền theo chữ đang nói; đổi đỏ thành màu nhấn shop), `lt-soft-pill` cho nhãn rời.

## K09. Quét lộ chữ (clip wipe)
- **Khi dùng:** phụ kiện, giày, mỹ phẩm — cảm giác cao cấp, gọn.
- **Hình:** Be Vietnam Pro SemiBold 56 px, trắng, bóng mềm.
- **Chuyển động:** từng chữ lộ ra bằng `clip-path` trái → phải 0,14 s, so le đúng `start`.
- **Khối:** `caption-clip-wipe`.

## K10. Đổi độ đậm (weight shift)
- **Khi dùng:** lookbook dạo phố, thang cuốn, ít lời, nhạc chậm.
- **Hình:** Be Vietnam Pro Regular → Bold, 56–60 px, trắng; chữ đang nói đậm, chữ khác nhạt 70%.
- **Chuyển động:** đậm/nhạt chuyển trong 0,2 s; nhóm vào bằng `blur 8→0 px`.
- **Khối:** `caption-weight-shift`, `blur-in`.
- **Lưu ý:** bản Be Vietnam Pro trên máy là các file độ đậm riêng (không phải variable font): đổi `font-weight` giữa các bậc có file, không nội suy.

## K11. Nhãn sticker (không emoji)
- **Khi dùng:** câu ngắn đắt giá (`Mặc đi làm được luôn`), giấu mặt (không thoại, chữ thay lời), gia dụng.
- **Hình:** nhãn giấy trắng ngà `#FFF8E7` bo 12 px, nghiêng −3° đến 3°, bóng `0 6px 18px rgba(0,0,0,.25)`; chữ Be Vietnam Pro ExtraBold 52 px `#111111` hoặc Pangolin 56 px; tối đa 2 dòng × 16 ký tự.
- **Chuyển động:** `scale 0.85→1` + `rotate` về góc cuối 0,25 s `back.out(1.4)`; SFX `pop-1` hoặc `paper-handle-1`.
- **Khối:** `hw-box-label`, `spring-pop`, `hw-text-cloud` (bong bóng thoại có đuôi chỉ về người nói).
- Không dùng emoji, icon mặt cười thay chữ.

## K12. Song ngữ sẵn sàng (bilingual-ready)
- **Khi dùng:** chỉ khi người dùng đưa bản dịch (hoặc yêu cầu dịch và duyệt). Không tự dịch rồi đăng.
- **Hình:** dòng tiếng Việt chính như K04 (56 px); dòng phụ Noto Sans Medium 38–40 px, trắng 85%, ngay dưới, cách 10 px. Tối đa 1 dòng mỗi ngôn ngữ.
- **Chuyển động:** hai dòng vào cùng lúc, như K04.
- **Khối:** tự dựng bằng HTML/GSAP (cấu trúc như K04, thêm một span con).
- **Lưu ý:** dòng phụ dài hơn → nhóm theo câu dài hơn, không tách dòng chính ra nhiều nhóm vì dòng phụ.

## K13. Ghi chú viết tay
- **Khi dùng:** study, đồ học tập, mẹo gia dụng, video ấm áp kiểu nhật ký.
- **Hình:** Pangolin hoặc Patrick Hand 62 px, đen `#1A1A1A` trên dải giấy, hoặc trắng viền mảnh 4 px; gạch chân nguệch ngoạc dưới từ khoá màu nhấn.
- **Chuyển động:** từng chữ hiện theo `start`; gạch chân vẽ 0,3 s khi từ khoá được nói.
- **Khối:** `hw-title` (tô từng chữ theo một biến), `hw-underline`, `marker-highlight`.

## K14. Chữ trong vệt nền quét (TikTok highlight đỏ)
- **Khi dùng:** sale/flash, câu nói nhanh, cần năng lượng nhưng không đập chữ.
- **Hình:** chữ trắng Be Vietnam Pro Bold 62 px; vệt nền màu nhấn (đỏ `#FF2D55` cho sale) chạy dưới chữ đang nói, bo 10 px.
- **Chuyển động:** vệt trượt từ chữ trước sang chữ sau trong 0,08 s tại `start`.
- **Khối:** `caption-highlight`, `mk-callout-highlight` (tô theo một biến, khớp giọng).

## K15. Đảo màu tự động
- **Khi dùng:** nền nửa sáng nửa tối (gương, cửa sổ) làm chữ trắng mất ở một nửa; review đồ công nghệ.
- **Hình:** chữ trắng `mix-blend-mode: difference`, Be Vietnam Pro ExtraBold 64 px.
- **Khối:** `caption-blend-difference`.
- **Lưu ý:** không dùng trên sản phẩm màu bão hoà mạnh (đỏ → chữ xanh lục chói); kiểm khung thật.

## K16. Chữ sau lưng người (chờ GĐ H6)
- **Khi dùng:** lookbook, hook điện ảnh — chữ to sau đầu người mẫu.
- **Điều kiện:** cần mặt nạ tách người (`PLAN-hau-ky.md` §5b). Chưa có mặt nạ thì **không dùng**, thay bằng K05 ở vùng trên.
- **Hình:** Be Vietnam Pro Black 180–240 px, che 30–55% bởi đầu/vai.
- **Khối:** `caption-parallax-layers` (đổi font), xếp lớp video → chữ → mặt nạ người.

---

## Chọn nhanh

| Mẫu dựng | Chính | Nhấn |
|---|---|---|
| Thử đồ, KOC review, mỹ phẩm | K01 | K03 |
| Sale, flash | K02 hoặc K14 | K05 ở hook + chốt |
| Unbox, gia dụng | K02 hoặc K06 | K03, K11 |
| Lookbook, phụ kiện, giày | K10 hoặc K09 | K16 (khi có mặt nạ) |
| Giấu mặt (không thoại) | không phụ đề lời; K11 cho chữ thay lời | — |
| Study | K04 hoặc K13 | K07 cho câu hỏi |
| Nhiều sản phẩm | K02 | K11 tên món |

## Không dùng cho video bán hàng (có trong kho nhưng lệch giọng)
`caption-glitch-rgb`, `caption-matrix-decode`, `caption-neon-glow`, `caption-neon-accent`, `caption-particle-burst`, `caption-texture`, `caption-camera-follow` (camera bay theo chữ, đọc khó trên điện thoại), `caption-emoji-pop` nguyên bản (có emoji). Người dùng yêu cầu đích danh thì dùng, đổi font sang Be Vietnam Pro.
