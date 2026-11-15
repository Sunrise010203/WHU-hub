$ErrorActionPreference='Stop'
$batch='.runtime/b-completion/project-iterations-20261115'
$instances=@()
foreach($run in @(@('oauth-first','project-iterations-portal',9),@('native-final','project-custom-fields-native',3),@('oauth-final','project-iterations-portal',9),@('legacy-multi','project-multi-select-portal',9),@('legacy-membership','project-membership-portal',7),@('legacy-fields','project-custom-fields-portal',9),@('legacy-mixed','project-combined-filters-portal',7),@('legacy-saved','project-saved-views-portal',7))) {
  $log=Get-Content -LiteralPath "$batch/$($run[0]).log" -Raw
  if($log -notmatch 'phase2-isolated-(\d+)'){throw "Missing successful report path for $($run[0])"}
  $id=$Matches[1]; $instances+=$id
  $report=Get-Content -LiteralPath ".runtime/phase2-isolated-$id/$($run[1]).json" -Raw | ConvertFrom-Json
  if(-not $report.completed -or $report.checks.Count -ne $run[2]){throw "Incomplete $($run[0])"}
}
$instances+='1794714372019'
if(@($instances|Select-Object -Unique).Count -ne 9){throw 'Wrong instance count'}
$root=(Get-Location).Path
# Do not stop anything: each harness owns its child and must have closed it.
$running=@(Get-CimInstance Win32_Process | Where-Object { $proc=$_; $_.Name -match '^gitea.*\.exe$' -and @($instances | Where-Object { $proc.CommandLine -like "*$(Join-Path $root ".runtime\phase2-isolated-$_")*" }).Count -gt 0 })
if($running.Count){throw 'Batch Gitea process still running'}
$ports=@(4580,4480,4581,4481,4288)
$listeners=@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object {$_.LocalPort -in $ports})
if($listeners.Count){throw 'Test listener still running'}
[ordered]@{currentBatchInstances=$instances;currentBatchGiteaClosed=$true;testPorts=$ports;testListenersClosed=$true;existingServicesStopped=$false;forcedStops=@();cleanupMethod='Each harness finally stopped only its own child; verified all nine exact instance paths and test listener ports absent'} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath "$batch/cleanup.json" -Encoding utf8
Write-Output 'Verified nine batch instances and five test ports closed; existing services untouched'
