$ErrorActionPreference='Continue'
$b='.runtime/b-completion/issue-template-management-20261116'
npx tsx --test server/issue-template-candidate.test.ts server/issue-template-management.test.ts *> "$b/unit-frozen.log"
if($LASTEXITCODE){throw 'new source tests'}
$files=@((Get-ChildItem server/*.test.ts|Where-Object {$_.Name -match '^(issue-template|issue-form|template-|markdown-issue|issue-batch|fixed-tree|git-|auto-pr|app\.|runtime-policy)'}).FullName)
npx tsx --test @files *> "$b/related-final.log"
if($LASTEXITCODE){throw 'related'}
npm test *> "$b/full-services.log"
if($LASTEXITCODE){Get-Content "$b/full-services.log" -Tail 30;throw 'services'}
npx tsc --noEmit *> "$b/types-final.log"
if($LASTEXITCODE){throw 'types'}
npm run build *> "$b/build-final.log"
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
