@echo off
rem Starts Paco's page on http://localhost:8000 and opens it in your browser.
rem Hermes has to be running too ("hermes gateway").
cd /d "%~dp0"
start "" http://localhost:8000
py -m http.server 8000 || python -m http.server 8000
