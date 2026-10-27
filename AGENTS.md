# AGENTS.md — Studio Video · EM BÔNG Muse Studio

Electron + Node app làm video bán hàng trên Muse.ai (Chrome CDP), đang gộp FlowFit (Python) theo `docs/PLAN-gop-flowfit.md`.

## Commands

| Việc | Lệnh |
|---|---|
| Cài | `npm install` |
| Chạy app | `npm start` (= `electron . --no-sandbox`) · máy chinhan: `embong-muse` |
| Server không UI | `npm run server` (cổng 18638) |
| Kiểm cú pháp | `npm run check` |
| Smoke test UI | `npm run smoke` |
| Test Python FlowFit | `npm run check:py` (tự tạo `flowfit/.venv`) |

## Where things live

| Path | Gì |
|---|---|
| `desktop/` | Electron main, preload, UI (`index.html`, `styles.css`, `renderer.js`, `assets/ui.js` icon Lucide) |
| `src/engine.js` | điều khiển Chrome/Muse: gửi prompt, chờ clip, tải file, ẩn Chrome |
| `src/server.js` | HTTP API `/admin/*`, cổng OpenAI `/v1/*` |
| `src/store.js` | tài khoản, task, settings, batch rows (JSON trong `data/`) |
| `flowfit/` | (sau GĐ1) dịch vụ Python: đạo diễn, skill, QC, âm thanh |
| `docs/` | plan, checklist, tài liệu |
| `data/` | runtime: cookie, Chrome profile, video — KHÔNG có trên git |

## Conventions

| Chủ đề | Luật |
|---|---|
| Ngôn ngữ | UI, toast, log, tài liệu: tiếng Việt · "tài khoản" (NEVER "ních") |
| UI | theme app-tracker: nền ngà, card trắng, gần đơn sắc · icon Lucide SVG (`<i data-lucide>`) · NEVER emoji trong UI |
| Màn mới | 🖼 mockup tĩnh → chinhan duyệt → mới code |
| Tính năng mới | opt-in (tắt mặc định hoặc chế độ riêng) · luồng hiện có chạy y như cũ khi không bật |
| Prompt gửi Muse | đổi prompt → kiểm bằng Muse giả (chặn `_sendPromptToMuse`) trước khi chạy thật |
| Muse thật | tốn lượt · chỉ chinhan bấm chạy thật · agent chỉ chạy Muse giả |
| Việc nặng | 1 browser headless / 1 render một lúc (máy từng khởi động lại) |

## Boundaries

| Always | Ask first | Never |
|---|---|---|
| Giữ luồng tạo video hiện tại chạy đúng | Đổi luồng Sản xuất / engine clip đang dùng | Phá tính năng đang có |
| Sao lưu + khôi phục qua API khi test đụng bảng luồng (server cache trong RAM) | Xóa dữ liệu của chinhan | Xóa dòng / file không do mình tạo |
| `data/`, `_goc/`, `node_modules/` ngoài git | Gửi gì ra dịch vụ ngoài | Commit cookie, token, API key |
| Chrome ẩn trên Linux = thu nhỏ qua CDP | | Tạo tài khoản Muse bằng email tạm |


<!-- super-board:begin v3.1.2 (managed; edits inside are overwritten on upgrade) -->
## Super Board

Board: Backlog · Ready · Building · QA · Review · Blocked · Done. Labels route: `qa` skips Building · `bug`, `feature`, none → built first.

| When | Use | NEVER |
|---|---|---|
| Set up / repair the board | `/super-board onboard` | DON'T hand-edit config mid-run |
| Check tickets before a run | `/super-board lint` | NEVER run with AC-less tickets |
| Drain the board | `/super-board run` | NEVER build, test or merge from the orchestrator |
| Board state / halt | `/super-board status` · `/super-board stop` | |
| Build one ticket | `/super-build` | NEVER build outside the card's worktree |
| QA a branch, or a live URL alone | `/super-qa` · `/super-qa <url>` | NEVER mark QA pass without evidence |
| Review a PR, merge | `/super-review` | NEVER `gh pr merge` direct — merge gate only |
| File bugs from Sentry, PostHog, PRs | `/super-collect` | DON'T file without a verifier pass |
| UI polish | `/ui-refine-loop` (human runs it) | board NEVER runs it |
| Diagram / explainer page | `/visual` | |
| Commit, pull, push this branch | `/git-sync` | NEVER force push or rebase shared history |

| Rule | Value |
|---|---|
| Config | `.claude/super-board/configs/<slug>.json` |
| Isolation | 1 card · 1 worktree · 1 branch |
| Merge | auto for normal changes · money, auth, destructive schema (DROP/TRUNCATE/RENAME) → human · PR > 400 changed lines → human |
| Migrations | additive → robot migrates allowed DBs only · live DB ALWAYS → 🙋 needs you |
| Blocked card | block-template comment · last line `blocked-by:` · 🙋 = needs you |
| Secrets | NEVER read `.env`; key names via `.claude/bin/super-board-env-check.sh` |

## Writing (super-board)

| Thing | Format → `.claude/skills/super-board/references/writing-standard.md` |
|---|---|
| Commit, PR title | `<emoji> [type] scope: subject` + short bullets · ✨ feat 🐛 fix 🔧 chore ♻️ refactor 🧪 test 📝 docs |
| PR body | blocks: status · Problem · Solution · AC + proof · history · Before\|After · Risk — `super-board-pr-body.sh` |
| Ticket | Problem · Context · Fix · AC · Risk · Blocked by → `docs/agents/issue-tracker.md` |
| Comment | `[role] [label] status` · Did · ✅ Done · ❌ Not done · Next · ≤ 8 lines |
| PR author notes | file + critical inline review comments: Purpose · What changed · Why it matters → `pr-author-notes.md` |

- NEVER chain steps with arrows. One step per line, lettered under Where.
- NEVER link screenshots. Embed a raw URL pinned to a sha.
- DON'T repeat file lists in status comments. DON'T write "Not verified" or "Next" in a PR body.
<!-- super-board:end -->

## Commits and PRs

- 1 việc · 1 nhánh · 1 PR vào `staging` · PR đóng issue bằng `Closes #n`.
- Duyệt merge: PR code do Claude / robot duyệt (chinhan ủy quyền 27/10, không giới hạn số dòng) · chinhan chỉ duyệt giao diện qua mockup · chốt tiền / đăng nhập / xóa dữ liệu vẫn giữ.
- Commit kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
