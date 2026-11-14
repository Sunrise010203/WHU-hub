from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/issue-form-presentation-20261114';out=root/'docs/evidence/issue-form-presentation-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==639 and source['testedSourceCommit']=='bbcbb7c2949948aae7dfd037a17f35b0d2092487'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==2014 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2014}
for name,total,passed in [('red.log',14,2),('green-first.log',14,14),('specialized-first.log',104,104),('specialized-frozen.log',104,104),('services-frozen.log',1363,1363)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
assert 'TS2339' in read(home/'types-first.log') and 'TS7006' in read(home/'types-first.log')
for name in ['types-2.log','types-3.log','types-frozen.log']:assert not read(home/name).strip()
assert all('built in' in read(home/name) for name in ['build-first.log','build-frozen.log']) and '4 passed' in read(home/'browser-frozen.log')
runs=[]
for name,report,groups in [('native-first','issue-form-presentation-native',3),('native-ui','issue-form-presentation-native',3),('oauth-first','issue-form-presentation-portal',7),('native-frozen','issue-form-presentation-native',3),('oauth-frozen','issue-form-presentation-portal',7),('legacy-forms','issue-forms-portal',5),('legacy-submit','issue-form-submit-portal',5),('legacy-metadata','template-metadata-portal',7)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);p=root/'.runtime'/('phase2-isolated-'+instance);v=data(p/(report+'.json'));assert v['completed'] and len(v['checks'])==groups,(name,v.get('completed'),len(v.get('checks',[])))
 if report=='issue-form-presentation-native':
  o=v['observations'];assert o['refsPreserved'] and o['revoked']['status']==404
  if name!='native-first':assert any(t['name']=='form-field-details' for t in o['nativeUi']['textareas'])
  if name=='native-frozen':
   assert o['nativeUi']['status']==200 and all(any(any(i['name']=='form-field-'+field and i['value']==value for i in d['inputs']) for d in o['nativeUi']['dropdowns']) for field,value in [('severity','1'),('platforms','0')])
   assert all(r=={'status':200,'data':None} for r in o['variantCatalogs'].values())
 if report=='issue-form-presentation-portal':
  assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  e=v['evidence'];assert all(e[k] for k in ['actualReadMember','matchingBodiesAndMetadata','noImplicitDefaults','realSourceEdit','realPermissionChanges','noRetryOrCompensation','refsPreservedExceptFixtureEdit'])
  assert len(v['productWrites'])==4 and all(r['status']==201 and r['method']=='POST' for r in v['productWrites']) and len(e['uncertainIssues'])==2 and len(e['successOnlyAudit'])==2
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':True})
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']:shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 p=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(p/(run['report']+'.json'));shutil.copyfile(p/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(p/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(p/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'d11f367','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-issue-form-presentation-20261114','date':'2026-11-14','sourceFiles':639,'sourceUnchanged':True,'historyFiles':2014,'historyUnchanged':True,'newTests':14,'redTestsFailed':12,'redAlreadyPassed':2,'specialized':104,'service':1363,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'nativeFirstUiWasPlainForm':True,'nativeCorrectedUiVerified':True,'nativeInvalidDefaultsDiscardedAsNull':True,'newFrozenOAuthWrites':4,'newFrozenOAuthSuccesses':2,'newFrozenOAuthUncertain':2,'mobileScreenshotScope':'existing loading shell reachability only, not settled repository or new form UI acceptance','newCapabilities':1,'capabilityCount':61,'newScopes':False,'newUi':False,'nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 if p.suffix=='.png':continue
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'text credential patterns only, PNG excluded; not a universal secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archive files:',len(list(out.iterdir())))
