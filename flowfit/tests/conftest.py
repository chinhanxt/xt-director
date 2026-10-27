def pytest_configure(config):
    config.addinivalue_line('markers', 'slow: chạy Whisper thật, chỉ chạy khi máy có model trong cache')
