@echo off
chcp 65001 >nul
rem 바탕화면 바로가기 대상: 주소창 없는 Edge 앱 창으로 프로그램을 연다.
rem 화면이 좁아 글자가 깨지지 않도록 최대화로 시작한다(--start-maximized). 최대화가 안 먹는 경우를 위해 크기도 크게 지정한다.
start "" msedge --app=http://127.0.0.1:18080/ --start-maximized --window-size=1600,1000
