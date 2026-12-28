@echo off
title Lucerne POS - Build EXE
rem The builder unpacks files that Windows lets only an administrator create: without that it stops with
rem "Cannot create symbolic link". So this window asks for the permission first.
if "%~1"=="allowed" goto build
fltmc >nul 2>nul
if errorlevel 1 (
  echo  Windows will ask for permission. Press Yes.
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList 'allowed' -Verb RunAs"
  exit /b
)

:build
cd /d "%~dp0"

echo.
echo  ====================================
echo   Lucerne POS - Building the installer
echo  ====================================
echo.

where npm >nul 2>nul
if errorlevel 1 (
  echo  Node.js is not installed on this computer.
  echo  Install it from https://nodejs.org ^(LTS^), then open this file again.
  goto end
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo  Installing what the app needs, please wait...
  call npm ci
  if errorlevel 1 goto failed
  echo.
)

if exist dist rmdir /s /q dist
echo  Building. This takes 2-5 minutes...
echo.
call npm run build:win
if errorlevel 1 goto failed
if not exist "dist\*.exe" goto failed

echo.
echo  ====================================
echo   Done. The installer is in the dist folder that opens now.
echo  ====================================
start "" explorer "%~dp0dist"
goto end

:failed
echo.
echo  ====================================
echo   The installer was NOT built. The reason is in the lines above.
echo   Check the internet connection and open this file again.
echo  ====================================

:end
echo.
pause
