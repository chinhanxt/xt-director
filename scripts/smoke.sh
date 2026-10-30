#!/usr/bin/env bash
# Bật server thật ở cổng ngẫu nhiên với dữ liệu tạm, gọi UI + /admin/status, rồi tắt.
# Không cần Electron hay node_modules; không đụng data/ của app đang chạy.
set -e
cd "$(dirname "$0")/.."
PORT=$(node -e 'const s=require("net").createServer();s.listen(0,()=>{console.log(s.address().port);s.close()})')
TMP=$(mktemp -d)
node -e '
  const path = require("path");
  const { MuseServer } = require("./src/server");
  new MuseServer({ rootDir: process.cwd(), dataDir: process.argv[2], port: Number(process.argv[1]) }).start();
' "$PORT" "$TMP" > "$TMP/server.log" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; rm -rf "$TMP"' EXIT
for _ in $(seq 1 40); do
  curl -sf "http://127.0.0.1:$PORT/admin/status" > /dev/null && break
  sleep 0.25
done
html=$(curl -sf "http://127.0.0.1:$PORT/")
echo "$html" | grep -q 'id="batchTableBody"' || { echo "smoke: UI thiếu bảng luồng"; exit 1; }
views=$(echo "$html" | grep -o 'class="nav-item[^"]*" data-view="[^"]*"' | wc -l)
[ "$views" -eq 12 ] || { echo "smoke: sidebar có $views data-view, cần 12"; exit 1; }
for js in /renderer.js /styles.css /assets/ui.js /assets/list-kit.js /assets/image-gen.js /assets/skills.js /assets/kol-picker.js /assets/kol.js /assets/codex-profiles.js /assets/showcase.js; do curl -sf -o /dev/null "http://127.0.0.1:$PORT$js" || { echo "smoke: thiếu $js"; exit 1; }; done
status=$(curl -sf "http://127.0.0.1:$PORT/admin/status")
echo "$status" | grep -q '"ok":true' || { echo "smoke: /admin/status lỗi"; cat "$TMP/server.log"; exit 1; }
echo "smoke: server + UI + /admin/status OK (cổng $PORT)"
