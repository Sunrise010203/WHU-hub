$ErrorActionPreference='Continue'
$b='.runtime/b-completion/issue-template-management-20261116'
npm run build *> "$b/build-confirmed.log"
if($LASTEXITCODE){throw 'build'}
try { npx playwright test tests/browser/workbench.spec.ts *> "$b/workbench.log";if($LASTEXITCODE){throw 'workbench'};Copy-Item docs/evidence/browser-tests.json "$b/browser-current.json" } finally { Copy-Item "$b/browser-original.json" docs/evidence/browser-tests.json }
node "$b/fingerprint.mjs"
if($LASTEXITCODE){throw 'frozen bytes'}
foreach($row in @(@('lease-final','--git-lease-gate'),@('management-final','--issue-template-management-portal'),@('native-final','--issue-template-sources-gate'),@('oauth-final','--issue-template-sources-portal'),@('legacy-templates','--issue-templates-portal'),@('legacy-config','--issue-template-config-portal'),@('legacy-crlf','--template-crlf-portal'),@('legacy-append','--auto-pr-append-portal'))){
 Write-Output "Starting $($row[0])"
 npx tsx scripts/verify-collaboration.ts $row[1] *> "$b/$($row[0]).log"
 if($LASTEXITCODE){Get-Content "$b/$($row[0]).log" -Tail 35;throw "$($row[0]) failed"}
 Get-Content "$b/$($row[0]).log" -Tail 2
 node "$b/fingerprint.mjs"
 if($LASTEXITCODE){throw 'Frozen bytes changed'}
}
Write-Output 'Frozen regression complete'
