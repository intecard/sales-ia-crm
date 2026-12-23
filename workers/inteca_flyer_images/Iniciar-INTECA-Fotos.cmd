@echo off
setlocal
chcp 65001 >nul
set "MODE="
if /I "%~1"=="--automatico" set "MODE=--unattended"
py -3 "%~dp0inteca_fotos.py" --data-dir "%~dp0." %MODE%
if errorlevel 1 (
    if not defined MODE pause
    exit /b 1
)
exit /b 0
