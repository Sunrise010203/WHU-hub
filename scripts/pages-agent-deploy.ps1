[CmdletBinding(DefaultParameterSetName = 'Upload')]
param(
  [Parameter(Mandatory)][uri]$Portal,
  [Parameter(Mandatory, ParameterSetName = 'Upload')]
  [Parameter(Mandatory, ParameterSetName = 'Repository')][long]$RepositoryId,
  [Parameter(Mandatory, ParameterSetName = 'Upload')]
  [Parameter(Mandatory, ParameterSetName = 'Local')][string]$Artifact,
  [Parameter(Mandatory, ParameterSetName = 'Upload')]
  [Parameter(Mandatory, ParameterSetName = 'Repository')][string]$ExpectedActiveId,
  [Parameter(Mandatory, ParameterSetName = 'Upload')]
  [Parameter(Mandatory, ParameterSetName = 'Repository')][string]$ExpectedSourceRevision,
  [Parameter(Mandatory, ParameterSetName = 'Repository')][string]$CommitSha,
  [Parameter(Mandatory, ParameterSetName = 'Repository')][AllowEmptyString()][string]$EncodedDirectory,
  [Parameter(Mandatory, ParameterSetName = 'Local')][string]$ProjectName,
  [switch]$AllowReplace,
  [switch]$AllowPause
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$DebugPreference = 'SilentlyContinue'
$fromLocal = $PSCmdlet.ParameterSetName -eq 'Local'
$fromRepository = $PSCmdlet.ParameterSetName -eq 'Repository'
if (-not $Portal.IsAbsoluteUri -or ($Portal.Scheme -ne 'https' -and -not ($Portal.Scheme -eq 'http' -and $Portal.IsLoopback)) -or
    $Portal.AbsolutePath -ne '/' -or $Portal.UserInfo -or $Portal.Query -or $Portal.Fragment) { throw 'Invalid WHU-hub target.' }
if ($fromLocal) {
  if ($ProjectName -cne $ProjectName.Trim() -or $ProjectName -cnotmatch '^[a-z0-9][a-z0-9._-]{0,99}$' -or $ProjectName.EndsWith('.git') -or $AllowReplace -or $AllowPause) { throw 'Invalid new project name or permissions.' }
} else {
  if ($RepositoryId -le 0) { throw 'Invalid WHU-hub repository.' }
  foreach ($value in @($ExpectedActiveId, $ExpectedSourceRevision)) {
    if ($value -ne 'none' -and $value -notmatch '^[a-f0-9-]{36}$') { throw 'Invalid Pages state. Copy a fresh deployment prompt.' }
  }
}
if ($fromRepository) {
  if ($CommitSha -cnotmatch '^[a-f0-9]{40}$') { throw 'Invalid pinned repository commit.' }
} else {
  $file = Get-Item -LiteralPath $Artifact
  $format = $file.Extension.ToLowerInvariant().TrimStart('.')
  if ($file.PSIsContainer -or $format -notin @('html', 'zip') -or $file.Length -lt 1 -or
      ($format -eq 'html' -and $file.Length -gt 5MB) -or $file.Length -gt 21MB) { throw 'Provide a valid Pages HTML or ZIP artifact.' }
}
$origin = $Portal.GetLeftPart([UriPartial]::Authority)
$api = "$origin/api/portal/v1/pages-agent"
$target = "$api/sites/$RepositoryId"
$http = @{ UseBasicParsing = $true; MaximumRedirection = 0; TimeoutSec = 30 }

function Read-Status($err) {
  if ($err.Exception.Response) { return [int]$err.Exception.Response.StatusCode }
  return 0
}
function Post-Device([string]$path, [hashtable]$inputData) {
  Invoke-RestMethod @http -Uri "$api/device/$path" -Method Post -ContentType 'application/json' -Body (ConvertTo-Json -InputObject $inputData -Compress)
}
function Read-Target([string]$value) {
  Invoke-RestMethod @http -Uri $target -Headers @{ Authorization = "Bearer $value" }
}

$cache = $null
if (-not $fromLocal -and $env:OS -eq 'Windows_NT' -and $env:LOCALAPPDATA) {
  try {
    if (-not ('System.Security.Cryptography.ProtectedData' -as [type])) { Add-Type -AssemblyName System.Security }
    $key = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$origin/$RepositoryId")).Replace('+', '-').Replace('/', '_').TrimEnd('=')
    $cache = Join-Path (Join-Path $env:LOCALAPPDATA 'WHU-hub\PagesAgent') "$key.dpapi"
  } catch { Write-Warning 'Protected credentials are unavailable; the connection will be used for this run only.' }
}
$access = $null
if ($cache -and [IO.File]::Exists($cache)) {
  try {
    $access = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($cache), $null, 'CurrentUser'))
  } catch { $access = $null }
}
$state = $null
if ($access -match '^pga_[A-Za-z0-9_-]{43}$') {
  try { $state = Read-Target $access }
  catch { if ((Read-Status $_) -ne 401) { throw "Unable to check Pages target (HTTP $(Read-Status $_))." } }
}
if (-not $state) {
  $pairing = if ($fromLocal) { @{ projectName = $ProjectName } } else { @{ repositoryId = $RepositoryId } }
  try { $device = Post-Device 'start' $pairing }
  catch { throw "Unable to start WHU-hub pairing (HTTP $(Read-Status $_))." }
  $connectUrl = "$origin/sites/agent-connect"
  if ($device.verificationUri -cne $connectUrl -or $device.userCode -cnotmatch '^[A-F0-9]{12}$' -or
      $device.deviceCode -cnotmatch '^pgd_[A-Za-z0-9_-]{43}$') { throw 'Invalid pairing response.' }
  [Console]::Out.WriteLine("PAIR: Open $connectUrl yourself and enter $($device.userCode). Sign in there if needed.")
  [Console]::Out.Flush()
  $deadline = [DateTime]::UtcNow.AddMinutes(10)
  $access = $null
  do {
    Start-Sleep -Seconds 5
    try { $token = Post-Device 'token' @{ deviceCode = $device.deviceCode } }
    catch {
      if ((Read-Status $_) -eq 429) { Start-Sleep -Seconds 5; continue }
      throw "WHU-hub pairing failed or expired (HTTP $(Read-Status $_))."
    }
    if ($token.status -ceq 'connected' -and $token.accessToken -cmatch '^pga_[A-Za-z0-9_-]{43}$') { $access = $token.accessToken; break }
  } while ([DateTime]::UtcNow -lt $deadline)
  if (-not $access) { throw 'Pairing expired without publishing.' }
  if (-not $fromLocal) {
    try { $state = Read-Target $access }
    catch { throw "Unable to check Pages target (HTTP $(Read-Status $_))." }
  }
  if ($cache) {
    try {
      [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($cache))
      $encrypted = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($access), $null, 'CurrentUser')
      [IO.File]::WriteAllBytes($cache, $encrypted)
    } catch { Write-Warning 'Could not save the connection securely; it will be used for this run only.' }
  }
}
if (-not $fromLocal) {
  $active = if ($state.activeId) { $state.activeId } else { 'none' }
  $revision = if ($state.sourceRevision) { $state.sourceRevision } else { 'none' }
  if ($state.repositoryId -ne $RepositoryId -or $active -cne $ExpectedActiveId -or $revision -cne $ExpectedSourceRevision -or
      ($state.activeId -and -not $AllowReplace) -or ($state.sourceEnabled -and -not $AllowPause)) { throw 'The Pages target changed or the prompt does not authorize replacement/pausing. Copy a fresh prompt. Nothing was published.' }
}
$headers = @{ Authorization = "Bearer $access" }
$writeHttp = $http.Clone()
$writeHttp.TimeoutSec = 240
try {
  if ($fromLocal) {
    $upload = "$api/projects/$ProjectName/upload/${format}?confirmPublic=true"
    $receipt = Invoke-RestMethod @writeHttp -Uri $upload -Method Post -ContentType 'application/octet-stream' -InFile $file.FullName -Headers $headers
  } elseif ($fromRepository) {
    $payload = @{
      commitSha = $CommitSha; directory = [uri]::UnescapeDataString($EncodedDirectory); confirmPublic = $true
      expectedActiveId = if ($ExpectedActiveId -eq 'none') { $null } else { $ExpectedActiveId }
      expectedSourceRevision = if ($ExpectedSourceRevision -eq 'none') { $null } else { $ExpectedSourceRevision }
      allowReplace = $AllowReplace.IsPresent; allowPause = $AllowPause.IsPresent
    }
    $receipt = Invoke-RestMethod @writeHttp -Uri "$target/repository" -Method Post -ContentType 'application/json' -Body (ConvertTo-Json -InputObject $payload -Compress) -Headers $headers
  } else {
    $replace = $AllowReplace.IsPresent.ToString().ToLowerInvariant()
    $pause = $AllowPause.IsPresent.ToString().ToLowerInvariant()
    $upload = "$target/upload/${format}?confirmPublic=true&expectedActiveId=$ExpectedActiveId&expectedSourceRevision=$ExpectedSourceRevision&allowReplace=$replace&allowPause=$pause"
    $receipt = Invoke-RestMethod @writeHttp -Uri $upload -Method Post -ContentType 'application/octet-stream' -InFile $file.FullName -Headers $headers
  }
} catch {
  $status = Read-Status $_
  if ($fromLocal) { throw "New-project deployment not confirmed for '$ProjectName' (HTTP $status). Check that exact project before retrying. Do not create a second project." }
  if ($status -eq 0 -or $status -ge 500) {
    try { $observed = Read-Target $access; $changed = $observed.activeId -ne $state.activeId } catch { $changed = $null }
    throw "Deployment result not proven (HTTP $status, active version changed: $changed). Do not resend automatically or report an old URL as success."
  }
  throw "Pages deployment rejected (HTTP $status). Nothing was confirmed as published."
}
if ($fromLocal) {
  if ($receipt.repositoryId -notmatch '^[1-9]\d{0,15}$') { throw 'Received an invalid project ID; do not retry automatically.' }
  $RepositoryId = [long]$receipt.repositoryId
}
if ($receipt.repositoryId -ne $RepositoryId -or $receipt.activeId -cnotmatch '^[a-f0-9-]{36}$' -or
    (-not $fromLocal -and $receipt.url -cne $state.url)) { throw 'Received an unverifiable deployment receipt; do not retry automatically.' }
$publicUrl = [uri]$receipt.url
if (-not $publicUrl.IsAbsoluteUri -or $publicUrl.UserInfo -or $publicUrl.Query -or $publicUrl.Fragment -or $publicUrl.AbsolutePath -cne "/s/$RepositoryId/" -or
    ($publicUrl.Scheme -ne 'https' -and -not ($Portal.IsLoopback -and $publicUrl.IsLoopback -and $publicUrl.Scheme -eq 'http'))) { throw 'Received an invalid public Pages link.' }
try {
  $public = Invoke-WebRequest @http -Uri $publicUrl
  if ($public.StatusCode -ne 200 -or (-not $fromLocal -and (Read-Target $access).activeId -cne $receipt.activeId)) { throw 'Public deployment no longer matches.' }
} catch { throw "Received deployment $($receipt.activeId), but could not verify its anonymous public page. Do not resend automatically." }
[pscustomobject]@{ status = 'published'; deploymentId = $receipt.activeId; url = $receipt.url; repositoryUrl = "$origin/repo/$RepositoryId" } | ConvertTo-Json -Compress
