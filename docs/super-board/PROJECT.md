# PROJECT — Studio Video · EM BÔNG Muse Studio

## Là gì
App desktop (Electron + Node, Linux) sản xuất video bán hàng trên **Muse.ai**. Người dùng thả ảnh sản phẩm, mỗi ảnh là một luồng; app điều khiển Chrome qua CDP để gửi prompt cho Muse, chờ clip, tải MP4 về.

## Kiến trúc
| Phần | File | Ghi chú |
|---|---|---|
| Electron | `desktop/main.js`, `preload.cjs` | mở cửa sổ tới server nội bộ :18638 |
| UI | `desktop/index.html`, `styles.css`, `renderer.js`, `assets/ui.js` | không framework; icon Lucide qua `<i data-lucide>` |
| Server | `src/server.js` | `/admin/*` cho UI, `/v1/*` cổng OpenAI, job bất đồng bộ `/admin/generate` |
| Engine | `src/engine.js` (~3.500 dòng) | mỗi tài khoản Muse một Chrome profile (CDP 9225+); chế độ ghép / chế độ clip snapshot |
| Store | `src/store.js` | JSON trong `data/` (ngoài git) |
| Sắp có | `flowfit/` (Python) | đạo diễn AI theo skill, QC, âm thanh, KOL, video mẫu, đăng bài — xem `docs/PLAN-gop-flowfit.md` |

## Kiểm tra
- `npm run check`: cú pháp mọi file JS.
- `npm run smoke`: server thật trên cổng ngẫu nhiên + dữ liệu tạm; kiểm UI và `/admin/status`.
- Muse thật tốn lượt: agent chỉ dùng Muse giả (chặn `_sendPromptToMuse`, `_waitForNewVideoClip`, `_saveMediaFromAttachment`); chinhan chạy thật.

## Lộ trình
`docs/PLAN-gop-flowfit.md` (quyết định) và `docs/CHECKLIST-gop-flowfit.md` (việc theo GĐ0–6). GĐ0 xong 27/10.
