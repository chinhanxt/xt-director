def pytest_configure(config):
    config.addinivalue_line('markers', 'slow: chạy Whisper / render HyperFrames thật, chỉ chạy khi máy có model hoặc CLI')
