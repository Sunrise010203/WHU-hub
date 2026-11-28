from pathlib import Path
import hashlib, json, re, shutil, subprocess

base=Path('.runtime/b-completion/discussions-reports-20261116')
out=Path('docs/evidence/discussions-reports-20261116')
def read(p):
    b=p.read_bytes()
    return b.decode('utf-16' if b[:2] in [b'\xff\xfe',b'\xfe\xff'] else 'utf-8')
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v): p.write_text(json.dumps(v,ensure_ascii=True,indent=2),encoding='utf-8')

assert 'Frozen regression complete' in read(base/'regression.log')
manifest=json.loads(read(base/'source-manifest.json'))
history=json.loads(read(base/'history.json'))
for row in manifest['files']+history: assert sha(Path(row['file']))==row['sha256'],row['file']
assert (base/'browser-original.json').read_bytes()==Path('docs/evidence/browser-tests.json').read_bytes()
assert not out.exists(), 'Never overwrite prior evidence'

final=['reports-final','retention-final','notifications-final','tags-final','history-final','search-final','organization-final','governance-final','base-final']
runs=[]
def root_from_log(label):
    rows=re.findall(r'(C:\\[^\r\n]+phase2-isolated-\d+)\\report.json',read(base/(label+'.log')))
    assert rows,label
    return Path(rows[-1])
for label in ['oauth-development-3']+final:
    root=root_from_log(label); report=json.loads(read(root/'report.json'))
    runs.append({'label':label,'work':str(root),'finalFrozenAcceptance':label in final,'scope':report['scope'],'passed':report['passed']})
for label,num in [('oauth-development-1','1794835043500'),('oauth-development-2','1794835108168')]:
    root=Path.cwd()/('.runtime/phase2-isolated-'+num); report=json.loads(read(root/'discussions-reports-portal.json'))
    assert not report['completed']
    runs.append({'label':label,'work':str(root),'finalFrozenAcceptance':False,'completed':False,'phase':report['phase'],'checks':report['checks'],'harnessReportExists':(root/'report.json').exists()})
assert len({r['work'] for r in runs})==len(runs)==12
ps="$targets=@("+','.join("'"+r['work'].replace("'","''")+"'" for r in runs)+"); $matches=@(); foreach($p in (Get-CimInstance Win32_Process | Where-Object {$_.Name -like 'gitea*'})){foreach($w in $targets){if($p.CommandLine -and $p.CommandLine.Contains($w)){$matches+=@{pid=$p.ProcessId;work=$w}}}}; ConvertTo-Json -InputObject @($matches) -Compress"
alive=json.loads(subprocess.check_output(['powershell','-NoProfile','-Command',ps],text=True).strip() or '[]'); assert not alive,alive
ports=json.loads(subprocess.check_output(['powershell','-NoProfile','-Command',"ConvertTo-Json -InputObject @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object {$_.LocalPort -in @(4580,4480,4288,4180)} | Select-Object LocalPort,OwningProcess) -Compress"],text=True).strip() or '[]'); assert not ports,ports
dump(base/'runs.json',runs); dump(base/'cleanup.json',{'distinctIsolatedWorkDirectories':len(runs),'nativeStartups':len(runs),'matchingProcesses':alive,'testListeners':ports,'stoppedOthers':False})
tests={}
for label in ['unit-frozen','related-final','full-services']:
    log=read(base/(label+'.log')); tests[label]=int(re.findall(r'tests (\d+)',log)[-1]); assert re.search(r'fail 0\b',log),label
assert tests=={'unit-frozen':66,'related-final':565,'full-services':3092},tests
assert not read(base/'types-final.log').strip(); assert 'built in' in read(base/'build-final.log'); assert '4 passed' in read(base/'workbench.log')
mr=json.loads(read(root_from_log('reports-final')/'discussions-reports-portal.json'))
assert mr['completed'] and len(mr['checks'])==11 and all(r['method']=='GET' for r in mr['nativeApiRequests']) and not mr['productNativeRestWrites']
assert mr['realOAuth'] and not mr['mockedResponses'] and not mr['seededBusinessRows'] and mr['isolatedSchema4To5Migration']
for key in ['realTargetReportsAndPrivateProjections','realPromotionAndDowngrade','realRaceAndLoadedReadDiscard','realHiddenTreeAndPreferences','realPrePostcommitRevocations','realTriageAndReadDowngrades','nativeIssuePrRefsPreserved']: assert mr['evidence'][key],key
assert mr['evidence']['reportOnlyBusinessPreserved']['beforeSha256']==mr['evidence']['reportOnlyBusinessPreserved']['afterSha256']
assert mr['evidence']['offlineSchema4To5']['beforeSha256']==mr['evidence']['offlineSchema4To5']['afterSha256']
assert mr['evidence']['retentionOfflineRestoreFlagOff']['sourceGenerationMatches']
dump(base/'summary.json',{'frozenCommit':manifest['commit'],'tests':tests,'sourceFiles':len(manifest['files']),'oldEvidence':len(history),'finalIsolatedChains':len(final),'reportsGroups':len(mr['checks']),'productNativeRestRequests':len(mr['nativeApiRequests']),'productNativeRestWrites':len(mr['productNativeRestWrites']),'reportAuditCount':len(mr['evidence']['idStatusOnlyAudit']),'sqlCounts':mr['evidence']['sqlCounts'],'completedBusinessCount':95,'entireBComplete':False,'pushed':False,'productionEnabled':False})
out.mkdir()
whitelist=['discussions-reports-portal.json','discussions-notification-retention-portal.json','discussions-notifications-portal.json','discussions-tags-portal.json','discussions-history-restore-portal.json','discussions-search-portal.json','discussions-organization-portal.json','discussions-governance-portal.json','independent-discussions-portal.json']
for run in runs:
    root=Path(run['work']);label=run['label']
    if (root/'report.json').exists(): shutil.copyfile(root/'report.json',out/(label+'-harness.json'))
    for name in whitelist:
        p=root/name
        if p.exists():
            doc=json.loads(read(p))
            if label in final and 'completed' in doc: assert doc['completed'] is True,(label,name)
            shutil.copyfile(p,out/(label+'-'+name))
for file in base.iterdir():
    if file.is_file() and file.suffix in {'.log','.json','.mjs','.ps1','.py'}: shutil.copyfile(file,out/file.name)
hits=[]
patterns=[r'"access_token"\s*:\s*"[^"\s]{10,}"',r'"client_secret"\s*:\s*"[^"\s]{10,}"',r'(?i)SECRET_KEY\s*=\s*[a-z0-9]{16,}',r'(?i)Bearer\s+[a-f0-9]{40}(?![a-f0-9])',r'(?i)-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----']
for p in out.iterdir():
    text=read(p)
    for pattern in patterns:
        if re.search(pattern,text): hits.append({'file':p.name,'pattern':pattern})
assert not hits,hits
dump(out/'integrity.json',{'frozenCommit':manifest['commit'],'sourceFilesUnchanged':len(manifest['files']),'oldEvidenceUnchanged':len(history),'credentialPatternHits':hits,'credentialScanIsNotUniversalProof':True,'scanDecodesOriginalUTF16Logs':True,'completedBusinessCount':95,'reportsDeliveredWithinDocumentedBounds':True,'entireBComplete':False})
(out/'README.md').write_text('# Private Discussions reports and triage evidence\n\nFrozen source '+manifest['commit']+'. 66 new tests,565 related,3092 services; types/build/workbench4; nine final isolated OAuth chains. New reports:11 real OAuth groups, schema4 offline migration to5, target/reporter/moderator privacy, pagination, actual CAS race/revocations/unknown delivery, retention/new-path restore/feature-off notification compatibility. Exactly one integrated limited capability94->95, not complete F13/all B.\n\nThe first development attempt passed security then correctly failed a harness assertion because explicit hiding of an accepted reply clears its answer under existing governance. The fixture now explicitly reaccepts after unhide before checking report-only invariants. The second passed the report-only checks and failed because the retention fixture used a future cutoff, correctly rejected by existing policy. Neither product guard was relaxed; both failures and partial reports retained. Development third is not frozen acceptance.\n\nService 10000-row and32MiB fixtures use synthetic SQL setup, not actual HTTP capacity/production acceptance. Whole managed-backup restoration is a deterministic service test; isolated real OAuth stop/copy/new-path restoration is separate, not a production native disaster-recovery claim. No new UI/SSO/production enablement, push/main/deployment. No SQLite/env/ini/credentials copied; logs may retain original UTF16LE. Limited decoded secret scan is not universal assurance. Raw hashes and Git -text preserve archive bytes. Source824 and old evidence4367 unchanged;12 isolated native starts all closed.\n',encoding='utf-8')
(out/'SHA256SUMS').write_text(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.is_file() and p.name!='SHA256SUMS'),encoding='utf-8')
print(json.dumps({'archiveFiles':len(list(out.iterdir())),**json.loads(read(base/'summary.json'))},indent=2))

