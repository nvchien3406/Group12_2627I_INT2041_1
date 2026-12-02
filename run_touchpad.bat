@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
if not exist ".venv\Scripts\python.exe" (
  echo Hay chay install.bat truoc de tao moi truong .venv.
  pause
  exit /b 1
)
echo Dang khoi dong Virtual Touchpad Controller...
".venv\Scripts\python.exe" run_touchpad.py
if errorlevel 1 pause
