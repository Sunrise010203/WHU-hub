$ErrorActionPreference='Stop'
$b='.runtime/b-completion/issue-batch-plan-20261116'
$instances=@(Get-Content "$b/instances.json" -Raw | ConvertFrom-Json)
if($instances.Count -ne 11 -or @($instances|Select-Object -Unique).Count -ne 11){throw 'Wrong instance set'}
$root=(Get-Location).Path
$running=@(Get-CimInstance Win32_Process | Where-Object {$proc=$_;$_.Name -match '^gitea.*\.exe$' -and @($instances|Where-Object {$proc.CommandLine -like "*$(Join-Path $root ".runtime\phase2-isolated-$_")*"}).Count -gt 0})
if($running.Count){throw 'Owned child still running'}
$ports=@(4580,4480,4180)
if(@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue|Where-Object {$_.LocalPort -in $ports}).Count){throw 'Test listener live'}
[ordered]@{checkedAt=(Get-Date -Format o);currentBatchInstances=$instances;currentBatchGiteaClosed=$true;testListenersClosed=$true;testPorts=$ports;existingServicesStopped=$false;forcedStops=@();method='Each harness finally stopped its own child; exact 11 current-batch instance paths verified absent; no process was force stopped'} | ConvertTo-Json -Depth 5 | Set-Content "$b/cleanup.json" -Encoding utf8
