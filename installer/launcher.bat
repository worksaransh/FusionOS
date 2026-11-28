@echo off
rem "Start FusionOS" — FusionOS runs as a supervised Windows Service (see
rem install-service.ps1), not a bare foreground process, so this just makes
rem sure that service is running and opens the browser. If the service was
rem somehow never installed (a fresh/manual copy of these files), this falls
rem back to installing it first.
cd /d "%~dp0"

sc query FusionOS >nul 2>&1
if errorlevel 1 (
    echo FusionOS service not found - installing it now...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-service.ps1"
) else (
    net start FusionOS >nul 2>&1
)

timeout /t 2 /nobreak >nul
start http://localhost:5000
