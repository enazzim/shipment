@echo off
chcp 65001 >nul
rem 바탕화면 바로가기 대상: 주소창 없는 Edge 앱 창으로 프로그램을 연다.
start "" msedge --app=http://127.0.0.1:18080/ --window-size=1400,900
