from pathlib import Path
import hashlib, json, re, shutil, subprocess
base=Path('.runtime/b-completion/issue-template-sources-20261116')
out=Path('docs/evidence/issue-template-sources-20261116')
assert 'Frozen regression complete' in (base/'regression.log').read_text(encoding='utf-8')
assert not out.exists(), 'Never overwrite prior evidence'
out.mkdir()
runs=[]
for label in ['native-initial','oauth-initial','native-final','oauth-final','legacy-templates','legacy-config','legacy-crlf']:
    log=(base/(label+'.log')).read_text(encoding='utf-8')
    matches=re.findall(r'(C:\\[^\r\n]+phase2-isolated-\d+)\\report.json',log)
    assert matches, label
    root=Path(matches[-1]); report=json.loads((root/'report.json').read_text(encoding='utf-8'))
    runs.append({'label':label,'work':str(root),'scope':report['scope'],'passed':report['passed']})
    shutil.copyfile(root/'report.json',out/(label+'-harness.json'))
    for file in ['issue-template-sources-native.json','issue-template-sources-portal.json','issue-templates-portal.json','issue-template-config-portal.json','template-metadata-portal.json']:
        if (root/file).exists():
            d=json.loads((root/file).read_text(encoding='utf-8')); assert d.get('completed') is True, (label,file)
            shutil.copyfile(root/file,out/(label+'-'+file))
(base/'runs.json').write_text(json.dumps(runs,ensure_ascii=True,indent=2),encoding='utf-8')
assert len({r['work'] for r in runs})==7
# No service is stopped here: the harness owns and closes its own child. Inspect only these exact work paths.
ps="$targets=@("+','.join("'"+r['work'].replace("'","''")+"'" for r in runs)+"); $matches=@(); foreach($p in (Get-CimInstance Win32_Process | Where-Object {$_.Name -like 'gitea*'})){foreach($w in $targets){if($p.CommandLine -and $p.CommandLine.Contains($w)){$matches+=@{pid=$p.ProcessId;work=$w}}}}; ConvertTo-Json -InputObject @($matches) -Compress"
raw=subprocess.check_output(['powershell','-NoProfile','-Command',ps],text=True).strip(); alive=json.loads(raw or '[]'); assert not alive, alive
ports=json.loads(subprocess.check_output(['powershell','-NoProfile','-Command',"ConvertTo-Json -InputObject @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object {$_.LocalPort -in @(4580,4480,4288)} | Select-Object LocalPort,OwningProcess) -Compress"],text=True).strip() or '[]')
# Do not stop unrelated listeners. These test ports are expected idle after harness and browser shutdown.
assert not ports, ports
(base/'cleanup.json').write_text(json.dumps({'isolatedInstances':len(runs),'matchingProcesses':alive,'testListeners':ports,'stoppedOthers':False},indent=2),encoding='utf-8')
for file in base.iterdir():
    if file.suffix in {'.log','.json','.mjs','.ps1','.py'}: shutil.copyfile(file,out/file.name)
manifest=json.loads((base/'source-manifest.json').read_text(encoding='utf-8'))
for row in manifest['files']: assert hashlib.sha256(Path(row['file']).read_bytes()).hexdigest()==row['sha256'],row['file']
history=json.loads((base/'history.json').read_text(encoding='utf-8'))
for row in history: assert hashlib.sha256(Path(row['file']).read_bytes()).hexdigest()==row['sha256'],row['file']
# Only text evidence is copied; source text fixture URLs/data are not executed.
hits=[]
patterns=[rb'"access_token"\s*:\s*"[^"\s]{10,}"',rb'"client_secret"\s*:\s*"[^"\s]{10,}"',rb'(?i)SECRET_KEY\s*=\s*[a-z0-9]{16,}',rb'(?i)Bearer\s+[a-f0-9]{40}(?![a-f0-9])',rb'(?i)-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----']
for p in out.iterdir():
    for pattern in patterns:
        if re.search(pattern,p.read_bytes()): hits.append({'file':p.name,'pattern':pattern.decode('ascii')})
assert not hits,hits
(out/'integrity.json').write_text(json.dumps({'frozenCommit':manifest['commit'],'sourceFilesUnchanged':len(manifest['files']),'oldEvidenceUnchanged':len(history),'credentialPatternHits':hits,'credentialScanIsNotUniversalProof':True,'completedBusinessCount':93,'managementDelivered':False},indent=2),encoding='utf-8')
(out/'README.md').write_text('# Issue template source-proof evidence\n\nFrozen source: '+manifest['commit']+'. 25 new tests; 310 related; 3005 services; types/build and existing workbench4. Five frozen native/OAuth chains. Initial development runs and all RED/type/fixture diagnostics are retained separately.\n\nSource proof is a prerequisite, not CRUD/config management. Count stays93; no push/main/production. Fixture-only source changes and CAS probes are not product writes. Native current28.2.0, public upstream1.24.6 reading was advisory only.\n\nNo databases/env/ini/credentials are copied. Token-pattern text scan is limited, not general assurance. SHA256SUMS and Git -text protect raw archived bytes; original evidence preserved.\n',encoding='utf-8')
(out/'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.is_file() and p.name!='SHA256SUMS'),encoding='utf-8')
print(json.dumps({'files':len(list(out.iterdir())),'runs':len(runs),'sourceCommit':manifest['commit'],'sourceFiles':len(manifest['files']),'history':len(history)},indent=2))
