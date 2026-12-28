@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"

net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Administrator privileges required!
  echo Please right-click 3-open-firewall.bat and choose "Run as administrator".
  echo.
  pause
  exit /b 1
)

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

echo Opening Windows Defender Firewall inbound TCP port %SERVER_PORT%...
netsh advfirewall firewall delete rule name="Fin Die Regrind Pro Server" >nul 2>&1
netsh advfirewall firewall add rule name="Fin Die Regrind Pro Server" dir=in action=allow protocol=TCP localport=%SERVER_PORT%

if errorlevel 1 (
  echo [ERROR] Failed to add firewall rule.
  pause
  exit /b 1
)

echo.
echo [OK] Firewall port %SERVER_PORT% ^(TCP Inbound^) is now OPEN for LAN PCs.
echo.
pause
