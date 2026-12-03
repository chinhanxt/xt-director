# OpenMontage (AGPLv3) — bản chép một phần cho EM BÔNG (#159)

- Nguồn: https://github.com/calesthio/OpenMontage @ `195eab24478dc9363326aec437aefc3701635ddf`
- Giấy phép: GNU AGPL v3 (`LICENSE` trong thư mục này). Mã trong thư mục này giữ nguyên giấy phép AGPLv3.
- Chép nguyên văn, không sửa:
  - `tools/base_tool.py`
  - `tools/analysis/video_analyzer.py`, `scene_detect.py`, `frame_sampler.py`, `audio_energy.py`
  - `lib/verify_scene_pacing.py`, `lib/hyperframes_style_bridge.py`
  - `schemas/artifacts/video_analysis_brief.schema.json`
- Thêm: `run.py` (cửa gọi dòng lệnh, AGPLv3 như phần còn lại), các `__init__.py` rỗng.
- Cách dùng: FlowFit (`flowfit/style_measure.py`) chỉ gọi `python -I run.py <lệnh> …` như một công cụ riêng (subprocess),
  đọc JSON trên stdout; không import mã OpenMontage vào tiến trình FlowFit.
