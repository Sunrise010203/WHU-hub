from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/project-view-20261114';out=root/'docs/evidence/project-view-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==671 and source['testedSourceCommit']=='5f5f9837180dfa544213a25ad262e636de8e8e67'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==2351 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2351}
for name,total,passed in [('tests-red.log',60,2),('tests-first.log',60,59),('tests-second.log',63,63),('specialized-first.log',122,122),('specialized-final.log',122,122),('specialized-all-projects.log',196,196),('services-final.log',1614,1614)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
assert 'TS7023' in read(home/'types-first.log')
for name in ['types-second.log','types-third.log','types-fourth.log','types-final.log']:assert not read(home/name).strip()
assert 'built in' in read(home/'build-final.log') and '4 passed' in read(home/'browser-final.log')
runs=[]
for name,report,groups in [('native-first','project-view-native',3),('oauth-first','project-view-portal',7),('native-final','project-view-native',3),('oauth-final','project-view-portal',7),('legacy-metadata','project-metadata-filter-portal',6),('legacy-filter','project-board-filter-portal',5),('legacy-placement','project-card-placement-portal',4)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);folder=root/'.runtime'/('phase2-isolated-'+instance);v=data(folder/(report+'.json'))
 assert v.get('completed',v.get('complete')) is True and len(v['checks'])==groups,(name,v.get('completed'),len(v['checks']))
 if report=='project-view-native':assert v['observations']['refsPreserved'] and v['observations']['revokedStatus']==404 and len(v['observations']['cards'])==22
 if report=='project-view-portal':
  assert v['realOAuth'] and not v['mockedResponses'] and not v['seededBusinessRows'] and not v['errors'] and not v['productWrites'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert all(v['evidence'][k] for k in ['realReadMember','nativeFriendlyProjection','legacyShapePreserved','multiAnyAllNoneAnd','globalSort','noExtraFixedReads','actualFriendlyEditRejected','finalUnmatchedUnitsDenied','actualLateRevocationRejected','strictHttp','refsPreserved','noPersonalDirectoryReads'])
  assert v['evidence']['fixedGetsPerBoard']==66 and not v['evidence']['projectAuditRows'] and all(r['method']=='GET' for r in v['nativeApiRequests'])
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':True})
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==7
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):
 if p.name!='archive-result.log':shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']:shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(folder/(run['report']+'.json'));shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
 if (folder/'report.json').exists():shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(folder/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'bf5c13b','planCommit':'2951b99','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-view-20261114','date':'2026-11-14','sourceFiles':671,'sourceUnchanged':True,'historyFiles':2351,'historyUnchanged':True,'newTests':66,'initialTests':60,'initialCompatibilityPasses':1,'initialPassesDueToAbsentRoute':1,'initialFailures':58,'addedIndependentFinalUnitTests':3,'addedMaximumAndGrantTests':3,'specializedReadPaths':122,'specializedAllProjects':196,'services':1614,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newProductApis':1,'newProductNativeWrites':0,'newCapabilities':1,'capabilityCount':66,'newUi':False,'newScopes':False,'maxFixedResourceGets':448,'fixtureFixedGetsPerView':66,'overallDeadline':False,'arbitraryBooleanFilters':'NOT_DELIVERED','unplacedMembers':'NOT_DELIVERED','customFieldsSavedViews':'NOT_DELIVERED','nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 if p.suffix=='.png':continue
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'text credential patterns only; binary screenshots excluded; not a universal secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archive files:',len(list(out.iterdir())))
