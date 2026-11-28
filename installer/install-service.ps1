<#
.SYNOPSIS
    Registers FusionOS as a supervised Windows Service with auto-restart-on-
    failure, instead of the previous "launcher.bat starts a bare foreground
    process" approach.

.DESCRIPTION
    Closes a real gap found live in this session: the installer previously
    only knew how to start the exe as a bare foreground process — if it
    crashed, or the terminal window was closed, the whole app went down with
    a confusing "Bad Gateway" from the frontend's dev proxy and nothing
    recovered until a human noticed and manually restarted it.

    This is the .NET-on-Windows equivalent of the supervisor process every
    serious production ERP runs behind (e.g. Frappe/ERPNext's own
    nginx+supervisor+gunicorn stack) - the Windows Service Control Manager
    (SCM) becomes the supervisor: it starts FusionOS on boot, and its failure
    -recovery policy (configured below via `sc.exe failure`) restarts it
    automatically if the process ever exits unexpectedly, with escalating
    delays so a persistent crash-loop doesn't spin the CPU.

    The app itself opts into this via `builder.Host.UseWindowsService()` in
    Program.cs - that call is a no-op when run as a plain console process
    (dev/Docker), so the exact same published binary works both ways.
#>
param(
    [string]$ServiceName = "FusionOS",
    [string]$DisplayName = "FusionOS ERP Server"
)

$ErrorActionPreference = "Stop"
$exePath = Join-Path $PSScriptRoot "FusionOS.Api.Host.exe"

if (-not (Test-Path $exePath)) {
    Write-Error "FusionOS.Api.Host.exe not found next to install-service.ps1 - run this from the install directory."
    exit 1
}

$existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "Service '$ServiceName' already exists - stopping and removing it first so this run is idempotent."
    if ($existing.Status -ne 'Stopped') { Stop-Service -Name $ServiceName -Force -ErrorAction SilentlyContinue }
    sc.exe delete $ServiceName | Out-Null
    Start-Sleep -Seconds 1
}

Write-Host "Creating service '$ServiceName'..."
New-Service -Name $ServiceName -BinaryPathName "`"$exePath`" --contentRoot `"$PSScriptRoot`"" `
    -DisplayName $DisplayName -StartupType Automatic `
    -Description "FusionOS ERP backend API - runs as a supervised service so a crash or reboot doesn't require a human to notice and manually restart it." | Out-Null

# SCM-managed auto-restart on failure: reset the failure count after 24h of
# stable running (reset=86400), then on each successive crash within that
# window, restart after 5s, then 15s, then 60s (escalating so a genuine
# crash-loop backs off instead of spinning). New-Service has no equivalent
# parameter, so this uses sc.exe directly - the standard way to set this on
# Windows, same mechanism `services.msc`'s Recovery tab exposes.
Write-Host "Configuring auto-restart-on-failure..."
sc.exe failure $ServiceName reset= 86400 actions= restart/5000/restart/15000/restart/60000 | Out-Null

Write-Host "Starting service..."
Start-Service -Name $ServiceName

Write-Host "FusionOS is now running as a supervised Windows Service ('$ServiceName')."
Write-Host "It will start automatically on boot and restart automatically if it crashes."
