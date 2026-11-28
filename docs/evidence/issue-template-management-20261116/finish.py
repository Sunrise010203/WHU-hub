from pathlib import Path
import hashlib, json, re, shutil, subprocess

base=Path('.runtime/b-completion/issue-template-management-20261116')
out=Path('docs/evidence/issue-template-management-20261116')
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

final=['lease-final','management-final','native-final','oauth-final','legacy-templates','legacy-config','legacy-crlf','legacy-append']
runs=[]
def root_from_log(label):
    rows=re.findall(r'(C:\\[^\r\n]+phase2-isolated-\d+)\\report.json',read(base/(label+'.log')))
    assert rows,label
    return Path(rows[-1])
for label in ['native-lease-initial','pre-audit-lease-final']+final:
    root=root_from_log(label)
    report=json.loads(read(root/'report.json'))
    runs.append({'label':label,'work':str(root),'finalFrozenAcceptance':label in final,'scope':report['scope'],'passed':report['passed']})
for label,num in [('oauth-initial','1794830860503'),('oauth-corrected','1794831043095')]:
    root=Path.cwd()/('.runtime/phase2-isolated-'+num)
    report=json.loads(read(root/'issue-template-management-portal.json'))
    assert not report['completed']
    runs.append({'label':label,'work':str(root),'finalFrozenAcceptance':False,'completed':False,'phase':report['phase'],'checks':report['checks'],'harnessReportExists':(root/'report.json').exists()})
assert len({r['work'] for r in runs})==len(runs)==12
ps="$targets=@("+','.join("'"+r['work'].replace("'","''")+"'" for r in runs)+"); $matches=@(); foreach($p in (Get-CimInstance Win32_Process | Where-Object {$_.Name -like 'gitea*'})){foreach($w in $targets){if($p.CommandLine -and $p.CommandLine.Contains($w)){$matches+=@{pid=$p.ProcessId;work=$w}}}}; ConvertTo-Json -InputObject @($matches) -Compress"
alive=json.loads(subprocess.check_output(['powershell','-NoProfile','-Command',ps],text=True).strip() or '[]')
assert not alive,alive
ports=json.loads(subprocess.check_output(['powershell','-NoProfile','-Command',"ConvertTo-Json -InputObject @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object {$_.LocalPort -in @(4580,4480,4288,4180)} | Select-Object LocalPort,OwningProcess) -Compress"],text=True).strip() or '[]')
assert not ports,ports
dump(base/'runs.json',runs)
dump(base/'cleanup.json',{'distinctIsolatedWorkDirectories':12,'nativeStartups':13,'diagnosticRestarts':1,'diagnosticWork':str(Path.cwd()/'.runtime/phase2-isolated-1794830860503'),'matchingProcesses':alive,'testListeners':ports,'stoppedOthers':False})

tests={}
for label in ['unit-frozen','related-final','full-services']:
    log=read(base/(label+'.log'))
    tests[label]=int(re.findall(r'tests (\d+)',log)[-1])
    assert re.search(r'fail 0\b',log),label
assert tests=={'unit-frozen':21,'related-final':369,'full-services':3026},tests
assert not read(base/'types-final.log').strip()
assert 'built in' in read(base/'build-final.log')
assert '4 passed' in read(base/'workbench.log')
lease=json.loads(read(root_from_log('lease-final')/'git-lease-capabilities.json'))
assert lease['decision']=='GO' and lease['filterAdvertised'] and len(lease['checks'])==6
mr=json.loads(read(root_from_log('management-final')/'issue-template-management-portal.json'))
assert mr['completed'] and len(mr['checks'])==10 and len(mr['accepted'])==31
assert all(r['method']=='GET' for r in mr['nativeRestRequests']) and not mr['productNativeRestWrites']
assert mr['realOAuth'] and mr['realGitHttpWrites'] and not mr['mockedResponses'] and not mr['seededBusinessRows']
audits=mr['evidence']['idHashOnlyAudit']
events={name:sum(r['event']==name for r in audits) for name in sorted({r['event'] for r in audits})}
assert events['issue.template.manage.completed']==32 and events['issue.template.manage.uncertain']==1
assert mr['evidence']['concurrent']['statuses']==[200,409]
assert mr['evidence']['actualPrePushDowngrade'] and mr['evidence']['eightCaseSensitiveDirectories'] and mr['evidence']['historyStillReadable']
dump(base/'summary.json',{'frozenCommit':manifest['commit'],'tests':tests,'sourceFiles':len(manifest['files']),'oldEvidence':len(history),'finalIsolatedChains':len(final),'managementGroups':len(mr['checks']),'sequentialAccepted':len(mr['accepted']),'additionalConcurrentAccepted':1,'additionalAppliedUnknown':1,'productNativeRestRequests':len(mr['nativeRestRequests']),'productNativeRestWrites':len(mr['productNativeRestWrites']),'auditCounts':events,'completedBusinessCount':94,'entireBComplete':False,'pushed':False,'productionEnabled':False})

out.mkdir()
whitelist=['git-lease-capabilities.json','issue-template-management-portal.json','issue-template-sources-native.json','issue-template-sources-portal.json','issue-templates-portal.json','issue-template-config-portal.json','template-metadata-portal.json','auto-pr-append-report.json']
for run in runs:
    root=Path(run['work']); label=run['label']
    if (root/'report.json').exists(): shutil.copyfile(root/'report.json',out/(label+'-harness.json'))
    for name in whitelist:
        p=root/name
        if p.exists():
            doc=json.loads(read(p))
            if label in final and 'completed' in doc: assert doc['completed'] is True,(label,name)
            shutil.copyfile(p,out/(label+'-'+name))
    # The existing-workbench screenshot contains synthetic fixture data only, not a new template UI.
    name='issue-templates-existing-mobile.png'
    if (root/name).exists(): shutil.copyfile(root/name,out/(label+'-'+name))
for file in base.iterdir():
    if file.is_file() and file.suffix in {'.log','.json','.mjs','.ps1','.py'}: shutil.copyfile(file,out/file.name)

hits=[]
patterns=[r'"access_token"\s*:\s*"[^"\s]{10,}"',r'"client_secret"\s*:\s*"[^"\s]{10,}"',r'(?i)SECRET_KEY\s*=\s*[a-z0-9]{16,}',r'(?i)Bearer\s+[a-f0-9]{40}(?![a-f0-9])',r'(?i)-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----']
for p in out.iterdir():
    if p.suffix=='.png': continue
    text=read(p)
    for pattern in patterns:
        if re.search(pattern,text): hits.append({'file':p.name,'pattern':pattern})
assert not hits,hits
dump(out/'integrity.json',{'frozenCommit':manifest['commit'],'sourceFilesUnchanged':len(manifest['files']),'oldEvidenceUnchanged':len(history),'credentialPatternHits':hits,'credentialScanIsNotUniversalProof':True,'scanDecodesOriginalUTF16Logs':True,'completedBusinessCount':94,'managementDeliveredWithinDocumentedBounds':True,'entireBComplete':False})
(out/'README.md').write_text('# Issue template/config lifecycle evidence\n\nFrozen source '+manifest['commit']+'. 21 new tests,369 related,3026 services; types/build/workbench4; eight final isolated native/OAuth chains. Ten real template-management OAuth groups:31 sequential accepted,one race winner,one applied-but-unknown;32 completed/one uncertain audit. Only one limited capability93->94; not complete F08 or all B.\n\nPre-audit snapshots/runs are development-only. The original 3385d90 unknown-delivery audit could record the old head; attempted-sha-red/green prove its fix before the final freeze. The first real lifecycle attempt applied a form but correctly returned503 due to the wrong candidate Markdown-field visibility expectation. The second passed core lifecycle/security but failed a stale-CSRF logout assertion. Both partial reports are retained, no compensating writes. The first failed fixture was restarted once for read-only diagnosis with a separate fixture-only owner PAT, not product OAuth evidence. Total12 separate work directories/13 native starts; all closed.\n\nOriginal build warning and wrapper/fingerprint stops are retained. Logs may be raw UTF16LE from Windows PowerShell and are not recoded. No SQLite/env/ini/tokens copied. Limited decoded-text secret scan is not general assurance. Raw SHA256SUMS and Git -text preserve bytes. Source817 and old evidence4265 unchanged. No push/main/deployment/production enablement.\n',encoding='utf-8')
(out/'SHA256SUMS').write_text(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.is_file() and p.name!='SHA256SUMS'),encoding='utf-8')
print(json.dumps({'archiveFiles':len(list(out.iterdir())),**json.loads(read(base/'summary.json'))},indent=2))
