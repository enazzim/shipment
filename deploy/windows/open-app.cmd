@echo off
chcp 65001 >nul
rem 바탕화면 바로가기 대상: 주소창 없는 Edge 앱 창으로 프로그램을 연다.
rem 창 크기는 화면에 맞춰 정한다(open-app.ps1: 최대 1520x1060, 화면 가운데). PowerShell 이 안 되면 고정 크기로 연다.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0open-app.ps1"
if errorlevel 1 start "" msedge --app=http://127.0.0.1:18080/?v=2 --window-size=1280,800
