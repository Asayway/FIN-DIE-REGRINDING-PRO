@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
title FinDie Regrind Pro - Central Server

set "BOOT_MODE=0"
if /I "%~1"=="--boot" set "BOOT_MODE=1"

if not exist "data" mkdir "data"
if not exist "data\backups" mkdir "data\backups"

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
      goto :start_node_checked
    )
  )
)
:start_node_checked

where node >nul 2>&1
if errorlevel 1 (
  if "%BOOT_MODE%"=="1" (
    echo [%DATE% %TIME%] [ERROR] Node.js not found in PATH, D:\nodejs, or D:\node-v*.>> "data\server-boot.log"
    exit /b 1
  )
  echo [ERROR] Node.js not found. Please run 1-setup-windows.bat first.
  pause
  exit /b 1
)

if not exist "node_modules" (
  if "%BOOT_MODE%"=="1" (
    echo [%DATE% %TIME%] [INFO] Installing missing node_modules...>> "data\server-boot.log"
    call npm install --no-audit --no-fund >> "data\server-boot.log" 2>&1
    if errorlevel 1 exit /b 1
  ) else (
    echo [INFO] node_modules not found. Running initial setup...
    call npm install --no-audit --no-fund
    if errorlevel 1 (
      echo [ERROR] npm install failed.
      pause
      exit /b 1
    )
  )
)

set "NEED_BUILD=0"
if not exist "dist\server.cjs" set "NEED_BUILD=1"
if not exist "dist\index.html" set "NEED_BUILD=1"
if "!NEED_BUILD!"=="1" (
  if "%BOOT_MODE%"=="1" (
    echo [%DATE% %TIME%] [INFO] Building production bundle ^(dist\server.cjs ^& dist\index.html^)...>> "data\server-boot.log"
    call npm run build >> "data\server-boot.log" 2>&1
    if errorlevel 1 exit /b 1
  ) else (
    echo [INFO] Production build incomplete or missing. Building now...
    call npm run build
    if errorlevel 1 (
      echo [ERROR] Build failed.
      pause
      exit /b 1
    )
  )
)

if "%BOOT_MODE%"=="1" if exist "data\server-boot.log" (
  for %%F in ("data\server-boot.log") do (
    if %%~zF GTR 5242880 (
      move /Y "data\server-boot.log" "data\server-boot.log.prev" >nul 2>&1
    )
  )
)

rem Guard against infinite restart loop if port is already bound by an active server or another app
node -e "const net=require('net');const port=Number(process.argv[1])||3000;const srv=net.createServer();srv.once('error',()=>process.exit(1));srv.once('listening',()=>srv.close(()=>process.exit(0)));srv.listen(port,'0.0.0.0');" %SERVER_PORT%
if errorlevel 1 (
  if "%BOOT_MODE%"=="1" (
    echo [%DATE% %TIME%] [INFO] Port %SERVER_PORT% is already in use. Exiting duplicate boot launcher.>> "data\server-boot.log"
    exit /b 0
  )
  echo.
  echo [WARN] Port %SERVER_PORT% is already in use!
  node -e "fetch('http://127.0.0.1:' + (process.argv[1] || 3000) + '/api/health').then(r=>r.json()).then(d=>{console.log('[OK] FinDie Regrind Pro is ALREADY running at http://localhost:' + (process.argv[1]||3000)); if(Array.isArray(d.lanUrls)) d.lanUrls.forEach(u=>console.log('     LAN URL: ' + u));}).catch(()=>{console.log('[INFO] Another program is using port ' + (process.argv[1]||3000) + '. Change PORT in .env if needed.');});" %SERVER_PORT%
  echo.
  pause
  exit /b 1
)

set "NODE_ENV=production"

:runloop
if "%BOOT_MODE%"=="1" (
  echo ================================================================>> "data\server-boot.log"
  echo [%DATE% %TIME%] Starting central server on port %SERVER_PORT% >> "data\server-boot.log"
  node dist\server.cjs >> "data\server-boot.log" 2>&1
  set "EXIT_CODE=!errorlevel!"
  echo [%DATE% %TIME%] [WARN] Server exited with code !EXIT_CODE!. Restarting in 5s...>> "data\server-boot.log"
  ping -n 6 127.0.0.1 >nul
  goto runloop
)

cls
echo ================================================================
echo   FinDie Regrind Pro - Central LAN Server ^(Port: %SERVER_PORT%^)
echo   Folder   : %CD%
echo   Database : %CD%\data\findie-db.json
echo   Press Ctrl+C to stop the server.
echo ================================================================
echo.
node dist\server.cjs
set "EXIT_CODE=!errorlevel!"
echo.
echo [WARN] Server stopped with exit code !EXIT_CODE!.
echo Restarting automatically in 3 seconds... ^(Press Ctrl+C to cancel^)
ping -n 4 127.0.0.1 >nul
goto runloop
