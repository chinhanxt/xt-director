# Kế hoạch tab Hậu kỳ: agent dựng video, 2 chế độ Hiện / Nền

Trạng thái: **đã chốt hướng (28/10)** · chưa làm gì · H0 chờ chinhan bảo chạy.

## 1. Mục tiêu

- Agent (Antigravity hoặc Claude) tự dựng hậu kỳ một video bán hàng dọc 15–60 giây từ các clip Muse.
- **Chế độ Hiện:** dựng ngay trong tab Hậu kỳ, thấy timeline thay đổi và **con trỏ chạy tới kéo, cắt như người thật**; chinhan chen vào sửa tay được.
- **Chế độ Nền:** không hiện gì, trả MP4 vào Thư viện.
- Hai chế độ dùng **chung một bản dựng và một bộ thao tác**, nên kết quả giống nhau.
- Việc agent làm: cắt khoảng lặng / đoạn hỏng, phụ đề tiếng Việt khớp lời, nhạc tự hạ khi có thoại, chữ hook đầu video, chuyển cảnh, CTA cuối, motion graphics (chữ động, overlay, sticker, camera move), và thêm dần các skill dựng khác.

## 2. Kiến trúc

```
Agent ──lệnh──► OpenReel trong tab (chế độ Hiện: timeline + con trỏ diễn hoạt)
   │                │ xuất bản dựng (reel.json)
   │                ▼
   └──(chạy nền)──► Bộ chuyển sang HyperFrames + ffmpeg ──► MP4 vào Thư viện
                     ▲
     auto-editor (cắt lặng) · Whisper (phụ đề) · audio_bed (hạ nhạc) · kho hiệu ứng HyperFrames
```

| Thành phần | Vai trò | Ghi chú |
|---|---|---|
| **Bản dựng gốc** (`edit.json`, mỗi video một file trong `data/flowfit/post/<id>/`) | Nguồn sự thật duy nhất: clip, đoạn cắt, kiểu nối, phụ đề (từng chữ + mốc giờ), chữ chèn, hiệu ứng, nhạc, `rev` | OpenReel và bộ render đều đọc/ghi qua đây, tránh hai nơi lệch nhau |
| **Bộ thao tác** (`POST /api/post/edit/{id}/ops`) | Agent gửi từng thao tác nhỏ: `clip.trim`, `clip.move`, `clip.split`, `join.set`, `caption.set`, `text.add`, `fx.add`, `audio.set`, `undo` | Mỗi thao tác tăng `rev`, ghi `ops.jsonl` để hoàn tác và phát lại. Tên lệnh mượn kiểu Concat/OpenReel cho agent quen |
| **OpenReel** (MIT) | Timeline kiểu CapCut nhúng trong tab (iframe, chạy cục bộ) | Chỉ dùng cho **Hiện**; đồng bộ 2 chiều với `edit.json` |
| **Con trỏ diễn hoạt** | Lớp phủ trên tab: nhận luồng thao tác, chạy con trỏ tới đúng phần tử (clip, mép cắt, track phụ đề) rồi mới áp thao tác | Tự xây; không repo nào có. Tốc độ chỉnh được (1×, 2×, bỏ qua) |
| **Bộ chuyển + render** | `edit.json` → composition HyperFrames (footage + phụ đề + chữ + hiệu ứng) → MP4; trộn âm bằng `audio_bed`; ghép cuối bằng ffmpeg | Dùng cho **Nền** và cho nút Xuất ở chế độ Hiện |
| **auto-editor** (Unlicense) | Tìm khoảng lặng / đứng hình → đề xuất đoạn cắt | Bước tiền xử lý |
| **Whisper** (#68) | Chép lời tiếng Việt từng chữ có mốc giờ → phụ đề + căn chỗ cắt | Model đã có trên máy |
| **QC xem video** (#66) | Agent xem bản xuất thật, tự sửa tối đa 3 vòng | Dùng lại QC đã làm |

## 3. Luồng làm việc của agent (cả 2 chế độ)

1. **Chuẩn bị:** Whisper chép lời, auto-editor tìm khoảng lặng, đọc storyboard của luồng (mục đích từng clip, hook, CTA) nếu có.
2. **Lập kịch bản dựng:** agent đọc bộ **skill dựng** (mục 5) + yêu cầu của chinhan → ra danh sách thao tác theo thứ tự.
3. **Áp thao tác:** gửi từng thao tác vào bộ thao tác.
   - Hiện: con trỏ diễn từng thao tác trên OpenReel, chinhan xem / chen vào.
   - Nền: áp thẳng, không vẽ.
4. **Render nháp** 480p → agent xem lại (QC) → sửa → lặp tối đa 3 vòng.
5. **Xuất** bản cuối 1080×1920 → Thư viện; giữ `edit.json` để mở lại sửa tiếp.

## 4. Giai đoạn

| GĐ | Việc | Xong khi |
|---|---|---|
| **H0. Thử nghiệm** (chưa làm, chờ chinhan) | 3 bài thử lần lượt trong `/tmp`, không đụng app: (a) OpenReel chạy trên máy, đo RAM, agent ghép 2 clip Muse + phụ đề + chuyển cảnh qua lệnh của nó, xem timeline cập nhật trực tiếp; (b) HyperFrames cùng 2 clip, render nền có hook + CTA + hiệu ứng trong kho, đo thời gian + RAM; (c) auto-editor + Whisper cắt lặng và chép lời từng chữ, đo độ khớp | Có số liệu + ảnh chụp, chinhan chốt giữ / đổi thành phần |
| **H1. Bản dựng gốc + bộ thao tác** | Schema `edit.json`, API thao tác, hoàn tác, luồng sự kiện (SSE) | Test: chuỗi thao tác → `edit.json` đúng; hoàn tác đúng |
| **H2. Chạy nền** | Bộ chuyển `edit.json` → HyperFrames + ffmpeg + audio_bed; Whisper phụ đề; auto-editor cắt lặng; QC xem video; MP4 vào Thư viện | Một luồng Muse thật ra MP4 có phụ đề, hook, CTA, hạ nhạc |
| **H3. Skill dựng** | Bộ skill (mục 5) + bản đồ hiệu ứng HyperFrames | Agent tự ra kịch bản dựng hợp lý cho 3 loại video mẫu |
| **H4. Mockup** | Mockup tab Hậu kỳ mới (2 chế độ, con trỏ, khung chat ra lệnh cho agent) → chinhan duyệt | chinhan duyệt |
| **H5. Chế độ Hiện** | Nhúng OpenReel, đồng bộ `edit.json` 2 chiều, con trỏ diễn hoạt, chinhan chen vào sửa | Xem agent dựng trực tiếp; bản xuất giống chế độ Nền |
| **H6. Mở rộng skill** | Thêm hiệu ứng, kiểu phụ đề, mẫu dựng theo chủ đề; học từ Video mẫu | Theo nhu cầu |

Thứ tự H2 trước H5: có MP4 dùng được sớm, chế độ Hiện xây trên cùng nền.

## 5. Bộ skill dựng (giống bộ skill Đạo diễn AI)

Bản v1 (H3): `flowfit/skills/post/` — `_base.md`, `captions.md` (16 kiểu), `motion.md`, `ops.md`, `templates/` (13 mẫu).

- `_base` dựng: nhịp TikTok, vùng an toàn 9:16, cỡ chữ, màu, không che mặt / sản phẩm, luật âm thanh (−14 LUFS, nhạc thấp hơn giọng ~18 dB).
- Hook 1,5 giây đầu: các kiểu chữ hook + hiệu ứng vào.
- Phụ đề: 3–4 kiểu (karaoke tô chữ đang nói, từ khoá đổi màu, gọn 2 dòng).
- Chuyển cảnh: khi nào nối liền / cắt / hoà / whip / zoom-through; map sang khối HyperFrames.
- Motion graphics: chữ động, mũi tên chỉ sản phẩm, khung giá (chỉ khi chinhan đưa giá), sticker, particle, camera move nhẹ.
- CTA cuối: chữ + mũi tên giỏ hàng, không bịa ưu đãi.
- Theo chủ đề: thời trang, mỹ phẩm, gia dụng, unbox (khớp skill Đạo diễn AI).

## 5b. Tracking và tách nền (GĐ H6, sau khi phần chính chạy ổn)

HyperFrames không tự tracking / tách nền. Làm ở bước tiền xử lý Python trong FlowFit, xuất dữ liệu cho HyperFrames dùng:

| Việc | Repo | License | Ghi chú |
|---|---|---|---|
| Bám theo sản phẩm / vật thể + mặt nạ tách vật | **SAM 2** (facebookresearch/sam2) | Apache-2.0 | Chấm 1 điểm vào sản phẩm ở khung đầu → mặt nạ cả clip. Nặng trên CPU: chạy model tiny, lấy mẫu ~10 khung/giây rồi nội suy |
| Bám mặt, tay, dáng người (sticker theo mặt, chữ theo tay) | **MediaPipe** (google-ai-edge/mediapipe) | Apache-2.0 | Nhanh trên CPU |
| Tách người khỏi nền (chữ chạy sau lưng người) | **MediaPipe Selfie Segmentation** (nhanh) · **BiRefNet** / **rembg** (đẹp hơn, từng khung) | Apache-2.0 · MIT · MIT | BiRefNet/rembg có thể nháy giữa khung → làm mượt mặt nạ theo thời gian |
| Bám điểm đơn giản | OpenCV CSRT/KCF | Apache-2.0 | Hộp bao, rất nhẹ |
| Loại vì license | RobustVideoMatting (GPL-3.0), CoTracker / MatAnyone (không cho thương mại) | | |

Đầu ra: `track.json` (hộp bao / điểm theo từng mốc giờ) để HyperFrames đặt chữ, mũi tên, sticker bám theo; video mặt nạ (WebM có kênh trong suốt) để làm hiệu ứng chữ sau người, đổi nền, làm mờ nền. Chạy một job một lúc như render.

## 6. Rủi ro và cách giữ an toàn

| Rủi ro | Cách xử lý |
|---|---|
| OpenReel còn alpha, `reel.json` có thể đổi | Bản dựng gốc là `edit.json` của mình; OpenReel chỉ là lớp hiển thị. Nếu H0 thất bại: dùng Studio của HyperFrames trong iframe + cùng con trỏ diễn hoạt |
| Render HyperFrames chậm trên Linux (Chrome, không GPU) | Đo ở H0; nháp 480p; phần không có hiệu ứng render bằng ffmpeg |
| Máy quá tải khi render song song | Khoá render toàn máy: một job HyperFrames / ffmpeg nặng một lúc, kể cả với các dự án khác |
| HyperFrames đang dùng ở `~/video-studio/post-projects/` | EM BÔNG ghim phiên bản riêng; không sửa skill dùng chung trong `~/.claude/skills`; Studio chạy cổng riêng |
| Giấy phép | OpenReel MIT, auto-editor Unlicense, HyperFrames Apache-2.0. Không dùng OpenChatCut (AGPL), SeeCut (cấm thương mại). Không dùng Remotion trực tiếp |
| Phụ đề tiếng Việt lệch chữ | Đo ở H0; cho chinhan sửa phụ đề trên timeline |

## 7. Quyết định của chinhan (28/10)

1. **Ra lệnh bằng khung chat** trong tab Hậu kỳ (giống Trợ lý): chinhan gõ yêu cầu / góp ý, agent hỏi lại khi thiếu và báo từng bước đang làm.
2. **Bản đầu có đầy đủ nhất có thể** kiểu phụ đề và mẫu dựng (GĐ H3 làm trọn bộ, không làm bản rút gọn).
3. **Phần dựng tay hiện tại: chưa chốt.** Chờ ảnh chụp OpenReel chạy thật ở H0 để chinhan xem có giống CapCut không, rồi mới quyết giữ song song hay thay hẳn.
4. **Chế độ Nền chạy độc lập với tab:**
   - Job dựng nằm ở dịch vụ FlowFit, không gắn vào tab đang mở. Chinhan chuyển sang Sản xuất, Thư viện… hay đóng tab Hậu kỳ thì job vẫn chạy; mở lại thấy đúng tiến độ.
   - Hàng đợi job dựng, mỗi lúc một job nặng (cùng khoá render toàn máy).
   - **Hiệu ứng streaming lúc chờ, sát thời gian thực nhất có thể:**
     - Luồng sự kiện (SSE) từ FlowFit: từng bước agent đang làm ("Đang chép lời…", "Thêm hook…", "Render 42%…"), lời agent nói trong khung chat hiện dần từng chữ.
     - Xem trước sống: bản nháp cập nhật sau mỗi thao tác (phát bằng trình phát + phụ đề/chữ vẽ đè, không chờ render), thanh tiến độ render có khung hình mới nhất.
     - Ở mọi tab: chỉ báo nhỏ trên sidebar (mục Hậu kỳ có vòng tiến độ + %), toast khi xong / lỗi, bấm vào mở lại đúng job.
