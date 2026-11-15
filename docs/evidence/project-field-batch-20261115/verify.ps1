$ErrorActionPreference='Stop'
$b='.runtime/b-completion/project-field-batch-20261115'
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
foreach($row in @(@('oauth','--project-field-batch-portal'),@('legacy-fields','--project-custom-fields-portal'),@('legacy-membership','--project-membership-portal'),@('legacy-required','--project-required-portal'),@('legacy-formulas','--project-formulas-portal'),@('legacy-saved','--project-saved-views-portal'),@('legacy-portfolio','--project-portfolio-portal'),@('legacy-planning','--project-planning-portal'))){
 Write-Output "Starting $($row[0])"
 npx tsx scripts/verify-collaboration.ts $row[1] *> "$b/$($row[0]).log"
 if($LASTEXITCODE){Get-Content "$b/$($row[0]).log" -Tail 40;throw "$($row[0]) failed"}
 Get-Content "$b/$($row[0]).log" -Tail 2
 node "$b/fingerprint.mjs" check
 if($LASTEXITCODE){throw 'Frozen source changed'}
}
