@echo off
setlocal
chcp 65001 >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start.ps1" -Mode dev %*
set "EXIT_CODE=%ERRORLEVEL%"
echo %cmdcmdline% | find /i "/c" >nul
if not errorlevel 1 (
    if not "%EXIT_CODE%"=="0" (
        echo.
        pause
    ) else (
        echo.
        timeout /t 4 >nul
    )
)
exit /b %EXIT_CODE%
