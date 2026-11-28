@echo off
rem Stop the FusionOS dev servers (backend :5000, frontend :5173).
for %%P in (5000 5173) do (
  for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R ":%%P .*LISTENING"') do taskkill /F /PID %%a >nul 2>&1
)
echo FusionOS dev servers stopped.
timeout /t 3 >nul
