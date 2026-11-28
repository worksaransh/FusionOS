@echo off
rem Start FusionOS (dev) for access over Wi-Fi: backend (:5000) + frontend (:5173).
rem Opens the browser at this PC's current Wi-Fi IP; other devices on the same
rem Wi-Fi use http://<that IP>:5173.
setlocal
set "ROOT=%~dp0.."
cd /d "%ROOT%"

rem Current Wi-Fi IPv4 (falls back to any non-loopback address)
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "$a=Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias 'Wi-Fi*' -ErrorAction SilentlyContinue | Select -First 1; if(-not $a){$a=Get-NetIPAddress -AddressFamily IPv4 | ? {$_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.*'} | Select -First 1}; $a.IPAddress"`) do set "IP=%%i"
if "%IP%"=="" set "IP=localhost"

rem Allow inbound 5173 once (needs admin; silently skipped otherwise)
netsh advfirewall firewall show rule name="FusionOS Dev 5173" >nul 2>&1
if errorlevel 1 netsh advfirewall firewall add rule name="FusionOS Dev 5173" dir=in action=allow protocol=TCP localport=5173 >nul 2>&1

netstat -ano | findstr /R ":5000 .*LISTENING" >nul || start "FusionOS Backend" /min cmd /c "dotnet run --no-build --project backend\src\Host\FusionOS.Api.Host\FusionOS.Api.Host.csproj"
netstat -ano | findstr /R ":5173 .*LISTENING" >nul || start "FusionOS Frontend" /min cmd /c "npm --prefix frontend run dev"

echo Waiting for servers...
:wait
timeout /t 2 /nobreak >nul
powershell -NoProfile -Command "try{(Invoke-WebRequest http://localhost:5000/health -UseBasicParsing -TimeoutSec 2)|Out-Null;(Invoke-WebRequest http://localhost:5173 -UseBasicParsing -TimeoutSec 2)|Out-Null;exit 0}catch{exit 1}"
if errorlevel 1 goto wait

echo.
echo FusionOS is running:  http://%IP%:5173
start "" "http://%IP%:5173"
timeout /t 5 >nul
