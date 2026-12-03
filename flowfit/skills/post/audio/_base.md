# SỔ TAY ÂM THANH — trộn giọng, nhạc, SFX cho video bán hàng dọc

Mở rộng `post/_base.md` mục 8 (luật âm thanh) và mục 11 (QC). Không lặp lại bảng mood nhạc và luật SFX cơ bản ở đó; file này thêm con số mục tiêu, thứ tự xử lý, giới hạn thật của bộ trộn hôm nay và các công thức (bảng chọn ở `_index.md`).
Thứ tự ưu tiên khi mâu thuẫn: tin nhắn mới nhất của người dùng → mẫu dựng (`templates/`) → `post/_base.md` → sổ tay này → công thức.

## 1. Nguyên tắc nghe

1. **Giọng là chính (dialogue first).** Người xem tha thứ hình chưa đẹp, không tha thứ lời nghe không rõ. Mỗi quyết định nhạc/SFX trả lời một câu: câu thoại rõ hơn, hay chỉ ồn hơn.
2. **Một lớp nổi mỗi lúc.** Đang nói: giọng nổi, nhạc nằm dưới, SFX im. Giữa hai câu: nhạc hoặc một SFX được trồi lên, không cả hai.
3. **Âm thanh kể cùng chuyện với hình.** SFX chỉ đánh dấu một sự kiện có thật trên màn hình (nối cảnh có hiệu ứng, chữ bật, nắp mở, lời mời). Không có sự kiện thì không có SFX.
4. **Nghe bằng loa điện thoại.** Đa số người xem nghe loa điện thoại: gần như mono, gần như không có dưới 150 Hz. Thứ chỉ nghe thấy trên tai nghe tốt coi như không tồn tại.
5. **Ít là sang.** Video bán hàng nghe rẻ khi cú cắt nào cũng whoosh, chữ nào cũng pop, nhạc dày dưới lời.

## 2. Con số mục tiêu

| Hạng mục | Mục tiêu | Ghi chú |
|---|---|---|
| Master tích hợp | −14 LUFS (±0,5) | YouTube chuẩn hoá về −14; TikTok/Reels không công bố chính thức, các nguồn nói −14 tới −10. Giữ −14: không bị kéo xuống, ít méo khi nền tảng nén lại |
| True peak | ≤ −1 dBTP | Chừa chỗ cho mã hoá AAC/Opus của nền tảng; bộ trộn chặn bằng `alimiter` |
| Giọng giữa các clip | lệch ≤ 2 dB | Lệch hơn → người xem phải chỉnh âm lượng giữa video |
| Nhạc dưới giọng (giữa câu) | −18 dB so với giọng | `MUSIC_UNDER_VOICE_DB`; chỉnh bằng `volume_db` |
| Nhạc khi đang nói (duck) | thêm −9 dB → ~−27 dB so với giọng | `DUCK_DB` |
| Duck attack / release | 80 ms / 300 ms (+ làm mượt 60 ms) | Chuẩn nghề: attack 10–80 ms, release 250–700 ms; release dưới 200 ms nghe "bơm" |
| Whoosh nối cảnh | −12 dB so với giọng, kết thúc tại điểm nối +30 ms | Cố định trong `audio_bed.plan` |
| Chime CTA | −10 dB so với giọng, 0,1 s sau chữ cuối câu cuối | Cố định |
| Pop / click cho chữ | −15 tới −18 dB so với giọng | Cần bổ sung bộ trộn: B1 |
| Riser / impact | riser −14 dB, impact −10 dB so với giọng, chỉ ngoài câu thoại | Cần bổ sung bộ trộn: B1 |
| Room tone / ambience | ≥ 30 dB dưới giọng | Cần bổ sung bộ trộn: B8 |
| Lặng tuyệt đối ("im số") | 0 ms | Nghe như mất tiếng; luôn còn tiếng phòng hoặc nhạc |
| Mật độ SFX | ≤ 1 mỗi 2 s, ≤ 6 mỗi 30 s | Tính cả whoosh và chime |
| Fade nhạc | vào 0,3 s, ra 1,2 s | Cố định trong `music_bed` |

**Xử lý giọng** (khi có chuỗi giọng, B7): cắt thấp 80–100 Hz (giọng nữ 100–120 Hz); giảm đục 250–450 Hz 2–4 dB nếu ù; presence 2–5 kHz +2–3 dB nếu chìm; de-ess 5–8 kHz giảm 3–4 dB khi "s, x, ch" chói; nén 2:1–4:1, attack 10–30 ms, release 80–150 ms, giảm 3–6 dB ở câu to nhất.
Thứ tự: khử ồn → cắt thấp / EQ sửa → nén → EQ màu → de-ess → trộn → limiter master. Không nén trước khi khử ồn/vang: nén kéo ồn và đuôi vang lên.

## 3. Bộ trộn làm được gì hôm nay

Đường đi: cắt clip (mỗi mép clip có afade 30 ms) → `voice_lock` nếu bật → ghép (`fade` = acrossfade 0,25 s) → `audio_bed.mix` → master −14 LUFS / −1 dBTP → đo lại file AAC và bù lần 2.

| Điều khiển | Giá trị | Tác dụng thật |
|---|---|---|
| `audio.set music` | id `music-*` trong `catalog.json`; `""` = không nhạc | Bài lặp từ giây 0 của file (nối thẳng, không crossfade), fade vào 0,3 s, ra 1,2 s |
| `audio.set volume_db` | −20…+20 | Cộng vào mức nhạc (mặc định −18 dB so với giọng). Bước chỉnh ±3 |
| `audio.set duck` | true/false | Hạ nhạc 9 dB trong **span thoại của từng clip** (Whisper: chữ đầu → chữ cuối mỗi clip). Nhạc không trồi giữa hai câu trong cùng clip; chỉ trồi ở khoảng không lời giữa clip và đầu/cuối video |
| `audio.set whoosh` | true/false | `whoosh-reverse-1s` ở **mọi** điểm nối; không chọn được từng chỗ |
| `audio.set chime` | true/false | Luôn `cash-register-cha-ching` sau câu thoại cuối; không đổi được tiếng |
| `audio.set voice_lock`, `voice` | bool, tên giọng mẫu | Lồng lại giọng mọi cảnh bằng một giọng (OmniVoice); lấp tiếng phòng lấy từ chính clip trong đoạn thay |
| `clip.trim`, `clip.cut_ranges`, `clip.split` | mốc file gốc | Cắt lặng, hơi thở dài, đoạn hỏng |
| `join.set` | `cut` / `fade` / `lien` | `fade` hoà cả tiếng 0,25 s; chưa có J/L |
| `fx.add` | khối hình HyperFrames | **Không** phát tiếng: bộ trộn không đọc `fx` |

- Bộ trộn đọc mọi thứ ở **mono** rồi nhân đôi ra stereo: nhạc stereo bị gộp mono (an toàn trên loa điện thoại, mất độ rộng trên tai nghe).
- Mức nhạc tính theo RMS đoạn nói, không theo LUFS. Video không thoại: mốc tham chiếu −20 dBFS RMS, master kéo về −14 LUFS.
- Không đọc được thoại (Whisper lỗi): vẫn trộn nhạc, bỏ duck và chime, ghi vào `job.notes`.

## 4. Cần bổ sung bộ trộn (danh sách để ticket)

Công thức cần một mục dưới đây ghi "cần bổ sung bộ trộn: Bn". Khi chưa có: làm phần làm được, nói rõ trong chat phần đã bỏ; không giả lập bằng `fx.add`.

| Mã | Năng lực | Dạng đề xuất |
|---|---|---|
| B1 | Đặt từng SFX: id, mốc giờ, mức | `sfx.add {id, t, gain_db}` / `sfx.remove {index}`; thay whoosh/chime bật-tắt toàn cục |
| B2 | Chọn tiếng chime, whoosh và điểm nối nào có whoosh | `audio.set chime_id`, `whoosh_id`, `whoosh_at: [chỉ số nối]` (tập con của B1) |
| B3 | Điểm vào bài và kết theo câu nhạc | `music_in` (giây trong bài), `music_end: "fade" \| "phrase"`, `fade_out` 0,5–3 s |
| B4 | Lưới phách | `analysis.music_beats` (BPM, phách, đầu ô nhịp) + "dời cắt ±120 ms về phách gần nhất" |
| B5 | Hai đoạn nhạc trong một video | `music_segments: [{id, t0, t1, in}]`, crossfade 0,3–0,8 s |
| B6 | Tinh chỉnh duck | `duck_db` 6–15, `attack_ms`, `release_ms`; duck theo từng câu (lặng ≥ 600 ms thì nhạc trồi) |
| B7 | Chuỗi xử lý giọng | `voice_fx: {highpass_hz, denoise, deess, comp, presence_db}` (ffmpeg `highpass`, `afftdn`/`arnndn`, `deesser`, `acompressor`, `equalizer`) |
| B8 | Lớp tiếng phòng / ambience | `ambience: {id, under_voice_db}` từ `ambience-*`, hoặc tiếng phòng của chính clip lấp chỗ cắt |
| B9 | J/L cut | `join.set audio_lead` / `audio_lag` 0,1–0,4 s |
| B10 | Mức tiếng gốc từng clip | `clip.gain {index, gain_db}`, tắt tiếng clip; tự cân giọng các clip về ±1 dB |
| B11 | Lặp nhạc không click | crossfade 20 ms ở chỗ nối vòng lặp |
| B12 | Giữ stereo cho nhạc/SFX | trộn stereo, giọng ở giữa |
| B13 | Báo cáo đo chi tiết | trong `job.audio`: chênh giọng/nhạc thật lúc nói và lúc nghỉ, short-term max, LRA, mức giọng từng clip |

## 5. Chống mệt tai

- Không giữ một mức năng lượng suốt video. Một khoảng nhạc nghỉ 0,5–1 s trước câu chốt làm câu chốt nổi (cần B3/B5; hôm nay chỉ bỏ nhạc toàn bài được).
- Chime, notification, glitch nằm 2–6 kHz, cùng vùng phụ âm tiếng Việt. Mỗi video tối đa một tiếng "kết" (chime hoặc stinger), không cả hai.
- Cùng một SFX quá 3 lần trong 30 s → nghe ra "khuôn". `whoosh: true` với 6 điểm nối là 6 lần cùng một tiếng: chỉ bật khi ≤ 3 điểm nối và chỗ nối nào cũng có hiệu ứng hình.
- Nhạc trống/bass dày dưới lời nhanh làm mệt sau ~15 s: đổi bài nhẹ hơn trước khi giảm `volume_db`.

## 6. Nghe trên điện thoại

- Dưới ~150 Hz gần như mất trên loa điện thoại: bài chỉ có sub-bass sẽ "biến mất" trên loa, rồi thành ù trên tai nghe. Chọn bài có nhạc cụ ở dải giữa (guitar, piano, clap).
- Lời rõ nhờ dải 1–4 kHz. Synth sáng, guitar điện ở dải này lấn lời hơn mức đo: `volume_db` −3 hoặc đổi bài.
- Bộ trộn đã mono, không có lỗi pha. Khi có B12 phải kiểm lại bản gộp mono.

## 7. QC âm thanh (bổ sung `post/_base.md` mục 11)

- [ ] `job.audio.master`: `lufs` trong −14 ± 0,5; `true_peak` ≤ −1.
- [ ] `job.audio.music` đúng bài đã chọn; `duck_db` = 9 khi có thoại và có nhạc; `sfx` không có whoosh ở điểm nối không có hiệu ứng hình (có thì tắt `whoosh`).
- [ ] `job.notes` không có "Không đọc được đoạn thoại"; có thì nhạc không duck, không chime → báo người dùng.
- [ ] Nghe (nếu agent nghe được) hoặc xem dạng sóng: chữ đầu mỗi clip không bị nhạc nuốt; không click ở mép clip; nhạc tắt dần cuối, không cụt; không lặng tuyệt đối.
- [ ] Chế độ "Không thoại": clip Muse không có nhạc sẵn (QC clip `audio_ok`); có thì không trộn thêm nhạc, báo người dùng.
- [ ] Ghi trong chat "đã đo, chưa nghe bằng tai" khi agent không nghe được file.
