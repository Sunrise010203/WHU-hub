$ErrorActionPreference='Stop'
$batch='.runtime/b-completion/project-saved-roadmaps-20261115'
foreach($row in @(@('legacy-portfolio','--project-portfolio-portal'),@('legacy-roadmap','--project-roadmap-portal'),@('legacy-recurring','--project-recurring-portal'),@('legacy-membership','--project-membership-portal'),@('legacy-fields','--project-custom-fields-portal'),@('legacy-mixed','--project-combined-filters-portal'),@('legacy-saved','--project-saved-views-portal'),@('legacy-formulas','--project-formulas-portal'),@('legacy-defaults','--project-defaults-portal'),@('legacy-required','--project-required-portal'))){
 Write-Output "Starting $($row[0])"
 npx tsx scripts/verify-collaboration.ts $row[1] *> "$batch/$($row[0]).log"
 if($LASTEXITCODE){Get-Content -LiteralPath "$batch/$($row[0]).log" -Tail 35;throw "$($row[0]) failed"}
 Get-Content -LiteralPath "$batch/$($row[0]).log" -Tail 2
 node "$batch/fingerprint.mjs" check
 if($LASTEXITCODE){throw 'Frozen source changed'}
}

