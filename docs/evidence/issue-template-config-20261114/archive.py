from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/issue-template-config-20261114';out=root/'docs/evidence/issue-template-config-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==645 and source['testedSourceCommit']=='e82cee30902f8b3525add10a979ef0142b5691bd'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==2064 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2064}
for name,total,passed in [('tests-red.log',19,0),('tests-first.log',19,16),('tests-second.log',32,31),('tests-green.log',32,32),('tests-diagnostic-red.log',1,0),('specialized-first.log',85,85),('specialized-frozen.log',136,136),('specialized-second.log',136,136),('services-frozen.log',1395,1395),('services-final.log',1395,1395)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
assert 'TS2339' in read(home/'types-first.log') and 'TS2353' in read(home/'types-first.log')
for name in ['types-second.log','types-third.log','types-fourth.log','types-frozen.log','types-final.log']:assert not read(home/name).strip()
assert all('built in' in read(home/name) for name in ['build-first.log','build-frozen.log','build-final.log'])
assert all('4 passed' in read(home/name) for name in ['browser-frozen.log','browser-final.log'])
runs=[]
for name,report,groups in [('native-first','issue-template-config-native',3),('native-chooser','issue-template-config-native',3),('oauth-first','issue-template-config-portal',6),('native-frozen','issue-template-config-native',3),('oauth-frozen','issue-template-config-portal',6),('legacy-templates','issue-templates-portal',4),('legacy-forms','issue-forms-portal',5),('legacy-presentation','issue-form-presentation-portal',7),('native-final','issue-template-config-native',3),('oauth-final','issue-template-config-portal',6),('legacy-templates-final','issue-templates-portal',4),('legacy-forms-final','issue-forms-portal',5),('legacy-presentation-final','issue-form-presentation-portal',7)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);p=root/'.runtime'/('phase2-isolated-'+instance);v=data(p/(report+'.json'));assert v['completed'] and len(v['checks'])==groups,(name,v.get('completed'),len(v.get('checks',[])))
 if report=='issue-template-config-native':
  o=v['observations'];assert o['refsPreserved'] and o['revoked']['config']['status']==404 and o['revoked']['validation']['status']==404
  assert o['missing']['config']['data']=={'blank_issues_enabled':True,'contact_links':[]} and o['apiDespiteBlankFalse']['id']>0
  assert not o['variants']['broken']['validation']['data']['valid'] and not o['variants']['type']['validation']['data']['valid']
  assert o['variants']['badLink']['validation']['data']['valid'] and o['variants']['unknown']['validation']['data']['valid']
  if name!='native-first':assert any(l['href']=='https://example.invalid/help?source=fixture#contact' for l in o['nativeChooser']['links']) and all('template=' in l['href'] for l in o['nativeChooser']['links'] if '/issues/new' in l['href'])
 if report=='issue-template-config-portal':
  assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization'] and not v['productWrites']
  e=v['evidence'];assert all(e[k] for k in ['oldReadsCompatible','badSourceAndLinkRejected','realSourceChangeRejected','actualLateAuthorityChanges','productReadOnly','refsAndIssueSetPreservedExceptFixtureEdits'])
  assert all(r['method'] in ['GET','HEAD'] for r in v['nativeApiRequests'])
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':True,'finalSourceRun':name.endswith('-final')})
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==13
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','source-manifest.json','source-manifest-v1.json','fingerprint.mjs','evidence.mjs','cleanup.json','browser-tests-v1.json','index-red.log']:shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 p=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(p/(run['report']+'.json'));shutil.copyfile(p/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(p/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(p/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'0a91fa7','testedSourceCommit':source['testedSourceCommit'],'initialSourceCommit':'b956b144f339be49a7c5b7b1a5e118de433c0e66','branch':'codex/b-issue-template-config-20261114','date':'2026-11-14','sourceFiles':645,'sourceUnchanged':True,'historyFiles':2064,'historyUnchanged':True,'newTests':32,'initialRedTests':19,'initialRedFailures':19,'additionalDiagnosticRedTests':1,'specialized':136,'service':1395,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'nativeFirstChooserFilterOmittedContact':True,'correctedChooserVerified':True,'nativeInvalidConfigFallsBack':True,'nativeValidationDoesNotRejectUnsafeUrlsOrUnknownSourceFields':True,'blankDisabledIsNotAuthorization':True,'newConfigOAuthProductWrites':0,'oldPresentationEachRunProductWrites':4,'newUi':False,'newScopes':False,'newCapabilities':1,'capabilityCount':62,'nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
