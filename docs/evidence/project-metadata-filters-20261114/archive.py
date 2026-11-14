from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/project-metadata-filters-20261114';out=root/'docs/evidence/project-metadata-filters-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==635 and source['testedSourceCommit']=='7e89124b291237ed69301ac21a3006bdc6c5c95d'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==1936 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':1936}
for name,total,passed in [('red.log',13,1),('green-first.log',40,40),('specialized-first.log',122,122),('specialized-frozen.log',122,122),('services-frozen.log',1349,1349)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
for n in ['types-first.log','types-2.log','types-frozen.log']:assert not read(home/n).strip()
assert 'built in' in read(home/'build-frozen.log') and '4 passed' in read(home/'browser-frozen.log')
runs=[]
for name,report,groups in [('native-first','project-metadata-filter-native',3),('oauth-first','project-metadata-filter-portal',6),('native-frozen','project-metadata-filter-native',3),('oauth-frozen','project-metadata-filter-portal',6),('legacy-filter','project-board-filter-portal',5),('legacy-read','projects-read-portal',4),('legacy-placement','project-card-placement-portal',4)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);p=root/'.runtime'/('phase2-isolated-'+instance);v=data(p/(report+'.json'));assert v['completed'] and len(v['checks'])==groups,(name,v.get('completed'),len(v.get('checks',[])))
 if report=='project-metadata-filter-portal':
  assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert not v['productWrites'] and not v['evidence']['projectAuditRows'] and v['evidence']['fixedGetsPerBoard']==66
  assert all(v['evidence'][x] for x in ['realReadMember','realPluralAssignees','legacyShapePreserved','andNoneUnknown','noExtraFixedReads','midWindowEditRejected','nonmatchingUnitsDenied','lastWindowRevocationRejected','refsPreserved'])
 if report=='project-metadata-filter-native':
  assert v['observations']['refsPreserved'] and v['observations']['revokedStatus']==404 and v['observations']['multipleAssignees']['status']==201
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':True})
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for n in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']:shutil.copyfile(home/n,out/n)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 p=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(p/(run['report']+'.json'));shutil.copyfile(p/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(p/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(p/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'42867e2','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-metadata-filters-20261114','date':'2026-11-14','sourceFiles':635,'sourceUnchanged':True,'historyFiles':1936,'historyUnchanged':True,'newTests':13,'redTestsFailed':12,'specialized':122,'service':1349,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'fixedGetsPer22Cards':66,'additionalFixedGets':0,'newFilterProductWrites':0,'newFilterProductAuditRows':0,'legacyPlacementProductWrites':4,'newCapabilities':1,'capabilityCount':60,'newScopes':False,'newUi':False,'safeReview':'NO_GO','nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
