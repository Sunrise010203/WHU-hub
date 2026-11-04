$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$runtimeDir = Join-Path $taskRoot '.runtime\native-gitea'
New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
$version = '28.2.0'
$filename = "gitea-$version-windows-amd64.exe"
$baseUrl = "https://dl.gitea.com/gitea/$version"
$exePath = Join-Path $runtimeDir $filename
$shaPath = "$exePath.sha256"
if (-not (Test-Path -LiteralPath $exePath)) { Invoke-WebRequest -Uri "$baseUrl/$filename" -OutFile $exePath }
Invoke-WebRequest -Uri "$baseUrl/$filename.sha256" -OutFile $shaPath
$expected = ((Get-Content -LiteralPath $shaPath -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
$actual = (Get-FileHash -LiteralPath $exePath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($expected -ne $actual) { throw '下载文件 SHA256 校验失败；停止运行。' }
Write-Output "Gitea $version SHA256 验证通过。"
& $exePath --version
