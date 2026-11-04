$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw '请先安装受支持的 Node.js LTS。' }
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'node_modules'))) { npm.cmd ci; if ($LASTEXITCODE -ne 0) { throw '依赖安装失败。' } }
Write-Host '即将启动珞珈代码本地示例。浏览器地址：http://127.0.0.1:4180'
npm.cmd run dev
