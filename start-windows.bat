@echo off
chcp 65001 >nul
title Momentum Scanner
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed. Opening the download page...
  echo  Install the LTS version, then double-click this file again.
  start "" https://nodejs.org
  pause
  exit /b 1
)
set SCANNER_LAUNCHER=1
start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:3000"
:loop
node server.js
if %errorlevel%==75 goto loop
echo.
echo  The app stopped. Keep this window open while trading.
pause
