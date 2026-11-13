from pathlib import Path
import hashlib,json,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/markdown-issue-apply-20261113';out=root/'docs/evidence/markdown-issue-apply-20261113'
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def instance(log):return re.findall(r'phase2-isolated-([0-9]+)',text(home/log))[-1]
source=json.loads(text(home/'source-manifest.json'));assert source['testedSourceCommit'].startswith('6801501') and len(source['files'])==595 and all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads(text(home/'evidence/before.json'));assert len(history)==1351 and all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads(text(home/'evidence/restored.json'))=={'matched':True,'files':1351}
native_id=instance('native-final.log');oauth_id=instance('oauth-final.log');legacy_id=instance('legacy-form-oauth.log')
def report(id,name):return json.loads(text(root/f'.runtime/phase2-isolated-{id}/{name}.json'))
native=report(native_id,'markdown-issue-apply-native');oauth=report(oauth_id,'markdown-issue-apply-portal');legacy=report(legacy_id,'issue-form-submit-portal')
assert native['completed'] and len(native['checks'])==4
obs=native['observations'];assert obs['template']['labels']==['bug','triage'] and obs['template']['assignees']==['sandbox-alice'] and obs['template']['ref']=='refs/heads/main'
assert obs['crlfFrontmatter']['labels'] is None and obs['crlfFrontmatter']['content'].startswith('---\r\n') and '\r\n' in obs['crlfFrontmatter']['about']
assert [obs[k]['status'] for k in ['created','repeated','emptyBody','archived','disabled','revoked']]==[201,201,201,423,403,404]
assert obs['created']['data']['id']!=obs['repeated']['data']['id'] and obs['emptyBody']['data']['body']==''
assert oauth['completed'] and len(oauth['checks'])==6 and oauth['errors']==[] and oauth['realOAuth'] and oauth['mockedResponses'] is False and oauth['seededBusinessRows'] is False and oauth['newUi'] is False
assert len(oauth['productNativeWrites'])==4 and all(w['method']=='POST' and w['keys']==['body','title'] and w['status']==201 for w in oauth['productNativeWrites'])
e=oauth['evidence'];assert e['readMember'] and e['hintsNotApplied'] and e['explicitEmptyBody'] and e['actualTemplateChange'] and e['unsupportedCrlfFrontmatterDenied'] and e['realFixtureRevocationAfter201'] and e['noCompensation'] and e['preservedOriginalIssueAndRefs'] and len(e['idOnlyAudit'])==3
assert legacy['completed'] and len(legacy['checks'])==5 and legacy['errors']==[] and len(legacy['productNativeWrites'])==3 and len(legacy['evidence']['idOnlyAudit'])==2
assert oauth['exactScopes']==legacy['exactScopes']==['write:user','write:repository','write:issue','read:organization']
for log,count,passed in [('red.log',17,0),('envelope-red.log',1,0),('specialized-1.log',60,60),('specialized-2.log',61,61),('specialized-3.log',61,61),('specialized-frozen.log',61,61),('service-frozen.log',1185,1185)]:
 s=text(home/log);assert re.search('tests '+str(count)+r'\b',s) and re.search('pass '+str(passed)+r'\b',s) and re.search('fail '+str(count-passed)+r'\b',s),log
for log in ['types-1.log','types-2.log','types-3.log']:assert not text(home/log).strip()
assert '4 passed' in text(home/'browser.log') and 'built in' in text(home/'build-frozen.log') and 'tsc' in text(home/'build-frozen.log')
assert 'AssertionError' in text(home/'native-1.log') and json.loads(text(home/'cleanup.json'))['testListenersClosed']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','implementation-notes.json','archive.py']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for log,name in [('native-2.log','native-lf-discovery.json'),('native-3.log','native-crlf-discovery.json'),('native-final.log','native-final.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{instance(log)}/markdown-issue-apply-native.json',out/name)
for log,name in [('oauth-first.log','oauth-first.json'),('oauth-final.log','oauth-final.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{instance(log)}/markdown-issue-apply-portal.json',out/name)
shutil.copyfile(root/f'.runtime/phase2-isolated-{legacy_id}/issue-form-submit-portal.json',out/'legacy-form-oauth.json')
for id,name in [(native_id,'native-harness.json'),(oauth_id,'oauth-harness.json'),(legacy_id,'legacy-form-harness.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{id}/report.json',out/name)
summary={'baseline':'54cc269','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-markdown-issue-apply-20261113','sourceFiles':595,'sourceUnchanged':True,'initialBehaviorRed':{'tests':17,'pass':0,'fail':17},'additionalEnvelopeRed':{'tests':1,'pass':0,'fail':1},'newMarkdownTests':18,'allTemplateFormSpecialized':{'pass':61,'fail':0},'service':{'pass':1185,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','freshNativeGroups':4,'freshRealOAuthApiGroups':6,'legacyFormRealOAuthGroups':5,'freshNativeInstance':'phase2-isolated-'+native_id,'freshOAuthInstance':'phase2-isolated-'+oauth_id,'legacyFormOAuthInstance':'phase2-isolated-'+legacy_id,'firstNativeFixtureFailed':True,'nativeCrlfFrontmatterSupported':False,'firstOAuthFailed':False,'existingWorkbenchDemoBrowser':{'pass':4,'fail':0},'historyFiles':1351,'historyUnchanged':True,'fullBrowserRerun':False,'campusRerun':False,'newProductNativeIssuePosts':4,'successfulIdOnlyAuditRows':3,'persistedUnauditedCreation':1,'legacyProductNativeIssuePosts':3,'legacySuccessfulAuditRows':2,'sameRequestCanDuplicate':True,'durableIdempotency':False,'nativeNotificationsIsolated':False,'newScopes':False,'newUi':False,'capabilitiesAdded':1,'capabilityCount':51,'currentBatchPushed':False,'currentBatchMerged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
  if re.search(pattern,text(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'credential patterns, not a general secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary))
