@echo off
rem ---- EDIT THESE THREE LINES to match your Navigator setup ----
set NAV_HOST=192.168.1.50
set NAV_PORT=8000
set LISTEN_PORT=9000
rem --------------------------------------------------------------
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
node navigator-bridge.js
pause
