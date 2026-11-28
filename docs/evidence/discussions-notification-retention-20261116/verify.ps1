$ErrorActionPreference='Stop'
$b='.runtime/b-completion/discussions-notification-retention-20261116'
npx tsx --test server/discussions-notification-retention.test.ts *> "$b/unit-frozen.log"
if($LASTEXITCODE){throw 'unit frozen'}
$files=@((Get-ChildItem server/*.test.ts|Where-Object {$_.Name -match '^(discussions-notification|discussions-tags|discussions-history-restore|discussions-search|discussions-organization|discussions-governance|independent-discuss|discussion-content|discussion-search|issue-|template-|project-custom-field|project-saved-view|managed-backup|runtime-policy|app\.|account-session|management-auth)'}).FullName)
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
foreach($row in @(@('native-final','--independent-discussions-gate'),@('oauth-final','--discussions-notification-retention-portal'),@('legacy-cleanup','--discussions-notification-cleanup-portal'),@('legacy-notifications','--discussions-notifications-portal'),@('legacy-tags','--discussions-tags-portal'),@('legacy-restore','--discussions-history-restore-portal'),@('legacy-search','--discussions-search-portal'),@('legacy-organization','--discussions-organization-portal'),@('legacy-governance','--discussions-governance-portal'),@('legacy-discussions','--independent-discussions-portal'),@('legacy-batch-plan','--issue-batch-plan-portal'),@('legacy-custom-fields','--project-custom-fields-portal'),@('legacy-wiki','--wiki-unicode-write-portal'))){
 Write-Output "Starting $($row[0])"
 npx tsx scripts/verify-collaboration.ts $row[1] *> "$b/$($row[0]).log"
 if($LASTEXITCODE){Get-Content "$b/$($row[0]).log" -Tail 40;throw "$($row[0]) failed"}
 Get-Content "$b/$($row[0]).log" -Tail 2
 node "$b/fingerprint.mjs"
 if($LASTEXITCODE){throw 'Frozen bytes changed'}
}
Write-Output 'Frozen regression complete'



