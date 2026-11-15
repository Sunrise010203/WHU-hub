$ErrorActionPreference='Stop'
$batch='.runtime/b-completion/project-portfolio-20261115'
$runs=Get-Content -LiteralPath "$batch/runs.json" -Raw | ConvertFrom-Json
$failed=Get-Content -LiteralPath "$batch/failed-runs.json" -Raw | ConvertFrom-Json
$instances=@($runs.instance)+@($failed.instance)
if(@($runs).Count -ne 10 -or @($failed).Count -ne 1 -or @($instances|Select-Object -Unique).Count -ne 11){throw 'Wrong instance count'}
foreach($run in $runs){
 $report=Get-Content -LiteralPath ".runtime/phase2-isolated-$($run.instance)/$($run.report).json" -Raw | ConvertFrom-Json
 if(-not $report.completed -or $report.checks.Count -ne $run.checks){throw "Incomplete $($run.name)"}
}
foreach($run in $failed){
 $report=Get-Content -LiteralPath ".runtime/phase2-isolated-$($run.instance)/$($run.report).json" -Raw | ConvertFrom-Json
 if($report.completed -or $report.checks.Count -ne $run.checks){throw 'Missing retained failure'}
}
$root=(Get-Location).Path
$running=@(Get-CimInstance Win32_Process | Where-Object { $proc=$_; $_.Name -match '^gitea.*\.exe$' -and @($instances | Where-Object { $proc.CommandLine -like "*$(Join-Path $root ".runtime\phase2-isolated-$_")*" }).Count -gt 0 })
if($running.Count){throw 'Batch Gitea process still running'}
$ports=@(4580,4480,4288)
$listeners=@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object {$_.LocalPort -in $ports})
if($listeners.Count){throw 'Test listener still running'}
[ordered]@{currentBatchInstances=$instances;currentBatchGiteaClosed=$true;testPorts=$ports;testListenersClosed=$true;existingServicesStopped=$false;forcedStops=@();cleanupMethod='Every harness finally stopped only its own child; verified all ten successful and one failed exact instance paths and three test listener ports absent'} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath "$batch/cleanup.json" -Encoding utf8
Write-Output 'Verified eleven batch instances and three test ports closed; existing services untouched'
