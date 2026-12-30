@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules (
  echo [AU3D] Dang cai thu vien Node...
  call npm.cmd install --no-audit --no-fund --loglevel=error
)
if not exist data\config.json (
  echo [AU3D] Chua co du lieu - dang chay setup...
  node scripts\setup.mjs
)
node backend\server.mjs
