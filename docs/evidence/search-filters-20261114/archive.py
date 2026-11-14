from pathlib import Path
import json, hashlib, re, shutil
root=Path.cwd();home=root/'.runtime/b-completion/search-filters-20261114';out=root/'docs/evidence/search-filters-20261114'
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
source=json.loads(read(home/'source-manifest.json'));assert len(source['files'])==620 and source['testedSourceCommit'].startswith('cdbcb4c')
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=json.loads(read(home/'evidence/before.json'));assert len(history)==1703 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert json.loads(read(home/'evidence/restored.json'))=={'matched':True,'files':1703}
for name,total,passed in [('red.log',12,2),('specialized-first.log',34,33),('specialized-2.log',34,34),('specialized-3.log',35,35),('specialized-4.log',37,37),('specialized-frozen.log',37,37),('service-first.log',1294,1294),('service-frozen.log',1294,1294)]:
 for kind,n in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(kind+' '+str(n)+r'\b',read(home/name)),name
assert 'error TS' in read(home/'types-first.log')
for name in ['types-2.log','types-3.log','types-4.log']:assert not read(home/name).strip()
assert 'tsc' in read(home/'build-frozen.log') and 'built in' in read(home/'build-frozen.log') and '4 passed' in read(home/'browser-frozen.log')
cleanup=json.loads(read(home/'cleanup.json'));assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
runs=[('native-first','1794640529677','search-filters-native',0,False),('native-2','1794640588082','search-filters-native',0,False),('native-3','1794640774925','search-filters-native',3,True),('native-4','1794641349924','search-filters-native',3,True),('oauth-first','1794641077859','search-filters-portal',4,False),('oauth-2','1794641231749','search-filters-portal',4,False),('oauth-3','1794641339573','search-filters-portal',5,True),('legacy-issues','1794641480183','issue-search-portal',4,True),('legacy-pulls','1794641489178','pull-search-portal',4,True)]
reports=[]
for name,instance,report,groups,complete in runs:
 p=root/'.runtime'/('phase2-isolated-'+instance);v=json.loads(read(p/(report+'.json')));assert v['completed']==complete and len(v['checks'])==groups
 if 'portal' in report:assert v['realOAuth'] and not v['errors'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
 if report=='search-filters-portal':assert not v['mockedResponses'] and not v['seededBusinessRows'] and not v['productWrites']
 if name=='oauth-3':assert v['evidence']['nativeRegrantAssignmentMismatchRejected'] and v['evidence']['finalWindowRevocationRejected'] and v['evidence']['refsPreserved'] and not v['evidence']['searchAuditRows']
 if name=='native-4':
  e=v['observations'];assert e['refsPreserved'] and e['regrantedAssignmentMismatches']==[1]
  for kind in ['issues','pulls']:
   a=e[kind];assert len(a['missingLabels'])==len(a['all']) and len(a['missingMilestone'])==len(a['all']) and not a['selfAndAssigned']
   assert [r['id'] for r in a['contradictoryAuthor']]==[r['id'] for r in a['created']]
 reports.append((name,p,report,groups,complete))
assert 'UPSTREAM_VALIDATION' in read(home/'native-first.log')
for name in ['native-2','oauth-first','oauth-2']:assert 'AssertionError' in read(home/(name+'.log'))
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for name,p,report,groups,complete in reports:
 shutil.copyfile(p/(report+'.json'),out/(name+'.json'))
 if complete:shutil.copyfile(p/'report.json',out/(name+'-harness.json'))
 if name=='legacy-issues':shutil.copyfile(p/'issue-search-existing-mobile.png',out/'legacy-issues-existing-mobile.png')
summary={'baseline':'f1188dc','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-search-filters-20261114','date':'2026-11-14','sourceFiles':620,'sourceUnchanged':True,'historyFiles':1703,'historyUnchanged':True,'newTests':15,'initialRed':{'tests':12,'pass':2,'fail':10},'specialized':{'pass':37,'fail':0},'service':{'pass':1294,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','workbenchBrowser':{'pass':4,'fail':0},'runs':[{'name':name,'instance':p.name,'groups':groups,'completed':complete} for name,p,report,groups,complete in reports],'nativeMissingNameBroadeningRetained':True,'nativeCreatedPriorityRetained':True,'nativeRegrantAssignmentMismatchRetained':True,'initialOAuthHeadFailuresRetained':True,'productNativeWrites':0,'searchAuditRows':0,'newCapabilities':1,'capabilityCount':57,'newScopes':False,'newUi':False,'fullBrowserRerun':False,'campusRerun':False,'pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 if p.suffix=='.png':continue
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'credential patterns in text only; PNG excluded, not a universal secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archive files:',len(list(out.iterdir())))
