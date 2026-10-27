# Studio Video · EM BÔNG Muse Studio

App desktop (Electron + Node) sản xuất video bán hàng bằng **Muse.ai**: thả ảnh sản phẩm, mỗi ảnh thành một luồng video, app điều khiển Chrome tạo video trên Muse rồi tải về.

## Chạy

```bash
npm install
npm start                 # electron . --no-sandbox
```

Trên máy chinhan: `embong-muse` hoặc icon "EM BÔNG AI · Muse Studio" trong menu. Giao diện: http://127.0.0.1:18638

## Có gì

- **Sản xuất**: bảng luồng, prompt cố định, tỉ lệ / thời lượng / chất lượng, ảnh nhân vật + sản phẩm, chạy song song.
- **Âm thanh**: Có thoại (để trống = Muse tự nghĩ, điền = nói đúng nguyên văn) · Không thoại · Tắt tiếng (ffmpeg gỡ âm).
- **Muse ghép clip**: bỏ tích thì Muse tạo từng clip trong cùng cuộc chat, nối bằng `resume_from_snapshot_id` để giữ nhân vật, app trả về từng clip.
- **Kịch bản AI**: Gemini / Claude (CLI trên máy) / Muse-Spark viết prompt.
- **Tài khoản**: nhiều tài khoản Muse, mỗi tài khoản một Chrome riêng (CDP 9225+), kiểm tra LIVE / DIE, gia hạn 48h.
- **Cổng OpenAI API** `/v1` dùng Muse cho tool khác.

## Cấu trúc

```
desktop/   Electron main + giao diện (index.html, styles.css, renderer.js, assets/ui.js)
src/       server HTTP, engine điều khiển Chrome/Muse, store dữ liệu, CDP
docs/      PLAN-gop-flowfit.md, CHECKLIST-gop-flowfit.md
data/      (không có trên git) tài khoản, cookie, Chrome profile, video
```

## Lộ trình

Đang gộp FlowFit (đạo diễn AI theo skill, QC từng clip, hậu kỳ, KOL, video mẫu, đăng bài, AI agy xoay tài khoản) theo [plan](docs/PLAN-gop-flowfit.md) và [checklist](docs/CHECKLIST-gop-flowfit.md).
