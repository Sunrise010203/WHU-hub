$ErrorActionPreference='Stop'
$b='.runtime/b-completion/release-asset-delete-20261116'
npx tsx --test server/release-asset-delete.test.ts *> "$b/unit-frozen.log"
if($LASTEXITCODE){throw 'new delete tests'}
$files=@((Get-ChildItem server/*.test.ts|Where-Object {$_.Name -match '^(release|organization|organizations|management-|account-session|app\.|runtime-policy|managed-backup)'}).FullName)
npx tsx --test @files *> "$b/related-final.log"
if($LASTEXITCODE){Get-Content "$b/related-final.log" -Tail 40;throw 'related'}
npm test *> "$b/full-services.log"
if($LASTEXITCODE){Get-Content "$b/full-services.log" -Tail 40;throw 'services'}
npx tsc --noEmit *> "$b/types-final.log"
if($LASTEXITCODE){Get-Content "$b/types-final.log";throw 'types'}
npm run build *> "$b/build-final.log"
if($LASTEXITCODE){throw 'build'}
try { npx playwright test tests/browser/workbench.spec.ts *> "$b/workbench.log";if($LASTEXITCODE){throw 'workbench'};Copy-Item docs/evidence/browser-tests.json "$b/browser-current.json" } finally { Copy-Item "$b/browser-original.json" docs/evidence/browser-tests.json }
node "$b/fingerprint.mjs"
if($LASTEXITCODE){throw 'frozen bytes'}
foreach($row in @(@('native-delete','--release-asset-delete-gate'),@('native-exit','--organization-self-exit-gate'),@('oauth-final','--release-asset-delete-portal'),@('legacy-rename','--release-asset-rename-portal'),@('legacy-upload','--release-asset-upload-portal'),@('legacy-assets','--release-assets-portal'),@('legacy-management','--management-portal'),@('legacy-organizations','--organizations-portal'))){
 Write-Output "Starting $($row[0])"
 npx tsx scripts/verify-collaboration.ts $row[1] *> "$b/$($row[0]).log"
 if($LASTEXITCODE){Get-Content "$b/$($row[0]).log" -Tail 40;throw "$($row[0]) failed"}
 Get-Content "$b/$($row[0]).log" -Tail 2
 node "$b/fingerprint.mjs"
 if($LASTEXITCODE){throw 'Frozen bytes changed'}
}
Write-Output 'Frozen regression complete'
