from pathlib import Path
import hashlib,json,re,shutil

root=Path.cwd();home=root/'.runtime/b-completion/column-permutation-20261113';out=root/'docs/evidence/column-permutation-20261113'
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def instance(log):return re.findall(r'phase2-isolated-([0-9]+)',text(home/log))[-1]
native_id=instance('native-final.log');oauth_id=instance('oauth-final.log')
source=json.loads((home/'source-manifest.json').read_text(encoding='utf-8'));assert all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads((home/'evidence/before.json').read_text(encoding='utf-8'));assert all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads((home/'evidence/restored.json').read_text(encoding='utf-8'))=={'matched':True,'files':1242}
native=json.loads((root/f'.runtime/phase2-isolated-{native_id}/column-permutation-native.json').read_text(encoding='utf-8'));oauth=json.loads((root/f'.runtime/phase2-isolated-{oauth_id}/column-permutation-portal.json').read_text(encoding='utf-8'))
assert native['completed'] and oauth['completed'] and len(native['checks'])==3 and len(oauth['checks'])==5 and len(oauth['productNativeWrites'])==17 and oauth['evidence']['partialPrefixConfirmed']
assert re.search(r'pass 1135',text(home/'service-frozen.log')) and re.search(r'fail 0',text(home/'service-frozen.log'))
assert re.search(r'pass 107',text(home/'projects-frozen.log')) and re.search(r'fail 0',text(home/'projects-frozen.log'))
assert '4 passed' in text(home/'browser.log') and 'built in' in text(home/'build-frozen.log')
assert json.loads((home/'cleanup.json').read_text(encoding='utf-8'))['testListenersClosed']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','implementation-notes.json','archive.py']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for log,name,raw in [('native-1.log','native-discovery.json','column-permutation-native.json'),('native-final.log','native-final.json','column-permutation-native.json'),('oauth-first.log','oauth-first.json','column-permutation-portal.json'),('oauth-final.log','oauth-final.json','column-permutation-portal.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{instance(log)}'/raw,out/name)
for i,name in [(native_id,'native-harness.json'),(oauth_id,'oauth-harness.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{i}/report.json',out/name)
summary={'baseline':'b809812','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-column-permutation-20261113','sourceFiles':len(source['files']),'sourceUnchanged':True,'initialRed':{'tests':13,'pass':0,'fail':13},'additionalRegressionGroups':1,'newPermutationTests':14,'allProjectsSpecialized':{'pass':107,'fail':0},'service':{'pass':1135,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','freshNativeGroups':3,'freshRealOAuthApiGroups':5,'freshNativeInstance':'phase2-isolated-'+native_id,'freshOAuthInstance':'phase2-isolated-'+oauth_id,'existingWorkbenchDemoBrowser':{'pass':4,'fail':0},'historyFiles':len(history),'historyUnchanged':True,'fullBrowserRerun':False,'campusRerun':False,'productNativePatches':17,'confirmedStepAudits':16,'overallAudits':5,'partialUnauditedNativePrefix':1,'mockedResponses':False,'realFixtureAuthorizationChange':True,'newScopes':False,'newUi':False,'capabilitiesAdded':1,'capabilityCount':48,'currentBatchPushed':False,'currentBatchMerged':False,'deployed':False,'productionEnabled':False}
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
