@echo off
cd /d "%~dp0"
powershell -NoProfile -Command "try { $r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8788/' -TimeoutSec 2; if ($r.StatusCode -eq 200) {exit 0} } catch {}; exit 1"
if not errorlevel 1 (
  start "" http://127.0.0.1:8788/
  exit /b
)
if not exist node_modules\vite (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
if not exist .vendor\yt_dlp (
  call npm.cmd run setup:local
  if errorlevel 1 goto failed
)
call npm.cmd run build
if errorlevel 1 goto failed
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 2; Start-Process 'http://127.0.0.1:8788/'"
node local/server.mjs
if not errorlevel 1 exit /b
:failed
pause
