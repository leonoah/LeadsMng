@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Opening the download page...
  start https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing (first run only, a few minutes)...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)
start "" cmd /c "timeout /t 8 >nul & start http://localhost:3001"
call npm start
pause
