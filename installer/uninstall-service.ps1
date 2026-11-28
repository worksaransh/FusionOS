<#
.SYNOPSIS
    Stops and removes the FusionOS Windows Service, undoing install-service.ps1.
    Run automatically by the installer's [UninstallRun] step, before files are
    deleted, so uninstalling doesn't leave an orphaned service pointing at a
    deleted exe.
#>
param([string]$ServiceName = "FusionOS")

$ErrorActionPreference = "SilentlyContinue"

$svc = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($svc) {
    if ($svc.Status -ne 'Stopped') {
        Write-Host "Stopping service '$ServiceName'..."
        Stop-Service -Name $ServiceName -Force
        Start-Sleep -Seconds 1
    }
    Write-Host "Removing service '$ServiceName'..."
    sc.exe delete $ServiceName | Out-Null
} else {
    Write-Host "Service '$ServiceName' not found - nothing to remove."
}
