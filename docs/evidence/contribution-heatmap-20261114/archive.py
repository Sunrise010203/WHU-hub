from pathlib import Path
import json, hashlib, re, shutil, subprocess
root=Path.cwd(); home=root/'.runtime/b-completion/contribution-heatmap-20261114'; out=root/'docs/evidence/contribution-heatmap-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes(); return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p): return json.loads(read(p))
source=data(home/'source-manifest.json'); assert len(source['files'])==636 and source['testedSourceCommit']=='b72dcdc8fd289d61c371a11be5a231bf3e2cbdf4'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
assert not subprocess.check_output(['git','diff','a4b760f','HEAD','--','server','shared','src','ops','tests','.env.example','package.json','package-lock.json'])
history=data(home/'evidence/before.json'); assert len(history)==1984 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':1984}
for kind,count in [('tests',1349),('pass',1349),('fail',0)]: assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/'services-frozen.log'))
for name in ['types-first.log','types-2.log','types-frozen.log']: assert not read(home/name).strip()
assert 'built in' in read(home/'build-frozen.log') and '4 passed' in read(home/'browser-frozen.log')
runs=[]
for name,report,groups in [('native-first','contribution-heatmap-native',4),('native-asserted','contribution-heatmap-native',5),('native-frozen','contribution-heatmap-native',5),('legacy-activity','public-activity-portal',6)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1); p=root/'.runtime'/('phase2-isolated-'+instance); v=data(p/(report+'.json')); assert v['completed'] and len(v['checks'])==groups
 if report=='contribution-heatmap-native':
  assert v['scope']=='NATIVE_GATE_ONLY' and not v['realOAuth'] and not v['productEnabled']; o=v['observations']; assert o['refsBefore']==o['refsAfter']
  if name!='native-first':
   assert v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
   assert o['decision']['publicContributionWrapper']=='NO_GO' and not o['decision']['alternativeRoutesExhausted']
   assert o['totals']['afterPrivateComment']==[4,4,2] and o['totals']['issuesDisabled']==[4,4,2]
   assert o['totals']['repoPublicAgain']==[5,5,3] and o['repoPublicAgain']['feeds']['unrelated']['data']==[]
   assert o['totals']['membershipRevoked']==[3,5,3]
 else:
  assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and not v['nativeApiWritesByProduct']
  assert v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':True})
cleanup=data(home/'cleanup.json'); assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'): shutil.copyfile(p,out/p.name)
for name in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']: shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]: shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 p=root/'.runtime'/('phase2-isolated-'+run['instance']); shutil.copyfile(p/(run['report']+'.json'),out/(run['name']+'.json')); shutil.copyfile(p/'report.json',out/(run['name']+'-harness.json'))
summary={'baseline':'a4b760f','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-contribution-heatmap-gate-20261114','date':'2026-11-14','sourceFiles':636,'sourceUnchanged':True,'historyFiles':1984,'historyUnchanged':True,'productSourceChanged':False,'newServiceTests':0,'service':1349,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'publicContributionWrapper':'NO_GO','alternativeRoutesExhausted':False,'newCapabilities':0,'capabilityCount':60,'newProductRoutes':False,'newScopes':False,'newUi':False,'newContributionRealOAuthAcceptance':False,'legacyActivityRealOAuthGroups':6,'legacyActivityProductWrites':0,'fixtureWritesPresent':True,'nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)): findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'text credential patterns only; not a universal secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary)); print('Archive files:',len(list(out.iterdir())))
