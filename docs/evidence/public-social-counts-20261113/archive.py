from pathlib import Path
import hashlib,json,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/public-social-counts-20261113';out=root/'docs/evidence/public-social-counts-20261113'
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def instance(log):return re.findall(r'phase2-isolated-([0-9]+)',text(home/log))[-1]
native_id=instance('native-final.log');oauth_id=instance('oauth-final.log')
source=json.loads(text(home/'source-manifest.json'));assert len(source['files'])==586 and all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads(text(home/'evidence/before.json'));assert len(history)==1274 and all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads(text(home/'evidence/restored.json'))=={'matched':True,'files':1274}
native=json.loads(text(root/f'.runtime/phase2-isolated-{native_id}/public-social-counts-native.json'));oauth=json.loads(text(root/f'.runtime/phase2-isolated-{oauth_id}/public-social-counts-portal.json'))
assert native['completed'] and len(native['checks'])==4 and native['counts']=={'following':21,'followers':21}
assert oauth['completed'] and len(oauth['checks'])==5 and oauth['nativeApiWritesByProduct']==[]
for log,count in [('red-2.log',14),('specialized-frozen.log',73),('service-frozen.log',1151)]:
 s=text(home/log);assert re.search(('fail ' if log=='red-2.log' else 'pass ')+str(count),s)
assert 'fail 0' in text(home/'service-frozen.log') and 'fail 0' in text(home/'specialized-frozen.log')
assert '4 passed' in text(home/'browser.log') and 'built in' in text(home/'build-frozen.log')
assert json.loads(text(home/'cleanup.json'))['testListenersClosed']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','implementation-notes.json','oauth-instances.json','archive.py']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for log,name in [('native-1.log','native-discovery.json'),('native-final.log','native-final.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{instance(log)}/public-social-counts-native.json',out/name)
for i,item in enumerate(json.loads(text(home/'oauth-instances.json'))):shutil.copyfile(root/f".runtime/{item['instance']}/public-social-counts-portal.json",out/f'oauth-run-{i+1}.json')
for i,name in [(native_id,'native-harness.json'),(oauth_id,'oauth-harness.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{i}/report.json',out/name)
summary={'baseline':'b43dd33','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-public-social-counts-20261113','sourceFiles':586,'sourceUnchanged':True,'initialRed':{'tests':14,'pass':4,'fail':10,'weakAbsentRouteAssertions':4},'strengthenedRed':{'tests':14,'pass':0,'fail':14},'newPublicCountTests':16,'allSocialSpecialized':{'pass':73,'fail':0},'service':{'pass':1151,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','freshNativeGroups':4,'nativeGroupsReused':3,'freshRealOAuthApiGroups':5,'freshNativeInstance':'phase2-isolated-'+native_id,'freshOAuthInstance':'phase2-isolated-'+oauth_id,'firstOAuthFailed':True,'existingWorkbenchDemoBrowser':{'pass':4,'fail':0},'historyFiles':1274,'historyUnchanged':True,'fullBrowserRerun':False,'campusRerun':False,'productNativeApiWrites':0,'newScopes':False,'newUi':False,'capabilitiesAdded':1,'capabilityCount':49,'currentBatchPushed':False,'currentBatchMerged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
  if re.search(pattern,text(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'credential patterns, not a general secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary))
