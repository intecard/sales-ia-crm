@echo off
setlocal
py -3 "%~dp0inteca_fotos.py" --data-dir "%~dp0."
if errorlevel 1 (
    pause
    exit /b 1
)
exit /b 0
