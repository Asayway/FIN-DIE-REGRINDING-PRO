@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"

echo ================================================================
echo   FinDie Regrind Pro - Windows Central Server Setup
echo   Recommended Folder: D:\FinDieRegrindPro
echo   Current Folder    : %CD%
echo ================================================================
echo.

if /I not "%CD:~0,2%"=="D:" (
  echo [NOTE] Current folder is on %CD:~0,2% drive.
  echo        Recommended location is D:\FinDieRegrindPro so all app files
  echo        and database snapshots stay on Data01 ^(D:^).
  echo.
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
      goto :setup_node_checked
    )
  )
)
:setup_node_checked

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found in PATH, D:\nodejs, or D:\node-v*.
  echo Please extract Node.js Portable ^(win-x64.zip^) into D:\nodejs
  echo or install Node.js LTS ^(v18 or newer^) from https://nodejs.org/
  echo.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set "NODE_VER=%%v"
echo [OK] Found Node.js %NODE_VER%

node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)"
if errorlevel 1 (
  echo [ERROR] Node.js %NODE_VER% is too old. Please install Node.js LTS v18 or newer.
  echo.
  pause
  exit /b 1
)

if not exist ".env" (
  if exist ".env.example" (
    copy /Y ".env.example" ".env" >nul
    echo [OK] Created .env from .env.example ^(Default PORT=3000, DB_DIR=./data^)
  ) else (
    (
      echo PORT=3000
      echo HOST=0.0.0.0
      echo DB_DIR=./data
      echo DB_BACKUP_MAX_FILES=30
      echo DB_AUTO_BACKUP_MINUTES=15
    ) > ".env"
    echo [OK] Created default .env ^(PORT=3000, DB_DIR=./data^)
  )
) else (
  echo [OK] Existing .env kept intact.
)

if not exist "data" mkdir "data"
if not exist "data\backups" mkdir "data\backups"
echo [OK] Database folder ready : %CD%\data
echo [OK] Auto-backup folder    : %CD%\data\backups

if exist "data\findie-db.json" (
  node -e "const fs=require('fs'),p=require('path');const d=new Date(),pad=n=>String(n).padStart(2,'0');const s=d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'-'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds());const dst=p.join('data','backups','findie-db-'+s+'-pre-upgrade.json');fs.copyFileSync(p.join('data','findie-db.json'),dst);console.log('[OK] Existing database preserved & backed up to: '+dst);"
)

echo.
echo [1/2] Installing npm dependencies...
call npm install --no-audit --no-fund
if errorlevel 1 (
  if exist "node_modules\express\package.json" if exist "dist\server.cjs" if exist "dist\index.html" (
    echo [WARN] npm install could not reach registry, but prebuilt offline bundle was found.
    goto :verify_bundle
  )
  echo [ERROR] npm install failed. Check internet/proxy access or copy prebuilt node_modules + dist.
  pause
  exit /b 1
)

echo.
echo [2/2] Building production server and web bundle...
call npm run build
if errorlevel 1 (
  echo [ERROR] Production build failed.
  pause
  exit /b 1
)

:verify_bundle
if not exist "dist\server.cjs" (
  echo [ERROR] dist\server.cjs was not generated.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo [ERROR] dist\index.html was not generated.
  pause
  exit /b 1
)

echo.
echo ================================================================
echo   Setup Complete!
echo   Database will be stored in: %CD%\data\findie-db.json
echo.
echo   Next steps:
echo     1. ^(Optional^) Edit .env to change PORT ^(default is 3000^)
echo     2. ^(If Admin available^) Right-click 3-open-firewall.bat -^> Run as admin
echo     3. Double-click 2-start-server.bat to test and see your LAN URL
echo     4. Auto-start on Windows:
echo        - With Admin: Right-click 5-install-autostart-windows.bat -^> Run as admin
echo        - No Admin  : Double-click 7-autostart-no-admin.bat
echo     5. Check status anytime: Double-click 8-check-status-windows.bat
echo ================================================================
echo.
pause
