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
if not exist "%DEST%\Fotos\" (
    mkdir "%DEST%\Fotos" || goto error
)
if /I not "%~dp0"=="%DEST%\" (
    copy /Y "%~dp0inteca_fotos.py" "%DEST%\inteca_fotos.py" >nul || goto error
    copy /Y "%~dp0Iniciar-INTECA-Fotos.cmd" "%DEST%\Iniciar-INTECA-Fotos.cmd" >nul || goto error
    copy /Y "%~dp0Volver-a-Enlazar.cmd" "%DEST%\Volver-a-Enlazar.cmd" >nul || goto error
)
echo Instalando el motor ligero en %DEST%. La descarga inicial ronda 1.6 GB.
py -3 "%DEST%\inteca_fotos.py" --data-dir "%DEST%" --install --start-on-logon
if errorlevel 1 goto error
exit /b 0
:error
echo La instalacion no termino. Revisa el mensaje anterior.
pause
exit /b 1
