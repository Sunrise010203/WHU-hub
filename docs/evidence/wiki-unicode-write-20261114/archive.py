from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/wiki-unicode-write-20261114';out=root/'docs/evidence/wiki-unicode-write-20261114'
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
source=json.loads(text(home/'source-manifest.json'));assert source['testedSourceCommit'].startswith('cf44638') and len(source['files'])==607
assert all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads(text(home/'evidence/before.json'));assert len(history)==1519 and all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads(text(home/'evidence/restored.json'))=={'matched':True,'files':1519}
for log,total,passed in [('red.log',14,2),('specialized-1.log',67,62),('specialized-2.log',67,67),('specialized-3.log',69,69),('specialized-frozen.log',69,69),('service-frozen.log',1248,1248)]:
 s=text(home/log)
 for kind,value in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(kind+' '+str(value)+r'\b',s),log
for name in ['types-1.log','types-2.log']:assert not text(home/name).strip()
assert 'tsc' in text(home/'build-frozen.log') and 'built in' in text(home/'build-frozen.log') and '4 passed' in text(home/'browser.log')
cleanup=json.loads(text(home/'cleanup.json'));assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
failed=root/'.runtime/phase2-isolated-1794635211095/wiki-unicode-write-native.json';v=json.loads(text(failed));assert not v['completed'] and len(v['checks'])==2 and v['observations']['deleted']['status']==204
assert 'fatal:' in text(home/'native-first.log') and 'does not exist' in text(home/'native-first.log')
runs=[('native-2','wiki-unicode-write-native',4),('native-final','wiki-unicode-write-native',4),('oauth-first','wiki-unicode-write-portal',7),('oauth-frozen','wiki-unicode-write-portal',7),('legacy-wiki-oauth','wiki-portal',8),('legacy-unicode-read-oauth','wiki-unicode-read-portal',6),('legacy-history-oauth','wiki-history-portal',4)]
reports=[]
for log,name,count in runs:
 id=re.findall(r'phase2-isolated-([0-9]+)',text(home/(log+'.log')))[-1];p=root/f'.runtime/phase2-isolated-{id}';v=json.loads(text(p/(name+'.json')))
 assert v['completed'] and len(v['checks'])==count
 if 'native' not in log:assert v['realOAuth'] and not v['errors'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization'] and not v['seededBusinessRows']
 if log.startswith('oauth-'):
  assert len(v['productNativeWrites'])==11 and len(v['evidence']['digestOnlyAudit'])==8 and len(v['evidence']['uncertainApplied'])==3
  assert [r['nativeStatus'] for r in v['evidence']['uncertainApplied']]==[201,200,204]
  assert v['evidence']['deletedHistoryBytesRetained'] and v['evidence']['preservedPagesAndRefs'] and not v['mockedResponses']
 if log=='legacy-wiki-oauth':assert len(v['evidence']['audit'])==10
 if log=='legacy-unicode-read-oauth':assert v['nativeApiWritesByProduct']==[]
 if log=='legacy-history-oauth':assert v['evidence']['productWikiWrites']==0
 if log=='native-final':
  o=v['observations'];assert o['deletedHistoryRetained'] and len(o['created'])==5
  assert o['wrongIfMatch']['status']==200 and o['readDenied']['status']==403 and o['duplicate']['status']==400 and o['archive']['status']==423 and o['revoked']['status']==404
 reports.append((log,p,name,count))
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','implementation-notes.json','cleanup.json']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json');shutil.copyfile(failed,out/'native-initial-failed.json')
for log,p,name,count in reports:
 shutil.copyfile(p/(name+'.json'),out/(log+'.json'));shutil.copyfile(p/'report.json',out/(log+'-harness.json'))
 for filename in [('wiki-existing-reader-mobile.png' if log=='legacy-wiki-oauth' else 'wiki-history-existing-reader-mobile.png')] if log in ['legacy-wiki-oauth','legacy-history-oauth'] else []:shutil.copyfile(p/filename,out/filename)
summary={'baseline':'4fb7619','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-wiki-unicode-write-20261114','finalizedOn':'2026-11-14','sourceFiles':607,'sourceUnchanged':True,'historyFiles':1519,'historyUnchanged':True,'newTests':16,'initialRed':{'tests':14,'pass':2,'fail':12},'firstImplementation':{'tests':67,'pass':62,'fail':5},'specialized':{'pass':69,'fail':0},'service':{'pass':1248,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','workbenchBrowser':{'pass':4,'fail':0},'runs':[{'name':log,'instance':p.name,'groups':count} for log,p,name,count in reports],'initialNativeHistoryPathFailed':True,'nativeGitPathIsPercentEncoded':True,'unicodeLifecycleCreateEditDelete':True,'newProductNativeWrites':11,'successfulDigestOnlyAuditRows':8,'uncertainActualWrites':3,'nativeWrongIfMatchStillApplies':True,'durableIdempotency':False,'newCapabilities':1,'capabilityCount':54,'newScopes':False,'newUi':False,'fullBrowserRerun':False,'campusRerun':False,'pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
