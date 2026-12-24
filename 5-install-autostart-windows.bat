@echo off
setlocal
cd /d "%~dp0"

net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Administrator privileges required!
  echo Please right-click 5-install-autostart-windows.bat and choose "Run as administrator".
  echo.
  pause
  exit /b 1
)

set "TASK_NAME=FinDieRegrindProServer"

if not exist "data" mkdir "data"
if not exist "data\backups" mkdir "data\backups"

if not exist "dist\server.cjs" (
  echo [WARN] dist\server.cjs not found yet.
  echo        Please make sure you run 1-setup-windows.bat before rebooting.
  echo.
)

echo Registering Windows startup task "%TASK_NAME%"...
echo   Target folder : %CD%
echo   Database file : %CD%\data\findie-db.json
echo   Boot log file : %CD%\data\server-boot.log
echo.

schtasks /End /TN "%TASK_NAME%" >nul 2>&1
schtasks /Delete /TN "%TASK_NAME%" /F >nul 2>&1
schtasks /Create /TN "%TASK_NAME%" /SC ONSTART /RU SYSTEM /RL HIGHEST /TR "\"%~dp02-start-server.bat\" --boot" /F

if errorlevel 1 (
  echo [ERROR] Failed to register startup task.
  pause
  exit /b 1
)

echo.
echo [OK] Registered auto-start task "%TASK_NAME%".
echo      The server will start automatically whenever Windows boots
echo      ^(even before anyone logs in^).
echo.
echo      - To start the background service right now without rebooting:
echo        schtasks /Run /TN "%TASK_NAME%"
echo        ^(Close any open 2-start-server.bat window first to avoid port conflict^)
echo      - To remove auto-start later:
echo        Right-click 6-remove-autostart-windows.bat -^> Run as administrator
echo.
pause
