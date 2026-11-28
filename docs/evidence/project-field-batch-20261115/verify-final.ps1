$ErrorActionPreference='Stop'
$b='.runtime/b-completion/project-field-batch-20261115'
npx tsx --test server/project-field-batch.test.ts server/project-field-batch-auth.test.ts *> "$b/unit-final.log"
if($LASTEXITCODE){throw 'new unit'}
$related=@((Get-ChildItem server/*.test.ts | Where-Object {$_.Name -match '^project-(custom-field|field-batch|multi-select|iterations|recurring|required|defaults|formulas|membership|saved-view|combined|portfolio|planning)'}).FullName)
npx tsx --test @related *> "$b/related.log"
if($LASTEXITCODE){throw 'related'}
npm test *> "$b/full-services.log"
if($LASTEXITCODE){throw 'services'}
$files=@((Get-ChildItem server/project*.test.ts).FullName)+(Resolve-Path server/column-permutation.test.ts).Path
npx tsx --test @files *> "$b/full-projects.log"
if($LASTEXITCODE){throw 'projects'}
npx tsc --noEmit *> "$b/types-final.log"
if($LASTEXITCODE){throw 'types'}
npm run build *> "$b/build.log"
if($LASTEXITCODE){throw 'build'}
try{npx playwright test tests/browser/workbench.spec.ts *> "$b/workbench.log";if($LASTEXITCODE){throw 'workbench'};Copy-Item docs/evidence/browser-tests.json "$b/browser-current.json"}finally{Copy-Item "$b/browser-original.json" docs/evidence/browser-tests.json}
node "$b/fingerprint.mjs" check
if($LASTEXITCODE){throw 'fingerprint'}
npx tsx scripts/verify-collaboration.ts --project-field-batch-portal *> "$b/oauth.log"
if($LASTEXITCODE){Get-Content "$b/oauth.log" -Tail 40;throw 'typed OAuth failed'}
Get-Content "$b/oauth.log" -Tail 8
node "$b/fingerprint.mjs" check
if($LASTEXITCODE){throw 'Frozen source changed'}
Write-Output 'Final frozen suite passed'
