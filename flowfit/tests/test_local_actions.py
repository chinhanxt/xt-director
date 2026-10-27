"""local_actions (#9): thao tác tài khoản / video mẫu chỉ mở từ Studio trên máy này."""
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from local_actions import local_actions


def test_cross_origin_simple_post_cannot_open_account_browser():
    app = FastAPI()
    app.middleware('http')(local_actions)
    calls = []
    @app.post('/api/publishing/accounts/account/login')
    def login():
        calls.append('opened')
        return {'ok': True}
    with TestClient(app, base_url='http://127.0.0.1:8300', client=('127.0.0.1', 2345)) as client:
        for headers in [{'origin': 'https://evil.example'}, {'origin': 'null'},
                        {'sec-fetch-site': 'cross-site'}, {'host': 'evil.example:8300'}]:
            response = client.post('/api/publishing/accounts/account/login', headers=headers)
            assert response.status_code == 403
        assert calls == []
        assert client.post('/api/publishing/accounts/account/login', headers={'origin': 'http://127.0.0.1:8300'}).status_code == 200
        assert calls == ['opened']


def test_network_client_cannot_use_local_account_actions():
    app = FastAPI()
    app.middleware('http')(local_actions)
    @app.get('/api/publishing/accounts')
    def accounts(): return []
    with TestClient(app, base_url='http://127.0.0.1', client=('192.168.1.3', 1000)) as client:
        assert client.get('/api/publishing/accounts').status_code == 403
