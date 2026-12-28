@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"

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

where node >nul 2>&1
if errorlevel 1 (
  if exist "%~dp0nodejs\node.exe" set "PATH=%~dp0nodejs;%PATH%"
)
where node >nul 2>&1
if errorlevel 1 (
  if exist "D:\nodejs\node.exe" set "PATH=D:\nodejs;%PATH%"
)
where node >nul 2>&1
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" set "PATH=C:\Program Files\nodejs;%PATH%"
)
where node >nul 2>&1
if errorlevel 1 (
  for /d %%D in ("%~dp0node-v*" "D:\node-v*" "%~dp0..\node-v*") do (
    if exist "%%~fD\node.exe" (
      set "PATH=%%~fD;%PATH%"
      goto :backup_node_checked
    )
  )
)
:backup_node_checked

where node >nul 2>&1
if not errorlevel 1 (
  node -e "fetch('http://127.0.0.1:' + (process.argv[1] || 3000) + '/api/db/backup', { method: 'POST' }).then(async r => { if (!r.ok) process.exit(1); const d = await r.json(); console.log('[OK] Live server backup saved: ' + (d.backup && d.backup.name ? d.backup.name : 'done')); console.log('     Total backups retained: ' + d.totalBackups); }).catch(() => process.exit(1));" %SERVER_PORT%
  if not errorlevel 1 (
    echo.
    pause
    exit /b 0
  )
)

if not exist "data\findie-db.json" (
  echo [INFO] No central database file found yet at %CD%\data\findie-db.json
  echo Start the server and open the app at least once before backing up.
  pause
  exit /b 0
)

if not exist "data\backups" mkdir "data\backups"

set "STAMP="
where node >nul 2>&1
if not errorlevel 1 (
  for /f "tokens=*" %%t in ('node -e "const d=new Date(),p=n=>String(n).padStart(2,'0');console.log(d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes())+p(d.getSeconds()))"') do set "STAMP=%%t"
)
if "!STAMP!"=="" (
  for /f %%t in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set "STAMP=%%t"
)
set "TARGET=data\backups\findie-db-!STAMP!-manual.json"

copy /Y "data\findie-db.json" "!TARGET!" >nul
if errorlevel 1 (
  echo [ERROR] Backup failed.
  pause
  exit /b 1
)

echo [OK] Offline manual backup saved to:
echo      %CD%\!TARGET!
echo.
pause
