$ErrorActionPreference='Stop'
$b='.runtime/b-completion/project-planning-20261115'
foreach($name in @('unit-green.log','related-final.log','full-services.log','full-projects.log','build.log','workbench.log','browser-current.json')) {Copy-Item -LiteralPath "$b/$name" -Destination "$b/initial-$name"}
npx tsx --test server/project-planning-analysis.test.ts server/project-planning.test.ts server/project-planning-auth.test.ts *> "$b/unit-green.log"
if($LASTEXITCODE){throw 'unit'}
npx tsx --test server/project-planning-analysis.test.ts server/project-planning.test.ts server/project-planning-auth.test.ts server/project-portfolio.test.ts server/project-saved-roadmaps.test.ts server/project-saved-roadmap-auth.test.ts server/issue-governance.test.ts *> "$b/related-final.log"
if($LASTEXITCODE){Get-Content "$b/related-final.log" -Tail 15;throw 'related'}
npm test *> "$b/full-services.log"
if($LASTEXITCODE){throw 'services'}
$files=@((Get-ChildItem server/project*.test.ts).FullName)+(Resolve-Path server/column-permutation.test.ts).Path
npx tsx --test @files *> "$b/full-projects.log"
if($LASTEXITCODE){throw 'projects'}
npx tsc --noEmit *> "$b/types-retry.log"
if($LASTEXITCODE){throw 'types'}
npm run build *> "$b/build.log"
if($LASTEXITCODE){throw 'build'}
try {npx playwright test tests/browser/workbench.spec.ts *> "$b/workbench.log";if($LASTEXITCODE){throw 'workbench'};Copy-Item docs/evidence/browser-tests.json "$b/browser-current.json"}finally{Copy-Item "$b/browser-original.json" docs/evidence/browser-tests.json}
node "$b/fingerprint.mjs" check
if($LASTEXITCODE){throw 'fingerprint'}
Write-Output 'All frozen-source regressions passed'
