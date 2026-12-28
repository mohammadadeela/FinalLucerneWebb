@echo off
title Lucerne POS
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed on this computer.
  echo  Install it from https://nodejs.org ^(LTS^), then open this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo.
  echo  Installing what the app needs, please wait...
  call npm ci
  if errorlevel 1 (
    echo.
    echo  It could not be installed. Check the internet connection and open this file again.
    echo.
    pause
    exit /b 1
  )
)

echo.
echo  Opening Lucerne POS...
call npm start
