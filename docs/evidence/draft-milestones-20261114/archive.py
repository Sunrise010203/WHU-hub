from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/draft-milestones-20261114';out=root/'docs/evidence/draft-milestones-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==627 and source['testedSourceCommit'].startswith('0d28ac5')
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==1834 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':1834}
for n,total,passed in [('red.log',13,10),('red-late-unit.log',14,10),('red-dispatched-identity.log',15,14),('specialized-first.log',69,69),('specialized-2.log',86,86),('specialized-frozen.log',86,86),('services-frozen.log',1320,1320)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/n)),n
for name in ['types-first.log','types-2.log','types-3.log']:assert not read(home/name).strip()
assert 'built in' in read(home/'build-frozen.log') and '4 passed' in read(home/'browser-frozen.log')
runs=[('native-first','1794644724090','draft-milestones-native',2,False),('native-2','1794644835888','draft-milestones-native',2,False),('native-3','1794645037592','draft-milestones-native',3,True),('oauth-first','1794645138645','milestone-guards-portal',6,True),('native-frozen','1794645329036','draft-milestones-native',3,True),('oauth-frozen','1794645317209','milestone-guards-portal',6,True),('legacy-content','1794645405937','issue-content-portal',7,True),('legacy-fork','1794645415723','fork-content-portal',6,True)]
for name,instance,report,groups,complete in runs:
 p=root/'.runtime'/('phase2-isolated-'+instance);v=data(p/(report+'.json'));assert v['completed']==complete and len(v['checks'])==groups,(name,v.get('completed'),len(v.get('checks',[])))
 if report=='milestone-guards-portal':
  assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert len(v['productWrites'])==6 and all(w['method']=='PATCH' and w['status']==200 for w in v['productWrites'])
  assert v['evidence']['unitUnknownApplied'] and v['evidence']['writerUnknownApplied'] and v['evidence']['refsPreserved'] and len(v['evidence']['audit'])==4
 if name=='native-frozen':
  e=v['observations'];assert e['refsPreserved'] and e['draft']['decision']=='NO_GO_INDEPENDENT_DRAFT_STATE'
  assert e['draft']['created']['draft'] is False and e['draft']['explicitTrue']['draft'] is False and e['draft']['explicitFalseOnWip']['draft'] is True
  assert e['archived']['status']==200 and e['disabledUnit']['status']==200 and e['milestone']['afterNull']['due_on'] is None
assert 'removeMember is not a function' in read(home/'native-first.log') and 'refs/pull/1/head' in read(home/'native-2.log')
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for n in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']:shutil.copyfile(home/n,out/n)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for name,instance,report,groups,complete in runs:
 p=root/'.runtime'/('phase2-isolated-'+instance);shutil.copyfile(p/(report+'.json'),out/(name+'.json'))
 if complete:shutil.copyfile(p/'report.json',out/(name+'-harness.json'))
 if name=='legacy-content':
  for screenshot in data(p/(report+'.json'))['screenshots']:shutil.copyfile(p/screenshot,out/('legacy-'+screenshot))
summary={'baseline':'afac7c5','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-draft-milestones-20261114','date':'2026-11-14','sourceFiles':627,'sourceUnchanged':True,'historyFiles':1834,'historyUnchanged':True,'newTests':5,'specialized':86,'service':1320,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':[{'name':n,'instance':i,'groups':g,'completed':c} for n,i,r,g,c in runs],'draftStateDecision':'NO_GO_INDEPENDENT_DRAFT_STATE','milestoneGuardProductWrites':6,'milestoneGuardLifecycleWrites':5,'milestoneGuardCompletedEdits':3,'milestoneGuardUncertainEdits':2,'oldStateOnlyWrites':1,'successAuditRows':4,'newCapabilities':0,'capabilityCount':58,'newScopes':False,'newUi':False,'safeReview':'NO_GO','nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
