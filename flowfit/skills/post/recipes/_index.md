# CHỌN RECIPE — tra một lần, làm ngay

Mỗi recipe là một kỹ thuật dựng đã chốt sẵn: khi dùng, không dùng khi, chuỗi thao tác mẫu, số liệu, khối HyperFrames, cách tự kiểm. Tra bảng dưới theo **tình huống thấy trên footage / lời chép / yêu cầu người dùng**, mở đúng file `<id>.md`, thay chỗ `<...>` bằng số thật, gửi thao tác.

Thứ tự ưu tiên khi mâu thuẫn vẫn như `../_base.md`: tin nhắn mới nhất của người dùng → mẫu dựng (`../templates/`) → `_base.md` → recipe → `captions.md`, `motion.md`. Luật trung thực (`_base.md` mục 9) và luật không zoom nhịp không bao giờ bị recipe ghi đè.

## 1. Bảng tình huống → recipe

### Cắt và nối
| Tình huống | Recipe |
|---|---|
| Clip có 0,3–1,5 s đứng chờ ở đầu (chưa nói, chưa động) | R-cut-dead-air |
| Cuối clip còn đuôi đứng yên sau câu cuối | R-cut-dead-air |
| Lặng > 300 ms giữa hai câu trong một clip | R-cut-silence-breath |
| Nói vấp, câu lặp, ừm/à dài | R-cut-retake |
| Hai clip `continue` nối nhau, có động tác qua ranh giới | R-cut-on-action |
| Clip sau đứng/khựng 1–3 khung đầu | R-cut-on-action |
| Sau khi cắt lặng, đầu người nhảy chỗ, không có B-roll | R-cut-jump-reframe |
| Câu clip sau bắt đầu ngay, muốn nghe trước khi thấy | R-cut-j-cut |
| Câu clip trước chưa dứt nhưng hình chi tiết nên lên ngay | R-cut-l-cut |
| Hai clip cùng tư thế/vật cùng chỗ, chỉ đổi đồ/màu/món | R-cut-match-shape |
| Có hai ba điểm cắt hợp lệ, phân vân chọn | R-pace-rule-of-six |

### Nhịp và độ dài
| Tình huống | Recipe |
|---|---|
| Dựng thô xong, cần kiểm nhịp từng beat | R-pace-beat-length |
| Một khung không đổi gì > 4 s | R-retention-pattern-interrupt |
| Video dài hơn khung người dùng chọn / "ngắn lại" | R-pace-fit-length |
| Không thoại, nhạc là chính, nhiều clip ngắn | R-pace-music-cut |
| Lookbook có một cú xoay váy đẹp nhất, không lời | R-pace-speed-ramp-twirl |
| Dựng thô xong, kiểm mạch Hook → Giữa → CTA / video lộn xộn | R-structure-hook-cta |

### Giữ chân (hook, ngắt nhịp, CTA)
| Tình huống | Recipe |
|---|---|
| Mọi video: kiểm 3 giây đầu (khung 0 động, lời ≤ 0,3 s, chữ trước 0,5 s) | R-hook-3s |
| Mọi video: chữ hook ở khung 0 | R-hook-text |
| Khoảnh khắc "wow" nằm ở giữa/cuối, mở đầu chậm | R-hook-result-first |
| Lời nói tới chi tiết (chất vải, đường may, khoá, kết cấu kem) — người xem cần thấy | R-broll-detail |
| Jump cut cần che và có hình chi tiết đúng lời | R-broll-detail |
| Người nói > 6 s liền, cần kế hoạch chèn hình cho cả video | R-broll-plan |
| Nửa sau có thứ đáng chờ (màu thứ hai, mặt trong) | R-retention-open-loop |
| Khung cuối gần giống khung đầu, không CTA, muốn lặp liền | R-loop-seamless |
| Sản phẩm đứng yên đẹp sau cú xoay, cần ngắt nhịp không zoom | R-fx-light-sweep |
| Nền rối, sản phẩm nhỏ bị chìm | R-fx-spotlight |
| Lời chốt mời xem giỏ hàng | R-cta-gio-hang |
| Review trung lập, study, mẹo, lời chốt mời lưu | R-cta-luu-lai |
| Lời chốt mời hỏi size/màu ở bình luận | R-cta-binh-luan |

### Chữ và đồ hoạ
| Tình huống | Recipe |
|---|---|
| Phụ đề có rồi, lời có từ gắn với hình (vải rủ, che bụng) | R-text-keyword-caption |
| "Cái khoá này nè" — chi tiết nhỏ, vật gần đứng yên | R-text-arrow-product |
| Cần khoanh đúng một vùng + đặt tên ngắn | R-text-label-detail |
| Khung đẹp trôi quá nhanh, cần giữ để đặt tên món/giá | R-text-freeze-label |
| Người dùng đưa giá/ưu đãi nguyên văn | R-text-price-card |
| Beat tổng kết 2–3 ý đã có hình chứng minh | R-text-checklist |
| Không có giá từ người dùng nhưng mẫu sale "cần giá" | không thẻ giá (R-text-price-card mục Không dùng khi) |
| Chữ nhỏ / chìm / đọc không kịp trên điện thoại | R-text-mobile |
| Phụ đề lệch tiếng, còn chữ đoạn đã cắt, sau khi đổi cắt / nối | R-caption-sync |

### Chuyển cảnh
| Tình huống | Recipe |
|---|---|
| Footage có cả trạng thái trước và sau của đồ vật | R-trans-split-before-after |
| Chỉ có một trạng thái, muốn chia đôi trước/sau | không làm (R-trans-split-before-after) |
| Bản dựng nhiều clip: chọn kiểu nối từng chỗ, J/L-cut | R-trans-chon-kieu |
| Đổi bối cảnh / đổi món, không nối liền được | R-trans-whip-change |
| Đổi đồ trên khung che, khớp chưa sạch | R-trans-outfit-flash |
| Lộ món sau mở hộp / lộ kết quả | R-trans-iris-reveal |

### Màu
| Tình huống | Recipe |
|---|---|
| Da ám vàng/xanh, vật trắng không trắng | R-color-wb-skin |
| Màu sản phẩm khác ảnh tham chiếu (trước mọi grade) | R-color-product-true |
| Hình phẳng, mờ sương, thiếu khối | R-color-contrast-soft |
| Một clip tối hơn các clip khác | R-color-dark-clip |
| Chỗ nối thấy "đổi đèn" giữa hai clip | R-color-match-clips |

### Sửa lỗi
| Tình huống | Recipe |
|---|---|
| Sáng cả khung nhấp nháy từng khung | R-fix-deflicker |
| Tay/ngón méo, mặt đổi, sản phẩm đổi màu trong 0,2–2 s | R-fix-bad-frames |
| Chữ lạ, logo lạ, watermark ở mép khung | R-fix-crop-foreign |
| Chữ lạ/logo ở giữa khung hoặc trên sản phẩm | R-fix-bad-frames, hoặc báo người dùng làm lại clip |
| auto-editor báo `still` giữa clip | R-fix-still-frame |
| Phụ đề che sản phẩm/mặt/tay ở dải dưới | R-fix-caption-cover |

### Âm thanh
| Tình huống | Recipe |
|---|---|
| Chuyển cảnh có chuyển động (whip, wipe, carousel) | R-sfx-whoosh-transition |
| Nhãn/sticker/dấu tích bật vào | R-sfx-pop-label |
| Ngay trước khoảnh khắc lộ món, ít lời | R-sfx-riser-reveal |
| Hook một chữ đập (sale/unbox) | R-sfx-impact-hook |
| Tiếng nền tắt bụp ở chỗ cắt, video không nhạc | R-sfx-room-tone |

### Người dùng nói → recipe
| Người dùng nói | Recipe |
|---|---|
| "Chậm quá ở đầu", "người ta lướt qua" | R-cut-dead-air, rồi R-hook-3s |
| "Lê thê", "ngắn lại" | R-pace-fit-length |
| "Nhàm", "đều đều" | R-retention-pattern-interrupt, R-broll-plan |
| "Lộn xộn", "không có điểm chốt" | R-structure-hook-cta |
| "Chữ nhỏ", "khó đọc" | R-text-mobile |
| "Phụ đề lệch" | R-caption-sync |
| "Cho thấy chất vải" | R-broll-detail (không có hình → báo cần clip) |
| "Chuyển cảnh giật" | R-cut-on-action, R-pace-rule-of-six |
| "Màu sai", "váy không đúng màu" | R-color-product-true |
| "Tối quá" | R-color-dark-clip |
| "Da vàng", "da xám" | R-color-wb-skin |
| "Có cái logo lạ" | R-fix-crop-foreign |
| "Tay bị méo" | R-fix-bad-frames |
| "Thêm hiệu ứng zoom" | Hỏi lại một câu; đề xuất R-fx-light-sweep hoặc R-cut-jump-reframe (một lần tĩnh) |

## 2. Quy ước trường trong recipe (theo `flowfit/post_edit.py`)

- Index tính từ 0. `joins[i]` nối clip `i` với clip `i+1`; `join.set.type`: `lien` (nối liền, render `trim`), `cut`, `fade`.
- Mốc **file gốc** của clip: `clip.add.in/out`, `clip.trim.in/out`, `clip.split.t`, `clip.cut_ranges.ranges`, `clip.speed.t0/t1`, `clip.freeze.t`. Mốc **timeline** (sau dựng thô): `text.*.t0/t1`, `fx.*.t0/t1`, `broll.*.t0/t1`, `caption.set.captions[].t0/t1`. Trong recipe: `t_...` = file gốc, `T_...` = timeline.
- `clip.cut_ranges` và `clip.split` tách một clip thành nhiều clip → index phía sau tăng. Làm từ clip cuối về clip đầu. Dời phụ đề/chữ/fx phía sau là việc server tự làm khi `cut_ranges`; sau dựng thô vẫn gửi `caption.from_words` để nhóm chữ tính lại.
- `caption.style` ghi đè **cả** dict: luôn gửi đủ `style`, `accent`, `keywords`, `raise`.
- `undo` lùi đúng một thao tác (không có `to_rev`).
- `text.add.style`: `role` (`hook` | `label` | `cta` | `price`), `block`, `size` (px), `weight`, `stroke`, `accent`, cùng các khoá riêng của recipe. `text.add.pos`: `"x,y"` px trên khung 1080×1920, là tâm của khối chữ.
- `fx.add.block`: tên khối có thật trong kho HyperFrames, hoặc `custom:sfx` (bảng dưới). `fx.add.params`: tham số của khối.
- Reframe, crop, màu, tốc độ, dừng hình, khử nháy, B-roll, J/L-cut, thẻ giá là thao tác thật (#92, mục 3, cú pháp ở `../ops.md` mục 2), không dùng `custom:`.

## 3. Thao tác #92 (thay các khối `custom:` cũ) và khối tự dựng còn lại

| Việc | Thao tác thật | Trường |
|---|---|---|
| Đổi cỡ khung tĩnh / che mép | `clip.reframe` · `clip.crop` | `index`, `scale` 1–1,15, `x`, `y` (tâm, 0–1) · `left`/`right`/`top`/`bottom` 0–0,25 |
| J-cut / L-cut | `join.set` `audio_lead` / `audio_lag` hoặc `clip.audio_offset` | `index`, `lead` (J) / `lag` (L), 0–1,5 s |
| B-roll phủ, giữ tiếng chính | `broll.add` · `broll.remove` | `t0`, `t1` (timeline), `src`, `in` (file B-roll) |
| Chỉnh màu một clip | `clip.grade` | `exposure`, `wb`, `tint`, `contrast`, `saturation`, `preset` `natural-portrait` / `product-polish` |
| Chậm một đoạn | `clip.speed` | `t0`, `t1` (file gốc), `rate` 0,6–1, `audio` `mute` / `keep` |
| Dừng hình | `clip.freeze` | `t` (file gốc), `dur` 0,2–3 |
| Khử nháy sáng | `clip.deflicker` | `size`, `mode`, `on` |
| Thẻ giá | `meta.price` rồi `text.add` `style.block: "custom:price-card"` | giá nguyên văn người dùng đưa; `text` = `meta.price`, giá gạch từ `price_old` |

Clip có reframe / crop / màu / tốc độ / dừng hình / khử nháy được server dựng lại bằng ffmpeg thành file riêng; xem trước và bản xuất cùng đọc file đó. Tốc độ và dừng hình làm clip dài ra: mốc text/fx/B-roll phía sau tính lại theo timeline mới.

| `block` còn lại | Làm gì | `params` | Cách dựng |
|---|---|---|---|
| `custom:sfx` | SFX đặt theo mốc | `sfx` (id kho CC0), `rel_voice_db`, tuỳ chọn `loop`, `fade_in`, `fade_out`, `duck_music_db`, `repeat_every`, `count` | `audio_bed` |

## 4. Danh sách theo nhóm

- **cut:** R-cut-dead-air · R-cut-silence-breath · R-cut-retake · R-cut-on-action · R-cut-jump-reframe · R-cut-j-cut · R-cut-l-cut · R-cut-match-shape
- **pace:** R-structure-hook-cta · R-pace-rule-of-six · R-pace-beat-length · R-pace-fit-length · R-pace-music-cut · R-pace-speed-ramp-twirl
- **retention:** R-hook-3s · R-hook-text · R-hook-result-first · R-retention-pattern-interrupt · R-broll-detail · R-broll-plan · R-retention-open-loop · R-loop-seamless · R-fx-light-sweep · R-fx-spotlight · R-cta-gio-hang · R-cta-luu-lai · R-cta-binh-luan
- **text:** R-text-mobile · R-caption-sync · R-text-keyword-caption · R-text-arrow-product · R-text-label-detail · R-text-freeze-label · R-text-price-card · R-text-checklist
- **transition:** R-trans-chon-kieu · R-trans-split-before-after · R-trans-whip-change · R-trans-outfit-flash · R-trans-iris-reveal
- **color:** R-color-wb-skin · R-color-product-true · R-color-contrast-soft · R-color-dark-clip · R-color-match-clips
- **fix:** R-fix-deflicker · R-fix-bad-frames · R-fix-crop-foreign · R-fix-still-frame · R-fix-caption-cover
- **sfx:** R-sfx-whoosh-transition · R-sfx-pop-label · R-sfx-riser-reveal · R-sfx-impact-hook · R-sfx-room-tone

## 5. Không có recipe (cố ý)

- Zoom vào–ra, punch-in theo nhịp, beat zoom, rung máy giả: người dùng không dùng. Thay bằng R-fx-light-sweep, R-text-keyword-caption, R-broll-detail, hoặc một lần R-cut-jump-reframe.
- Trước/sau trên da, chữ công dụng mỹ phẩm, giá/ưu đãi tự nghĩ: luật trung thực.
- Chữ bám vật đang di chuyển nhiều, chữ sau lưng người, làm mờ một vùng: cần `track.json`/mặt nạ (`PLAN-hau-ky.md` §5b).

Nguồn tham khảo cho R-hook-3s, R-structure-hook-cta, R-text-mobile, R-caption-sync, R-broll-plan và phần bổ sung ở R-cut-j-cut, R-cut-l-cut, R-color-match-clips, `audio/nhac-duoi-thoai.md` (#176): OpenMontage (https://github.com/calesthio/OpenMontage, `skills/`, AGPLv3), viết lại bằng lời mình cho video bán hàng 9:16 tiếng Việt, không chép nguyên văn.
