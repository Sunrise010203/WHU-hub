from pathlib import Path
import hashlib,json,re,shutil

root=Path.cwd();home=root/'.runtime/b-completion/issue-forms-20261113';out=root/'docs/evidence/issue-forms-20261113';out.mkdir(exist_ok=False)
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','implementation-notes.json','archive.py']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for instance,name,source in [('1794552006215','native-discovery.json','issue-forms-native.json'),('1794552831624','native-final.json','issue-forms-native.json'),('1794552541580','oauth-first-failed.json','issue-forms-portal.json'),('1794552616066','oauth-second.json','issue-forms-portal.json'),('1794552857859','oauth-final.json','issue-forms-portal.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{instance}'/source,out/name)
for instance,name in [('1794552831624','native-harness.json'),('1794552857859','oauth-harness.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{instance}/report.json',out/name)
source=json.loads((home/'source-manifest.json').read_text());assert all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads((home/'evidence/before.json').read_text());assert all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads((home/'evidence/restored.json').read_text())=={'matched':True,'files':1177}
native=json.loads((out/'native-final.json').read_text());oauth=json.loads((out/'oauth-final.json').read_text());failed=json.loads((out/'oauth-first-failed.json').read_text())
assert native['completed'] and oauth['completed'] and len(native['checks'])==3 and len(oauth['checks'])==5 and oauth['productApiWrites']==[]
assert not failed['completed'] and len(failed['checks'])==4
assert re.search(r'pass 1107',text(home/'service-frozen.log')) and re.search(r'fail 0',text(home/'service-frozen.log'))
assert re.search(r'pass 27',text(home/'targeted-2.log')) and re.search(r'fail 0',text(home/'targeted-2.log'))
assert '4 passed' in text(home/'browser.log') and 'built in' in text(home/'build-frozen.log')
summary={'baseline':'39c491b','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-issue-forms-20261113','sourceFiles':len(source['files']),'sourceUnchanged':True,'initialRed':{'tests':12,'pass':0,'fail':12},'firstTypecheckErrors':7,'firstTypecheckRawLogCaptured':False,'firstOAuthCompleted':False,'firstOAuthCompletedGroups':4,'additionalRegressions':5,'newFormsTests':17,'formsAndLegacyTemplates':{'pass':27,'fail':0},'service':{'pass':1107,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','freshNativeGroups':3,'freshRealOAuthApiGroups':5,'freshNativeInstance':'phase2-isolated-1794552831624','freshOAuthInstance':'phase2-isolated-1794552857859','existingWorkbenchDemoBrowser':{'pass':4,'fail':0},'historyFiles':len(history),'historyUnchanged':True,'fullBrowserRerun':False,'campusRerun':False,'nativeApiWritesByProduct':0,'newScopes':False,'newUi':False,'issueCreationImplemented':False,'capabilitiesAdded':1,'capabilityCount':46,'currentBatchPushed':False,'currentBatchMerged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 s=text(p)
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
  if re.search(pattern,s):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'credential patterns, not a general secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary))
