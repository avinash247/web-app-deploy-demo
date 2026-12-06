@echo off
setlocal EnableExtensions

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

if /I "%~1"=="--infra" goto :start_infra
if /I "%~1"=="-i" goto :start_infra

echo ============================================================
echo   Launching Nudge [task-event-manager-flow] (.NET 10 + Next.js 16)
echo ============================================================

where dotnet >nul 2>&1
if errorlevel 1 (
    echo [ERROR] .NET SDK ^("dotnet"^) was not found in PATH.
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js / npm ^("npm"^) was not found in PATH.
    exit /b 1
)

if not exist "%ROOT_DIR%\frontend\node_modules" (
    echo [INFO] Installing frontend dependencies...
    pushd "%ROOT_DIR%\frontend"
    call npm install --no-audit --no-fund
    if errorlevel 1 (
        popd
        echo [ERROR] npm install failed.
        exit /b 1
    )
    popd
)

echo [1/2] Starting .NET 10 gRPC-Web Backend on http://127.0.0.1:5055 ...
start "Tasks.Api (.NET 10 gRPC-Web - 5055)" /D "%ROOT_DIR%" cmd /k dotnet run --project backend\Tasks.Api\Tasks.Api.csproj --urls http://127.0.0.1:5055

echo [INFO] Waiting for backend readiness ^(http://127.0.0.1:5055/health/ready^)...
powershell -NoProfile -Command ^
  "$ready = $false; for ($i = 0; $i -lt 45; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5055/health/ready' -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ready = $true; break } } catch {}; Start-Sleep -Seconds 1 }; if (-not $ready) { exit 1 }"
if errorlevel 1 (
    echo [WARN] Backend did not respond within 45s. Check the Tasks.Api window for details.
) else (
    echo [OK] Backend is ready.
)

echo [2/2] Starting Next.js Frontend on http://127.0.0.1:3000 ...
start "Tasks.Frontend (Next.js 16 - 3000)" /D "%ROOT_DIR%\frontend" cmd /k npm run dev

echo [INFO] Waiting for frontend ^(http://127.0.0.1:3000^)...
powershell -NoProfile -Command ^
  "$ready = $false; for ($i = 0; $i -lt 45; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000' -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ready = $true; break } } catch {}; Start-Sleep -Seconds 1 }; if (-not $ready) { exit 1 }"
if errorlevel 1 (
    echo [WARN] Frontend is still starting. Check the Tasks.Frontend window.
) else (
    echo [OK] Frontend is ready.
)

echo.
echo ============================================================
echo   Stack Started
echo   - Frontend Web App : http://127.0.0.1:3000
echo   - Backend API      : http://127.0.0.1:5055
echo   - Swagger UI       : http://127.0.0.1:5055/swagger
echo   - Health Readiness : http://127.0.0.1:5055/health/ready
echo   - Prometheus /metrics : http://127.0.0.1:5055/metrics
echo   - Demo Accounts    : alice / AlicePass123! ^(Member^)
echo                        admin / AdminPass123! ^(Admin^)
echo   Tip: Run "start.bat --infra" to launch Docker Compose
echo        ^(MSSQL + Redis + API + Frontend + Prometheus + Grafana^)
echo ============================================================
exit /b 0

:start_infra
echo ============================================================
echo   Launching Full Private-Cloud Stack via Docker Compose
echo   ^(MSSQL + Redis + .NET 10 API + Next.js + Prometheus + Grafana^)
echo ============================================================

where docker >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker CLI was not found in PATH.
    exit /b 1
)

docker info >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker daemon is not running. Start Docker Desktop first.
    exit /b 1
)

pushd "%ROOT_DIR%"
docker compose -f infra\docker-compose.private-cloud.yml up -d --build
set "COMPOSE_EXIT=%ERRORLEVEL%"
popd

if not "%COMPOSE_EXIT%"=="0" (
    echo [ERROR] Docker Compose failed to start.
    exit /b %COMPOSE_EXIT%
)

echo.
echo ============================================================
echo   Private-Cloud Stack Started
echo   - Envoy Gateway    : http://127.0.0.1:8080
echo   - Swagger via Envoy: http://127.0.0.1:8080/swagger
echo   - Frontend Web App : http://127.0.0.1:3000
echo   - Backend API      : http://127.0.0.1:5055
echo   - Prometheus       : http://127.0.0.1:9090
echo   - Grafana          : http://127.0.0.1:3001 ^(admin / admin^)
echo   Stop with: docker compose -f infra\docker-compose.private-cloud.yml down
echo ============================================================
exit /b 0
