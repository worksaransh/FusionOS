@echo off
rem "Stop FusionOS" — stops the supervised Windows Service via the proper
rem SCM stop request. Deliberately NOT `taskkill /F` on the exe directly:
rem that looks like a crash to SCM, which would trigger the auto-restart-on
rem -failure policy (see install-service.ps1) and the app would come right
rem back up instead of actually stopping.
net stop FusionOS
echo FusionOS stopped.
pause
