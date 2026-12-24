@echo off
setlocal
chcp 65001 >nul
set "DEST=D:\INTECA_Fotos"
if not exist "D:\" (
    echo No se encontro el disco D:. Verifica la letra de la unidad en el Explorador.
    goto error
)
py -3 -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>&1
if errorlevel 1 (
    echo Instala Python 3.10 o superior desde https://www.python.org/downloads/windows/
    goto error
)
echo Instalando el generador fotografico en %DEST%. La descarga ronda 1.6 GB.
py -3 "%~dp0inteca_fotos.py" --data-dir "%DEST%" --install --install-launchers --start-on-logon
if errorlevel 1 goto error
exit /b 0
:error
echo La instalacion no termino. Revisa el mensaje anterior.
pause
exit /b 1
