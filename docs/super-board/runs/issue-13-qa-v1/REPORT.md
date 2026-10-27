# QA issue #13 · v1

Head tested: e6e91cd (builder) + QA test commit.

| AC | Proof | Result |
|---|---|---|
| AC1 3 clip, prompt + thoại riêng, tin 2-3 có resume_from_snapshot_id | `test/engine-clip-plan.test.js` "clips: mỗi clip một tin nhắn…" (Muse giả chặn `_sendPromptToMuse`, `_waitForNewVideoClip`, `_saveMediaFromAttachment`) | pass; red trên origin/staging (3/4 test mới fail) |
| AC2 không truyền clips thì tin nhắn giống hệt trước | snapshot `test/fixtures/clip-prompts-legacy.json`, sinh lại từ code origin/staging (không phải từ code mới); 5 kịch bản: on+thoại+ảnh, off, api, nodialogue, on không thoại | pass trên nhánh và trên staging |
| AC3 npm test · check · smoke | `npm-test.log` 38/38 · `npm-check.log` 11 file · `npm-smoke.log` OK | pass |

QA thêm:
- 2 kịch bản legacy (nodialogue, on không thoại) vào snapshot.
- clips toàn prompt rỗng thì chạy y như không truyền clips (mutation: bỏ `.filter` thì red).
- clips + audioMode off: thoại riêng không lọt, giữ lệnh im lặng (mutation: bỏ điều kiện audioMode thì red).

Test gaps (not written):
- Medium: clip có prompt nhưng thoại rỗng, audioMode "on" và có thoại chung: mỗi clip nhận NGUYÊN thoại chung (witness: dialogue "A. B.", clips [{prompt:"P1"},{prompt:"P2"}]).
- Medium: `desktop/renderer.js` gửi `clips: row.clipPlan` chưa có test; chưa có chỗ nào gán `row.clipPlan` (GĐ3 sẽ gán).
- Low: clips + museStitch true thì clips bị bỏ qua (đúng theo phạm vi, chưa có test).

Không có thay đổi giao diện: không chụp màn hình.
