@echo off
rem Starts Paco's page on http://localhost:8000 and opens it in your browser.
rem Hermes has to be running too ("hermes gateway").
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (py serve.py) else (python serve.py)
if errorlevel 1 pause
