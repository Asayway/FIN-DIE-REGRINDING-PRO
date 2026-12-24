@echo off
setlocal
cd /d "%~dp0"

set "TASK_NAME=FinDieRegrindProServer"
set "VBS_PATH=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\FinDieRegrindProServer.vbs"

if exist "%VBS_PATH%" (
  del /F /Q "%VBS_PATH%"
  echo [OK] Removed User Startup launcher:
  echo      %VBS_PATH%
) else (
  echo [INFO] No User Startup launcher found.
)

net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo [INFO] Not running as Administrator - skipped SYSTEM Task Scheduler check.
  echo        If you previously ran 5-install-autostart-windows.bat as Admin,
  echo        right-click this file and choose "Run as administrator" to remove it.
  echo.
  pause
  exit /b 0
)

echo.
echo Stopping and removing Windows SYSTEM startup task "%TASK_NAME%"...
schtasks /End /TN "%TASK_NAME%" >nul 2>&1
schtasks /Delete /TN "%TASK_NAME%" /F >nul 2>&1

if errorlevel 1 (
  echo [INFO] SYSTEM task "%TASK_NAME%" was not found or already removed.
) else (
  echo [OK] Removed SYSTEM auto-start task "%TASK_NAME%".
)

echo.
pause
