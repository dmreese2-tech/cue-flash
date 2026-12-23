@echo off
rem Double-click to start the Cue Flash server on this Windows computer.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js is not installed on this computer.
  echo Install the LTS version from nodejs.org, then run this again.
  pause
  exit /b 1
)
if not exist node_modules\express (
  echo First run: installing Cue Flash packages ^(needs internet once^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 ( pause & exit /b 1 )
)
node server.js
pause
