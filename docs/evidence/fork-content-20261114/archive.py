from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/fork-content-20261114';out=root/'docs/evidence/fork-content-20261114'
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
source=json.loads(text(home/'source-manifest.json'));assert source['testedSourceCommit'].startswith('31e88db') and len(source['files'])==616
assert all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads(text(home/'evidence/before.json'));assert len(history)==1618 and all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads(text(home/'evidence/restored.json'))=={'matched':True,'files':1618}
for log,total,passed in [('red.log',9,0),('red-strengthened.log',10,0),('specialized-first.log',22,22),('specialized-2.log',26,26),('specialized-3.log',27,27),('specialized-frozen.log',79,79),('service-frozen.log',1278,1278),('specialized-final.log',80,80),('service-final.log',1279,1279)]:
 s=text(home/log)
 for kind,value in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(kind+' '+str(value)+r'\b',s),log
for name in ['types-red.log','types-first.log','types-2.log','types-3.log','types-4.log']:assert not text(home/name).strip()
assert 'tsc' in text(home/'build-final.log') and 'built in' in text(home/'build-final.log') and '4 passed' in text(home/'browser-final.log')
cleanup=json.loads(text(home/'cleanup.json'));assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
runs=[('native-body-race','fork-content-native',4,True),('native-final','fork-content-native',4,True),('oauth-final','fork-content-portal',6,True),('legacy-content-final','issue-content-portal',6,False),('legacy-content-retry','issue-content-portal',7,True),('legacy-fork-diff-final','portal-fork-diff-report',7,True),('native-first','fork-content-native',3,True),('native-version-probe','fork-content-native',3,True),('native-conditional','fork-content-native',1,False),('native-nonatomic','fork-content-native',4,True),('native-frozen','fork-content-native',4,True),('oauth-first','fork-content-portal',5,False),('oauth-2','fork-content-portal',6,True),('oauth-frozen','fork-content-portal',6,True),('legacy-content-oauth','issue-content-portal',7,True),('legacy-fork-diff-oauth','portal-fork-diff-report',7,True)]
failed={'native-conditional':'1794638571605','oauth-first':'1794638944688','legacy-content-final':'1794639799639'};reports=[]
for log,name,count,complete in runs:
 instance=failed.get(log) or re.findall(r'phase2-isolated-([0-9]+)',text(home/(log+'.log')))[-1];p=root/f'.runtime/phase2-isolated-{instance}';v=json.loads(text(p/(name+'.json')))
 assert len(v['checks'])==count
 if not log.startswith('legacy-fork-diff'):assert v['completed']==complete
 else:assert v['realOAuth'] and v['realGitea'] and not v['modelOrRunnerUsed']
 if name=='fork-content-portal':
  assert v['realOAuth'] and not v['errors'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization'] and not v['seededBusinessRows'] and not v['mockedResponses']
  assert len(v['productNativeWrites'])==5 and all(r['method']=='PATCH' and r['fields']==['body','content_version','title'] for r in v['productNativeWrites'])
  e=v['evidence'];assert len(e['audit'])==3 and e['refsAndMetadataPreserved'] and len(e['uncertainApplied'])==2 and all(r['nativeStatus']==201 for r in e['uncertainApplied'])
 if log in ['native-conditional','native-frozen']:
  r=v['observations']['versionRace'];assert r['statuses']==[201,201] and r['storedVersion']==r['supplied']
 if log in ['native-nonatomic','native-frozen','native-final']:
  o=v['observations'];assert o['atomicContentVersionGate']=='NO_GO' and o['readonlyNonauthor']==403 and o['nonOwnerWriter']==201 and o['refsPreserved'] and o['headRevoked']==404 and o['baseStillVisible']==200
 if log.startswith('legacy-content') and complete:assert v['realOAuth'] and not v['errors'] and len(v['evidence']['audit'])==10
 if log=='legacy-content-final':assert not v['completed'] and len(v['errors'])==1 and 'Unable to preload CSS' in v['errors'][0]
 reports.append((log,p,name,count,complete))
assert 'AssertionError' in text(home/'native-conditional.log') and 'AssertionError' in text(home/'oauth-first.log')
v=json.loads(text(next(p for log,p,name,count,complete in reports if log=='native-final')/'fork-content-native.json'))['observations']['titleVersionBypass'];assert v['externalStatus']==201 and v['fullStatus']==201 and v['externalVersion']==v['supplied'] and v['fullVersion']==v['supplied']+1 and v['externalTitleOverwritten']
assert 'AssertionError' in text(home/'archive-first-failed.log')
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','archive-initial.py','source-manifest.json','fingerprint.mjs','evidence.mjs','implementation-notes.json','cleanup.json']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json');shutil.copyfile(home/'browser-first-tests.json',out/'browser-first-tests.json')
for log,p,name,count,complete in reports:
 shutil.copyfile(p/(name+'.json'),out/(log+'.json'))
 if complete:shutil.copyfile(p/'report.json',out/(log+'-harness.json'))
 if log.startswith('legacy-content'):
  for screenshot in ['edited-issue-desktop.png','edited-pr-mobile.png']:shutil.copyfile(p/screenshot,out/(log+'-'+screenshot))
summary={'baseline':'4c7613b','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-fork-content-20261114','finalizedOn':'2026-11-14','sourceFiles':616,'sourceUnchanged':True,'historyFiles':1618,'historyUnchanged':True,'newTests':16,'initialRed':{'tests':9,'pass':0,'fail':9},'strengthenedRed':{'tests':10,'pass':0,'fail':10},'specialized':{'pass':80,'fail':0},'service':{'pass':1279,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','workbenchBrowser':{'pass':4,'fail':0},'runs':[{'name':log,'instance':p.name,'groups':count,'completed':complete} for log,p,name,count,complete in reports],'functionalNonAtomicGate':'PASS','atomicContentVersionGate':'NO_GO','actualSameVersionTitleOnlyDouble201Retained':True,'titleOnlyNativeVersionNotIncremented':True,'completePayloadConcurrentProbeRetained':True,'externalTitleVersionBypassRetained':True,'initialArchiveVersionAssumptionFailureRetained':True,'legacyCssPreloadFailureRetained':True,'firstOAuthAuditRegexFailureRetained':True,'newProductNativeWrites':5,'successfulIdOnlyAuditRows':3,'uncertainActual201Edits':2,'newCapabilities':1,'capabilityCount':56,'newScopes':False,'newUi':False,'fullBrowserRerun':False,'campusRerun':False,'pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 if p.suffix=='.png':continue
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
  if re.search(pattern,text(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'credential patterns in text files only; binary PNG excluded, not a general secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archive files:',len(list(out.iterdir())))
