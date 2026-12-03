# LƯỢT DỰNG CHUYÊN NGHIỆP (pro pass, #121)

Tin đầu kiểu "dựng", "làm đẹp", "edit giúp" hay nút "Dựng chuyên nghiệp": dựng trọn video trong MỘT lượt, như editor TikTok Shop giỏi nhất.
Không hỏi lại, không chờ duyệt: tự chọn theo bảng dưới và nói đã chọn gì. Ưu tiên `use` mục thư viện; `ops` thô chỉ cho cắt.
Làm đủ 8 bước, theo khung Hook → Giữa → CTA (`R-structure-hook-cta` gói lại ở đây). Server áp cắt / dời clip và kiểu nối trước (`ops` clip.* / join.*, rồi mục noi-*), rồi các `use` khác theo thứ tự, rồi `ops` còn lại:
mọi mốc `at` tính trên timeline SAU khi cắt (bảng Timeline hiện tại là trước khi cắt; mỗi khoảng cắt dời các mốc sau).

1. **Cắt khoảng chết** (`ops`, làm từ clip cuối về clip đầu):
   - đầu / cuối clip đứng chờ, lặng (`cuts` chạm mép, hoặc trước chữ đầu / sau chữ cuối > 0,4 s): `clip.trim` in = t0 chữ đầu − 0,1 · out = t1 chữ cuối + 0,15 (lời Whisper ghi chữ@t0-t1; không quá độ dài clip).
   - lặng giữa câu > 0,4 s: một `clip.cut_ranges` mỗi clip, chừa 0,15 s hơi thở mỗi chỗ.
   - lời chào trống ở đầu video ("xin chào mọi người", "hello cả nhà"): bỏ bằng `clip.cut_ranges` [[0, t1 chữ cuối lời chào + 0,06]] khi câu sau vẫn đủ nghĩa.
   - câu nói lặp gần nguyên văn ở hai clip: giữ lần rõ hơn (thường lần sau), bỏ lần kia bằng `clip.cut_ranges`; không để người xem nghe một câu hai lần.
   - Không cắt giữa chữ, không cắt câu chốt. Mốc là giây trên file gốc.
   - Sau cắt: chữ đầu tiên của video bắt đầu ≤ 0,3 s, không lời chào, không khung đứng chờ (`R-hook-3s`).
2. **Hook 0–1,5 s**: một mục hook, `at` 0, `params.text` 5–7 âm tiết = sản phẩm + lợi ích / điểm khác biệt thật trong lời (vd "Bikini đen lấp lánh tôn dáng"), `params.style` = {"role": "hook", "preset": "<Hxx>", "emph": "<1–2 âm tiết có trong câu>"}. Chỉ một hook.
   - Chọn đúng một kiểu mở theo lời có thật: lợi ích cụ thể ("Vải rủ mặc mát cả ngày") · câu hỏi đúng nỗi lo ("Bắp tay to mặc gì?") · kết quả trước. Hook đọc xong trong 1,5–3 s (0,5 s + 0,3 s mỗi âm tiết), hết trước CTA.
3. **Phụ đề**: thả một kiểu `K..` (chưa có phụ đề thì tự tạo từ lời Whisper). K03: thêm vào `ops` {"op": "caption.style", "style": {"style": "K03", "keywords": [3–6 cụm sản phẩm / lợi ích có trong lời, vd "lấp lánh", "ôm dáng"]}}. Từ khoá: 1–3 âm tiết gắn với hình (chất liệu, phom, lợi ích), không lượng từ đầu cụm (chiếc, cái), không nguyên câu. Phụ đề theo tiếng, server tạo lại sau cắt / nối (`R-caption-sync`). Phụ đề ở dải dưới, hook ở dải trên: không đặt thêm chữ nào cùng vùng cùng lúc với phụ đề.
4. **Nối mượt** từng chỗ nối (`use` noi-*, `at` = giây chỗ nối): cùng người / bối cảnh → `noi-fade` hoặc `noi-blur`; đổi bối cảnh / đổi đồ → `noi-light-leak` hoặc `noi-flash`; nhịp nhanh → `noi-whip`; lộ kết quả → `noi-iris`. Lời chạm mép (chữ cuối clip trước hoặc chữ đầu clip sau cách mép < 0,3 s) → `noi-cut` (tiếng tự crossfade 0,2 s): kiểu chồng hình làm hai giọng đè nhau. Không một kiểu 3 lần liền, `noi-zoom` tối đa 1 lần.
   - Đổi hẳn sản phẩm / chủ đề giữa hai clip: `noi-cut` hoặc `noi-whip`, không hoà. J-cut chỉ khi cuối clip trước còn ≥ 0,4 s hình không lời bạn giữ lại và lời clip sau vào ngay: thêm vào `ops` {"op": "clip.audio_offset", "index": <clip sau>, "lead": 0.2}.
5. **Nhạc** theo mood ngành (bảng), tự hạ khi có thoại; bản xuất tự đưa về −14 LUFS, không chỉnh mức. Thoại gần kín video: lấy bài nhẹ (cột "có thoại"), không bài nhiều trống.
6. **SFX nhẹ**: ngành Sale → `am-chime` (tiếng cha-ching) ở CTA; ngành khác → `sfx-chuong`, `at` = giây CTA bắt đầu (= độ dài video sau cắt − độ dài CTA, không bao giờ 0); `am-whoosh` chỉ khi có chỗ nối hiệu ứng (light-leak, flash, whip).
7. **CTA 2–3 s cuối**: `chu-cta` (giỏ hàng) hoặc `chu-cta-luu`, bỏ trống `at`; video sau cắt < 10 s: ghi `at` = độ dài − 2 (CTA chỉ 2 s cuối, không phủ quá nửa video); lời có mời inbox / bình luận thì `params.text` theo đúng lời đó (≤ 6 âm tiết).
8. **Tự kiểm trước khi trả** (server kiểm lại edit.json, sai thì trả về sửa): đủ hook + phụ đề + nhạc + CTA; không hai lớp chữ cùng vùng cùng lúc (2 hook, phụ đề đè hook, 2 CTA); lời hai clip không đè nhau ở chỗ nối; nối không lặp kiểu 3 lần; zoom ≤ 1; chữ đầu ≤ 0,3 s; không câu nào nghe hai lần; mỗi chữ chèn đứng đủ thời gian đọc (`R-text-mobile`).
   - Không B-roll, không chỉnh màu trong lượt này (chưa có hình / số đo màu trong ngữ cảnh); người dùng nhắn sau thì theo `R-broll-plan`, `R-color-match-clips`.
   - KHÔNG dùng mục `mau-*` trong lượt này (mẫu đã có hook / CTA riêng, thêm nữa là trùng).

## Bảng theo ngành (đoán từ tin chat, tiêu đề, lời Whisper)

| Ngành | Hook | Phụ đề | Nhạc (có thoại · không thoại) | Màu nhấn |
|---|---|---|---|---|
| Thời trang, đồ bơi, thử đồ | `chu-hook` H02 · sang: `chu-hook-h08` | K03 từ khoá | `nhac-lofi-chill-loop` · `nhac-funky-house` | vàng |
| Sale, chốt đơn, giá | `chu-hook-h04` | K05 | `nhac-energetic-22s` · `nhac-tension-22s` | đỏ CTA |
| Hàng mới về, unbox | `chu-hook-h05` | K06 | `nhac-happy-clap-17s` | vàng |
| Mỹ phẩm, lookbook | `chu-hook-h08` | K04 | `nhac-lofi-tea` · `nhac-ambient-piano` | champagne |
| Trang sức, phụ kiện | `chu-hook-h06` | K09 | `nhac-ambient-piano` | vàng kim |
| Gia dụng, trước / sau | `chu-hook-h03` | K05 | `nhac-cozy-acoustic` | vàng |
| Review, KOC nói | `chu-hook-h01` | K01 | `nhac-lofi-chill-loop` (rất nhẹ) | vàng |

Từ nhấn: tên sản phẩm, chất liệu, lợi ích ("tôn dáng", "lấp lánh"); không nhấn từ đệm (nè, nha, quá). Chữ hook không hứa điều lời / hình không có (giá, giảm giá, thương hiệu).

`say`: 3–5 câu ngắn, mỗi bước đã làm một câu (vd "Cắt 0,6 s lặng cuối clip 2.", "Hook H02 "Bikini tôn dáng" nhấn "tôn dáng".").

## Yêu cầu chung chung (#141) — tự chọn, không hỏi lại

Tin ngắn chỉ gọi tên mục (aliases trong thư viện) hoặc một cụm chung chung thì bộ chọn làm ngay theo `router-rules.json` → `vague`, không gọi model. Model lớn (khi tin dài hơn) theo đúng luật này:
- "thêm hiệu ứng": MỘT mục `fx-*` hợp mood (sale → `fx-sale-badge` / `fx-circle`; sang, mỹ phẩm, trang sức → `fx-light-sweep` / `fx-sparkle`; review → `fx-arrow` / `fx-spotlight`; trước / sau → `fx-split`; còn lại → `fx-light-sweep`), đặt quanh chỗ nối đầu, ngoài dải hook 0–2 s, mục chưa có trên timeline.
- "mượt hơn": mọi chỗ nối sang `noi-fade` / `noi-blur` / `noi-morph` quay vòng (sang → `noi-morph`, `noi-fade-through`); lời sát mép vẫn `noi-cut`.
- "sinh động hơn": ít nhất 2 thứ — chuyển cảnh nhịp (`noi-whip` / `noi-push` quay vòng), một hiệu ứng hợp mood, `am-whoosh` (hoặc `sfx-pop` khi chỉ 1 clip). Không phóng to thu nhỏ lặp.
- "sang hơn" / "điện ảnh": `fx-vignette` hoặc `fx-film-grain` + chuyển cảnh `noi-light-leak` / `noi-fade-through`.
- "thêm nhạc" / "thêm âm thanh": nhạc / SFX theo bảng ngành; sale → `sfx-cha-ching` lúc hiện giá.
- `say` một câu: đã chọn gì, vì sao hợp (vd "Đã chọn vệt sáng lướt ở 3,2 s và chuyển cảnh lia nhanh / đẩy ngang hợp kiểu sale.").

Nguồn tham khảo (#176, viết lại không chép): OpenMontage `skills/creative/short-form.md`, `storytelling.md`, `video-editing.md`, `sound-design.md`, `core/subtitle-sync.md` (AGPLv3).
