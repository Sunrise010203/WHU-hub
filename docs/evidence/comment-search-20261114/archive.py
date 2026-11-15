from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/comment-search-20261114';out=root/'docs/evidence/comment-search-20261114'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==651 and source['testedSourceCommit']=='4ac10844eab41929ff0415ecd150c96cc7605d4a'
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==2143 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2143}
for name,total,passed in [('tests-red.log',21,0),('tests-first.log',21,6),('tests-second.log',21,19),('tests-third.log',39,39),('tests-alias-red.log',1,0),('tests-green.log',39,39),('specialized-first.log',76,76),('specialized-frozen.log',76,76),('services-frozen.log',1434,1434)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),name
for name in ['types-first.log','types-second.log','types-third.log','types-fourth.log','types-frozen.log']:assert not read(home/name).strip()
assert all('built in' in read(home/name) for name in ['build-first.log','build-frozen.log']) and '4 passed' in read(home/'browser-frozen.log')
runs=[]
for name,report,groups in [('native-first','comment-search-native',3),('native-inline','comment-search-native',3),('oauth-first','comment-search-portal',7),('native-frozen','comment-search-native',3),('oauth-frozen','comment-search-portal',7),('legacy-issues','issue-search-portal',4),('legacy-pulls','pull-search-portal',4),('legacy-filters','search-filters-portal',5)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);p=root/'.runtime'/('phase2-isolated-'+instance);v=data(p/(report+'.json'));assert v['completed'] and len(v['checks'])==groups,(name,v.get('completed'),len(v.get('checks',[])))
 if report=='comment-search-native':
  o=v['observations'];assert o['refsAndIssueSetPreserved'] and o['hidden']['status']==404 and o['revoked']['status']==404 and o['revokedComment']['status']==404 and o['wrongRepo']['status']==404
  assert [len(x['data']) for x in o['pages']]==[2,1,0] and o['query']==o['repoBeta']
  if name!='native-first':assert o['inlineReview']['id']>0 and any(r['body']=='inline-only-x83' for r in o['inlineReviewComments'])
 if report=='comment-search-portal':
  assert v['realOAuth'] and not v['errors'] and not v['mockedResponses'] and not v['seededBusinessRows'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization'] and not v['productWrites']
  e=v['evidence'];assert len(e['actualReadMatches'])==4 and all(e[k] for k in ['realKindStateAndEmpty','actualLateCommentChange','actualLateDiscussionChange','actualUnitGuards','actualFinalRevocation','refsAndDiscussionSetPreserved','productReadOnly'])
  assert all(r['method'] in ['GET','HEAD'] for r in v['nativeApiRequests'])
 runs.append({'name':name,'instance':instance,'report':report,'groups':groups,'completed':True})
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==8
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json']:shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 p=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(p/(run['report']+'.json'));shutil.copyfile(p/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(p/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(p/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'81ea351','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-comment-search-20261114','date':'2026-11-14','sourceFiles':651,'sourceUnchanged':True,'historyFiles':2143,'historyUnchanged':True,'newTests':39,'initialRedTests':21,'initialRedFailures':21,'additionalAliasRedTests':1,'specialized':76,'service':1434,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'nativeQDoesFindCommentOnlyTerms':True,'earlyPullMissIsNotNativeNoGo':True,'inlineReviewNotInConversationCatalogFixtureVerified':True,'explicitSelectedRepositorySearchNotGlobalIndex':True,'productNativeWrites':0,'newUi':False,'newScopes':False,'newCapabilities':1,'capabilityCount':63,'nonAuthorAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
