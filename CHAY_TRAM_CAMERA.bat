@echo off
chcp 65001 >nul
echo GreenSync - Tram Camera AI. Giu cua so nay mo trong luc nhan dien.
cd /d "%~dp0"
python camera\camera_monitor.py
if errorlevel 1 py camera\camera_monitor.py
pause
