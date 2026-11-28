$ErrorActionPreference='Stop'
$b='.runtime/b-completion/project-planning-20261115'
Copy-Item -LiteralPath "$b/related-final.log" -Destination "$b/related-incomplete.log"
npx tsx --test server/project-planning-analysis.test.ts server/project-planning.test.ts server/project-planning-auth.test.ts server/project-portfolio.test.ts server/project-saved-roadmaps.test.ts server/project-saved-roadmap-auth.test.ts server/issue-governance.test.ts *> "$b/related-final.log"
if($LASTEXITCODE){throw 'related'}
Get-Content "$b/related-final.log" -Tail 9
Copy-Item -LiteralPath "$b/native.log" -Destination "$b/native-frozen-initial.log"
foreach($row in @(@('native','--project-planning-gate'),@('oauth','--project-planning-portal'),@('legacy-portfolio','--project-portfolio-portal'),@('legacy-saved-roadmaps','--project-saved-roadmaps-portal'),@('legacy-roadmap','--project-roadmap-portal'),@('legacy-fields','--project-custom-fields-portal'),@('legacy-issue-governance','--issue-governance-portal'))){
 Write-Output "Starting $($row[0])"
 npx tsx scripts/verify-collaboration.ts $row[1] *> "$b/$($row[0]).log"
 if($LASTEXITCODE){Get-Content -LiteralPath "$b/$($row[0]).log" -Tail 35;throw "$($row[0]) failed"}
 Get-Content -LiteralPath "$b/$($row[0]).log" -Tail 2
 node "$b/fingerprint.mjs" check
 if($LASTEXITCODE){throw 'Frozen source changed'}
}
