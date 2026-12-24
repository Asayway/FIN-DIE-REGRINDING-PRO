@echo off
setlocal
cd /d "%~dp0"

if not exist "data\findie-db.json" (
  echo [INFO] No central database file found yet at %CD%\data\findie-db.json
  echo Start the server and open the app at least once before backing up.
  pause
  exit /b 0
)

if not exist "data\backups" mkdir "data\backups"

for /f %%t in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set "STAMP=%%t"
set "TARGET=data\backups\findie-db-%STAMP%-manual.json"

copy /Y "data\findie-db.json" "%TARGET%" >nul
if errorlevel 1 (
  echo [ERROR] Backup failed.
  pause
  exit /b 1
)

echo [OK] Manual backup saved to:
echo      %CD%\%TARGET%
echo.
pause
