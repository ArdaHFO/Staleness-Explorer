@echo off
setlocal
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo Production build not found. Building it once...
  where npm >nul 2>nul
  if errorlevel 1 (
    echo Node.js/npm is required to build the app. Install Node.js LTS and run this file again.
    pause
    exit /b 1
  )
  if not exist "node_modules" (
    echo Installing dependencies...
    call npm ci
    if errorlevel 1 (
      echo npm ci failed.
      pause
      exit /b 1
    )
  )
  call npm run build
  if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
  )
)

node scripts/serve-dist.mjs --open
endlocal
