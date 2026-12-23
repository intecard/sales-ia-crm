@echo off
setlocal
chcp 65001 >nul
py -3 "D:\INTECA_Fotos\inteca_fotos.py" --data-dir "D:\INTECA_Fotos" --pair
if errorlevel 1 pause
