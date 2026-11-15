from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/code-search-20261114';out=root/'docs/evidence/code-search-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==665 and source['testedSourceCommit']=='9a2dfda758e7110893a48c1b1110728339a04314'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==2306 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2306}
for name,total,passed in [('tests-red.log',44,3),('tests-first.log',44,43),('tests-second.log',59,59),('tests-review-red.log',2,0),('specialized-first.log',112,112),('specialized-final.log',112,112),('services-final.log',1548,1548)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
assert 'TS7034' in read(home/'types-first.log') and 'TS7005' in read(home/'types-first.log')
for name in ['types-second.log','types-third.log','types-fourth.log','types-final.log']:assert not read(home/name).strip()
assert 'built in' in read(home/'build-final.log') and '4 passed' in read(home/'browser-final.log')
runs=[]
for name,report,groups in [('native-first','code-search-native',3),('oauth-first','code-search-portal',8),('native-final','code-search-native',3),('oauth-final','code-search-portal',8),('legacy-comments','comment-search-portal',7),('legacy-fixed-tree','fixed-tree-portal-report',6)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);folder=root/'.runtime'/('phase2-isolated-'+instance);v=data(folder/(report+'.json'))
 assert v.get('completed',v.get('complete')) is True and len(v['checks'])==groups,(name,v.get('completed'),len(v['checks']))
 if report=='code-search-native':
  o=v['observations'];assert o['refsPreserved'] and o['foreignCommit']['status']==404 and o['hidden']['status']==404 and o['revoked']['status']==404 and o['archived']['status']==200 and len(o['snapshots'])==2
 if report=='code-search-portal':
  assert v['realOAuth'] and not v['mockedResponses'] and not v['seededBusinessRows'] and not v['errors'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert all(v['evidence'][k] for k in ['realReaderAndOwner','actualBranchAdvance','literalAndStrictHttp','realHiddenAndForeignDenied','actualArchivedRead','actualVisibilityChange','realCrossRepositoryRevocation','realLogoutAndRefs'])
  assert all(r['method']=='GET' for r in v['nativeApiRequests'])
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':True})
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==6
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']:shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
 if (folder/'report.json').exists():shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
summary={'baseline':'4171f56','planCommit':'0c6a1ca','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-code-search-20261114','date':'2026-11-14','sourceFiles':665,'sourceUnchanged':True,'historyFiles':2306,'historyUnchanged':True,'newTests':62,'initialTests':44,'initialPassesDueToAbsentRoute':3,'initialFailures':41,'addedDetachedIdentityTests':15,'addedReviewTests':3,'reviewReproducedProductFailures':2,'specialized':112,'services':1548,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newProductApis':1,'newProductNativeWrites':0,'newCapabilities':1,'capabilityCount':65,'newUi':False,'newScopes':False,'maxFixedResourceGets':120,'overallDeadline':False,'globalCodeIndex':'NOT_DELIVERED','symbolNavigation':'NOT_DELIVERED','blameProduct':'NOT_DELIVERED','nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'text credential patterns only; not a universal secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archive files:',len(list(out.iterdir())))
