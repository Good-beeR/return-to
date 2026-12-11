@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18+ is required. Install Node.js, then start this file again.
  pause
  exit /b 1
)
start "" "http://127.0.0.1:5173/"
node scripts/serve.mjs
pause
