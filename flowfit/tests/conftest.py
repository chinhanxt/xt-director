import os

# #140: tạo bản dựng / clip.add tự chạy Whisper ở nền; test tắt mặc định, test nào cần thì monkeypatch.setenv bật lại
os.environ['POST_AUTO_ANALYZE'] = '0'


def pytest_configure(config):
    config.addinivalue_line('markers', 'slow: chạy Whisper / render HyperFrames thật, chỉ chạy khi máy có model hoặc CLI')


import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def _styles_dir(tmp_path_factory, monkeypatch):
    """#159: phong cách học từ Video mẫu ghi vào thư mục tạm riêng từng test, không lẫn skills/post/styles/ của máy dev."""
    monkeypatch.setenv('FLOWFIT_STYLES_DIR', str(tmp_path_factory.mktemp('styles')))


@pytest.fixture(autouse=True)
def _skill_stats_tmp(tmp_path, monkeypatch):
    """#161: bộ chọn skill ghi router-stats.jsonl; test không ghi vào data thật (cache nhúng thì giữ chung)."""
    import skill_select
    monkeypatch.setattr(skill_select, 'stats_path', lambda: tmp_path / 'router-stats.jsonl')
    monkeypatch.setattr(skill_select, 'off_path', lambda: tmp_path / 'skills-off.json')
