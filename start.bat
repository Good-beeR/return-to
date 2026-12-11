@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24+ is required. Install Node.js, then start this file again.
  pause
  exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)"
if errorlevel 1 (
  echo Please update Node.js to version 24 or newer.
  pause
  exit /b 1
)
echo Starting RETURN TO SENDER. Keep this window open while playing.
echo The browser opens after the server is ready.
node server/index.mjs --open
pause
endlocal
