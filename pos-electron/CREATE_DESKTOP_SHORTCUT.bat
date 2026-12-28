@echo off
title Lucerne POS - Create Desktop Shortcut
rem Creates a "Lucerne POS" shortcut on the Desktop that uses the Lucerne logo as its icon.
rem (It is made in the shared folder and pointed by Windows itself, so a folder with an Arabic name works too.)
set "APPDIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $n='Lucerne POS.lnk'; $t=Join-Path $env:PUBLIC $n; $s=(New-Object -ComObject WScript.Shell).CreateShortcut($t); $s.TargetPath=$env:SystemRoot+'\explorer.exe'; $s.WindowStyle=7; $s.Description='Lucerne POS'; $s.Save(); $l=(New-Object -ComObject Shell.Application).NameSpace($env:PUBLIC).ParseName($n).GetLink; $l.Path=$env:APPDIR+'START.bat'; $l.WorkingDirectory=$env:APPDIR; $l.SetIconLocation($env:APPDIR+'assets\icon.ico',0); $l.Save(); Move-Item -LiteralPath $t -Destination (Join-Path ([Environment]::GetFolderPath('Desktop')) $n) -Force"
if errorlevel 1 (
  echo.
  echo  The shortcut was NOT created. The reason is in the lines above.
  echo.
  pause
  exit /b 1
)
echo.
echo  Done - "Lucerne POS" shortcut (with the Lucerne logo) was added to your Desktop.
echo.
pause
