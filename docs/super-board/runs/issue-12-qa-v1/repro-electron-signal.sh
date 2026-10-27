#!/usr/bin/env bash
# $1 = worktree, $2 = signal
cd "$1"
EL="$1/node_modules/electron/dist/electron"
PORT=$(node -e 'const s=require("net").createServer();s.listen(0,()=>{console.log(s.address().port);s.close()})')
MUSE_PORT=$PORT "$EL" --no-sandbox . > /tmp/qa12/el-$2.out 2>&1 &
EP=$!
for i in $(seq 1 80); do pgrep -f '[u]vicorn server:app' >/dev/null && break; sleep 0.25; done
sleep 1
echo "$2: Electron pid $EP, uvicorn up: [$(pgrep -f '[u]vicorn server:app' | tr '\n' ' ')]"
kill -$2 $EP
for i in $(seq 1 40); do kill -0 $EP 2>/dev/null || break; sleep 0.25; done
sleep 1
echo "$2: Electron alive after signal=$(kill -0 $EP 2>/dev/null && echo yes || echo no), uvicorn left: [$(pgrep -f '[u]vicorn server:app' | tr '\n' ' ')]"
kill -9 $EP 2>/dev/null
pkill -9 -f '[u]vicorn server:app'
true
