@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"

net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Administrator privileges required!
  echo Please right-click 5-install-autostart-windows.bat and choose "Run as administrator".
  echo ^(If you do not have Admin rights, double-click 7-autostart-no-admin.bat instead.^)
  echo.
  pause
  exit /b 1
)

set "TASK_NAME=FinDieRegrindProServer"
set "TARGET_BAT=%~dp02-start-server.bat"
set "WORK_DIR=%~dp0"
if "!WORK_DIR:~-1!"=="\" set "WORK_DIR=!WORK_DIR:~0,-1!"

set "SERVER_PORT=3000"
if exist ".env" (
  for /f "usebackq eol=# tokens=1,* delims==" %%A in (".env") do (
    set "KEY=%%~A"
    set "VAL=%%~B"
    set "KEY=!KEY: =!"
    if /I "!KEY!"=="PORT" if not "!VAL!"=="" (
      set "VAL=!VAL:"=!"
      set "VAL=!VAL: =!"
      if not "!VAL!"=="" set "SERVER_PORT=!VAL!"
    )
  )
)

if not exist "data" mkdir "data"
if not exist "data\backups" mkdir "data\backups"

if not exist "dist\server.cjs" (
  echo [WARN] dist\server.cjs not found yet.
  echo        Please run 1-setup-windows.bat before starting or rebooting.
  echo.
)

echo Registering 24/7 Windows startup task "%TASK_NAME%"...
echo   Target folder : !WORK_DIR!
echo   Database file : !WORK_DIR!\data\findie-db.json
echo   Boot log file : !WORK_DIR!\data\server-boot.log
echo.

schtasks /End /TN "%TASK_NAME%" >nul 2>&1
schtasks /Delete /TN "%TASK_NAME%" /F >nul 2>&1

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop'; " ^
  "$taskName = '%TASK_NAME%'; " ^
  "$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c \"\"%TARGET_BAT%\" --boot\"' -WorkingDirectory '%WORK_DIR%'; " ^
  "$trigger = New-ScheduledTaskTrigger -AtStartup; " ^
  "$trigger.Delay = 'PT15S'; " ^
  "$principal = New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\SYSTEM' -LogonType ServiceAccount -RunLevel Highest; " ^
  "$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1); " ^
  "Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null" >nul 2>&1

if errorlevel 1 (
  echo [INFO] PowerShell ScheduledTasks unavailable, using schtasks fallback...
  schtasks /Create /TN "%TASK_NAME%" /SC ONSTART /RU SYSTEM /RL HIGHEST /TR "\"%TARGET_BAT%\" --boot" /F
  if errorlevel 1 (
    echo [ERROR] Failed to register startup task.
    pause
    exit /b 1
  )
  echo [OK] Registered auto-start task "%TASK_NAME%" ^(schtasks mode^).
) else (
  echo [OK] Registered 24/7 auto-start task "%TASK_NAME%" ^(No 72h limit, UPS-safe, Auto-restart^).
)

echo.
if exist "dist\server.cjs" (
  powershell -NoProfile -Command "$c = Test-NetConnection -ComputerName 127.0.0.1 -Port %SERVER_PORT% -InformationLevel Quiet -WarningAction SilentlyContinue; if ($c) { exit 1 } else { exit 0 }" >nul 2>&1
  if errorlevel 1 (
    echo [INFO] Port %SERVER_PORT% is already running. Task Scheduler will manage future boots.
  ) else (
    echo Starting background task "%TASK_NAME%" now...
    schtasks /Run /TN "%TASK_NAME%" >nul 2>&1
    ping -n 4 127.0.0.1 >nul
    echo [OK] Background task triggered. Run 8-check-status-windows.bat to verify LAN URL & API health.
  )
)

echo.
echo   - Runs automatically whenever Windows boots ^(even before anyone logs in^)
echo   - Check status anytime : Double-click 8-check-status-windows.bat
echo   - Remove auto-start    : Right-click 6-remove-autostart-windows.bat -^> Run as administrator
echo.
pause
