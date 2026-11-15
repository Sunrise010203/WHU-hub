from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/template-metadata-20261114';out=root/'docs/evidence/template-metadata-20261114'
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
source=json.loads(text(home/'source-manifest.json'));assert source['testedSourceCommit'].startswith('8ca87f1') and len(source['files'])==604
assert all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads(text(home/'evidence/before.json'));assert len(history)==1473 and all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads(text(home/'evidence/restored.json'))=={'matched':True,'files':1473}
for log,total,passed in [('red.log',15,0),('specialized-1.log',15,13),('specialized-2.log',88,88),('specialized-3.log',90,90),('specialized-frozen.log',78,78),('specialized-all-frozen.log',90,90),('service-frozen.log',1232,1232)]:
 s=text(home/log)
 for kind,value in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(kind+' '+str(value)+r'\b',s),log
assert text(home/'types-1.log').count('error TS')==2
for name in ['types-2.log','types-3.log']:assert not text(home/name).strip()
assert 'tsc' in text(home/'build-frozen.log') and 'built in' in text(home/'build-frozen.log') and '4 passed' in text(home/'browser.log')
cleanup=json.loads(text(home/'cleanup.json'));assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped']
runs=[('native-1','template-metadata-native',4),('native-2','template-metadata-native',4),('native-final','template-metadata-native',4),('oauth-first','template-metadata-portal',7),('oauth-frozen','template-metadata-portal',7),('legacy-submit-oauth','issue-form-submit-portal',5),('legacy-markdown-oauth','markdown-issue-apply-portal',6)]
reports=[]
for log,name,count in runs:
 id=re.findall(r'phase2-isolated-([0-9]+)',text(home/(log+'.log')))[-1];p=root/f'.runtime/phase2-isolated-{id}';v=json.loads(text(p/(name+'.json')))
 assert v['completed'] and len(v['checks'])==count
 if 'native' not in log:assert v['realOAuth'] and not v['errors'] and v['exactScopes']==['write:user','write:repository','write:issue','read:organization'] and not v['seededBusinessRows']
 if log.startswith('oauth-'):
  assert len(v['productNativeWrites'])==5 and sum(len(w['keys'])==5 for w in v['productNativeWrites'])==4 and len(v['evidence']['metadataIdOnlyAudit'])==3
  assert v['evidence']['realRevocationAfter201'] and v['evidence']['preservedIssueAndRefs'] and not v['mockedResponses']
 if log=='legacy-submit-oauth':assert len(v['productNativeWrites'])==3 and len(v['evidence']['idOnlyAudit'])==2
 if log=='legacy-markdown-oauth':assert len(v['productNativeWrites'])==4 and len(v['evidence']['idOnlyAudit'])==3
 if log=='native-final':
  o=v['observations'];assert o['readMember']['status']==201 and not o['readMember']['data']['labels'] and o['readMember']['data']['assignees'] is None and o['readMember']['data']['ref']=='refs/heads/main'
  assert o['writerAssignees']['data']==o['writerAssigneesQuery']['data'] and len(o['writerAssignees']['data'])==2
  assert o['archived']['status']==423 and o['disabled']['status']==403 and o['revoked']['status']==404
 reports.append((log,p,name,count))
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','source-manifest.json','fingerprint.mjs','evidence.mjs','implementation-notes.json','cleanup.json']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for log,p,name,count in reports:
 shutil.copyfile(p/(name+'.json'),out/(log+'.json'));shutil.copyfile(p/'report.json',out/(log+'-harness.json'))
summary={'baseline':'cdaa1e0','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-template-metadata-20261114','finalizedOn':'2026-11-14','sourceFiles':604,'sourceUnchanged':True,'historyFiles':1473,'historyUnchanged':True,'newTests':17,'initialRed':{'pass':0,'fail':15},'firstImplementation':{'pass':13,'fail':2},'specialized':{'pass':90,'fail':0},'service':{'pass':1232,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','workbenchBrowser':{'pass':4,'fail':0},'runs':[{'name':log,'instance':p.name,'groups':count} for log,p,name,count in reports],'nativeRead201DropsLabelsAssignees':True,'assigneesUnpaginated':True,'oneNativeMetadataPostPerSubmission':True,'candidateProofProjectedFieldsOnly':True,'immutableBranchPin':False,'durableIdempotency':False,'newCapabilities':1,'capabilityCount':53,'newScopes':False,'newUi':False,'fullBrowserRerun':False,'campusRerun':False,'pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
