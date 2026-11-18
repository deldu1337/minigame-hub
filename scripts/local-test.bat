@echo off
setlocal
cd /d "%~dp0.."

echo [1/4] Removing previous test container...
docker rm -f minigame-local-test >nul 2>&1

echo [2/4] Building Docker image...
docker build -t minigame-hub:local-test .
if errorlevel 1 goto :error

echo [3/4] Starting test container...
docker run -d --name minigame-local-test -p 8082:80 minigame-hub:local-test
if errorlevel 1 goto :error

echo [4/4] Opening Dodge game...
start "" "http://localhost:8082/"

echo Local test environment is ready.
exit /b 0

:error
echo Failed to start local test environment.
exit /b 1