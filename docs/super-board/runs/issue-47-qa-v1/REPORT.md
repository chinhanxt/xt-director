# QA #47 · v1 · head 832b0d7

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1 | ✅ 3 tin storyboard (tin 2–3 có resume_from_snapshot_id) + 1 tin ghép, video = file ghép, 3 clips | `test/engine-clip-plan.test.js:147` · đỏ trên engine staging (`base-engine-vs-new-tests.log`) |
| 2 | ✅ tin ghép quá giờ: 3 clips, video = clip 1, log "Muse không ghép được, dùng Hậu kỳ" | `test/engine-clip-plan.test.js:178` · đỏ trên engine staging |
| 3 | ✅ không clips: tin nhắn ghép / không ghép giống ảnh chụp; ảnh chụp ghép cũng xanh trên engine staging (không tự chụp từ code mới) | `test/engine-clip-plan.test.js:210,240` |
| 4 | ✅ tích → payload `museStitch: true` + 3 clips; mặc định / bỏ tích → `false` | `test/e2e/director-ui.e2e.js:302,327` · `director-ui-e2e.log` 15/15 |
| 5 | ✅ npm test 93/93 · check OK · smoke OK | `npm-test.log` `npm-check.log` `npm-smoke.log` |

Mutant `stitchClips = hasClipPlan` (bỏ qua museStitch): 4 test đỏ (`mutant-stitch-always.log`).

Test gaps (not written):
- Medium: API gửi `clips` mà không có `museStitch` → engine ghép (`museStitch !== false`); chưa có test ghim mặc định này.
- Medium: Làm lại clip sau khi đã ghép → `video` về clip 1 (redoClip), bản ghép cũ bị bỏ; chưa có test.
