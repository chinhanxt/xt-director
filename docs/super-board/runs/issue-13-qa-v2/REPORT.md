# QA #13 · v2 · head `e276612`

Vòng 2 sau khi reviewer trả R1, R2. Chỉ Muse giả, không chạy Muse thật.

| AC | Kết quả | Bằng chứng |
|---|---|---|
| AC1 3 clip prompt + thoại riêng, tin 2–3 có `resume_from_snapshot_id` | ✅ | `test/engine-clip-plan.test.js:87` |
| AC2 không có `clips` thì tin nhắn giống hệt trước | ✅ | `test/engine-clip-plan.test.js:129` · chạy lại trên engine `origin/staging` (`c7193d1`): pass |
| AC3 `npm test`, `npm run check`, `npm run smoke` | ✅ | test 50/50 · check 11 file · smoke OK (`npm-*.txt`) |

## R1, R2 (reviewer vòng 1)
- R1 clip kế hoạch thoại rỗng + thoại chung: `test/engine-clip-plan.test.js:162` pass, không lọt `THOAI_CHUNG`, ghi "KHÔNG có lời thoại".
- R2 tin 1 ghi tổng = số clip × độ dài clip: `test/engine-clip-plan.test.js:176` pass (60s, 2 clip thì 20 giây; 10s, 3 clip thì 15 giây).

## Đột biến (thử rồi khôi phục, không commit)
| Đột biến trong `src/engine.js` | Test bắt |
|---|---|
| clip thoại rỗng trả `audioInstruction` thay `noDialogueInstruction` | R1 test đỏ |
| tin 2..N bỏ `clipAudio(planned.dialogue)` | AC1 + R1 đỏ |
| bỏ `resume_from_snapshot_id` | AC1 + AC2 đỏ |
| `clipFilmSec` luôn = `targetDurationSec` | R2 đỏ |

## Test gaps (not written)
- Medium: `row.clipPlan` ở `desktop/renderer.js:1201` chưa có test, chưa nơi nào gán (GĐ3 sẽ gán).
- Low: có `clips` mà Muse ghép đang tích thì `clips` bị bỏ qua, không báo.
