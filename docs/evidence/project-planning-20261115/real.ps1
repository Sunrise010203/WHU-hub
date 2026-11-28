$ErrorActionPreference='Stop'
$batch='.runtime/b-completion/project-planning-20261115'
Copy-Item -LiteralPath "$batch/native.log" -Destination "$batch/native-initial.log"
foreach($row in @(@('native','--project-planning-gate'),@('oauth','--project-planning-portal'),@('legacy-portfolio','--project-portfolio-portal'),@('legacy-saved-roadmaps','--project-saved-roadmaps-portal'),@('legacy-roadmap','--project-roadmap-portal'),@('legacy-fields','--project-custom-fields-portal'),@('legacy-issue-governance','--issue-governance-portal'))){
 Write-Output "Starting $($row[0])"
 npx tsx scripts/verify-collaboration.ts $row[1] *> "$batch/$($row[0]).log"
 if($LASTEXITCODE){Get-Content -LiteralPath "$batch/$($row[0]).log" -Tail 30;throw "$($row[0]) failed"}
 Get-Content -LiteralPath "$batch/$($row[0]).log" -Tail 2
 node "$batch/fingerprint.mjs" check
 if($LASTEXITCODE){throw 'Frozen source changed'}
}
