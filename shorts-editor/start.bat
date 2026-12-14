@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 숏츠 편집기를 실행합니다. 이 창을 닫으면 편집기도 꺼져요.
node server.js
if errorlevel 1 pause
