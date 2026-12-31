@echo off
rem STAR FURY - double-click to play. Nothing to build or install: this only starts a tiny local web server and opens the game.
cd /d "%~dp0web"
set PORT=8080
start "" "http://localhost:%PORT%/"
where py >nul 2>nul && ( py -3 -m http.server %PORT% & goto :eof )
where python >nul 2>nul && ( python -m http.server %PORT% & goto :eof )
rem No Python? Windows PowerShell can serve the files by itself.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Root "%~dp0web" -Port %PORT%
