from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/project-board-filters-20261114';out=root/'docs/evidence/project-board-filters-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==631 and source['testedSourceCommit']=='3ca2e1d2ea015fdeb400a293a9e03165e3d0ce42'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==1882 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':1882}
for name,total,passed in [('red.log',14,0),('first-green.log',14,14),('specialized-first.log',107,107),('specialized-2.log',16,16),('specialized-3.log',16,15),('specialized-4.log',109,109),('specialized-frozen.log',109,109),('services-first.log',1334,1334),('services-frozen.log',1336,1336)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
assert 'TS2345' in read(home/'types-first.log') and 'INVALID_DEMO_USER' in read(home/'specialized-3.log')
for n in ['types-2.log','types-3.log','types-4.log','types-5.log','types-frozen.log']:assert not read(home/n).strip()
assert 'built in' in read(home/'build-frozen.log') and '4 passed' in read(home/'browser-frozen.log')
runs=[]
for name,report,groups,complete in [('native-first','project-board-filter-native',0,False),('native-2','project-board-filter-native',3,True),('oauth-first','project-board-filter-portal',5,True),('native-frozen','project-board-filter-native',3,True),('oauth-frozen','project-board-filter-portal',5,True),('legacy-read','projects-read-portal',4,True),('legacy-placement','project-card-placement-portal',4,True)]:
 instance='1794646490688' if name=='native-first' else re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1)
 p=root/'.runtime'/('phase2-isolated-'+instance);v=data(p/(report+'.json'));assert v['completed']==complete and len(v['checks'])==groups,(name,v.get('completed'),len(v.get('checks',[])))
 if report=='project-board-filter-portal':
  assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert not v['productWrites'] and not v['evidence']['projectAuditRows']
  assert all(v['evidence'][x] for x in ['complete22','legacyShapePreserved','combinedAndEmpty','realEditsMovesAndSorts','finalWindowRevocationRejected','nonmatchingUnitDenied','refsPreserved','nativeQueriesNotDelegated'])
 if report=='project-board-filter-native' and complete:assert v['observations']['refsPreserved'] and v['observations']['revokedStatus']==404
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':complete})
assert 'UPSTREAM_UNAVAILABLE' in read(home/'native-first.log')
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for n in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']:shutil.copyfile(home/n,out/n)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 p=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(p/(run['report']+'.json'));shutil.copyfile(p/(run['report']+'.json'),out/(run['name']+'.json'))
 if run['completed']:shutil.copyfile(p/'report.json',out/(run['name']+'-harness.json'))
 else:shutil.copyfile(p/'log/gitea.log',out/(run['name']+'-gitea.log'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(p/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'5038d72','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-board-filters-20261114','date':'2026-11-14','sourceFiles':631,'sourceUnchanged':True,'historyFiles':1882,'historyUnchanged':True,'newTests':16,'specialized':109,'service':1336,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newFilterProductWrites':0,'newFilterProductAuditRows':0,'legacyPlacementIncludesExistingWrites':True,'newCapabilities':1,'capabilityCount':59,'newScopes':False,'newUi':False,'safeReview':'NO_GO','nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 if p.suffix=='.png':continue
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'text credential patterns, PNG excluded; not a universal secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archive files:',len(list(out.iterdir())))
