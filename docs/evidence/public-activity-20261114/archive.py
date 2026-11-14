from pathlib import Path
import json,hashlib,re,shutil

root=Path.cwd();home=root/'.runtime/b-completion/public-activity-20261114';out=root/'docs/evidence/public-activity-20261114'
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
source=json.loads(text(home/'source-manifest.json'));assert source['testedSourceCommit'].startswith('640f431') and len(source['files'])==612
assert all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads(text(home/'evidence/before.json'));assert len(history)==1567 and all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads(text(home/'evidence/restored.json'))=={'matched':True,'files':1567}
for log,total,passed in [('red.log',13,1),('red-strengthened.log',13,0),('green-first.log',13,13),('specialized-2.log',15,14),('specialized-3.log',15,15),('specialized-frozen.log',78,78),('service-frozen.log',1263,1263)]:
 s=text(home/log)
 for kind,value in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(kind+' '+str(value)+r'\b',s),log
assert 'TS2353' in text(home/'tsc-first.log') and text(home/'types-2.log').count('error TS2339')==3
for name in ['types-3.log','types-4.log']:assert not text(home/name).strip()
assert 'tsc' in text(home/'build-frozen.log') and 'built in' in text(home/'build-frozen.log') and '4 passed' in text(home/'browser.log')
cleanup=json.loads(text(home/'cleanup.json'));assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
runs=[('native-first','public-activity-native',3),('native-strengthened','public-activity-native',3),('native-frozen','public-activity-native',3),('oauth-first','public-activity-portal',6),('oauth-frozen','public-activity-portal',6),('legacy-social-oauth','social-portal',6),('legacy-lists-oauth','public-social-lists-portal',5),('legacy-counts-oauth','public-social-counts-portal',5)]
reports=[]
for log,name,count in runs:
 instance=re.findall(r'phase2-isolated-([0-9]+)',text(home/(log+'.log')))[-1];p=root/f'.runtime/phase2-isolated-{instance}';v=json.loads(text(p/(name+'.json')))
 assert v['completed'] and len(v['checks'])==count
 if name.endswith('-portal'):
  assert v['realOAuth'] and not v['errors'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization'] and not v['seededBusinessRows']
 if name=='public-activity-portal':
  assert not v['nativeApiWritesByProduct'] and not v['mockedResponses'] and v['fixtureMutationsAfterRealResponse']
  e=v['evidence'];assert e['initialWindows']==[19,3,0] and e['otherVisible']>0 and e['stickyPrivacyEnforced']
  assert [r['mode'] for r in e['injectedAfterReal200']]==['feed-change','feed-privacy','repo-privacy'] and all(r['nativeStatus']==200 for r in e['injectedAfterReal200'])
 if log in ['native-strengthened','native-frozen']:
  o=v['observations'];assert [len(r['data']) for r in o['windows']]==[20,3,0]
  assert not o['repoPublicAgain']['data']['private'] and any(r['is_private'] and not r['repo']['private'] for r in o['stickyPrivacy']['data'])
  assert o['sourcePrivacy']['limited']['status']==200 and o['sourcePrivacy']['private']['status']==404 and o['freshPublic']['data']
 reports.append((log,p,name,count))
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','implementation-notes.json','cleanup.json']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for log,p,name,count in reports:
 shutil.copyfile(p/(name+'.json'),out/(log+'.json'));shutil.copyfile(p/'report.json',out/(log+'-harness.json'))
 if log=='legacy-social-oauth':shutil.copyfile(p/'social-existing-repo-mobile.png',out/'social-existing-repo-mobile.png')
summary={'baseline':'1bbda71','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-public-activity-20261114','finalizedOn':'2026-11-14','sourceFiles':612,'sourceUnchanged':True,'historyFiles':1567,'historyUnchanged':True,'newTests':15,'initialRed':{'tests':13,'pass':1,'fail':12},'strengthenedRed':{'tests':13,'pass':0,'fail':13},'firstImplementation':{'tests':13,'pass':13,'fail':0},'extendedFirst':{'tests':15,'pass':14,'fail':1},'specialized':{'pass':78,'fail':0},'service':{'pass':1263,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','workbenchBrowser':{'pass':4,'fail':0},'runs':[{'name':log,'instance':p.name,'groups':count} for log,p,name,count in reports],'newProductNativeWrites':0,'actual200FixtureChangesDiscarded409':3,'newCapabilities':1,'capabilityCount':55,'newScopes':False,'newUi':False,'fullBrowserRerun':False,'campusRerun':False,'pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 if p.suffix=='.png':continue
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
  if re.search(pattern,text(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'credential patterns in text files only; binary PNG excluded, not a general secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary))
