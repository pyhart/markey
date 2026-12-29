@echo off
rem Start on Windows: double-click this file. Node is fetched into data\tools when this computer has none.
cd /d "%~dp0"
set "NODEDIR="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -ExecutionPolicy Bypass -File scripts\get-node.ps1`) do set "NODEDIR=%%i"
if not defined NODEDIR (echo Node could not be fetched. Check your internet connection and try again. & pause & exit /b 1)
set "PATH=%NODEDIR%;%PATH%"
node scripts\up.mjs
if errorlevel 1 pause
