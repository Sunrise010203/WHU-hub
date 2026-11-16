$ErrorActionPreference='Stop'
$b='.runtime/b-completion/discussions-notification-retention-20261116'
$ids=@(Get-Content "$b/instances.json" -Raw|ConvertFrom-Json)
$processes=@(Get-CimInstance Win32_Process -Filter "Name='gitea-28.2.0-windows-amd64.exe'")
$live=@($processes|Where-Object {$command=$_.CommandLine; @($ids|Where-Object {$command -and $command.Contains("phase2-isolated-$_")}).Count -gt 0}|Select-Object ProcessId,CommandLine)
$listeners=@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue|Where-Object {$_.LocalPort -in @(4480,4580,4180)}|Select-Object LocalAddress,LocalPort,OwningProcess)
$result=[ordered]@{currentBatchGiteaClosed=($live.Count -eq 0);testListenersClosed=($listeners.Count -eq 0);existingServicesStopped=$false;forceStoppedProcesses=@();instanceIds=$ids;liveBatchProcesses=$live;listeners=$listeners}
$result|ConvertTo-Json -Depth 7|Set-Content -Encoding utf8 "$b/cleanup.json"
if($live.Count -or $listeners.Count){throw 'Unclosed batch process or test listener; no existing process was stopped'}
Write-Output "All $($ids.Count) isolated instances closed; no test listeners or forced process stops"

