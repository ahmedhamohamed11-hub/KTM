@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo Bitte Python 3 installieren oder python -m http.server 8765 -b 127.0.0.1 ausfuehren.
  pause
  exit /b 1
)
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:8765/"
py -3 -m http.server 8765 -b 127.0.0.1
pause
