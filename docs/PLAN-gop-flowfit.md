# Plan: gộp gg-flow-fashion-studio (FlowFit) vào EM BÔNG

Trạng thái: **ĐÃ CHỐT các quyết định ở mục 6 (27/10/2026)**, chờ duyệt bản plan cuối để bắt đầu GĐ0. Chưa thay đổi gì.

## 0. Nguyên tắc

1. **Luồng tạo video hiện tại của EM BÔNG không đổi.** Bảng Sản xuất, Prompt cố định, Thiết lập, Âm thanh, Muse ghép clip, Tài khoản, Chrome Ẩn/Hiện vẫn chạy y như bây giờ khi không bật tính năng mới. Mọi thứ từ FlowFit là **thêm vào, bật khi cần**.
2. **Chuyển, không copy.** Sau khi xong, `~/gg-flow-fashion-studio` không còn nữa. Phần giữ lại nằm trong EM BÔNG, phần bỏ thì xóa.
3. **Có đường lui cho EM BÔNG.** Bật git cho EM BÔNG trước khi động vào; mỗi giai đoạn là một commit riêng, kiểm tra xong mới sang giai đoạn sau. **Không sao lưu `gg-flow-fashion-studio`** (bạn chốt): phần bị xóa sẽ mất hẳn.
4. Muse thay Google Flow ở mọi chỗ tạo ảnh/video. Code gọi Flow (`flow_image`, i2v, `fk()`, cổng 8100) bị bỏ.

## 1. Giữ / Bỏ

### Giữ (chuyển vào `app-decompiled/flowfit/`)

| Nhóm | File | Dùng vào |
|---|---|---|
| Đạo diễn + QC | `director.py`, `agy_workspace.py`, `skills/` (13 chủ đề + `_base.md`, `_qc.md`, `craft/`) | Viết storyboard từng clip, chấm clip |
| Nối cảnh | `continuity.py`, `post_plan.py` (tiện ích JSON/hash, nhiều module cần) | Theo dõi cảnh phụ thuộc, `end_state` |
| Chat brief | `studio_agent.py`, `brief_agent.py`, `project_names.py` | Chat tạo video |
| Mẫu kịch bản | `script_templates.py` | Lưu và dùng lại kịch bản |
| Âm thanh | `audio_bed.py` + `assets/audio/cc0` (52 MB), `voice_unify.py` (cần `~/Voice_Clone`) | Hậu kỳ: nhạc/SFX, khóa giọng |
| Ghép | hàm `assemble`, `last_frame`, `contact_sheet` trong `server.py` | Hậu kỳ + QC |
| Video mẫu | `video_references.py`, `reference_analysis.py`, `reference_download.py`, `reference_captions.py` | Học phong cách từ video mẫu |
| Đăng bài | `publishing.py`, `publish_store.py`, `publishing-*.cjs` (+ `tools/AutoSocial` nếu chốt giữ) | Đăng YouTube / Instagram / TikTok |
| Nhập clip Flow | `flow_import.py` (bản rút gọn: chỉ nhận clip MP4 từ máy, bỏ phần Flow tool) | Đưa clip từ nguồn khác vào hậu kỳ |
| Dữ liệu | `data/db.json` (KOL đã lưu, 6 batch cũ), `data/uploads`, `data/references`, `data/agent_sessions.json` | Thư viện KOL, lịch sử |
| Đăng TikTok | `kol-studio/vendor/AutoSocial` (đã tách khỏi `tools/` ngày 27/10) → `flowfit/vendor/AutoSocial`; sửa đường dẫn trong `publishing-worker.cjs` | Worker đăng bài cần file này |
| Tài liệu | `docs/` (152 MB), chỉ giữ phần còn đúng | Tham khảo |
| Test | `tests/test_*.py` của các module được giữ | Chạy lại sau khi chuyển |

### Bỏ (xóa)

| Theo yêu cầu | Đi kèm vì mồ côi (cần chốt) |
|---|---|
| `twitcanva/` (1,4 GB), FlowKit, flow-agent (`~/.local/share/flowfit/retired/`), `flow_accounts.py`, `postproduction.py`, `crew_runtime.py`, `tools/` (4,3 GB) | `concat_gateway.py`, `concat_runtime.py`, `filmcraft_gateway.py`, `filmcraft_policy.py`, `filmcraft_runtime.py`, `editor_handoff.py`, `editor_skillbank.py`, `editor-skills/`, `remotion_tools.py`, `render_review.py`, `post_tools.py`, `post_backends.py`, `studio_runtime.py`, `crew_contracts.py`, `.remotion/` (220 MB), `scripts/build-filmcraft.sh`, test của các file này, `start/stop/check-studio.sh`, `.claude-flow`, `.swarm`, `ruvector.db`, `agentdb.*`, log cũ |

Đã chốt: xóa cả cột "đi kèm vì mồ côi". `data/out` (1,7 GB video Flow cũ): **xóa** (không sao lưu). `~/.local/share/flowfit/retired/` (FlowKit, flow-agent): xóa. Không đụng `~/projects/flow_automation_tool-flowfit` (VeoFlow, dự án riêng).

## 2. Kiến trúc

- **EM BÔNG (Node + Electron) vẫn là app chính và là nơi duy nhất điều khiển Muse/Chrome.**
- **FlowFit chạy kèm như một dịch vụ Python** (`flowfit/server.py`, FastAPI, cổng nội bộ, chỉ nghe 127.0.0.1). Electron tự bật và tự tắt nó cùng app, không cần `start-studio.sh`.
- Giao diện: **không dùng UI cũ của FlowFit.** Các màn mới được làm lại trong EM BÔNG theo đúng theme hiện tại. Server Node chuyển tiếp `/flowfit/*` sang Python.
- Khi FlowFit cần tạo clip, nó gọi API của EM BÔNG (`/admin/generate`, chế độ clip). Muse chỉ có một đầu mối, không có hai chỗ cùng điều khiển Chrome.
- Lý do không viết lại sang Node: phần âm thanh/giọng dùng numpy, librosa, faster-whisper, OmniVoice. Viết lại vừa lâu vừa dễ sai.
- Python: tạo `flowfit/.venv` riêng theo `requirements.txt`.

## 2b. AI cho đạo diễn / QC: chức năng "AI agy" riêng trong EM BÔNG (port từ agyxt)

Nguồn tham khảo: `~/tool-app/antigravity-switcher` (`switcher.py`, `proxy.py`). Chuyển logic sang Node, nằm trong server EM BÔNG (`src/ai-accounts.js`). antigravity-switcher / agyxt / proxy :8899 giữ nguyên cho việc khác.

| Phần | Làm gì |
|---|---|
| Đăng nhập | OAuth PKCE với client Antigravity (như `add_account_interactive`). Nút **Thêm tài khoản AI** mở trình duyệt, ô dán URL callback `antigravity.google/oauth-callback?code=…`, đổi lấy refresh token. Đây là cách **duy nhất** thêm tài khoản trong app (người khác dùng app thì tự đăng nhập). Riêng máy chinhan: lúc cài, Claude nhập sẵn 8 tài khoản từ `~/.config/antigravity-switcher/accounts.json` một lần bằng script, **không phải nút trong app** |
| Lưu | `data/ai-accounts.json`, quyền 600. Mỗi tài khoản: email, refresh token, trạng thái LIVE / DIE / nghỉ, lượt dùng, lỗi gần nhất, quota gần nhất |
| Model | Lấy danh sách thật bằng `agy models` (không ghi cứng). Hiện có: Gemini 3.8 Flash High / Medium / Low, Claude Sonnet 4.6, Claude Opus 4.6 Thinking, GPT-OSS 120B. Chọn **model mặc định** trong Cài đặt; ô "AI viết = agy" ở Kịch bản AI có ô chọn model riêng. Mặc định `gemini-3.8-flash-high` |
| Quota (2 nhóm) | Gọi API quota Cloud Code như `fetch_account_quota`. **2 nhóm quota riêng**: **Gemini** (các model gemini-*) và **Claude / bên thứ 3** (claude-*, gpt-oss-*), mỗi nhóm có giới hạn **5 giờ** và **tuần**, kèm giờ hồi. Bảng hiện cả 2 nhóm. Nút kiểm tra từng tài khoản và tất cả |
| Xoay vòng | Proxy riêng `127.0.0.1:18639`, **công tắc Bật/Tắt trong app**. Proxy đọc model trong request (dự phòng: model app vừa chọn) để biết đang dùng **nhóm quota nào**. Chọn kiểu Muse: xoay vòng tài khoản LIVE (dùng lâu nhất chưa dùng trước) **còn quota của đúng nhóm đó**. 429 thì cho tài khoản **nghỉ riêng nhóm đó** đến giờ hồi (hoặc 5 phút nếu không rõ), tài khoản vẫn dùng được cho nhóm kia; thử tài khoản kế (tối đa 4 lần). Lỗi 5xx / mạng thì nghỉ ngắn và chuyển. Refresh token hỏng thì DIE. (agyxt gốc chỉ xét quota Gemini và cho nghỉ cả tài khoản; bản này tách nhóm) |
| Không ghi đè | Không đụng GNOME Keyring, IDE, `~/.gemini`. Chỉ thay header Authorization bên trong proxy |
| Gọi agy | Dịch vụ Python (đạo diễn, QC) chạy `agy -p --dangerously-skip-permissions` với `CLOUD_CODE_URL=http://127.0.0.1:18639`. Gọi tuần tự. Model mặc định `gemini-3.8-flash-high`, chọn được trong Cài đặt |
| Giao diện | Tab **Tài khoản** thêm khối **Tài khoản AI** cùng kiểu bảng tài khoản Muse: email, trạng thái, quota Gemini (5h / tuần) và Claude (5h / tuần) + giờ hồi, nghỉ theo nhóm, lượt / lỗi, nút kiểm tra / tạm dừng / xóa, nút **Thêm tài khoản AI**. Công tắc proxy + số tài khoản sẵn sàng cho từng nhóm. Cài đặt: model mặc định. Ô "AI viết" ở Kịch bản AI thêm lựa chọn `agy` + ô model |
| Kiểm chứng | `agy` chạy được qua proxy với cả model Gemini và Claude. Ép 1 tài khoản trả 429 nhóm Claude (upstream giả) thì chuyển tài khoản kế cho Claude, còn Gemini vẫn dùng được tài khoản đó. Kiểm tra `agy` có cần keyring có sẵn tài khoản không; nếu cần thì ghi rõ trong app |

## 3. Ánh xạ Flow → Muse

| FlowFit (Flow) | EM BÔNG (Muse) |
|---|---|
| Ảnh khung đầu `keyframe_prompt` → i2v | Tin nhắn clip 1 kèm ảnh KOL + SP. Không tạo ảnh khung đầu riêng, vì trên Muse cách đó ra xấu hơn (bài học v4) |
| `continue`: khung cuối → khung đầu | Clip k nối snapshot clip k-1 (v6), prompt riêng từng clip theo storyboard (`video_prompt` + `end_state` của clip trước) |
| `match_cut` (thay đồ) | Clip mới kèm ảnh SP mới + mô tả bố cục khung cuối. Cần thử thật |
| QC ảnh khung đầu | Bỏ (không còn ảnh khung đầu) |
| QC video (contact sheet) | Giữ: chấm từng clip Muse trả về |
| Làm lại 1 cảnh | Làm lại clip k. Không còn chung cuộc chat nên chuyển sang lấy khung cuối clip k-1 làm ảnh tham chiếu. Cần thử thật |
| Tạo ảnh KOL từ `kol_bible` | Dùng `muse-image` của EM BÔNG |

## 4. Giao diện EM BÔNG sau khi gộp

Thêm, không sửa các màn đang có:
- **Sản xuất:** thêm ô chọn **Chế độ** ở khung Thiết lập: `Prompt cố định` (như hiện tại, mặc định) / `Đạo diễn AI` (AI viết storyboard theo skill → mỗi clip một prompt). Bảng luồng giữ nguyên, mở một dòng ra thì thấy các clip, kết quả QC, nút làm lại.
- **Kịch bản AI:** thêm chọn skill chủ đề và thư viện mẫu kịch bản.
- **KOL** (tab mới): thư viện ảnh KOL lưu dùng lại.
- **Hậu kỳ** (tab mới): ghép clip (trim / cut / fade), nhạc + SFX, khóa giọng, xuất MP4.
- **Video mẫu**, **Đăng bài**: tab mới, có thể làm sau.
- **Chat tạo video:** gộp vào tab Kịch bản AI.

Màn mới nào cũng làm mockup tĩnh cho bạn duyệt trước rồi mới code.

## 5. Các giai đoạn

| GĐ | Việc | Kiểm tra trước khi qua GĐ sau |
|---|---|---|
| 0 | Chuyển EM BÔNG sang `~/projects/em-bong-studio` (nội dung `app-decompiled/`; `resources/` + `desktop.orig-backup/` vào `_goc/`). Sửa launcher + icon menu. `git init`, commit trạng thái hiện tại | App mở từ menu như cũ, tài khoản Muse vẫn LIVE, `git log` có commit gốc |
| 1 | Chuyển phần Giữ vào `flowfit/`, xóa phần Bỏ, xóa thư mục cũ. Dọn import, bỏ code Flow trong `server.py` | `python -c "import server"` chạy được. Test của các module giữ đều pass. EM BÔNG chạy như cũ (smoke test UI + 1 luồng giả) |
| 2 | Electron bật/tắt dịch vụ Python. Proxy `/flowfit/*`. Chức năng **AI agy** (mục 2b): tài khoản, quota, proxy xoay vòng, khối Tài khoản AI (mockup trước) | `/flowfit/api/status` OK; tắt app thì Python tắt theo. Nhập 8 tài khoản, xem quota thật. 1 lệnh agy thật qua proxy trả storyboard hợp lệ. Thử 429 giả thì chuyển tài khoản |
| 3 | Chế độ **Đạo diễn AI** trong Sản xuất + engine clip nhận prompt riêng từng clip | Thử bằng Muse giả, rồi **1 video thật 20 giây** (bạn chạy) |
| 4 | QC từng clip + làm lại clip | Muse giả + 1 lần thật |
| 5 | Tab Hậu kỳ (ghép, nhạc/SFX, khóa giọng) | Ghép thử 2 clip thật, nghe và xem |
| 6 | Tab KOL, Video mẫu, Đăng bài, chat | Theo từng tab |

Mỗi GĐ cần bạn duyệt xong mới sang GĐ sau. Mockup cho từng màn mới nằm trong GĐ của màn đó.

## 6. Đã chốt (27/10/2026)

1. AI đạo diễn / QC: **chức năng AI agy riêng trong EM BÔNG**, port từ agyxt: đăng nhập, quota, proxy xoay vòng có công tắc (mục 2b). Không phụ thuộc agyxt / :8899.
2. **Xóa** 14 module hậu kỳ mồ côi. **Giữ** AutoSocial để đăng TikTok.
3. **Không sao lưu** `gg-flow-fashion-studio`.
4. Chuyển EM BÔNG sang **`~/projects/em-bong-studio`**.

## 7. Đã làm

- 27/10: **GĐ0 xong**. App ở `~/projects/em-bong-studio`, git + repo private `chinhanxt/studio-video`.

- 27/10: xóa `tools/` (trừ AutoSocial, chuyển sang `kol-studio/vendor/`), `twitcanva/`, `kol-studio/data/out`. Ổ `/home` từ 3,7 GB trống lên 11 GB.
