# QA #6 · v1 · branch `issue-6-flowfit-audio` @ f25f9d7

| AC | Kết quả | Bằng chứng |
|---|---|---|
| 1. `flowfit/audio_bed.py`, `voice_unify.py`, `assets/audio/cc0/` có trong repo | ✅ | `test_audio_bed.py::test_library_ships_inside_flowfit`, `test_voice_unify.py::test_imports_without_omnivoice_and_reads_voice_clone_dir`; `diff -rq` với `gg-flow-fashion-studio/assets/audio/cc0` không khác; 2 module chỉ khác đường dẫn LIBRARY |
| 2. Trộn nhạc vào clip giả ra file có âm thanh, −14 LUFS ±1 LU | ✅ | `test_mix_fake_clip_gives_audio_at_minus_14_lufs`; chạy tay: aac 48 kHz stereo, −14.5 LUFS, true peak −4.0 dBTP; đổi TARGET_LUFS sang −18 thì test đỏ (−18.1) |
| 3. `npm run check:py`, `check`, `smoke` pass | ✅ | `check-py.log` 61 passed · `check.log` 10 file JS · `smoke.log` OK |

Test gaps (not written):
- Medium: clip ngắn hơn 1.2 s làm `music_bed` lỗi `ValueError` (fade-out 57600 mẫu > độ dài clip), có từ bản gốc kol-studio. Witness: clip 1.0 s, spans [(0.1, 0.8)].
- Medium: bỏ lượt `correct()` test vẫn xanh (clip giả đạt ±0.5 LU ngay lượt đầu).
- Low: `voice_unify.unify` / `speech_spans` chưa chạy thật (cần OmniVoice + faster-whisper), ngoài phạm vi ticket.
