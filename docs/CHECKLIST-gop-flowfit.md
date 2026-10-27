# Checklist gộp FlowFit vào EM BÔNG

Đi kèm `PLAN-gop-flowfit.md`. Mỗi giai đoạn xong thì commit + chinhan duyệt mới sang giai đoạn sau.
Ký hiệu: [x] xong · [ ] chưa · 🖼 cần mockup duyệt trước khi code · 🧪 cần chinhan chạy thật trên Muse.

---

## A. Checklist theo giai đoạn

### Đã làm (27/10)
- [x] Xóa `tools/` (giữ AutoSocial → `kol-studio/vendor/AutoSocial`), `twitcanva/`, `kol-studio/data/out`

### GĐ0: Dời EM BÔNG + bật git
- [x] Tắt app, chuyển `app-decompiled/` → `~/projects/em-bong-studio/`
- [x] `resources/` (app.asar gốc) + `desktop.orig-backup/` → `~/projects/em-bong-studio/_goc/`
- [x] Sửa `~/.local/bin/embong-muse` và icon menu trỏ đường dẫn mới; xóa `~/Downloads/APP-SANXUAT-VIDEO-MUSE`
- [x] `git init` + `.gitignore` (`node_modules/`, `data/`, `flowfit/.venv/`, `flowfit/data/`), commit "EM BÔNG trước khi gộp"
- [x] Kiểm: app mở từ menu, tài khoản Muse vẫn LIVE (kiểm thật: VM RUNNING, cookie 48h), bảng luồng còn nguyên, Thư viện còn 2 video
- [x] Repo private `chinhanxt/studio-video` (27/10)

### GĐ1: Chuyển code FlowFit vào `flowfit/`
- [ ] Chuyển (mv) phần giữ: `director.py`, `agy_workspace.py`, `skills/`, `continuity.py`, `post_plan.py`, `studio_agent.py`, `brief_agent.py`, `project_names.py`, `script_templates.py`, `audio_bed.py`, `voice_unify.py`, `video_references.py`, `reference_*.py`, `publishing*.py/.cjs`, `publish_store.py`, `flow_import.py`, `server.py`, `requirements.txt`, `vendor/AutoSocial`, `assets/audio/cc0`, `data/` (db, uploads, references, agent_sessions), `docs/` còn đúng, `tests/` của module giữ
- [ ] Xóa phần bỏ: 14 module hậu kỳ mồ côi, `editor-skills/`, `flow_accounts.py`, `postproduction.py`, `crew_runtime.py`, `.remotion/`, `scripts/`, `start/stop/check-studio.sh`, `.claude-flow`, `.swarm`, `ruvector.db`, `agentdb.*`, log, UI cũ `static/`, test của module bỏ
- [ ] Xóa `~/gg-flow-fashion-studio` và `~/.local/share/flowfit/retired/`
- [ ] `server.py`: bỏ code gọi Google Flow (`fk`, `flow_upload`, `flow_image`, worker submit Flow, `/api/flow/*`), bỏ import module đã xóa; giữ `assemble`, `last_frame`, `contact_sheet`, API KOL / batch / skill
- [ ] Sửa đường dẫn AutoSocial trong `publishing-worker.cjs`
- [ ] Tạo `flowfit/.venv` từ `requirements.txt` (+ `faster-whisper` cho voice_unify)
- [ ] Kiểm: `python -c "import server"` OK, `pytest` các test giữ lại pass, EM BÔNG chạy như cũ (smoke UI + 1 luồng Muse giả)

### GĐ2: Dịch vụ Python + chức năng AI agy
- [ ] Electron tự bật `flowfit` (uvicorn 127.0.0.1, cổng nội bộ) khi mở app, tắt khi đóng app; log vào Nhật ký
- [ ] Server Node chuyển tiếp `/flowfit/*` → Python
- [ ] `src/ai-accounts.js`: OAuth PKCE đăng nhập, lưu `data/ai-accounts.json` (quyền 600), làm mới token, đọc quota 2 nhóm (Gemini / Claude) × (5h / tuần) + giờ hồi
- [ ] Proxy xoay vòng `127.0.0.1:18639` có công tắc: chọn theo nhóm quota của model, 429 → nghỉ riêng nhóm đó, 5xx / mạng → nghỉ ngắn, token hỏng → DIE
- [ ] Danh sách model lấy từ `agy models`; model mặc định trong Cài đặt
- [ ] `director.run_agy` gọi `agy -p` với `CLOUD_CODE_URL` trỏ proxy app (bỏ phụ thuộc agyxt)
- [ ] Script một lần: nhập 8 tài khoản từ antigravity-switcher (máy chinhan)
- [ ] 🖼 Mockup khối **Tài khoản AI** + ô model → duyệt → code
- [ ] Ô "AI viết" ở Kịch bản AI thêm `agy` + ô model
- [ ] Kiểm: quota thật 8 tài khoản; 1 lệnh agy thật qua proxy với model Gemini và Claude; upstream giả trả 429 nhóm Claude → chuyển tài khoản cho Claude, Gemini vẫn dùng tài khoản cũ; tắt công tắc → agy báo proxy tắt rõ ràng

### GĐ3: Chế độ Đạo diễn AI trong Sản xuất
- [ ] 🖼 Mockup: ô Chế độ + chọn skill + xem / sửa storyboard
- [ ] Thiết lập thêm **Chế độ**: `Prompt cố định` (mặc định, như cũ) / `Đạo diễn AI`; khi Đạo diễn AI: chọn **skill chủ đề**, số clip theo thời lượng
- [ ] Gọi `director.direct` (ảnh KOL + SP, skill, yêu cầu) → storyboard: kol_bible, product_bible, title, caption, mỗi clip `video_prompt` + `dialogue` + `end_state`
- [ ] Xem / sửa storyboard trước khi chạy (từng clip một ô)
- [ ] Engine chế độ clip nhận **prompt riêng từng clip** (thay "diễn biến tiếp theo của kịch bản" chung), vẫn nối snapshot v6
- [ ] Thoại theo từng clip lấy từ storyboard (thay việc chia lời thoại chung)
- [ ] Chưa có ảnh KOL → tạo chân dung từ `kol_bible` bằng muse-image
- [ ] Lưu storyboard vào dòng luồng; tên file theo `title`
- [ ] Kiểm: Muse giả (prompt từng clip đúng storyboard) → 🧪 1 video thật 20 giây

### GĐ4: QC từng clip + làm lại
- [ ] Mỗi clip về: contact sheet → `director.qc_video` (agy) → điểm 0–10, lỗi, câu sửa
- [ ] Hiện QC ở dòng mở rộng; tùy chọn tự làm lại clip chưa đạt (tối đa N lần)
- [ ] Lưu địa chỉ cuộc chat Muse của từng luồng
- [ ] **Làm lại clip k**: mở lại đúng cuộc chat cũ, nối snapshot clip k-1; không được thì dùng khung cuối clip k-1 làm ảnh tham chiếu
- [ ] **Làm lại theo góp ý**: ô nhập "clip này bị…" → AI xem clip thật + góp ý → viết lại prompt clip đó (`director.replan`)
- [ ] **Làm lại cả video** (chat mới, tạo lại hết)
- [ ] Kiểm: Muse giả + 🧪 1 lần làm lại thật

### GĐ5: Tab Hậu kỳ
- [ ] 🖼 Mockup tab Hậu kỳ
- [ ] Chọn nguồn: các clip của một luồng, video trong Thư viện, hoặc **Nhập clip từ máy** (thay flow_import)
- [ ] Danh sách clip: kéo đổi thứ tự, cắt đầu / đuôi, kiểu nối mỗi mối: Liền (trim) / Cắt / Hòa (fade 0,25s)
- [ ] Nhạc nền CC0 (chọn bài, mức âm lượng, tự hạ khi có thoại) + SFX (whoosh ở mối nối, chime ở CTA), chuẩn −14 LUFS (`audio_bed`)
- [ ] Khóa giọng: chọn giọng mẫu (OmniVoice `~/Voice_Clone`) → đọc lại thoại các clip cùng một giọng (`voice_unify`)
- [ ] Xuất MP4 → Thư viện; giữ clip gốc không đổi
- [ ] Kiểm: ghép 2 clip thật, chinhan xem và nghe

### GĐ6: Các tab còn lại
- [ ] 🖼 Tab **KOL**: thư viện chân dung KOL (tải lên / tạo từ mô tả), chọn KOL dùng cho Sản xuất
- [ ] 🖼 Tab **Video mẫu**: tải lên / dán link (yt-dlp), AI phân tích phong cách, dùng làm tham chiếu cho Đạo diễn AI
- [ ] 🖼 Tab **Đăng bài**: tài khoản YouTube / Instagram / TikTok, hàng đợi đăng, trạng thái, biên nhận
- [ ] 🖼 **Trợ lý sản xuất** (chat brief) trong Kịch bản AI: hỏi gộp thông tin còn thiếu → tạo luồng Đạo diễn AI
- [ ] **Mẫu kịch bản** trong Kịch bản AI: lưu / dùng lại

### Để sau (chinhan chốt 27/10, chưa xếp giai đoạn)
- [ ] **Phụ đề** (+ chữ hook, CTA): faster-whisper lấy lời thoại → chèn phụ đề
- [ ] **Không gian làm việc kiểu timeline** cho Hậu kỳ (tham khảo HyperFrames / CapCut): nhiều track hình / tiếng / chữ, kéo thả, xem theo khung hình. GĐ5 chỉ làm bản danh sách clip + âm thanh, thiết kế sao cho sau này gắn timeline vào được

### Kết thúc
- [ ] Cập nhật README của EM BÔNG, xóa tài liệu FlowFit lỗi thời
- [ ] Cập nhật memory

---

## B. Bố trí giao diện sau khi gộp

### Sidebar (nhóm theo việc, màn cũ giữ nguyên vị trí)

```
 Muse Studio
 ── TẠO ──────────────
  Sản xuất            ← có sẵn (+ Chế độ Đạo diễn AI)
  Kịch bản AI         ← có sẵn (+ agy, skill, mẫu, trợ lý)
  Hậu kỳ        MỚI
 ── TÀI NGUYÊN ───────
  Thư viện            ← có sẵn (+ Gửi sang Hậu kỳ / Đăng bài)
  KOL           MỚI
  Video mẫu     MỚI
 ── PHÁT HÀNH ────────
  Đăng bài      MỚI
 ── HỆ THỐNG ─────────
  Tài khoản           ← có sẵn (+ khối Tài khoản AI)
  Nhật ký             ← có sẵn (+ log dịch vụ Python, agy)
  API & Cài đặt       ← có sẵn (+ model AI mặc định)
 ┌ Hệ thống ─────── ⌄┐ ← có sẵn, thêm 1 dòng: AI agy ● 8/8
```

### Sản xuất (chỉ thêm, không đổi chỗ cũ)

```
┌ Thiết lập ──────────────────────────────────────────────┐
│ Chế độ  [Prompt cố định ▾ | Đạo diễn AI]  Skill [KOC review ▾]   ← MỚI
│ Tỉ lệ  Thời lượng  Chất lượng  Song song        (như cũ)
│ Tài khoản   Nhân vật · Sản phẩm  [KOL từ thư viện ▾] ← MỚI (cạnh ô ảnh)
│ Âm thanh  Lời thoại                               (như cũ)
│ ☐ Muse ghép clip                    [Chạy các luồng] (như cũ)
└─────────────────────────────────────────────────────────┘
 Khi Đạo diễn AI: ô "Prompt cố định" đổi thành "Yêu cầu cho đạo diễn"
 + nút [Viết storyboard] → mở khung xem / sửa từng clip trước khi chạy.

 Bảng luồng (như cũ) — bấm ▸ đầu dòng để MỞ RỘNG:
 ▸ 1  Luồng SP #1  …  Xong  [1][2][3]
   ├ Clip 1  ▶ xem  QC 8/10 ✓            [Làm lại] [Góp ý…]
   ├ Clip 2  ▶ xem  QC 5/10 ✗ tay méo    [Làm lại] [Góp ý…]
   ├ Clip 3  ▶ xem  QC 9/10 ✓            [Làm lại] [Góp ý…]
   └ Storyboard (xem / sửa) · [Làm lại cả video] · [Gửi sang Hậu kỳ]
```

### Kịch bản AI

```
┌ Chat ───────────────────────┐ ┌ Viết kịch bản ──────────────┐
│ [Muse chat | Trợ lý sản xuất]│ │ AI viết [agy ▾] Model [▾]    │ ← agy + model MỚI
│  ← tab con MỚI               │ │ Skill [▾]                    │ ← MỚI
│                              │ │ Chủ đề / Ảnh / Số cảnh…      │
│                              │ │ [Viết kịch bản]              │
│                              │ │ Kết quả  [Lưu thành mẫu]     │ ← MỚI
│                              │ │ Mẫu đã lưu ▾                 │ ← MỚI
└──────────────────────────────┘ └──────────────────────────────┘
```

### Hậu kỳ (MỚI)

```
 Nguồn: [Luồng trong bảng ▾] [Thư viện ▾] [Nhập clip từ máy]
┌ Clip ───────────────────────────────┐ ┌ Xem trước ────┐
│ ⠿ Clip 1  0:00–0:10  [cắt đầu/đuôi] │ │               │
│    mối nối: (Liền) Cắt  Hòa         │ │    ▶ 9:16     │
│ ⠿ Clip 2  0:10–0:20                 │ │               │
│    mối nối: Liền (Cắt) Hòa          │ └───────────────┘
│ ⠿ Clip 3  0:20–0:30                 │
└─────────────────────────────────────┘
┌ Âm thanh ───────────────────────────────────────────────┐
│ Nhạc nền [bài CC0 ▾] Âm lượng ──●── ☑ Tự hạ khi có thoại │
│ ☑ Whoosh ở mối nối  ☑ Chime ở CTA   Chuẩn −14 LUFS       │
│ Khóa giọng [Chị gái ▾] (OmniVoice) ☐ bật                 │
└─────────────────────────────────────────────────────────┘
                                   [Xem thử]  [Xuất MP4]
```

### KOL (MỚI)
Lưới thẻ chân dung (giống Thư viện): ảnh, tên, mô tả. Nút **Thêm KOL** (tải ảnh lên / **Tạo từ mô tả** bằng muse-image). Thẻ có **Dùng cho Sản xuất**, Sửa, Xóa.

### Video mẫu (MỚI)
Danh sách video tham khảo: **Thêm** (tải file / dán link). Mỗi mục: xem, **Phân tích** (agy: nhịp, góc máy, hook, chữ), kết quả gọn; nút **Dùng làm phong cách** cho Đạo diễn AI.

### Đăng bài (MỚI)
Trái: tài khoản YouTube / Instagram / TikTok (đăng nhập, trạng thái). Phải: hàng đợi (video, nền tảng, caption, giờ, trạng thái, biên nhận). Nút **Đăng** từ Thư viện hoặc Hậu kỳ.

### Tài khoản (thêm khối dưới bảng Muse)

```
 Tài khoản Muse (như cũ)
 ───────────────────────────────────────────────
 Tài khoản AI (agy)     Proxy [● Bật]  Sẵn sàng: Gemini 7/8 · Claude 5/8
                                              [Kiểm tra tất cả] [+ Thêm tài khoản AI]
 Email          Trạng thái  Gemini 5h/tuần    Claude 5h/tuần     Lượt/Lỗi  
 a@gmail.com    LIVE        ████ 82% / 64%    ██ 30% / 51%       12 / 0   🛡 ⏸ 🗑
 b@gmail.com    Nghỉ Claude ████ 95% / 90%    hồi lúc 16:20      4 / 1    🛡 ⏸ 🗑
```

### API & Cài đặt
Thêm ô **Model AI mặc định (agy)** [danh sách từ `agy models`] và trạng thái dịch vụ FlowFit (đang chạy / cổng).
