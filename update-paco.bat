@echo off
rem Double-click to update Paco to the latest version. No Git needed.
rem Your Hermes key and settings are stored in the browser, so they stay.
echo Updating Paco...
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; try { $zip=Join-Path $env:TEMP 'paco-update.zip'; $dir=Join-Path $env:TEMP 'paco-update'; if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }; Invoke-WebRequest 'https://github.com/jfletcher1224-afk/Paco---My-AI-Assistant/archive/refs/heads/master.zip' -OutFile $zip; Expand-Archive $zip $dir -Force; $src=(Get-ChildItem $dir -Directory | Select-Object -First 1).FullName; Copy-Item (Join-Path $src '*') '%~dp0' -Recurse -Force; Write-Host 'Done. Paco is up to date.' -ForegroundColor Green } catch { Write-Host ('Update failed: ' + $_.Exception.Message) -ForegroundColor Red }" & echo. & echo Refresh Paco in your browser with Ctrl+F5. & pause & exit
