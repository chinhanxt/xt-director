# Âm thanh của Hậu kỳ

Mọi nhạc nền và SFX trong thư viện Hậu kỳ (`flowfit/skills/post/library.json`, tab Âm thanh) lấy từ `cc0/`:

- `cc0/catalog.json`: 15 bài nhạc + 113 SFX, mỗi file một dòng (`id`, `file`, `category`, `duration_s`, mức âm lượng đã chuẩn).
- `cc0/LICENSES.md`: nguồn và giấy phép từng gói (Kenney, OpenGameArt, tự tạo bằng numpy / ffmpeg). Tất cả là CC0 1.0, dùng
  thương mại không cần ghi công. Gốc: `cc0/SOURCE.txt` (agent-video-editor, code MIT ở `cc0/LICENSE-agent-video-editor-MIT`).

#141 không thêm file âm thanh mới. Mỗi mục âm thanh của thư viện ghi `preview` (id trong catalog, nghe thử qua
`GET /api/post/music/<id>`) và `src` (đường dẫn file trong `cc0/`). SFX thả vào timeline bằng thao tác `sfx.add {id, at}`,
trộn chung với bản xuất và tiếng xem trước (`audio_bed.mix`, dưới giọng 12 dB).

Nhóm trên UI: nhạc theo mood (vui · sale, chill · review, sang, điện ảnh), SFX chọn sẵn theo việc (nối · lộ, sale, nhãn ·
review, vui, điện ảnh), rồi "Kho SFX" theo `category` của catalog (lướt, hiện / pop, click, thông báo, thành công, lỗi,
gõ phím, va chạm, nhạc ngắn, giấy / xu, không khí).

Thêm âm thanh mới: chỉ nhận file CC0 hoặc tự tạo, ghi nguồn vào `cc0/LICENSES.md` và một dòng vào `cc0/catalog.json`
trước khi thêm mục thư viện.
