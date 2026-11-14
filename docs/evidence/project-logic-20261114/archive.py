from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/project-logic-20261114';out=root/'docs/evidence/project-logic-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==676 and source['testedSourceCommit']=='fb577e4e072f3f2d746d79df91cb805ba43949ca'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==2404 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2404}
for name,total,passed in [('tests-red.log',62,34),('tests-first.log',62,62),('specialized-first.log',258,258),('specialized-final.log',258,258),('services-final.log',1676,1676)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
assert 'TS2339' in read(home/'types-first.log')
for name in ['types-second.log','types-final.log']:assert not read(home/name).strip()
assert 'built in' in read(home/'build-final.log') and '4 passed' in read(home/'browser-final.log')
runs=[]
for name,report,groups in [('native-first','project-logic-native',3),('oauth-first','project-logic-portal',7),('native-final','project-logic-native',3),('oauth-final','project-logic-portal',7),('legacy-view','project-view-portal',7),('legacy-metadata','project-metadata-filter-portal',6),('legacy-filter','project-board-filter-portal',5)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);folder=root/'.runtime'/('phase2-isolated-'+instance);v=data(folder/(report+'.json'))
 assert v.get('completed',v.get('complete')) is True and len(v['checks'])==groups,(name,v.get('completed'),len(v['checks']))
 if report=='project-logic-native':assert v['observations']['refsPreserved'] and v['observations']['revokedStatus']==404 and len(v['observations']['cards'])==22
 if report=='project-logic-portal':
  assert v['realOAuth'] and not v['mockedResponses'] and not v['seededBusinessRows'] and not v['errors'] and not v['productWrites'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert all(v['evidence'][k] for k in ['realReadMember','oldViewShapePreserved','nestedLogicExclusionAndExistingSelectors','noExtraFixedReads','actualUnmatchedMetadataChangeRejected','finalUnmatchingUnitsDenied','actualLateRevocationRejected','strictHttpLogoutRefsPreserved'])
  assert v['evidence']['fixedGetsPerView']==66 and not v['evidence']['projectAuditRows'] and all(r['method']=='GET' for r in v['nativeApiRequests'])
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
summary={'baseline':'9f884b9','planCommit':'5f8be0d','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-logic-20261114','date':'2026-11-14','archivalVerifiedOn':'2026-11-15','sourceFiles':676,'sourceUnchanged':True,'historyFiles':2404,'historyUnchanged':True,'newTests':62,'initialTests':62,'initialUnknownQueryRejectionPasses':34,'initialFailures':28,'specializedAllProjects':258,'services':1676,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newProductApis':0,'extendedProductApis':1,'newProductNativeWrites':0,'newCapabilities':1,'capabilityCount':67,'newUi':False,'newScopes':False,'maxFixedResourceGets':448,'fixtureFixedGetsPerView':66,'expressionMaxUtf8Bytes':4096,'expressionMaxNodes':50,'expressionMaxDepth':6,'overallDeadline':False,'booleanFilters':'WHITELISTED_FIELDS_AND_OR_NOT','unplacedMembers':'NOT_DELIVERED','customFieldsSavedViews':'NOT_DELIVERED','crlfFrontmatterSemantics':'NOT_DELIVERED','nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
