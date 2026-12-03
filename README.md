# xT Studio (v2)

Ứng dụng desktop & web nội bộ (**Electron + Node.js + Python FlowFit**) chuyên sản xuất video thương mại, thời trang và nội dung ngắn bằng AI: quản lý sản xuất hàng loạt trên **Muse.ai**, đạo diễn phân cảnh theo hệ thống **Skill**, tạo ảnh đa nguồn, dựng hậu kỳ tự động bằng **HyperFrames / FFmpeg**, kiểm định chất lượng (QC) từng clip và phát hành đa nền tảng.

## Giao diện sản phẩm

![Sản xuất video hàng loạt](docs/screenshots/v2-01-san-xuat.png)

| Tạo ảnh đa nguồn & Kho ảnh thương mại | Hậu kỳ Timeline & Trợ lý AI dựng |
|---|---|
| ![Tạo ảnh đa nguồn](docs/screenshots/v2-04-tao-anh-dark.png) | ![Hậu kỳ Timeline](docs/screenshots/v2-05-hau-ky-timeline.png) |
| **Quản lý hệ thống Skill chuyên biệt** | **Quản lý Tài khoản Muse & Xoay vòng AI** |
| ![Quản lý Skill](docs/screenshots/v2-02-quan-ly-skill.png) | ![Quản lý Tài khoản](docs/screenshots/v2-03-tai-khoan-ai.png) |

## Cài đặt & Khởi chạy

```bash
git clone https://github.com/chinhanxt/xt-director.git
cd xt-director
npm install
npm start                 # Chạy ứng dụng Electron (mặc định mở cổng nội bộ 18638)
```

Hoặc chạy chế độ máy chủ giao diện web trực tiếp trên trình duyệt:

```bash
npm run server            # Truy cập tại http://127.0.0.1:18638
```

### Yêu cầu môi trường
- **Node.js 20+**, **Python 3.10+** (dịch vụ `flowfit/` tự động khởi tạo môi trường ảo khi cần).
- **Google Chrome / Chromium** (điều khiển qua giao thức CDP cho từng tài khoản Muse độc lập).
- **ffmpeg & ffprobe** trong `PATH` (xử lý hậu kỳ, âm thanh và xuất MP4).

## Phân hệ chức năng

| Phân hệ | Mô tả chi tiết |
|---|---|
| **Sản xuất & Khoe đồ nhanh** | Quản lý bảng luồng chạy song song, chế độ *Prompt cố định*, *Đạo diễn AI* (storyboard tự động + QC từng clip) và *Khoe đồ nhanh* (từ 1 bộ trang phục tự sinh ảnh gốc, chuỗi chuyển động và ghép hoàn chỉnh) |
| **Kịch bản AI** | Trợ lý biên kịch hỗ trợ Gemini, Claude, Antigravity xoay vòng hạn mức hoặc Muse-Spark theo bộ Skill ngành hàng |
| **Tạo ảnh** | Kho 15+ mẫu bố cục thương mại (bảng nhân vật nhiều góc, lookbook, khung đầu clip, ảnh bìa, sản phẩm) chạy qua AGY, Codex, Muse hoặc AIDancing |
| **Hậu kỳ & Agent dựng** | Timeline trực quan kiểu CapCut kết hợp Trợ lý AI dựng qua khung chat: phụ đề, chữ Hook, thẻ giá chuẩn xác, nhạc nền & SFX CC0, chuyển cảnh xfade và xuất bản dựng MP4 |
| **Thư viện · KOL · Video mẫu** | Quản lý kho video/ảnh đầu ra, hồ sơ chân dung KOL nhất quán và phân tích nhịp dựng từ video tham khảo |
| **Đăng bài đa kênh** | Lên lịch và xuất bản video đã qua kiểm duyệt lên YouTube, Instagram và TikTok |
| **Tài khoản & Cổng `/v1` API** | Quản lý nhiều tài khoản Muse (mỗi tài khoản 1 Chrome CDP riêng, tự kiểm tra LIVE/DIE, tiện ích đồng bộ Cookie 1-Click), xoay vòng tài khoản AI kèm cổng tương thích chuẩn OpenAI `/v1` |
| **Quản lý Skill** | Xem, chỉnh sửa, kiểm thử định tuyến và bật/tắt trực tiếp các Skill đạo diễn, tạo ảnh và hậu kỳ |

## Cấu trúc thư mục

```text
desktop/        Tiến trình Electron main + giao diện 12 phân hệ (Sáng / Tối)
src/            Máy chủ HTTP (/admin/*), cổng OpenAI (/v1/*), bộ điều khiển Chrome CDP & Muse Engine
flowfit/        Dịch vụ Python (FastAPI): Đạo diễn AI, Tạo ảnh, Hậu kỳ HyperFrames, QC, ASR & Xuất bản
extension/      Tiện ích trình duyệt đồng bộ nhanh Cookie Muse.ai về xT Studio
docs/skills/    Quy chuẩn viết và kiểm định hệ thống Skill
scripts/        Các kịch bản kiểm tra cú pháp, smoke test và kiểm thử Python
test/           Bộ kiểm thử đơn vị (node:test) và kiểm thử giao diện đầu-cuối (e2e)
```

> **Lưu ý bảo mật:** Thư mục `data/` (chứa cookie, hồ sơ trình duyệt Chrome, khóa phiên và thành phẩm cá nhân) được loại trừ hoàn toàn khỏi git.

## Kiểm tra & Kiểm thử

```bash
npm run check             # Kiểm tra cú pháp toàn bộ file JS giao diện & máy chủ
npm test                  # Chạy bộ kiểm thử đơn vị Node.js
npm run smoke             # Khởi chạy máy chủ thật trên cổng tạm và kiểm tra toàn bộ 12 phân hệ UI
npm run check:py          # Kiểm định chuẩn Skill (skill_lint) & chạy bộ pytest cho FlowFit
```
