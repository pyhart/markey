@echo off
rem Start on Windows: double-click this file.
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node 22.18 or newer first: https://nodejs.org & pause & exit /b 1)
node scripts\up.mjs
if errorlevel 1 pause
