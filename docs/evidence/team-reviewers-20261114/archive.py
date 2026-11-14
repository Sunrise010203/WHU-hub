from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/team-reviewers-20261114';out=root/'docs/evidence/team-reviewers-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==625
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==1754
assert all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':1754}
for n,total,passed in [('red.log',12,1),('red-array-input.log',12,11),('red-final-observation.log',16,14),('red-native-visibility.log',17,16),('red-source-owner.log',19,18),('specialized-4.log',44,43),('specialized-budget.log',46,46),('services-budget-frozen.log',1315,1315),('specialized-delivery.log',46,46),('services-delivery.log',1315,1315)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/n)),n
assert not read(home/'types-final.log').strip()
assert 'built in' in read(home/'build-delivery.log') and '4 passed' in read(home/'browser-delivery.log')
runs=[('native-first','1794642155240','team-reviewer-native',3,True),('native-2','1794642473517','team-reviewer-native',4,True),('native-3','1794642988581','team-reviewer-native',5,True),('oauth-first','1794643137275','team-reviewer-portal',0,False),('oauth-2','1794643334011','team-reviewer-portal',0,False),('oauth-3','1794643387485','team-reviewer-portal',3,False),('native-frozen','1794643601602','team-reviewer-native',5,True),('native-final','1794643924626','team-reviewer-native',5,True),('native-delivery','1794644156985','team-reviewer-native',5,True),('oauth-final','1794644116506','team-reviewer-portal',6,True),('legacy-reviewers','1794643717679','pr-reviewer-portal-report',6,True)]
for name,instance,report,groups,complete in runs:
 v=data(root/'.runtime'/('phase2-isolated-'+instance)/(report+'.json'))
 assert v.get('completed',v.get('complete'))==complete and len(v['checks'])==groups,(name,v.get('completed',v.get('complete')),len(v.get('checks',[])))
 if report=='team-reviewer-portal':assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
 if name=='oauth-final':
  assert len(v['productNativeWrites'])==8 and v['evidence']['sourceUnknownApplied'] and v['evidence']['targetUnknownApplied'] and v['evidence']['refsPreserved']
  assert len(v['evidence']['audit'])==16
  assert sum(w['status']==201 for w in v['productNativeWrites'])==4 and sum(w['status']==204 for w in v['productNativeWrites'])==4
 if name=='native-final':assert v['observations']['refsPreserved'] and len(v['observations']['catalog']['data'])==24 and v['observations']['closed']['status']==201
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
out.mkdir(exist_ok=True)
redactions=[]
for p in home.glob('*.log'):
 if p.name=='oauth-3.log':
  s=read(p);s,n=re.subn(r'(?im)^([^\r\n]*(?:X-CSRF-Token|cookie):)[^\r\n]*',r'\1 [REDACTED synthetic fixture credential]',s);assert n==4
  (out/p.name).write_text(s,encoding='utf-8');redactions.append({'file':p.name,'originalSha256':sha(p),'redactedHeaderLines':n,'originalRetainedLocally':True,'reason':'Playwright timeout included synthetic CSRF/cookie; no product failure or stack lines removed'})
 else:shutil.copyfile(p,out/p.name)
for n in ['oauth-audit-failure-diagnostic.json','archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']:shutil.copyfile(home/n,out/n)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for name,instance,report,groups,complete in runs:
 p=root/'.runtime'/('phase2-isolated-'+instance);shutil.copyfile(p/(report+'.json'),out/(name+'.json'))
 if complete:shutil.copyfile(p/'report.json',out/(name+'-harness.json'))
shutil.copyfile(root/'.runtime/phase2-isolated-1794643717679/pr-reviewer-native-report.json',out/'legacy-reviewers-native.json')
(out/'redactions.json').write_text(json.dumps(redactions,indent=2),encoding='utf-8')
summary={'baseline':'f26b37c','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-team-reviewers-20261114','date':'2026-11-14','sourceFiles':625,'sourceUnchanged':True,'historyFiles':1754,'historyUnchanged':True,'newTests':21,'specialized':46,'service':1315,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':[{'name':n,'instance':i,'groups':g,'completed':c} for n,i,r,g,c in runs],'nativeProductWrites':8,'native201':4,'native204':4,'started':8,'completed':6,'uncertain':2,'auditRows':16,'newCapabilities':1,'capabilityCount':58,'newScopes':False,'newUi':False,'safeReview':'NO_GO','nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False,'redactedTimeoutLogOriginalRetainedLocally':True,'auditArithmeticFailureRetained':True}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+(?!\[REDACTED)[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'text credential patterns; not a universal secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archive files:',len(list(out.iterdir())))
