import os

# #140: tạo bản dựng / clip.add tự chạy Whisper ở nền; test tắt mặc định, test nào cần thì monkeypatch.setenv bật lại
os.environ['POST_AUTO_ANALYZE'] = '0'


def pytest_configure(config):
    config.addinivalue_line('markers', 'slow: chạy Whisper / render HyperFrames thật, chỉ chạy khi máy có model hoặc CLI')


# #159: phong cách học từ Video mẫu ghi vào thư mục tạm, không lẫn skills/post/styles/ của máy dev
import tempfile  # noqa: E402
os.environ.setdefault('FLOWFIT_STYLES_DIR', tempfile.mkdtemp(prefix='flowfit-styles-'))
