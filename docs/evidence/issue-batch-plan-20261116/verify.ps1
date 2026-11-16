$ErrorActionPreference='Stop'
$b='.runtime/b-completion/issue-batch-plan-20261116'
$files=@((Get-ChildItem server/*.test.ts|Where-Object {$_.Name -match '^(issue-|template-|markdown-|discussion-content|milestone-|label-)'}).FullName)
npx tsx --test @files *> "$b/related-final.log"
if($LASTEXITCODE){Get-Content "$b/related-final.log" -Tail 35;throw 'related'}
npm test *> "$b/full-services.log"
if($LASTEXITCODE){Get-Content "$b/full-services.log" -Tail 35;throw 'services'}
npx tsc --noEmit *> "$b/types-final.log"
if($LASTEXITCODE){throw 'types'}
npm run build *> "$b/build-final.log"
if($LASTEXITCODE){throw 'build'}
try { npx playwright test tests/browser/workbench.spec.ts *> "$b/workbench.log";if($LASTEXITCODE){throw 'workbench'};Copy-Item docs/evidence/browser-tests.json "$b/browser-current.json" } finally { Copy-Item "$b/browser-original.json" docs/evidence/browser-tests.json }
node "$b/fingerprint.mjs"
if($LASTEXITCODE){throw 'fingerprint'}
foreach($row in @(@('native-final','--issue-batch-plan-gate'),@('oauth-final','--issue-batch-plan-portal'),@('legacy-batch','--issue-batch-portal'),@('legacy-content','--issue-content-portal'),@('legacy-governance','--issue-governance-portal'),@('legacy-form-submit','--issue-form-submit-portal'),@('legacy-markdown','--markdown-issue-apply-portal'),@('legacy-crlf','--template-crlf-portal'))){
 Write-Output "Starting $($row[0])"
 npx tsx scripts/verify-collaboration.ts $row[1] *> "$b/$($row[0]).log"
 if($LASTEXITCODE){Get-Content "$b/$($row[0]).log" -Tail 40;throw "$($row[0]) failed"}
 Get-Content "$b/$($row[0]).log" -Tail 2
 node "$b/fingerprint.mjs"
 if($LASTEXITCODE){throw 'Frozen bytes changed'}
}
Write-Output 'Frozen regression complete'
