@echo off
rem Inicia o Gestor de Posts e abre no navegador.
start "" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\iniciar.ps1"
