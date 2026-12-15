@echo off
rem Makes Paco start by itself every time you log in to Windows.
rem Run this ONCE, from a normal window (not "Run as administrator"),
rem after the Paco folder is where you want to keep it.
cd /d "%~dp0"
echo.
echo === Step 1 of 2: Paco's page ===
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; try { $py=(Get-Command pyw.exe -ErrorAction SilentlyContinue).Source; if (-not $py) { $py=(Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source }; if (-not $py) { throw 'Python was not found. Install it from python.org and tick Add Python to PATH.' }; $folder='%~dp0'.TrimEnd('\'); $lnk=Join-Path ([Environment]::GetFolderPath('Startup')) 'Paco.lnk'; $s=(New-Object -ComObject WScript.Shell).CreateShortcut($lnk); $s.TargetPath=$py; $s.Arguments='\"' + (Join-Path $folder 'serve.py') + '\"'; $s.WorkingDirectory=$folder; $s.Save(); Write-Host ('Added ' + $lnk) -ForegroundColor Green } catch { Write-Host ('Failed: ' + $_.Exception.Message) -ForegroundColor Red; exit 1 }"
if errorlevel 1 goto end
echo.
echo === Step 2 of 2: Hermes (Paco's brain) ===
echo If Windows asks for permission, click Yes.
hermes gateway install --start-now --start-on-login
:end
echo.
echo When this finishes, Paco will open by itself at login. Close this window.
pause
