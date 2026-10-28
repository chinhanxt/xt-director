# H0-a OpenReel – notes (2026-10-28)

Repo: Augani/openreel-video @ depth 1, v0.1.2, MIT. Machine: 12 cores, 15.6 GB RAM, Intel RPL-P iGPU (Mesa). Headless Chrome 151 used SwiftShader (software GL/WebGPU) -> numbers are pessimistic vs a real window.

## Install / run
- `pnpm install --filter "@openreel/web..." --store-dir /tmp/h0-openreel/pnpm-store`: 26 s, peak RSS 2.2 GB, node_modules 1.3 GB (+1.2 GB store).
- `pnpm --filter @openreel/core build:wasm` (AssemblyScript): 8 s.
- Dev server `vite --port 5174` (apps/web): ready 0.9 s, first page 200 after ~12 s (dep optimize). Idle RSS ~165 MB.
- Browser idle with project open (2 clips, captions): tab renderer ~830 MB, whole Chrome RSS ~2.2 GB; system available 7.3 -> 5.9 GB.
- Importing 2 clips through the UI: ~29 s until thumbnails ready (SwiftShader).

## Agent paths
1. Web "AI editing" chat with provider "OpenAI compatible / local", base URL `http://127.0.0.1:5199/v1`, no key.
   A ~40-line node server (scripts/fake-model.cjs) returns `tool_calls` from plan.json = Claude acts as the model. USED. Edits are live, no reload.
   Turn = type the prompt in the chat box + Send; each turn applied in 1.4-2.4 s, atomic, one undo step.
   Workspace catalog (apps/web/src/services/agent/editing-tools.ts) ~60 tools: add_track, add_clip, trim_clip, split_clip, move_clip,
   add_transition (55 types: crossfade, zoom, whipPan, push, glitch, ...), add_subtitle, create_text_clip, update_text_clip, set_text_timing,
   add_video_effect, set_clip_transform, add_keyframe, set_clip_volume/fade, open_export, ...
   NOT in catalog: set_subtitle_style ("Unsupported workspace tool") -> subtitles render tiny with default style.
2. "Edit JSON & reusable presets" panel: Export/Import `openreel-edit` v2 JSON (= reel-sample.json). Import validates, applies live in 0.4-0.7 s as one undo step;
   clears the chat panel. Used to restyle subtitles and to build a real "Captions" track (track role "captions", cues as textClips).
3. `openreel-agent` CLI (packages/agent-runner): requires an LLM key (Anthropic/OpenAI), edits a JSON file offline; NOT live in the open editor (web stores projects in IndexedDB, no file watching). Not run.
4. Desktop MCP (`openreel-mcp`): Electron desktop app only; not tested (would need Electron build).

## Agent steps done (all live in the open editor)
- add_track {trackType:video} -> shots/05
- add_clip x2 (a.mp4 @0, b.mp4 @20.04) -> shots/06
- add_transition zoom 0.6 s -> shots/07 (small green icon at cut)
- add_subtitle x5 (VN) -> shots/08: rendered in preview but tiny, and NO subtitle lane in the timeline
- create_text_clip hook "ÁO ĐẸP GIÁ XINH ĐÂY RỒI!" 0-2.5 s -> shots/10: one line overflows the frame (no auto-wrap)
- update_text_clip (2 lines, y=0.22, size 110) -> shots/11
- JSON import: subtitle style -> shots/12; subtitles -> Captions track textClips -> shots/13 (Captions lane + "Select all captions (5)")

## Export
- Dialog: presets (Project settings 1080x1920 30fps, TikTok, Shorts, Reels...), Custom, "Smaller file"; save = download or file picker. shots/17.
- Automated headless via CDP (Browser.setDownloadBehavior). 30.07 s timeline -> 166 s wall (~0.18x realtime, SwiftShader).
- Output out.mp4: H.264 1080x1920 30 fps, 902 frames, Opus audio in MP4, 11.8 Mbit/s, 44 MB. Audio OK (mean -19.7 dB).
- RAM during export: peak Chrome RSS 3.07 GB, renderer 1.7 GB, min available 5.3 GB, swap flat (785 MB), CPU avg ~59%.
- Vietnamese diacritics correct in hook and captions (shots/21). Zoom transition OK, one frame with thin black border (shots/22).

## Bugs / gaps
- Preview sometimes stays blank (white) after seeking around 4-6 s or right after JSON import; seeking elsewhere fixes it.
- add_subtitle cues are invisible on the timeline; subtitle style not settable by the AI catalog.
- Text does not auto-wrap; caption at size 62 nearly fills the width.
- Opus audio inside MP4 (some players/TikTok upload may prefer AAC) - check.
- UI is light theme, preview small on 1520x930 for 9:16.
