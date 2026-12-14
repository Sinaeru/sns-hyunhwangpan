@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 내 목소리 TTS를 실행합니다. 이 창을 닫으면 꺼져요.
node server.js
pause
