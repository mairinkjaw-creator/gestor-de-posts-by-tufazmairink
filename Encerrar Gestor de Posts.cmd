@echo off
rem Encerra o servidor do Gestor de Posts.
start "" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scriptsncerrar.ps1"
