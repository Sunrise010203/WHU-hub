from pathlib import Path
import hashlib,json,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/issue-form-submit-20261113';out=root/'docs/evidence/issue-form-submit-20261113'
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def instance(log):return re.findall(r'phase2-isolated-([0-9]+)',text(home/log))[-1]
native_id=instance('native-final.log');oauth_id=instance('oauth-final.log')
source=json.loads(text(home/'source-manifest.json'));assert source['testedSourceCommit'].startswith('66cac1b') and len(source['files'])==590 and all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads(text(home/'evidence/before.json'));assert len(history)==1312 and all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads(text(home/'evidence/restored.json'))=={'matched':True,'files':1312}
native=json.loads(text(root/f'.runtime/phase2-isolated-{native_id}/issue-form-submit-native.json'));oauth=json.loads(text(root/f'.runtime/phase2-isolated-{oauth_id}/issue-form-submit-portal.json'))
assert native['completed'] and len(native['checks'])==3
assert native['observations']['hints']=={'labels':['bug'],'assignees':['sandbox-alice'],'ref':'refs/heads/main'}
assert native['observations']['first']['status']==201 and native['observations']['repeated']['status']==201
assert native['observations']['first']['data']['id']!=native['observations']['repeated']['data']['id']
assert [native['observations'][k]['status'] for k in ['archived','disabled','revoked']]==[423,403,404]
assert oauth['completed'] and len(oauth['checks'])==5 and oauth['errors']==[]
assert oauth['realOAuth'] and oauth['mockedResponses'] is False and oauth['seededBusinessRows'] is False and oauth['newUi'] is False
assert len(oauth['productNativeWrites'])==3 and all(w['method']=='POST' and w['keys']==['body','title'] and w['status']==201 for w in oauth['productNativeWrites'])
assert len(oauth['evidence']['idOnlyAudit'])==2 and oauth['evidence']['realFixtureRevocationAfter201'] and oauth['evidence']['noCompensation']
assert oauth['evidence']['nativeTemplateHints']==native['observations']['hints'] and oauth['evidence']['preservedOriginalIssueAndRefs']
assert oauth['exactScopes']==['write:user','write:repository','write:issue','read:organization']
for log,count,passed in [('red.log',1,0),('red-2.log',13,0),('specialized-1.log',40,39),('specialized-2.log',40,40),('specialized-3.log',43,43),('specialized-frozen.log',43,43),('service-frozen.log',1167,1167)]:
 s=text(home/log);assert re.search('tests '+str(count)+r'\b',s) and re.search('pass '+str(passed)+r'\b',s) and re.search('fail '+str(count-passed)+r'\b',s),log
assert 'TS7053' in text(home/'types-1.log')
for log in ['types-2.log','types-3.log','types-4.log']:assert not text(home/log).strip()
assert '4 passed' in text(home/'browser.log') and 'built in' in text(home/'build-frozen.log') and 'tsc' in text(home/'build-frozen.log')
assert json.loads(text(home/'cleanup.json'))['testListenersClosed']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','implementation-notes.json','oauth-instances.json','archive.py']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for log,name in [('native-1.log','native-discovery-weaker.json'),('native-2.log','native-strengthened.json'),('native-final.log','native-final.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{instance(log)}/issue-form-submit-native.json',out/name)
for i,item in enumerate(json.loads(text(home/'oauth-instances.json'))):shutil.copyfile(root/f".runtime/{item['instance']}/issue-form-submit-portal.json",out/f'oauth-run-{i+1}.json')
for i,name in [(native_id,'native-harness.json'),(oauth_id,'oauth-harness.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{i}/report.json',out/name)
summary={'baseline':'82410cd','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-issue-form-submit-20261113','sourceFiles':590,'sourceUnchanged':True,'initialTransformFailure':{'tests':1,'pass':0,'fail':1},'behaviorRed':{'tests':13,'pass':0,'fail':13},'newSubmitTests':16,'allFormTemplateSpecialized':{'pass':43,'fail':0},'service':{'pass':1167,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','freshNativeGroups':3,'freshRealOAuthApiGroups':5,'freshNativeInstance':'phase2-isolated-'+native_id,'freshOAuthInstance':'phase2-isolated-'+oauth_id,'firstOAuthFailed':False,'existingWorkbenchDemoBrowser':{'pass':4,'fail':0},'historyFiles':1312,'historyUnchanged':True,'fullBrowserRerun':False,'campusRerun':False,'productNativeIssuePosts':3,'successfulIdOnlyAuditRows':2,'persistedUnauditedCreation':1,'sameRequestCanDuplicate':True,'durableIdempotency':False,'nativeNotificationsIsolated':False,'newScopes':False,'newUi':False,'capabilitiesAdded':1,'capabilityCount':50,'currentBatchPushed':False,'currentBatchMerged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
  if re.search(pattern,text(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'credential patterns, not a general secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary))
