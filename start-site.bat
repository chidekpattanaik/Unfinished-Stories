@echo off
cd /d "%~dp0"
start "Unfinished Stories Server" cmd /k "node src/server.js"
timeout /t 2 /nobreak >nul
start "" "http://localhost:5000"