@echo off
title WebGIS Zonasi SMAN Bandar Lampung (Node.js + PostgreSQL)
cd /d "%~dp0"
if not exist "node_modules" (
  echo Menginstall dependencies npm...
  call npm install
)
echo Menjalankan server WebGIS di http://localhost:3000 ...
start "" "http://localhost:3000"
call npm start
pause
