@echo off
chcp 65001 >nul
rem 설치 파일에 넣을 결과물 만들기: 화면 빌드, 서버 jar(화면 포함), release 폴더에 모으기
rem 필요한 것: Node.js, JDK 21 (Gradle은 backend 폴더의 gradlew 가 내려받음)
rem 그 다음 Inno Setup 6 으로 setup.iss 를 컴파일하면 setup.exe 가 만들어짐
setlocal
set ROOT=%~dp0..\..
set OUT=%~dp0release

echo [1/3] 화면 빌드
pushd "%ROOT%\frontend"
call npm ci
if errorlevel 1 goto fail
call npm run build
if errorlevel 1 goto fail
popd

echo [2/3] 서버 jar 만들기
pushd "%ROOT%\backend"
call "%CD%\gradlew.bat" bootJar --no-daemon
if errorlevel 1 goto fail
popd

echo [3/3] release 폴더 정리
if exist "%OUT%" rmdir /s /q "%OUT%"
mkdir "%OUT%\app"
mkdir "%OUT%\tools"
copy /y "%ROOT%\backend\build\libs\hwangso-settle.jar" "%OUT%\app\" >nul
if errorlevel 1 goto fail
copy /y "%~dp0hwangso-settle.xml" "%OUT%\tools\" >nul
copy /y "%~dp0init-db.sql" "%OUT%\tools\" >nul
copy /y "%~dp0open-app.cmd" "%OUT%\" >nul
copy /y "%~dp0open-app.ps1" "%OUT%\" >nul
echo.
echo 완료: %OUT%
echo 다음 단계: release\jre 에 JRE 21, release\tools 에 WinSW 를 hwangso-settle.exe 로 넣고 setup.iss 컴파일
endlocal
exit /b 0

:fail
echo 실패했습니다. 위 메시지를 확인해 주세요.
endlocal
exit /b 1
