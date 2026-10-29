#!/usr/bin/env bash
# Chạy test Python của FlowFit trong flowfit/.venv (tự tạo venv nếu chưa có).
set -e
cd "$(dirname "$0")/../flowfit"
if [ ! -x .venv/bin/python ]; then
  python3 -m venv .venv
fi
.venv/bin/pip install -q -r requirements.txt
# HyperFrames ghim riêng cho render Hậu kỳ (#80); chỉ cài khi chưa có
[ -x hf/node_modules/.bin/hyperframes ] || (cd hf && npm ci --no-audit --no-fund)
# Chuẩn viết skill (#161); skill Tạo ảnh (#156) chỉ cảnh báo tới khi chuẩn hoá xong
.venv/bin/python tools/skill_lint.py --warn image
.venv/bin/python -m pytest -q tests
