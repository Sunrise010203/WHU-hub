$ErrorActionPreference='Continue'
$b='.runtime/b-completion/discussions-reports-20261116'
npx tsx --test server/discussions-reports*.test.ts *> "$b/unit-frozen.log"
if($LASTEXITCODE){throw 'new report tests'}
$files=@((Get-ChildItem server/*.test.ts|Where-Object {$_.Name -match '^(discussions-|independent-discussion|managed-|runtime-|app\.|offline-backup|production-preflight)'}).FullName)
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
foreach($row in @(@('reports-final','--discussions-reports-portal'),@('retention-final','--discussions-notification-retention-portal'),@('notifications-final','--discussions-notifications-portal'),@('tags-final','--discussions-tags-portal'),@('history-final','--discussions-history-restore-portal'),@('search-final','--discussions-search-portal'),@('organization-final','--discussions-organization-portal'),@('governance-final','--discussions-governance-portal'),@('base-final','--independent-discussions-portal'))){
 Write-Output "Starting $($row[0])"
 npx tsx scripts/verify-collaboration.ts $row[1] *> "$b/$($row[0]).log"
 if($LASTEXITCODE){Get-Content "$b/$($row[0]).log" -Tail 35;throw "$($row[0]) failed"}
 Get-Content "$b/$($row[0]).log" -Tail 2
 node "$b/fingerprint.mjs"
 if($LASTEXITCODE){throw 'Frozen bytes changed'}
}
Write-Output 'Frozen regression complete'
