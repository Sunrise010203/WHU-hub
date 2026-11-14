from pathlib import Path
import json, hashlib, re, shutil
root=Path.cwd(); home=root/'.runtime/b-completion/issue-batch-20261114'; out=root/'docs/evidence/issue-batch-20261114'
sha=lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes(); return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p): return json.loads(read(p))
source=data(home/'source-manifest.json'); assert len(source['files'])==658 and source['testedSourceCommit']=='c0446d99f45eb517b3b444d93055f1c64db84b73'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
assert data(home/'source-manifest-initial.json')['testedSourceCommit']=='ddfc648a32b7cabe85e5fafdd5a0b963b76b1b5a'
history=data(home/'evidence/before.json'); assert len(history)==2246 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2246}
counts=[('tests-red.log',22,0),('tests-first.log',22,22),('tests-second.log',25,25),('tests-third.log',38,38),('tests-context-red.log',1,0),('tests-fourth.log',55,55),('specialized-first.log',126,126),('specialized-second.log',127,127),('services-frozen.log',1470,1469),('services-final.log',1486,1486)]
for name,total,passed in counts:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]: assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
assert 'issue-form-submit.test.ts' in read(home/'services-frozen.log')
for p in home.glob('types-*.log'): assert not read(p).strip(),p.name
assert all('built in' in read(home/name) for name in ['build-first.log','build-final.log'])
assert '4 passed' in read(home/'browser-final.log')
runs=[]
specs=[('native-first','1794656387208','issue-batch-native',3,True),('oauth-first','1794656998055','issue-batch-portal',1,False),('oauth-second','1794657069720','issue-batch-portal',8,True),('native-second','1794657173578','issue-batch-native',3,True),('native-final','1794657669614','issue-batch-native',3,True),('oauth-final','1794657695200','issue-batch-portal',9,True),('legacy-content','1794657746506','issue-content-portal',7,True),('legacy-metadata','1794657788541','template-metadata-portal',7,True)]
for name,instance,report,groups,completed in specs:
 if completed: assert instance in read(home/(name+'.log')),name
 folder=root/'.runtime'/('phase2-isolated-'+instance); v=data(folder/(report+'.json'))
 assert v['completed']==completed and len(v['checks'])==groups,(name,v['completed'],len(v['checks']))
 if report=='issue-batch-native':
  assert len(v['observations']['mutations'])==16 and len({m['kind'] for m in v['observations']['mutations']})==8
  assert [v['observations'][key]['status'] for key in ['archived','disabled','revoked']]==[423,403,404]
  if name!='native-first': assert v['observations']['pullAlias']['pull_request'] is not None
 if report=='issue-batch-portal':
  assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  if completed:
   e=v['evidence']; assert all(e[k] for k in ['realReadDenied','allVariantsApplied','realNoopAndStrictHttp','realConcurrentEdit','actualUnitAndArchive','unselectedAndRefsPreserved'])
   assert len(e['operations'])==8 and len(v['productNativeWrites'])==20 and len(e['idOnlyAudit'])==58
   for i in [1,2]:
    r=e['realRevocationAfterWrite'+str(i)]; assert r['productWrites']==i and r['nativeStatuses']==[201]*i and r['noCompensation'] and r['stored']==(['closed','open'] if i==1 else ['closed','closed'])
   if name=='oauth-final': assert e['realPullAliasDenied'] and e['actualVisibilityChange']
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':completed})
cleanup=data(home/'cleanup.json'); assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==8
out.mkdir(exist_ok=False)
for p in home.glob('*.log'): shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','source-manifest.json','source-manifest-initial.json','fingerprint.mjs','evidence.mjs','cleanup.json']: shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]: shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']); v=data(folder/(run['report']+'.json')); shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
 if (folder/'report.json').exists(): shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]): shutil.copyfile(folder/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'87ac8e8','initialSourceCommit':'ddfc648a32b7cabe85e5fafdd5a0b963b76b1b5a','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-issue-batch-20261114','date':'2026-11-14','sourceFiles':658,'sourceUnchanged':True,'historyFiles':2246,'historyUnchanged':True,'newTests':39,'initialRedTests':22,'additionalGreenTests':16,'separateContextRedTest':1,'specialized':127,'service':1486,'initialServiceAttempt':{'tests':1470,'pass':1469,'fail':1,'rootCause':'UNPROVEN','failedChildFile':'server/issue-form-submit.test.ts'},'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newProductApis':2,'productNativeWritesPerCompletedBatchOAuthRun':20,'writesInSuccessfulBatchRequests':17,'writesInUncertainBatchRequests':3,'idOnlyAuditsPerCompletedBatchOAuthRun':58,'newUi':False,'newScopes':False,'newCapabilities':1,'capabilityCount':64,'nonAtomic':True,'cas':False,'durableIdempotency':False,'productionCapacityAcceptance':'PENDING','nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 if p.suffix=='.png': continue
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)): findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'text credential patterns only, PNG excluded; not a universal secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary)); print('Archive files:',len(list(out.iterdir())))
