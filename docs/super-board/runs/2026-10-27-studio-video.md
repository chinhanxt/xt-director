| # | Lanes | Kết quả | Cột | Chi tiết |
|---|---|---|---|---|
| #10 | build → qa → review | advanced | Done | PR #18 merged 511a585 |
| #13 | preflight | blocked | Blocked | xếp sau #10 (cùng src/server.js) |
| #5 | build → qa → review | bounced | Ready | review sạch (47 test), merge gate exit 5: conflict package.json → loop:rebase |
| #11 | build → qa → review | bounced | Ready | loop:rebuild-1 — stream rớt giữa chừng làm agy treo (ai-proxy.js:171) |
| #13 | preflight | blocked | Blocked | xếp sau #11 (PR #21 cùng src/server.js) |
| #23 | build → qa → review | advanced | Done | PR #30 merged 88f3e83 |
| #5 | build → qa → review | advanced | Done | PR #19 merged 72a35e8 (rebase, 57 pytest) |
| #11 | build → qa | bounced | Ready | loop:rebuild-2 — token gửi tới host lạ trong path (ai-proxy.js:111) |
| #8 | build → qa → review | advanced | Done | PR #33 merged 9bfd05c (chốt sổ khi dừng 16:30) |
| #6 | build → qa → review | stopped | Review | ⏸ dừng 16:30, PR #32 mở |
| #7 | build → qa | stopped | QA | ⏸ dừng 16:30, PR #31 mở |
- 17:12 wave 8 (wkkwhatkb) halted: PR #32 has 139 files, gh pr view caps the list at 100. Fixed github-read in 8dc7a90 (REST pagination). Wave 8b (wt32vsxrl) relaunched: #6 review, #7 qa, #11 qa.
- 17:17 wave 8b (wt32vsxrl): #6 merged (21cfe53, closed). #7/#11 reached Review, then halted because a lane read 'pr view --json reviewThreads' (field does not exist). Fixed github-read in eeb2468 so an unknown field fails only that call. Wave 9 (w1tb3trhj): #7 review, #11 review.
- 17:21 wave 9 (w1tb3trhj): #7 merged (a18c0cd), #11 merged (e2bd543).
- 17:22 swept #13 → Ready (cleared by #11). Wave 10 (wch5nbnab): #9, #13, #20 build.
- 17:38 wave 10 (wch5nbnab): #20 merged (67e5ed1). #13 bounced (R1: empty per-clip dialogue speaks shared dialogue, engine.js:2737). #9 review passed but merge gate halted: pr diff refused ANSI escapes + invalid UTF-8 in evidence; fixed in 95402c9, c7193d1.
- 17:39 wave 11 (whaswxopu): #9 review (re-gate), #13 rebuild-1, #25 build (UI AI accounts).
- 18:01 wave 11 (whaswxopu): #9 merged (64f0b7b), #13 merged (ac67fa3), #25 blocked by #13 (sequence).
- 18:02 swept #25 → Ready (cleared by #13). Wave 12 (w5dzajtpl): #12, #14, #16, #24, #25 build.
- 18:25 wave 12 (w5dzajtpl): #16 merged (736a66f). Bounced at QA: #12 (spawn EACCES hangs start/stop), #14 (non-string dialogue → 500), #25 (switch knob click sends on:false). #24 blocked by #12 (sequence).
- 18:25 wave 13 (we6l3rgc5): #12, #14, #25 rebuild-1.
- 18:40 wave 13 (we6l3rgc5): #12 merged (e4fa20c), #25 merged (5c4ce09). #14 bounced at review (rebuild-2: skills still ask for keyframe_prompt; validate_storyboard crashes on wrong types).
- 18:41 swept #24 → Ready (cleared by #12). Wave 14 (wsxix1voq): #14 rebuild-2, #24 build, #29 build (UI Hậu kỳ).
- 19:16 wave 14 (wsxix1voq): #14 merged (e7982fd), #24 merged (3ed10c7), #29 merged (47b6373).
- 19:17 wave 15 (w9pj3bvgq): #15, #26, #28 build.
- 19:49 wave 15 (w9pj3bvgq): #15 merged (8179a3b). #26 bounced at review (clipPlan never cleared). #28 blocked by #26 (sequence).
- 19:50 wave 16 (wi0dvz2hs): #26 rebuild-1.
- 20:05 wave 16 (wi0dvz2hs): #26 merged (6d7285e).
- 20:05 swept #28 → Ready (cleared by #26). Wave 17 (wiz9xewqq): #27, #28 build.
- 20:27 wave 17 (wiz9xewqq): #27 merged (23a1587). #28 blocked by #27 (sequence).
- 20:27 swept #28 → Ready (cleared by #27). Wave 18 (wwfl90byq): #28 build — last open card.
- 20:53 wave 18 (wwfl90byq): #28 merged (c2581fc). Board drained: 0 open issues, 0 open PRs. Staging: npm test 89/89, check:py 198, check, smoke green. FlowFit data copied to data/flowfit; ~/gg-flow-fashion-studio and ~/.local/share/flowfit/retired deleted. App restarted; FlowFit sidecar up, /flowfit/api/status 200.
- 21:48 wave 19 (wgblkqyke): #47 merged (91e65e2), #48 merged (73c43b0), #49 merged (2f0ad01). Nits open: #48 R1 dead FlowFit port → ECONNREFUSED not fallback; #47 R1 1-clip storyboard still sends stitch msg.
- 21:49 wave 20 (wozxvqhk6): #53, #54 build (nits from #47/#48 reviews).
- 21:59 wave 20 (wozxvqhk6): #53 merged (8a6ac56), #54 merged (5f6e227). Board drained again.
- 22:20 wave 21 (wt6u58k2z): #57 merged (7ccf5a7). Live check: SIGKILL app → uvicorn exited in 4s; relaunch leaves 1 uvicorn. Board drained.
- 22:47 wave 22 (wsztcrey4): #59 merged (93b9ea3). Live: all 7 AI accounts now report Gemini quota (6×100%, 1×98.22%).
- 23:20 #61 merged (a586f7f). #62 (stepn colour) + #64 (Antigravity label) merged by orchestrator via gate. Skills v2 PR #69 merged (69d4ea3) after review; post notes moved to craft/_hau-ky.md. Wave (w0vo1juib): #65, #66. Wave (wh6a0gv6e): #67 running. #68 blocked by #67.
- 23:36 wave (w0vo1juib): #65 merged (81a8f65). #66 bounced at QA (Prompt-mode rows send dialogue '' + audio on → dialogue_ok fails).
- 23:40 #67 merged (92d77f1). #68 → Ready.
- 28/10 00:09 #68 merged (ae9cb2a): faster-whisper installed, real Whisper test passes.
- 28/10 00:25 #66 merged (4b6dad7). #71 → Ready (+ #66 R1: transcript annotations like [nhạc nền] must not count as speech).
- 28/10 00:54 #71 merged (2c47df3). Board drained: 0 open issues, 0 open PRs.

## Tóm tắt cho chinhan (sáng 28/10)

**Kiểm cuối trên `staging`:** npm test 115/115 · check:py 245/245 (có Whisper thật) · check · smoke đều xanh. App mở lại bằng code mới, dịch vụ FlowFit chạy, `/flowfit/api/status` 200. Sau đó tắt app và tắt máy theo yêu cầu.

**Đã merge từ chiều 27/10 tới giờ:**
- Gộp FlowFit xong (22 thẻ GĐ1–5).
- #47 Đạo diễn AI + Muse ghép theo storyboard · #48 / #53 agy xếp hàng chung + dự phòng · #49 Trợ lý → Tạo luồng trên Muse · #54 1 clip không gửi tin ghép · #57 dọn tiến trình Python mồ côi.
- #59 / #61 / #65 quota Gemini (5h từ danh sách model, tuần "—" vì Google không trả) + giờ làm mới riêng từng hạn mức.
- #62 màu số bước trên nút (theme tối) · #64 nhãn "Antigravity".
- #69 viết lại bộ skill Đạo diễn AI (theo cách Muse chạy thật, thoại không nằm trong prompt, clip 5–10 s).
- #66 QC xem video thật + nghe thoại, làm lại khi trượt tiêu chí · #71 Không thoại = không nhạc nền.
- #67 Video mẫu xem video thật song song cắt khung · #68 cài faster-whisper (sửa tự hạ nhạc, Khóa giọng, chép lời Video mẫu).

**Cần chinhan:**
1. Xem giao diện: khối Antigravity (quota + giờ làm mới), Đạo diễn AI, dòng luồng mở rộng, Hậu kỳ, Kịch bản AI / Trợ lý (ảnh trong `docs/super-board/runs/issue-*-qa-*/`).
2. Chạy thử Muse thật: Đạo diễn AI (có / không tích Muse ghép), Làm lại 1 clip, Tự làm lại clip chưa đạt (QC xem video).
3. Chưa làm: tab Hậu kỳ mới theo `docs/PLAN-hau-ky.md` (chờ chinhan bảo chạy thử nghiệm H0); merge `staging` vào nhánh chính khi chinhan đồng ý.
- 28/10 14:50 H0 OpenReel done (docs/super-board/runs/h0-openreel). Post skills v1 #77 merged. Preflight ARG_MAX fix 5babee7. #76 H1 core merged (8d10009) after 1 bounce.
- 28/10 23:25 Hậu kỳ H2/H5 xong: #87 (3a41aaa), #94 (cf635bb), #100 (#102 419d5e5, #103 18c8e8b), #98 GPU render, #101 proxy nhớ trạng thái. Chạy thật 'bỏ nhạc': route direct, chọn skill 23 s + render ~110 s.
