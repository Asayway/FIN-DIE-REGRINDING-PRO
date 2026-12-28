@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

if not exist "data" mkdir "data"
if not exist "data\backups" mkdir "data\backups"

set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_PATH=%STARTUP_DIR%\FinDieRegrindProServer.vbs"

if not exist "%STARTUP_DIR%" (
  echo [ERROR] Windows Startup folder was not found:
  echo         %STARTUP_DIR%
  pause
  exit /b 1
)

(
  echo Set WshShell = CreateObject^("WScript.Shell"^)
  echo WshShell.Run """%~dp02-start-server.bat"" --boot", 0, False
) > "%VBS_PATH%"

if errorlevel 1 (
  echo [ERROR] Could not create startup launcher.
  pause
  exit /b 1
)

echo [OK] Registered User Auto-Start ^(No Administrator required!^):
echo      %VBS_PATH%
echo.
echo      The server will start silently in the background whenever you
echo      log in to Windows.
echo      Boot log file: %CD%\data\server-boot.log
echo.
echo      To test immediately  : Double-click 8-check-status-windows.bat
echo      To start silently now: wscript "%VBS_PATH%"
echo      To remove later      : Double-click 6-remove-autostart-windows.bat
echo.
pause
