#!/usr/bin/env bash
# Chạy test Python của FlowFit trong flowfit/.venv (tự tạo venv nếu chưa có).
set -e
cd "$(dirname "$0")/../flowfit"
if [ ! -x .venv/bin/python ]; then
  python3 -m venv .venv
fi
.venv/bin/pip install -q -r requirements.txt
.venv/bin/python -m pytest -q tests
