# PLAN · Khoe đồ nhanh (tab Sản xuất)

Ngày: 31/10/2026 · Người chốt: chinhan · Trạng thái: plan, chưa code.

## 0. Mục tiêu

Một chế độ mới ở tab Sản xuất, cạnh "Prompt cố định" và "Đạo diễn AI". Đưa vào 1 bộ đồ, ra 1 video khoe đồ dọc 9:16:

- ghép từ nhiều clip ngắn;
- chuyển cảnh hòa tan;
- không nhạc, không thoại;
- tự lưu vào Thư viện.

Luồng chạy y như app Flow "KOC Studio" của chinhan:

1. Có ảnh gốc.
2. AI phân tích chuyển động và viết N prompt.
3. Tạo N clip từ cùng ảnh gốc.
4. Ghép.

Phần khác Flow:

- Tạo video bằng Muse.
- Tạo ảnh bằng 4 công cụ của app.
- Bối cảnh mặc định giữ nguyên ảnh.
- Ghép tự động trong Hậu kỳ.

Nguồn tham khảo đã phân tích (file ở `/tmp/tkref`, không đưa vào git):

| Video | Mẫu | Bối cảnh | Các đoạn | Chuyển cảnh |
|---|---|---|---|---|
| @vangiap9686 | Cầm điện thoại che mặt | phòng khách sáng, hoa, sàn gỗ | 5,1s · 5,5s · 2,5s | nhòe + phóng nhẹ 0,25s · cắt thẳng |
| @macxinh_shop | Cầm điện thoại che mặt | phòng thay đồ tủ kính, sàn đá | 7,0s · 2,1s · 1,4s | cắt thẳng |
| @tinhin25 | Cầm điện thoại che mặt | cửa gỗ | 6,0s · 6,0s | tối dần 0,6s |
| @yunn102002 | Cầm máy ảnh che mặt | phòng ngủ, rèm trắng, đèn vàng | 5,9s · 5,8s | cắt thẳng |
| @h.ywn.28_03 | Tạo dáng từng góc (lộ mặt) | tường trơn màu kem | 6,1s · 3,5s · 2,2s · 5,5s | hòa tan 0,3s · vệt sáng |

Đặc điểm chung của 5 video:

- Máy quay đứng yên tuyệt đối.
- Một người, một bộ đồ, một bối cảnh.
- Động tác nhỏ và chậm.
- Tư thế cuối của mỗi đoạn gần tư thế đầu, nên chuyển cảnh trông liền mạch.

## 1. Quyết định đã chốt

| # | Quyết định |
|---|---|
| Q1 | Có 2 mẫu video. **A. Cầm máy che mặt**: điện thoại hoặc máy ảnh giơ trước mặt, giả kiểu chụp gương, không có gương thật. **B. Tạo dáng từng góc**: lộ mặt, người mẫu tự xoay, máy đứng yên. |
| Q2 | Ảnh vào là 1 ảnh đã mặc đồ, hoặc 2 ảnh (nhân vật + trang phục). Có 2 ảnh thì ghép bằng 1 trong 4 công cụ AGY / Muse / AIDancing / Codex, có ô prompt ghép sửa được. |
| Q3 | Bối cảnh mặc định là **giữ bối cảnh của ảnh**. Chọn bối cảnh khác (mặc định trong danh sách là phòng ngủ) thì bắt buộc tạo ảnh. |
| Q4 | Ảnh gốc phải khớp mẫu đã chọn. Mẫu A mà ảnh chưa có điện thoại hoặc máy ảnh che mặt thì bắt buộc tạo ảnh. |
| Q5 | chinhan duyệt ảnh gốc và prompt rồi mới tạo video. |
| Q6 | Mẫu B: clip 1 xoay 360°, các clip sau lần lượt nghiêng, sau lưng, chính diện tạo dáng, cận chi tiết. Không che mặt. |
| Q7 | Không có ô chọn model video. Video luôn do Muse tạo. |
| Q8 | Bỏ tên cửa hàng hay biển hiệu trong ảnh. |
| Q9 | Đủ clip là **tự ghép**. Chuyển cảnh mặc định hòa tan, có thể chọn kiểu khác. |
| Q10 | Không nhạc, không thoại, tắt luôn tiếng gốc của clip. |
| Q11 | Không cần mockup. Bố cục theo Flow: cột trái là các bước, bên phải là ảnh gốc và thẻ clip. |

Mặc định chưa có ai hỏi tới, plan tự chọn:

- Mỗi job 1 bộ đồ. Chạy nhiều job song song được, mỗi job một thẻ trong lịch sử.
- Không có bước tự kiểm từng clip. chinhan tự bấm "Thử lại" cho clip xấu.
- Thử lại một clip sau khi đã ghép thì tự ghép lại.

## 2. Luồng người dùng

```
[1 Ảnh vào] → [2 Mẫu + Bối cảnh] → [3 Ảnh gốc] → [4 Phân tích chuyển động]
     → (chinhan duyệt) → [5 Tạo clip ×N bằng Muse] → [6 Tự ghép Hậu kỳ] → [7 Thư viện]
```

### Bước 1. Ảnh vào

- Ô **Ảnh đã mặc đồ** (1 ảnh): thêm từ máy, Kho ảnh hoặc KOL, dùng chung source menu #201.
- Công tắc **Ghép trang phục**: bật lên thì hiện 2 ô là Nhân vật và Trang phục (tối đa 3 ảnh trang phục, giống Flow).
- Ảnh tải lên qua `/flowfit/api/uploads` giống Đạo diễn AI.

### Bước 2. Mẫu và bối cảnh

**Mẫu** (nút chọn 2 lựa chọn):
- **Cầm máy che mặt**, mặc định. Kèm ô chọn đạo cụ: Điện thoại (mặc định) hoặc Máy ảnh.
- **Tạo dáng từng góc.**

**Bối cảnh** (ô chọn):
- **Giữ bối cảnh của ảnh**, mặc định.
- Phòng ngủ: rèm trắng, đèn vàng ấm. Mục này được chọn sẵn khi bạn mở ô chọn ra.
- Phòng thay đồ có tủ kính, sàn đá.
- Phòng khách sáng có hoa, sàn gỗ.
- Cửa gỗ hoặc góc nhà tắm.
- Tường trơn màu kem.
- Showroom thời trang sang trọng (giống ảnh "tự sinh" của Flow).
- **Ảnh nền tham chiếu…**: chọn một ảnh. Giống "Tham chiếu" của Flow, dùng prompt outfit swap.

**Thời lượng:**
- Tổng 18s, mỗi clip 6s, tức 3 clip (#221: video review 15–20s, mỗi clip 5–6s). Tổng 10–40s.
- Mỗi clip chọn từ 5 đến 10s, vì Muse tạo tối đa 10s một clip.
- Số clip = ceil(tổng / mỗi clip), kẹp trong khoảng 2–8.

**Chuyển cảnh:**
- Ngẫu nhiên 0,3s (mặc định, #221): mỗi chỗ nối một kiểu trong hòa tan, nhòe, tối dần, lóe sáng, vệt sáng, không trùng chỗ liền trước. Chọn được một kiểu cố định.
- Ghép tăng tốc nhẹ mọi clip ×1,15 (`clip.speed` của Hậu kỳ) cho nhịp giống TikTok.
- Các kiểu khác: Tối dần, Nhòe, Lóe sáng, Vệt sáng, Cắt thẳng.
- Dùng đúng các `JoinType` Hậu kỳ đã có: `fade`, `fade-through`, `blur`, `flash`, `light-leak`, `cut`.

### Bước 3. Ảnh gốc

**Khi nào phải tạo ảnh:**

| Ảnh vào | Bối cảnh | Ảnh khớp mẫu? | Việc |
|---|---|---|---|
| 1 ảnh | Giữ | Khớp | **Bỏ qua**, dùng luôn ảnh vào làm ảnh gốc |
| 1 ảnh | Giữ | Không khớp (thiếu đạo cụ, không toàn thân, đang ngồi…) | Tạo ảnh kiểu **sửa tại chỗ**: giữ người, bộ đồ và bối cảnh, chỉ sửa tư thế và đạo cụ |
| 1 ảnh | Khác | (không xét) | Tạo ảnh kiểu **đổi bối cảnh** và đặt đúng tư thế mẫu |
| 2 ảnh | Giữ | (không xét) | Tạo ảnh kiểu **ghép đồ**: giữ người và bối cảnh của ảnh nhân vật, thay đồ |
| 2 ảnh | Khác | (không xét) | Tạo ảnh kiểu **ghép đồ + đổi bối cảnh** |

**Kiểm "khớp mẫu":** gọi agy xem ảnh (`agy_session.ask_files`, model DESCRIBE_MODEL), trả về JSON:

```json
{"prop": "phone|camera|none", "face_covered": true, "full_body": true, "standing": true,
 "facing": "front|side|back", "background": "mô tả ngắn"}
```

- **Mẫu A khớp** khi:
  - `prop` đúng đạo cụ đã chọn;
  - `face_covered` đúng;
  - `full_body` đúng (hoặc từ gối trở lên);
  - `standing` đúng.
- **Mẫu B khớp** khi `full_body` đúng, `standing` đúng và `facing` là front.
- Agy lỗi hoặc quá 30s thì coi như không khớp, rồi tạo ảnh. An toàn hơn bỏ qua.
- Giao diện ghi rõ lý do. Ví dụ: "Ảnh chưa cầm điện thoại che mặt, cần tạo ảnh gốc".

**Prompt tạo ảnh:**
- AI viết từ khung mẫu (mục 4.1), có nhìn ảnh vào.
- Hiện trong ô **Prompt ảnh gốc** để sửa được (theo Q2).
- Công cụ: AGY (mặc định), Muse, AIDancing hoặc Codex. Dùng lại `image_gen` `draw()` qua một hàm công khai mới (mục 5.2).
- Nút **Tạo ảnh gốc** và **Tạo lại**. Khung 9:16.
- Ảnh gốc lưu vào Kho ảnh như mọi ảnh do `image_gen` tạo.

**Duyệt:** ảnh gốc hiện to bên phải. chinhan có thể đổi sang một ảnh khác bằng nút "Dùng ảnh khác làm ảnh gốc".

### Bước 4. Phân tích chuyển động

- Nút **Phân tích chuyển động**. Agy (WRITER_MODEL) nhìn ảnh gốc và viết **N prompt trong 1 lượt** (JSON), theo luật của mẫu (mục 4.2).
- Lượt gộp lỗi thì viết từng clip song song, giống vòng lặp của Flow.
- Mỗi prompt hiện trong thẻ clip, sửa được.
- Nút "Viết lại" cho từng clip.

### Bước 5. Tạo clip (Muse)

**Hai nút:**
- **Tạo tất cả** (giống "Xuất 5 video review"). Chỉ bật khi đủ prompt và đã có ảnh gốc. Bấm nút này cũng chính là bước chinhan duyệt (Q5).
- **Tạo clip** hoặc **Thử lại** trên từng thẻ.

**Mỗi clip là một lệnh Muse riêng**, gọi API hiện có, không sửa engine:

```
POST /admin/generate
{ mode: "video", prompt: <motion prompt + câu khung đầu>, duration: "8s", aspectRatio: "9:16",
  characterImage: {b64, mime, name}, audioMode: "off", museStitch: false, async: true,
  rowId: "showcase-<job>-<k>" }
→ { jobId }   ·   poll GET /admin/generate/job/<jobId>
```

- **Thời lượng:** ≤10s nên chạy fast path "IMAGE OR SHORT VIDEO" của engine (`src/engine.js` ~3301). Không đụng clip mode hay snapshot chain của Đạo diễn AI.
- **Âm thanh:** `audioMode: "off"` sẵn có. Engine dặn Muse làm video im lặng và tách tiếng sau khi tải về (Q10).
- **Câu khung đầu** thêm vào cuối prompt: "Use the attached image as the exact first frame: same person, outfit, background, framing. Static camera." Câu này phải kiểm bằng Muse giả trước (AGENTS.md: đổi prompt gửi Muse thì kiểm Muse giả).
- **Chạy song song:** mỗi tài khoản Muse sẵn sàng (`/admin/accounts`) tối đa 2 clip (`PER_ACCOUNT`), hai lần gửi cách nhau 20s (`SUBMIT_GAP`). Còn lại xếp hàng (#221).
- **Trạng thái mỗi thẻ:** chờ → đang tạo (giây đã chạy) → xong (video xem trước, tắt tiếng, tự lặp) → lỗi (kèm lý do, nút Thử lại).
- **Clip xong** lưu vào Thư viện như mọi video Muse (engine đã làm). Job giữ tên file.

### Bước 6. Tự ghép (Hậu kỳ, chạy ngầm)

- **Điều kiện chạy:** mọi clip ở trạng thái xong.
- **Bên FlowFit, theo thứ tự:**
  1. `POST /api/post/edits` với `clips` = N file trong Thư viện, theo thứ tự clip. `meta`: `{name: "Khoe đồ · <giờ>", source: "showcase", job: <id>}`.
  2. `POST /api/post/edits/<id>/ops`: một `join.set` cho mỗi chỗ nối, gồm kiểu đã chọn và `dur` (fade 0,3s). Thêm lệnh tắt tiếng mọi clip, hoặc đặt `audio: 'mute'` trên clip (mặc định đã là `mute`, phải kiểm lại).
  3. Không nhạc, không SFX: bản dựng mới chưa có `sounds`, phải kiểm `auto_analyze` không tự thêm nhạc.
  4. `POST /api/post/edits/<id>/render` (final 1080×1920). Theo dõi `GET /api/post/render/<job>`.
- **Render xong:**
  - FlowFit chép file MP4 vào Thư viện qua Node `POST /admin/media/upload?name=khoe-do-<stamp>.mp4`, giống `post.js:333` nhưng gọi phía server.
  - Ghi biên nhận xuất (`export_receipt`) để Đăng bài thấy video này.
- **Bản dựng vẫn nằm trong Hậu kỳ** để chinhan mở ra sửa tiếp.
- **Thẻ "Video hoàn chỉnh"** bên phải hiện video, nút "Mở trong Hậu kỳ" và nút "Mở thư mục".
- **Thử lại một clip sau khi đã ghép:**
  - tạo bản dựng mới (bản cũ giữ nguyên);
  - ghép lại;
  - xuất file mới; file cũ không xóa.

### Bước 7. Lịch sử

- Danh sách job gần đây ở dưới cột trái: ảnh nhỏ, mẫu, trạng thái, giờ.
- Bấm vào một job để mở lại đúng trạng thái.
- Job lưu trên đĩa nên app khởi động lại vẫn còn. Clip Muse đang chạy dở được nhận lại qua `rowId` / `/admin/tasks`.

## 3. Giao diện

- **Nút chọn chế độ:** thêm nút thứ 3 **"Khoe đồ nhanh"** vào `data-dir-mode` (`desktop/index.html:243`).
  - Bấm vào thì ẩn bảng luồng Sản xuất cũ và hiện `#showcaseView`.
  - Hai chế độ cũ giữ y nguyên khi không chọn (AGENTS.md: opt-in).
- **Cột trái** (rộng 320px, các card theme app):
  1. Ảnh vào.
  2. Mẫu và đạo cụ.
  3. Bối cảnh.
  4. Thời lượng và chuyển cảnh.
  5. Công cụ ảnh, prompt ảnh gốc, nút Tạo ảnh gốc.
  6. Nút Phân tích chuyển động.
  7. Nút Tạo tất cả.
  8. Lịch sử.
- **Bên phải:**
  - Hàng trên: Ảnh gốc 9:16 (300px) + thẻ Video hoàn chỉnh.
  - Hàng dưới: lưới thẻ clip (5 cột, tự xuống hàng).
  - Mỗi thẻ: video 9:16, nhãn "Clip 0k · 8s", ô prompt (6 dòng, cuộn), nút Tạo clip, Thử lại, Viết lại.
- **Trạng thái nút:**
  - Phân tích chuyển động bị khóa khi chưa có ảnh gốc.
  - Tạo tất cả bị khóa khi thiếu prompt.
  - Ô "lý do" cho biết vì sao nút đang khóa.
- **Quy ước UI:** tiếng Việt, icon Lucide, không emoji, theme nền ngà. Kiểm tương phản bằng `contrast-audit.e2e.js`.
- **File mới:** `desktop/assets/showcase.js`, `desktop/assets/showcase.css` (hoặc một khối trong `styles.css`).
- **Tiến độ:** cập nhật qua SSE `/flowfit/api/showcase/jobs/<id>/stream`, cùng kiểu với image jobs.

## 4. Prompt và skill

Đặt trong `flowfit/skills/showcase/`. Mỗi file có frontmatter, giống skill ảnh.

### 4.1 Ảnh gốc: `master.md`

Khung lấy từ 2 template của Flow (`AUTO_MASTER_PROMPT_TEMPLATE`, `REFERENCE_MASTER_PROMPT_TEMPLATE`) và bỏ phần STORE_NAME (Q8). Có 4 biến thể:

1. **sửa tại chỗ**:
   - KEEP người, mặt, tóc, bộ đồ (thiết kế, màu, chất liệu, chi tiết), bối cảnh, ánh sáng.
   - CHANGE tư thế thành tư thế mẫu.
2. **đổi bối cảnh**: KEEP người và bộ đồ; đặt vào `<mô tả bối cảnh>`.
3. **ghép đồ**: phần OUTFIT SWAP của Flow.
4. **ghép đồ + đổi bối cảnh**.

**Khối tư thế theo mẫu:**
- **A (điện thoại):**
  - Đứng chính diện, toàn thân.
  - Một tay giơ smartphone ngay trước mặt, che kín mặt; tay kia buông tự nhiên.
  - Hai chân thẳng, đứng vững, rộng bằng vai.
  - KHÔNG co chân, KHÔNG bắt chéo chân, KHÔNG đang bước.
- **A (máy ảnh):** như trên, thay bằng máy ảnh compact cầm hai tay, ống kính hướng vào máy quay, che mặt.
- **B:** đứng chính diện, toàn thân, mặt nhìn máy, tay buông hoặc một tay chống hông, chân thẳng.

**Danh sách cấm (Flow):** lifting leg, folding leg, bending knee backward, different outfit, different colors, wrong clothing details, crossed legs, walking pose, distorted body, blur, low quality, text.

**Khung hình:** dọc 9:16, ảnh chụp thật, ánh sáng nhà ở tự nhiên (không phải studio quảng cáo, để giống TikTok).

**Bối cảnh:** `flowfit/skills/showcase/backgrounds.json`:
- `[{id, name, prompt}]`;
- `id = keep` là giữ bối cảnh;
- `id = ref` là ảnh nền tham chiếu.

### 4.2 Chuyển động: `motion-cam-may.md`, `motion-tao-dang.md`

**Luật chung** (lấy từ `MOTION_ANALYSIS_RULES` của Flow, bỏ AUDIO):
- Mỗi clip là một chuỗi đúng `<clipSec>` giây, chia nhịp theo giây: `[0:00–0:02]`…
- Mỗi prompt bắt buộc có:
  - Starting Pose;
  - Hand Actions;
  - Body Movement;
  - Dress Interaction (gọi đúng tên chi tiết đồ thấy trong ảnh: viền ren, tay phồng, hàng cúc, cạp váy, dây túi…);
  - Camera Behavior;
  - Ending Pose.
- **Camera:** "Static, locked-off, eye-level. No zoom, no pan."
- **Ending Pose:** quay về gần tư thế bắt đầu, đứng giữa khung, để hòa tan sang clip sau mượt.
- **Âm thanh:** "Silent video: no music, no dialogue, no voice."
- Prompt bằng tiếng Anh như Flow.

**Mẫu A:**
- Clip 1: đứng vào vị trí, rồi bước chậm 2–3 bước về phía máy, dừng ở cỡ trung.
- Clip 2…N: KHÔNG bước, chân đứng yên. Mỗi clip một nhóm động tác, không lặp:
  - (2) véo, khoe tay áo / cổ áo;
  - (3) vuốt dọc thân áo, chỉnh vạt;
  - (4) chống hông, xoay nhẹ thân trái-phải khoe dáng;
  - (5) vuốt tóc, chạm cạp quần/váy;
  - (6+) giơ chữ V, kéo nhẹ vạt áo.
- Luật cứng: "Phone/camera stays locked in front of the face, face 100% hidden at all times."

**Mẫu B:**
- Clip 1: xoay chậm 360° tại chỗ (chính diện → nghiêng → sau lưng → chính diện).
- Clip 2: dừng ở góc nghiêng 3/4, tay chạm eo.
- Clip 3: quay hẳn ra sau, khoe lưng áo và quần, rồi ngoái lại.
- Clip 4: chính diện tạo dáng: vuốt tóc, chống hông.
- Clip 5: cận nửa người. Máy vẫn đứng yên, người bước lại gần máy, tay chạm chi tiết ngực áo hoặc dây buộc.
- Mặt lộ, biểu cảm nhẹ, giữ đúng khuôn mặt ảnh gốc.

**Định dạng trả về của agy:**

```json
{"clips": [{"k": 1, "title": "Bước tới máy", "prompt": "..."}]}
```

Kiểm: đủ N phần tử, mỗi prompt từ 300 đến 1500 ký tự, có "Ending Pose". Sai thì viết lại 1 lần.

## 5. Kiến trúc và file

### 5.1 FlowFit: `flowfit/showcase.py` (mới), router `/api/showcase`

| Route | Việc |
|---|---|
| `GET  /api/showcase/options` | danh sách mẫu, đạo cụ, bối cảnh, chuyển cảnh, giới hạn thời lượng |
| `POST /api/showcase/jobs` | tạo job từ ảnh vào + tùy chọn, trả job |
| `GET  /api/showcase/jobs` | lịch sử (mới nhất trước, 50) |
| `GET  /api/showcase/jobs/{id}` | trạng thái đầy đủ |
| `GET  /api/showcase/jobs/{id}/stream` | SSE sự kiện |
| `POST /api/showcase/jobs/{id}/check` | kiểm khớp mẫu |
| `POST /api/showcase/jobs/{id}/master/prompt` | AI viết prompt ảnh gốc |
| `POST /api/showcase/jobs/{id}/master` | tạo ảnh gốc `{engine, prompt}` |
| `PUT  /api/showcase/jobs/{id}/master` | dùng ảnh có sẵn làm ảnh gốc `{path}` |
| `POST /api/showcase/jobs/{id}/motion` | viết N prompt (`k` tùy chọn: chỉ viết lại clip k) |
| `PUT  /api/showcase/jobs/{id}/clips/{k}` | sửa prompt clip k |
| `POST /api/showcase/jobs/{id}/clips` | tạo clip: `{k?}` (không có k = mọi clip chưa xong) |
| `POST /api/showcase/jobs/{id}/assemble` | ghép lại bằng tay (bình thường tự chạy) |
| `DELETE /api/showcase/jobs/{id}` | xóa job (không xóa video trong Thư viện) |

**Job lưu ở** `data/flowfit/showcase/<id>/job.json`, ghi atomic (tmp + rename):

```json
{ "id", "created", "template": "cam-may|tao-dang", "prop": "phone|camera",
  "inputs": {"dressed": "/files/..", "person": "..", "outfits": [".."]},
  "background": {"id": "keep|phong-ngu|..|ref", "ref": "/files/.."},
  "total": 40, "clip_sec": 8, "join": "fade",
  "check": {"ok": false, "reason": "..", "raw": {..}},
  "master": {"status": "idle|writing|drawing|done|error|skipped", "engine", "prompt", "path", "error"},
  "clips": [{"k", "prompt", "status": "idle|queued|running|done|error", "muse_job", "file", "error", "tries"}],
  "assemble": {"status": "idle|waiting|editing|rendering|done|error", "edit_id", "render_job", "file", "error"},
  "log": [...] }
```

**Bộ chạy:**
- Một `asyncio.Task` cho mỗi job, theo dõi clip và ghép.
- Dùng chung khóa việc nặng với Hậu kỳ khi render (`post_edit` đã có `lock`).
- Khởi động FlowFit thì quét job dở dang:
  - clip `running` có `muse_job`: theo dõi lại;
  - mất job ở Node (Node khởi động lại): tìm theo `rowId` trong `/admin/tasks`, không có thì đánh lỗi "Mất theo dõi, bấm Thử lại".

### 5.2 Sửa file có sẵn

| File | Sửa |
|---|---|
| `flowfit/image_gen.py` | Tách `draw()` thành hàm công khai `draw_one(engine, prompt, refs, aspect, dest)` cho showcase gọi. Không đổi hành vi tab Tạo ảnh. |
| `flowfit/server.py` | `include_router(showcase.router)` |
| `flowfit/post_edit.py` | Hàm Python `create_edit(clips, meta)` và `apply_ops(edit_id, ops)` để showcase gọi thẳng, khỏi đi qua HTTP. Không đổi route. |
| `desktop/index.html` | Nút chế độ thứ 3, `<section id="showcaseView">`, nạp `showcase.js` |
| `desktop/renderer.js` | Đổi chế độ thì ẩn hoặc hiện. `btnLoadAndRunBulk` không chạy khi đang ở chế độ showcase. |
| `desktop/styles.css` | Khối `.showcase-*` |
| `src/server.js` | **Không sửa.** Chỉ dùng `/admin/generate` (async), `/admin/generate/job/:id`, `/admin/media/upload`, `/admin/accounts`. |
| `src/engine.js` | **Không sửa** (luồng Muse video giữ nguyên). |

## 6. Kiểm thử

Theo yêu cầu chinhan, chỉ chạy test liên quan, kèm `check` và `smoke`. Không chạy cả bộ.

| Test | Nội dung |
|---|---|
| `flowfit/tests/test_showcase.py` | (1) bảng quyết định tạo ảnh: 5 dòng của mục 2, bước 3 · (2) kiểm khớp mẫu khi agy giả trả các JSON khác nhau, khi agy lỗi thì coi là không khớp · (3) motion trả đủ N, thiếu thì viết lại 1 lần · (4) clip: Node giả nhận đúng body (`audioMode: off`, `duration`, `characterImage` = ảnh gốc, `museStitch: false`), chạy song song tối đa 3, lỗi thì Thử lại · (5) ghép: đủ clip thì tạo edit đúng thứ tự, `join.set` đúng kiểu, tắt tiếng, gọi render, chép vào Thư viện giả · (6) Thử lại sau khi ghép tạo bản dựng mới · (7) khởi động lại thì nhận lại job dở |
| `test/e2e/showcase-ui.e2e.js` | Electron với FlowFit giả: chọn chế độ, thêm ảnh, đổi mẫu và bối cảnh (lý do "cần tạo ảnh gốc" hiện đúng), Phân tích, sửa prompt, Tạo tất cả, thẻ clip đổi trạng thái, video hoàn chỉnh hiện. Chụp màn hình. Kiểm 2 chế độ cũ vẫn như trước. |
| Muse giả, 5 clip | Chặn `_sendPromptToMuse`, xem prompt cuối gửi Muse (có câu khung đầu, có câu im lặng, có `duration 8s`), xem 5 lệnh chạy song song theo số tài khoản giả. |
| Render ghép thật | 5 clip mẫu 8s tạo bằng ffmpeg (màu trơn có chữ số), ghép hòa tan 0,3s, kiểm độ dài ≈ 5×8 − 4×0,3 = 38,8s và không có luồng audio. Chạy qua `flock /tmp/embong-heavy.lock`. |
| `contrast-audit.e2e.js` | Không có vi phạm mới. |

**chinhan chạy thật** (agent không chạy Muse thật):
1. Một bộ đồ, mẫu A, giữ bối cảnh.
2. Một bộ mẫu B.

Xem 3 điểm:
- Clip có bắt đầu đúng ảnh gốc không.
- Mặt có lộ không (mẫu A).
- Chỗ nối có mượt không.

## 7. Chia thẻ (board #5)

| Thẻ | Nội dung | Phụ thuộc | Ước lượng |
|---|---|---|---|
| S1 | Nền: `showcase.py` gồm job store, options, routes tạo/xem/stream/xóa, bộ chạy rỗng; `skills/showcase/` (master, motion A/B, backgrounds) | — | nhỏ |
| S2 | Ảnh gốc: kiểm khớp mẫu, bảng quyết định, AI viết prompt ảnh gốc, `draw_one` của image_gen, 4 công cụ | S1 | vừa |
| S3 | Phân tích chuyển động: agy viết N prompt theo mẫu, viết lại 1 clip, sửa prompt | S1 | nhỏ |
| S4 | Clip Muse: gọi `/admin/generate` async, song song theo tài khoản, Thử lại, nhận lại sau khởi động; kiểm Muse giả | S1 | vừa |
| S5 | Tự ghép: edit Hậu kỳ, join, tắt tiếng, render, chép Thư viện, biên nhận xuất, ghép lại khi Thử lại | S4 | vừa |
| S6 | Giao diện tab Sản xuất "Khoe đồ nhanh" + e2e | S1 (API), chạy song song với S2–S5 trên FlowFit giả | lớn |

- **Thứ tự:** S1 trước. Sau đó S2, S3, S4 và S6 chạy song song. S5 làm sau S4.
- **Mỗi thẻ:** 1 worktree, 1 PR vào `staging`, merge qua merge gate.

## 8. Rủi ro và cách đỡ

| Rủi ro | Đỡ |
|---|---|
| Muse không lấy ảnh làm khung đầu đúng, nên clip lệch người, bối cảnh hoặc khung → hòa tan lộ | Câu khung đầu trong prompt + ảnh đính kèm là `characterImage` (strictly preserve). chinhan kiểm lần chạy thật đầu tiên. Nếu lệch nhiều thì cân nhắc thêm tự kiểm từng clip bằng agy (so khung đầu với ảnh gốc), làm ở thẻ sau. |
| Mẫu A lộ mặt giữa clip | Luật cứng trong prompt, nhắc ở đầu và cuối. Thử lại từng clip. |
| Muse không tạo đúng 8s | Engine đã có `duration` trong specs. Ghép tính theo độ dài thật đo bằng ffprobe, không theo số đặt. |
| Tốn lượt Muse (5 clip = 5 lượt) | Không tự thử lại. Chỉ chinhan bấm Thử lại. |
| Render ghép đụng việc nặng khác | Dùng chung khóa của Hậu kỳ, xếp hàng; thẻ hiện "Đang chờ lượt ghép". |
| Sửa nhầm luồng Muse video | Không sửa `engine.js` / `server.js`. Chỉ gọi API sẵn có. Smoke + e2e Sản xuất cũ phải qua. |
| Agy chậm (phân tích, kiểm khớp) | Gộp 1 lượt cho N clip, timeout 90s, lỗi thì viết từng clip. Kiểm khớp timeout 30s thì cho tạo ảnh. |

## 9. Tiêu chí xong (AC)

1. Chế độ "Khoe đồ nhanh" có trong tab Sản xuất. Chế độ "Prompt cố định" và "Đạo diễn AI" chạy y như cũ.
2. Một ảnh đã khớp mẫu A + giữ bối cảnh: không tạo ảnh, ảnh vào thành ảnh gốc.
3. Ảnh thiếu điện thoại, hoặc chọn bối cảnh khác, hoặc 2 ảnh: bắt buộc tạo ảnh gốc, có lý do hiện rõ, chọn được 4 công cụ, prompt sửa được.
4. Phân tích ra đúng N = ceil(tổng / mỗi clip) prompt, mỗi prompt có nhịp theo giây, camera tĩnh, tư thế cuối, không âm thanh; mẫu A có luật che mặt.
5. Tạo tất cả gửi N lệnh Muse (Muse giả), mỗi lệnh dùng ảnh gốc, `audioMode: off`, đúng thời lượng; thẻ cập nhật trạng thái; Thử lại từng clip được.
6. Đủ clip thì tự ghép trong Hậu kỳ với hòa tan 0,3s (hoặc kiểu đã chọn), không có audio, xuất 1080×1920 vào Thư viện. Bản dựng mở được trong Hậu kỳ.
7. Khởi động lại app giữa chừng: job còn, tiếp tục được.
8. `npm run check`, `npm run smoke`, `test_showcase.py`, `showcase-ui.e2e.js` và contrast audit đều qua.
