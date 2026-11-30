@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Carnet
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js est introuvable. Installe-le depuis https://nodejs.org puis relance ce fichier.
  echo.
  pause
  exit /b 1
)
node server.js --open
pause
