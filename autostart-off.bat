@echo off
rem Stops Paco from starting by itself at login.
powershell -NoProfile -Command "$lnk=Join-Path ([Environment]::GetFolderPath('Startup')) 'Paco.lnk'; if (Test-Path $lnk) { Remove-Item $lnk; Write-Host 'Removed the Paco startup shortcut.' -ForegroundColor Green } else { Write-Host 'No Paco startup shortcut found.' }"
hermes gateway uninstall
echo.
pause
