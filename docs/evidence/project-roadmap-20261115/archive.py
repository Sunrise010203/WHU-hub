from pathlib import Path
import hashlib,json,re,shutil,subprocess
root=Path.cwd(); home=root/'.runtime/b-completion/project-roadmap-20261115'; out=root/'docs/evidence/project-roadmap-20261115'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
    b=p.read_bytes(); return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json'); assert len(source['files'])==715 and all(sha(root/r['file'])==r['sha256'] for r in source['files'])
old=data(home/'pre-harness-fix-source-manifest.json'); oldmap={r['file']:r['sha256'] for r in old['files']}
assert [r['file'] for r in source['files'] if r['sha256']!=oldmap[r['file']]]==['scripts/verify-project-roadmap-portal.ts']
history=data(home/'history-before.json'); assert len(history)==2771 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
for name,total,passed in [('tests-red.log',34,1),('tests-first.log',34,32),('tests-second.log',34,33),('tests-third.log',34,34),('tests-review.log',37,37),('services-final.log',2043,2043),('projects-final.log',639,639)]:
    for kind,n in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(n)+r'\b',read(home/name)),(name,kind)
assert all(not read(p).strip() for p in home.glob('types-*.log'))
assert '"validCsrfPostStatus":404' in read(home/'http-smoke.log')
assert 'built in' in read(home/'build-final.log') and '4 passed' in read(home/'browser-final.log')
runs=[]
for name,report,n in [('oauth-final','project-roadmap-portal',7),('legacy-iterations','project-iterations-portal',9),('legacy-membership','project-membership-portal',7),('legacy-fields','project-custom-fields-portal',9),('legacy-mixed','project-combined-filters-portal',7),('legacy-saved','project-saved-views-portal',7),('legacy-multi','project-multi-select-portal',9)]:
    instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1); folder=root/'.runtime'/('phase2-isolated-'+instance); v=data(folder/(report+'.json'))
    assert v['completed'] and len(v['checks'])==n and not v.get('errors'),name
    runs.append({'name':name,'report':report,'instance':instance,'checks':n,'completed':True})
new=data(root/'.runtime'/('phase2-isolated-'+runs[0]['instance'])/'project-roadmap-portal.json')
assert new['realOAuth'] and not new['mockedResponses'] and not new['seededBusinessRows'] and new['exactScopes']==['write:user','write:repository','write:issue','read:organization']
assert all(r['method']=='GET' for r in new['nativeRequests'])
assert all(new['evidence'][k] for k in ['realReadMember','persistedDateAndIterationValues','completeNativeOracle','independentUtcOracle','allScales','mixedAndSort','liveRescheduleAndArchive','partialDatesExplicit','zeroMatchCannotHideBadRange','crossProjectIsolation','dormantDates','actualFieldRevisionConflict','actualMembershipConflict','finalBothUnits','actualLateRevoke','strictHttp','flagOffOldViewReadable','restartLiveDates','refsPreserved'])
assert new['evidence']['fixedResourceGets']==118 and not new['evidence']['nativeUnassignedFixtureCreated']
cleanup=data(home/'cleanup.json'); assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==9
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','cleanup.ps1','cleanup.json','regression-findings.json','source-manifest.json','pre-harness-fix-source-manifest.json','history-before.json','browser-tests.json','fingerprint.mjs','http-smoke.ts']:shutil.copyfile(home/name,out/name)
for run in runs:
    folder=root/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
for instance,name in [('1794716179069','oauth-first-failed'),('1794716411754','oauth-alias-oracle-failed')]:
    p=root/'.runtime'/('phase2-isolated-'+instance)/'project-roadmap-portal.json';v=data(p);assert not v['completed'] and len(v['checks'])==0;shutil.copyfile(p,out/(name+'.json'))
summary={'baseline':'4917ee9','planCommit':'5e0ffe1','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-roadmap-20261115','sourceFiles':715,'sourceUnchanged':True,'historyFiles':2771,'historyRawBytesUnchanged':True,'date':'2026-11-15','newTests':37,'services':2043,'allProjectsAndColumns':639,'typesAndBuild':'PASS','workbenchBrowser':4,'supplementalValidCsrfPostStatus':404,'realOAuthRuns':runs,'failedOAuthRunsPreserved':2,'firstFailureSessionHeadersRedacted':True,'newCapabilities':1,'capabilityCount':74,'newProductNativeWrites':0,'newScopes':False,'newDatabase':False,'newUi':False,'completeMemberFixedResourceGets':118,'worstCompleteMemberFixedResourceGets':752,'authorizationExtra':True,'roadmapCombinedBudgetBytes':262144,'windowMaxDays':366,'scales':['day','week','month'],'dateSemantics':'UTC_START_INCLUSIVE_END_EXCLUSIVE','actualNativeUnplacedStateAcceptance':False,'noOverallDeadline':True,'noAtomicReadOrRevoke':True,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','automaticRecurrence':'NOT_DELIVERED','burndown':'NOT_DELIVERED','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
    for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
        if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'Text credential-pattern scan, not a universal secrecy guarantee. Disposable first-failure session headers explicitly redacted; raw log private in ignored runtime only.'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archived files:',len(list(out.iterdir())))
