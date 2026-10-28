# QA v4 · #87 · head `95bb0cf` (rebuild 3, rebase lên staging `77f7c37`)

## Kết quả: ✅ đạt

| AC | Bằng chứng | Kết quả |
|---|---|---|
| Còn op agent chờ diễn: kéo mép clip / bấm đúp sửa chữ không gửi `/ops`, con trỏ chuột not-allowed, dải nhắc "Agent đang dựng · bấm Bỏ qua để sửa ngay" | e2e `post-timeline-ui.e2e.js:453` | ✅ |
| Bỏ qua: mọi op áp ngay (< 1,5 s), mở khoá; kéo mép clip 2 vào 0,5 s gửi `clip.trim index 1` đúng mốc theo server mới nhất | e2e `:485` | ✅ |
| Stream giả 6 op: con trỏ hiện, cập nhật đúng thứ tự rev; Bỏ qua áp ngay, không còn con trỏ | e2e | ✅ |
| Kéo mép phụ đề gửi `caption.set` ±1 khung; sửa chữ gửi `text.update` | e2e | ✅ |
| Xem trước tại mốc có phụ đề hiện đúng chữ | e2e | ✅ |
| Con trỏ ≥ 50 fps, cong, dừng trước khi kéo; quay 10 s | 54,0 fps · 28 khung · dừng 89 ms; `con-tro-agent-10s.mp4/.gif` | ✅ |
| Không zoom lặp | CSS chỉ có `spin` / `blink` lặp vô hạn, không keyframe `scale` lặp; unit test | ✅ |
| Ảnh chụp cạnh 08 / 08b | `08-hau-ky-hien.png`, `08b-hau-ky-hien-chat.png` | ✅ |
| npm test · check · smoke | 136/136 · 19 file · smoke OK | ✅ |
| Hồi quy | e2e post-agent 10/10 · post-ui 11/11 · pytest test_post_edit 10/10 | ✅ |
| Rebase sạch lên staging | `git rebase origin/staging` không xung đột, push `95bb0cf` | ✅ |

Logic ghép thao tác tay vào hàng diễn đã bỏ: `submit` / `startDrag` / `editText` / redo đều chặn bởi `locked()` (`desktop/assets/post-timeline.js:594`).

## Test gaps (not written)
- Medium: redo không có e2e.
- Medium: chưa có test áp thẳng khi bật prefers-reduced-motion.

Local tests: npm test && npm run check && npm run smoke && node test/e2e/post-timeline-ui.e2e.js
