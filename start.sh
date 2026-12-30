#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  echo "[AU3D] Đang cài thư viện Node..."
  npm install --no-audit --no-fund --loglevel=error
fi
if [ ! -f data/config.json ]; then
  echo "[AU3D] Chưa có dữ liệu — đang chạy setup..."
  node scripts/setup.mjs
fi
exec node backend/server.mjs
