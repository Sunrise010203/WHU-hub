from pathlib import Path
import json, hashlib, re, shutil
root=Path.cwd(); home=root/'.runtime/b-completion/template-description-20261114'; out=root/'docs/evidence/template-description-20261114'
sha=lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes(); return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p): return json.loads(read(p))
source=data(home/'source-manifest.json'); assert len(source['files'])==651 and source['testedSourceCommit']=='f69eb0cbfa1cffb1edd8717016e62a5e4adcd9f1'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json'); assert len(history)==2197 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2197}
for name,total,passed in [('tests-red.log',12,2),('tests-red-corrected.log',12,2),('tests-first.log',57,57),('specialized-first.log',123,123),('specialized-second.log',124,124),('specialized-frozen.log',149,149),('services-frozen.log',1447,1447)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]: assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
assert 'TypeError' in read(home/'tests-red.log') and 'TypeError' not in read(home/'tests-red-corrected.log')
assert 'error TS2339' in read(home/'types-red.log')
for name in ['types-first.log','types-second.log','types-frozen.log']: assert not read(home/name).strip()
assert all('built in' in read(home/name) for name in ['build-first.log','build-frozen.log']) and '4 passed' in read(home/'browser-frozen.log')
assert '502 !== 200' in read(home/'oauth-red.log')
runs=[]
for name,report,groups in [('native-first','markdown-issue-apply-native',5),('oauth-red','markdown-issue-apply-portal',0),('oauth-first','markdown-issue-apply-portal',8),('native-frozen','markdown-issue-apply-native',5),('oauth-frozen','markdown-issue-apply-portal',8),('legacy-forms','issue-forms-portal',5),('legacy-metadata','template-metadata-portal',7),('legacy-config','issue-template-config-portal',6)]:
 instance='1794655276264' if name=='oauth-red' else re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1)
 folder=root/'.runtime'/('phase2-isolated-'+instance); v=data(folder/(report+'.json'))
 assert v['completed']==(name!='oauth-red') and len(v['checks'])==groups,(name,v.get('completed'),len(v.get('checks',[])))
 if report=='markdown-issue-apply-native':
  o=v['observations']; assert '\nSecond line\t' in o['template']['about'] and o['formTemplate']['about']=='First form line\nSecond form line'
  assert o['crlfFrontmatter']['labels'] is None and o['crlfFrontmatter']['content'].startswith('---\r\n')
 if report=='markdown-issue-apply-portal':
  assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  if name=='oauth-red': assert not v['productNativeWrites']
  else:
   e=v['evidence']; assert e['actualDescriptionChange'] and e['readMember'] and e['hintsNotApplied'] and e['realFixtureRevocationAfter201'] and e['noCompensation'] and e['preservedOriginalIssueAndRefs']
   assert e['multilineDescriptions']['form']=='First form line\nSecond form line' and e['crlfFrontmatterPreservedUnparsed']['content'].startswith('---\r\n') and e['crlfFrontmatterPreservedUnparsed']['labels']==[]
   assert len(v['productNativeWrites'])==4 and all(r['method']=='POST' and r['keys']==['body','title'] and r['status']==201 for r in v['productNativeWrites'])
   assert all(r['method'] in ['GET','HEAD'] or (r['method']=='POST' and r['path'].endswith('/issues')) for r in v['nativeApiRequests'])
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':v['completed']})
cleanup=data(home/'cleanup.json'); assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==8
out.mkdir(exist_ok=False)
for p in home.glob('*.log'): shutil.copyfile(p,out/p.name)
for name in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']: shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]: shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']); v=data(folder/(run['report']+'.json')); shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
 if (folder/'report.json').exists(): shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]): shutil.copyfile(folder/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'ff4f357','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-template-description-20261114','date':'2026-11-14','sourceFiles':651,'sourceUnchanged':True,'historyFiles':2197,'historyUnchanged':True,'newTests':13,'initialTests':12,'initialBehavioralFailuresAfterFixtureCorrection':10,'initialSafetyPasses':2,'additionalGreenMetadataRegression':1,'specialized':149,'service':1447,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newProductApis':0,'newProductNativeWrites':0,'existingMarkdownProductNativeWritesPerGreenOAuthRun':4,'newUi':False,'newScopes':False,'newCapabilities':0,'capabilityCount':63,'crlfFrontmatterSemanticSupport':'NOT_DELIVERED','templateSourceManagement':'NOT_DELIVERED','nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
