#!/usr/bin/env bash
# Kiểm cú pháp mọi file JS của app (không cần cài gói).
set -e
cd "$(dirname "$0")/.."
n=0
for f in src/*.js desktop/*.js desktop/*.cjs desktop/assets/*.js; do
  node --check "$f"
  n=$((n + 1))
done
echo "check: $n file JS hợp lệ"
