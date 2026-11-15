from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/project-portfolio-20261115';out=root/'docs/evidence/project-portfolio-20261115';sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');history=data(home/'history.json')
assert len(source['files'])==732 and all(sha(root/r['file'])==r['sha256'] for r in source['files'])
assert len(history)==3039 and all(sha(root/r['file'])==r['sha256'] for r in history)
assert (home/'browser-original.json').read_bytes()==(root/'docs/evidence/browser-tests.json').read_bytes()
for name,total,passed in [('unit-red.log',39,1),('unit-first.log',39,38),('unit-expanded.log',48,47),('unit-green.log',48,48),('unit-final.log',54,54),('unit-frozen.log',54,54),('service.log',2242,2242),('projects.log',838,838)]:
 for kind,n in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(n)+r'\b',read(home/name)),(name,kind)
assert not read(home/'types-frozen.log').strip()
assert 'built in' in read(home/'build.log') and '4 passed' in read(home/'browser.log')
runs=data(home/'runs.json');failed=data(home/'failed-runs.json');assert len(runs)==10 and len(failed)==1
for run in runs:
 v=data(root/'.runtime'/('phase2-isolated-'+run['instance'])/(run['report']+'.json'))
 assert v['completed'] and len(v['checks'])==run['checks'] and not v.get('errors'),run['name']
for run in failed:
 v=data(root/'.runtime'/('phase2-isolated-'+run['instance'])/(run['report']+'.json'))
 assert not v['completed'] and len(v['checks'])==run['checks']
new=data(root/'.runtime'/('phase2-isolated-'+runs[0]['instance'])/'project-portfolio-portal.json')
assert new['realOAuth'] and not new['mockedResponses'] and not new['seededBusinessRows'] and new['exactScopes']==['write:user','write:repository','write:issue','read:organization']
assert all(r['method']=='GET' for r in new['nativeRequests'])
for key in ['liveThreeProjectsTwoRepos','duplicateIssueKept','threeSources','allUtcScales','realReadActor','explicitStableFieldMapping','liveNativeCustomMixedFilters','readsNoSqlChange','allTargetsPreauthorized','zeroMatchBadDatesRejected','strictTargetInput','actualLaterRepoSchemaChange','actualLaterRepoNativeTitleChange','actualLaterRepoMembershipChange','actualSecondRoundSqlChange','actualFinalSqlProof','actualFinalEarlierRevoke','actualFinalEarlierUnit','strictHttp','flagOffIndependent','restartValuesPreserved','refsPreserved']:assert new['evidence'][key],key
assert new['evidence']['productNativeWrites']==0 and not new['productionCapacityAccepted']
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==11
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','cleanup.ps1','cleanup.json','source-manifest.json','source-manifest-initial.json','history.json','browser-current.json','fingerprint.mjs','update-docs.py','runs.json','failed-runs.json','legacy.ps1','new-oauth-metrics.json']:shutil.copyfile(home/name,out/name)
for run in runs+failed:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
 if (folder/'report.json').exists():shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
summary={'date':'2026-11-15','baseline':'fcc43da','planCommit':'9e7100c','initialProductSourceCommit':'8e4443d','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-portfolio-20261115','sourceFiles':732,'sourceUnchanged':True,'historyFiles':3039,'historyRawBytesUnchanged':True,'newTests':54,'services':2242,'allProjectsAndColumns':838,'typesAndBuild':'PASS','workbenchBrowser':4,'realOAuthRuns':runs,'retainedFailedOAuthRuns':failed,'newCapabilities':1,'capabilityCount':79,'newProductNativeWrites':0,'newScopes':False,'newDatabase':False,'newUi':False,'explicitMaxProjects':5,'completeMaxMembershipRelationships':100,'completeMaxJsonBytes':262144,'readsNoSqlChange':True,'globalNativeAtomicity':False,'nativeAbaOrFinalObservationWindowSolved':False,'synchronousFinalLocalSqlRevisionProofs':True,'noOverallDeadline':True,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False,'newOAuthObservedNativeRequests':len(new['nativeRequests']),'findings':['Initial39:1pass38fail; one absent404 denial sample happened to match before implementation.','First38/39: anonymous POST existing CSRF rejection403, corrected fixture to verify anonymous valid-CSRF401. Product guard unchanged.','Expanded47/48: illegal cross-Project placed-member fixture correctly rejected before capacity; corrected to legal unplaced101st relationship. First tsc explicit entries types fixed.','First real OAuth5groups then failed stale post-logout CSRF expected401 but correct403. Preserved failed instance. Harness now checks stale403 then refreshed anonymous401. No product changes. Refroze and reran full verification.','Legacy orchestration startup hit read-only PowerShell HOME before spawning a test. Renamed ignored local helper variable to batch; no source or product change.']}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'Text credential-pattern scan, not universal secrecy guarantee. No real .env, generated secrets, business DB, session headers or credentials archived.'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archived files:',len(list(out.iterdir())))
