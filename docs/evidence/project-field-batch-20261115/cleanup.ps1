$ErrorActionPreference='Stop'
$b='.runtime/b-completion/project-field-batch-20261115'
$runs=Get-Content "$b/runs.json" -Raw | ConvertFrom-Json
$instances=@($runs.instance)+@('1794743035145')
if($runs.Count -ne 9 -or @($instances|Select-Object -Unique).Count -ne 10){throw 'Wrong instance set'}
$root=(Get-Location).Path
$running=@(Get-CimInstance Win32_Process | Where-Object {$proc=$_;$_.Name -match '^gitea.*\.exe$' -and @($instances|Where-Object {$proc.CommandLine -like "*$(Join-Path $root ".runtime\phase2-isolated-$_")*"}).Count -gt 0})
if($running.Count){throw 'Owned child still running'}
$ports=@(4580,4480,4180,4288)
if(@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue|Where-Object {$_.LocalPort -in $ports}).Count){throw 'Test listener live'}
[ordered]@{currentBatchInstances=$instances;currentBatchGiteaClosed=$true;testListenersClosed=$true;testPorts=$ports;existingServicesStopped=$false;forcedStops=@();method='Each harness finally stopped its own child; exact nine OAuth plus prior exploratory native instance paths verified absent'} | ConvertTo-Json -Depth 5 | Set-Content "$b/cleanup.json" -Encoding utf8

