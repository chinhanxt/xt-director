---
id: motion
name: Từ vựng motion graphics
area: hau-ky
description: Tên khối HyperFrames có thật và luật vào / ra cho chữ hook, nhãn, CTA, hiệu ứng đồ hoạ. Dùng khi cần thêm motion graphics, chữ động hoặc hiệu ứng lên video.
triggers: motion graphics, chữ động, hiệu ứng chữ, khối hyperframes, nhãn sản phẩm, lower third, kinetic text, overlay
inputs: timeline video, ý hiệu ứng cần thêm
outputs: fx.add với tên khối HyperFrames
examples: thêm chữ động ở đầu | them hieu ung nhan san pham | làm cái CTA bay vào cuối video
---
# TỪ VỰNG MOTION GRAPHICS

Mọi tên khối dưới đây có thật trong kho HyperFrames (`npx hyperframes catalog`). "Khối" (block) là một cảnh có timeline riêng, gắn bằng `data-composition-src`; "thành phần" (component) là đoạn HTML/CSS/JS chép vào cảnh. Hầu hết khối được thiết kế 1920×1080: khi dùng trong video dọc phải bố cục lại cho 1080×1920 (chữ ×1,35, đặt trong vùng an toàn `_base.md` mục 3). Không có khối phù hợp → ghi "tự dựng bằng HTML/GSAP" và mô tả, không bịa tên.

Danh sách khối được cài sẵn vào project render ở GĐ H2. Lúc dựng, chỉ chọn trong danh sách đã cài; cần khối chưa cài thì báo người dùng, không tự cài (`add` cần mạng).

Luật chung: vào 0,3–0,5 s (`power3.out`/`expo.out`), ra ngắn hơn 40–50%, đứng yên khi đã vào; không lặp nhấp nháy/thở/lơ lửng; không đặt lên mặt hoặc chi tiết sản phẩm đang khoe; mật độ theo `_base.md` mục 10.

## 1. Chữ hook (1,5 s đầu)

| Kiểu | Khối | Thời gian | Ghi chú |
|---|---|---|---|
| Từng chữ nổi lên từ mờ | `per-word-rise`, `blur-in` | mỗi chữ 0,13 s, cách 0,07 s | Mặc định cho hook câu ngắn |
| Một chữ đập | `headline-slam` | 0,25 s, rung 3 khung một lần duy nhất | Chỉ hook sale/unbox |
| Câu dựng dần từ phải | `kinetic-center-build` | 0,6–0,9 s cả câu | "Ai dáng nhỏ thì coi nè" |
| Một chữ trong câu xoay vòng | `kinetic-type-swap`, `ticker-takeover` | 0,1 s mỗi lần xoay | "Đi làm / đi chơi / đi tiệc" — chỉ với lựa chọn có thật |
| Gạch chữ cũ thay chữ mới | `strikethrough-replace`, `caret-swap` | 0,5 s | Bừa → gọn, mỏng → dày (chỉ khi footage cho thấy) |
| Thay dòng | `line-swap`, `text-match-cut` | 0,3 s | Nối hook sang ý thứ hai |
| Chữ viết tay | `hw-write-title`, `hw-title` | 0,8–1,2 s | Mẫu study, cozy (font Pangolin) |
| Chữ có vệt bút dạ | `marker-highlight`, `vox-annotate` | 0,4 s vệt | Nhấn một từ khoá |

Hook trong bản xuất: 8 kiểu `style.preset` H01–H08 tự dựng bằng CSS + GSAP (`post_hf.py`, bảng chọn ở `recipes/R-hook-text.md`), không dùng khối ngoài. Dải 20–34 % chiều cao, 1–3 dòng cân, rộng ≤ 86 % khung; một chuyển động vào, đứng yên, ra bằng mờ 0,15 s. Chữ hook khác lời nói: rút còn 3–7 âm tiết, cùng ý.

## 2. Mũi tên, khoanh vùng, chỉ sản phẩm

| Kiểu | Khối | Thời gian | Đặt ở đâu |
|---|---|---|---|
| Mũi tên vẽ tay | `hw-arrow` | vẽ 0,4–0,6 s | Đầu mũi tên cách mép sản phẩm 20–40 px, thân mũi tên từ vùng trống |
| Bút vẽ vòng / gạch / mũi tên | `cursor-annotate` | 0,6–0,9 s | Quanh chi tiết (cổ áo, khoá, đế) |
| Vòng elip quanh vật | `hw-callout-circle`, `outline-draw` | 0,5 s | Elip lớn hơn vật 15–25% |
| Mũi tên bay theo cung | `arc-motion-path` | 0,5 s | Dẫn mắt từ chữ tới sản phẩm |
| Vòng + chip đếm ngược | `yt-circle-pointer` | 0,5 s | Chỉ dùng phần vòng; tắt nhịp đập của chip |
| Vệt sáng chạy qua chuỗi điểm | `tracing-beam` | 0,8 s | Nhiều chi tiết theo thứ tự |

- Mũi tên luôn trỏ vào vật đang được nói tới trong lời, đúng lúc nói (± 0,2 s).
- Một mũi tên/khoanh một lúc. Đi kèm nhãn ngắn ≤ 4 âm tiết (`Khoá kim loại`) chỉ khi người dùng hoặc lời thoại nói ra chi tiết đó.

## 3. Khung giá, ưu đãi (chỉ khi người dùng đưa)

- **Tự dựng bằng HTML/GSAP**: thẻ bo 20 px nền màu nhấn, giá Be Vietnam Pro Black 72–96 px đúng nguyên văn người dùng đưa (`129.000đ`), dòng phụ 40 px (`Đang có ưu đãi` — chỉ khi có). Giá gạch (giá gốc) chỉ khi người dùng đưa cả hai số.
- Vào: `spring-pop` (0,3 s, vượt 1 lần) hoặc `gloss-sweep` (đáp xuống + một vệt bóng). Số chạy: `number-wheel` hoặc `number-pop-in` 0,4–0,6 s — không đếm từ 0 lên.
- Đặt y 300–560 hoặc cạnh sản phẩm, không ở dải dưới (trùng ghim giỏ hàng). Giữ ≥ 2 s.
- Không có giá từ người dùng → **không có khối này**, không ghi "giá tốt", "giá sốc", "rẻ nhất".

## 4. Nhãn, sticker, bong bóng

| Kiểu | Khối | Ghi chú |
|---|---|---|
| Nhãn giấy viết tay | `hw-box-label` | Tên món, tính năng thấy được |
| Nhãn bật nảy | `spring-pop`, `badge-pop` | Một lần vượt, rồi đứng yên |
| Bong bóng thoại | `hw-text-cloud` | Đuôi chỉ về người nói; giấu mặt dùng thay lời |
| Danh sách điểm nổi bật | `mk-specs-list`, `marker-checklist-card` | Chỉ ý đã thấy trong footage; tối đa 3 dòng |
| Viên thuốc chữ | `lt-soft-pill`, `lt-clean-bar` | Tên KOC/shop khi người dùng đưa |
| Băng dính, giấy cho dừng hình | `freeze-frame-dressing` | Dùng với dừng hình (mục 9) |

Không emoji, không sticker mặt cười, không icon lửa/tim nhấp nháy. SFX `pop-1`/`pop-2` cho nhãn bật, `paper-handle-1` cho giấy.

## 5. Ánh sáng, chất phim, tập trung

| Hiệu ứng | Khối | Mức dùng |
|---|---|---|
| Vệt sáng lướt qua sản phẩm/khung | `light-sweep-pass` | 0,8–1,2 s một lần; ngắt nhịp thay cho zoom |
| Vệt bóng lướt qua chữ | `text-shimmer`, `shimmer-sweep` | Một lần trên CTA hoặc tên sản phẩm |
| Light leak | `organic-light-leak-overlay` (CSS, nhẹ), `light-leak` (shader) | Mở/kết lookbook, nối mềm |
| Đèn flash nhẹ | `editorial-flash-overlay` | Chỗ match cut đổi đồ, 4–6 khung |
| Hạt phim | `grain-overlay` | Độ trong ≤ 0,06; chỉ lookbook/điện ảnh; không trên mỹ phẩm (làm da sần) |
| Viền tối | `vignette` | ≤ 25%, kéo mắt vào giữa |
| Spotlight sản phẩm | `yt-feather-highlight` | Làm tối quanh elip có sản phẩm 30–45%, 1,5–2,5 s |
| Màu/grade | grade preset `warm-daylight` | Cường độ ≤ 0,4; so màu sản phẩm với ảnh |

## 6. Bố cục: chia đôi, khung nhỏ, lưới

- **Chia đôi dọc** (trên/dưới): mỗi nửa 1080×960; dùng cho so sánh hai trạng thái thật hoặc hai góc của cùng sản phẩm. Khối: `before-after-wipe` hoặc `comparison-split` (vạch chia quét), `split-tilt-cards` (hai thẻ mở như sách).
- **Khung nhỏ (PiP)**: clip 9:16 thu nhỏ 312×555 đặt x 738, y 220 (trên phải, dưới thanh trạng thái, trên cột nút) hoặc x 30, y 220 (trên trái); bo 24 px, viền trắng 4 px. Vào/ra 0,4/0,25 s. Tự dựng bằng HTML/GSAP theo toạ độ trên; không đặt PiP ở dải dưới.
- **Lưới nhiều món**: `mk-placeholder-grid` (2-up, 3-up, 4-up, anh hùng + hai), `stagger-cascade`, `grid-card-assemble`.
- **Carousel món**: `screen-flow-carousel` (2–5 khung trên một ray, món giữa nổi), `velocity-throw-snap` (ray quăng nhanh rồi dừng đúng món), `swipe-rail`, `spring-stack-shuffle`. Các khối `carousel-*` (circle/orbit/path/vision) là 3D 1920×1080, nặng; chỉ dùng cho mở đầu tổng hợp, tối đa 3 giây.

## 7. Chuyển động máy (một cái mỗi cảnh)

- Clip Muse đã có sẵn một chuyển động máy chậm → **không thêm** chuyển động máy hậu kỳ lên clip đó.
- Clip tĩnh (`locked-off`) dài > 5 s được thêm **một** chuyển động chậm một hướng suốt cảnh: đẩy vào 100% → 106–108% hoặc trượt ngang 30–60 px, `power2.inOut`, đặt trên wrapper chứ không trên phần tử video. Khối trợ giúp: `yt-camera-move` (chỉ dùng một hàm một hướng), `drift-hold` cho thẻ chữ.
- **Cấm:** `camera-shake`, `beat-accent` (nhịp đập phóng to chủ thể), `beat-pulse-background`, `cursor-zoom-follow`, `ui-focus-zoom` trên footage người, mọi kiểu phóng to theo nhịp nhạc, đẩy vào rồi kéo ra trong cùng cảnh.
- `rack-focus`, `camera-dolly-zoom` là WebGL 3D cho cảnh dựng, không áp lên footage.

## 8. Chuyển cảnh

Kiểu nối thật (`join.set type`, #120): `fade`, `blur`, `fade-through`, `flash`, `light-leak`, `whip`, `iris`, `zoom` — bảng chọn ở `recipes/R-trans-chon-kieu.md`. Các khối dưới đây là tham khảo cho cách dựng (fx.add chỉ dùng khối đã cài trong `flowfit/hf/compositions`). Xem thêm bảng chọn trong `_base.md` mục 7. Tên khối hay dùng:
- Nối mềm: `fade-through`, `per-word-crossfade` (cho chữ), `domain-warp-dissolve`.
- Morph/vật dẫn: `cross-warp-morph`, `morph-swap`, `type-match-cut`, `text-match-cut`, `match-cut` (mẫu vòng tròn trùng khớp — học cách khớp, không gắn nguyên).
- Whip: `whip-pan-cut`, `cut-the-curve`, `whip-pan`, `directional-wipe`.
- Mở ra: `iris-reveal`, `sdf-iris`, `curtain-reveal` (rèm sân khấu — chỉ cho màn mở hàng mới).
- Xuyên qua: `zoom-through-transition` (1 lần/video), `cinematic-zoom` (shader, thay thế).
- Giấy/vẽ: `torn-paper-rip`, `paper-collage-reveal`, `hw-scribble-transition`, `ink-bleed-reveal`.
- Kỹ thuật số: `chromatic-aberration-wipe`, `glitch`, `grid-pixelate-wipe`, `halftone-dissolve`.
- Tham khảo kiểu (không gắn nguyên): `transitions-push`, `transitions-light`, `transitions-dissolve`, `transitions-radial`, `transitions-blur`.
- Chuyển cảnh dài 0,25–0,5 s; whoosh `whoosh-short`/`whoosh-soft` kết thúc đúng điểm nối.

## 9. Dừng hình, ảnh động một vùng

- Dừng hình khung đẹp nhất (sản phẩm trọn, mặt rõ) 0,6–1,2 s để đặt nhãn/giá: xuất khung tĩnh thành clip riêng, trang trí bằng `freeze-frame-dressing`. Tối đa 1 lần/video.
- `cinemagraph`: ảnh tĩnh có một vùng chuyển động (vải bay) — cho mở đầu lookbook; cần khung tĩnh sạch.

## 10. Chữ bám theo vật (follow-object)

- Cần dữ liệu tracking `track.json` (`PLAN-hau-ky.md` §5b, GĐ H6). Chưa có: **đặt vị trí cố định có keyframe tay** — xem khung ở 0,5 s một lần (`snapshot --at`), ghi toạ độ sản phẩm, cho nhãn/mũi tên đi theo các điểm đó bằng tween `power1.inOut`; chỉ khi sản phẩm di chuyển < 200 px trong đoạn. Di chuyển nhiều hơn → bỏ nhãn bám, dùng nhãn cố định ở vùng trống.
- Đường đi định sẵn: `offset-path-traveler`.
- Khi có `track.json`: nội suy hộp bao theo mốc giờ, nhãn cách mép hộp 24 px phía có nhiều khoảng trống hơn.

## 11. CTA cuối

| Kiểu | Khối | Ghi chú |
|---|---|---|
| Câu mời + viên thuốc nút | `cta-close`, `cta-lockup` | `Xem giỏ hàng nha` / `Lưu lại kẻo lạc` — theo lời chốt |
| Chạm vào nút | `gesture-tap`, `touch-indicator` | Một lần chạm 0,4 s |
| Mũi tên chỉ ghim giỏ hàng | `hw-arrow` | Chỉ xuống trái về phía y ~1400 (ghim giỏ hàng TikTok Shop); thân mũi tên trong vùng an toàn |
| Vệt bóng qua nút | `text-shimmer` | Một lần |
| Pháo giấy | `confetti` | Chỉ sale, một lần, ≤ 1 s |
| Theo dõi kênh | `tiktok-follow` | Chỉ khi người dùng đưa tên tài khoản và ảnh |

- CTA không vẽ biểu tượng giỏ hàng giả của TikTok; chỉ chữ + mũi tên.
- Review trung lập, study: CTA mềm (`Lưu lại xem sau nha`) hoặc không CTA.
- Lời chứng thực, số sao, logo khách hàng (`testimonial-card`, `star-rating-fill`, `logo-wall`, `social-proof-card`): chỉ với nội dung thật người dùng đưa nguyên văn.

## 12. Không có khối phù hợp (tự dựng bằng HTML/GSAP)

- Khung giá/ưu đãi kiểu TikTok Shop (mục 3).
- PiP dọc trong vùng an toàn TikTok (mục 6).
- Phụ đề viền đậm TikTok (K02) và song ngữ (K12) — `captions.md`.
- Đường lưới vùng an toàn khi xem trước (chỉ trong chế độ Hiện, không render).
- Bám vật thật theo khung hình — chờ §5b.
