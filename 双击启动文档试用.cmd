@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 goto failed
if not exist "node_modules\tsx\package.json" (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
if not exist ".runtime\native-gitea\gitea-28.2.0-windows-amd64.exe" (
  powershell.exe -NoProfile -File "scripts\download-gitea.ps1"
  if errorlevel 1 goto failed
)
call npm.cmd run build
if errorlevel 1 goto failed
set "ISOLATED_GITEA_PORT=4766"
set "ISOLATED_PORTAL_PORT=4767"
node --import tsx scripts/verify-collaboration.ts --document-workspace-portal --ac-trial
if errorlevel 1 goto failed
exit /b 0
:failed
echo Setup did not finish. See docs/testing/ac-local-acceptance-20261126.md.
pause
exit /b 1
