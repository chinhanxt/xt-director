#!/usr/bin/env python3
"""Điều khiển bản dựng Hậu kỳ qua API (#76) — agent nào cũng gọi được.

  python edit_cli.py new '[{"src": "/files/a.mp4"}]'   tạo bản dựng, in edit.json (có id)
  python edit_cli.py <id> op '<json>'                  một thao tác hoặc một mảng thao tác
  python edit_cli.py <id> show | undo | render
Địa chỉ mặc định: cổng Node của app (http://127.0.0.1:18638/flowfit); đổi bằng --url hoặc FLOWFIT_URL.
Người gửi ghi vào ops.jsonl: --by hoặc EDIT_BY (mặc định "cli"). Lỗi API: in ra stderr, thoát mã 1.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request


def call(url: str, method: str = 'GET', body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method=method, headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as exc:
        sys.exit(f'{exc.code}: {exc.read().decode(errors="replace")}')


def main(argv=None):
    p = argparse.ArgumentParser(description='Điều khiển bản dựng Hậu kỳ')
    p.add_argument('--url', default=os.environ.get('FLOWFIT_URL', 'http://127.0.0.1:18638/flowfit'))
    p.add_argument('--by', default=os.environ.get('EDIT_BY', 'cli'))
    p.add_argument('id', help='id bản dựng, hoặc "new" để tạo mới')
    p.add_argument('cmd', nargs='?', default='show')
    p.add_argument('arg', nargs='?')
    a = p.parse_args(argv)
    base = a.url.rstrip('/') + '/api/post'
    if a.id == 'new':
        out = call(f'{base}/edits', 'POST', {'clips': json.loads(a.cmd) if a.cmd != 'show' else []})
    elif a.cmd == 'show':
        out = call(f'{base}/edits/{a.id}')
    elif a.cmd in ('op', 'undo'):
        if a.cmd == 'op' and not a.arg:
            p.error('op cần một JSON thao tác')
        ops = json.loads(a.arg) if a.cmd == 'op' else {'op': 'undo'}
        out = call(f'{base}/edits/{a.id}/ops', 'POST', {'ops': ops if isinstance(ops, list) else [ops], 'by': a.by})
    elif a.cmd == 'render':
        out = call(f'{base}/edits/{a.id}/render', 'POST', {})
    else:
        p.error(f'lệnh lạ: {a.cmd}')
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
