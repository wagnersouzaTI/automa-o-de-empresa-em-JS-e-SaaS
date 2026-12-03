@echo off
title RepasseHub
cd /d "%~dp0"
start "" cmd /c "timeout /t 6 >nul & start http://localhost:3000"
call npm start
pause
