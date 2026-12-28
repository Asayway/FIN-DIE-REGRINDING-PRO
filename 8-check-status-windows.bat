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
      goto :status_node_checked
    )
  )
)
:status_node_checked

echo ================================================================
echo   FinDie Regrind Pro - Windows Server Health ^& Status Check
echo   Folder : %CD%
echo   Port   : !SERVER_PORT!
echo ================================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [FAIL] Node.js not found in PATH or D:\nodejs
) else (
  for /f "tokens=*" %%v in ('node -v') do echo [OK] Node.js version      : %%v
)

if exist "dist\server.cjs" if exist "dist\index.html" (
  echo [OK] Production build     : READY ^(dist\server.cjs ^& dist\index.html^)
) else (
  echo [WARN] Production build   : MISSING ^(Run 1-setup-windows.bat^)
)

if exist "data\findie-db.json" (
  for %%F in ("data\findie-db.json") do echo [OK] Central DB file      : data\findie-db.json ^(%%~zF bytes^)
) else (
  echo [INFO] Central DB file    : Not initialized yet ^(created automatically on first app load^)
)

set "AUTOSTART_MODE=None registered"
schtasks /Query /TN "FinDieRegrindProServer" >nul 2>&1
if not errorlevel 1 set "AUTOSTART_MODE=Windows Task Scheduler (FinDieRegrindProServer)"
if exist "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\FinDieRegrindProServer.vbs" (
  set "AUTOSTART_MODE=User Startup VBS (%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\FinDieRegrindProServer.vbs)"
)
echo [INFO] Autostart status   : !AUTOSTART_MODE!
echo.

where node >nul 2>&1
if not errorlevel 1 (
  node -e "const p=process.argv[1]||3000;(async()=>{try{const h=await fetch('http://127.0.0.1:'+p+'/api/health');if(!h.ok)throw new Error('HTTP '+h.status);const hj=await h.json();const s=await fetch('http://127.0.0.1:'+p+'/api/db/status');const sj=s.ok?await s.json():null;console.log('[OK] Server Status        : ONLINE (v'+hj.version+', rev '+hj.revision+')');console.log('[OK] Local URL            : http://localhost:'+p);if(Array.isArray(hj.lanUrls)&&hj.lanUrls.length){hj.lanUrls.forEach(u=>console.log('[OK] LAN URL              : '+u));}if(sj&&sj.stats){console.log('[OK] Stored Keys          : '+sj.stats.keyCount+' keys | Backups retained: '+sj.stats.backupCount);console.log('[OK] Last DB Update       : '+sj.stats.updatedAt);}}catch(e){console.log('[OFFLINE] Server is not responding on port '+p);console.log('          Run 2-start-server.bat or schtasks /Run /TN \"FinDieRegrindProServer\"');process.exitCode=1;}})();" !SERVER_PORT!
)

echo.
pause
