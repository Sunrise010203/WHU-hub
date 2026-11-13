from pathlib import Path
import hashlib,json,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/wiki-unicode-read-20261113';out=root/'docs/evidence/wiki-unicode-read-20261113'
def text(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def instance(log):return re.findall(r'phase2-isolated-([0-9]+)',text(home/log))[-1]
def report(id,name):return json.loads(text(root/f'.runtime/phase2-isolated-{id}/{name}.json'))
source=json.loads(text(home/'source-manifest.json'));assert source['testedSourceCommit'].startswith('640001b') and len(source['files'])==598 and all(sha(root/f['file'])==f['sha256'] for f in source['files'])
history=json.loads(text(home/'evidence/before.json'));assert len(history)==1392 and all(sha(root/'docs/evidence'/f['file'])==f['sha256'] for f in history)
assert json.loads(text(home/'evidence/restored.json'))=={'matched':True,'files':1392}
native_id=instance('native-final.log');oauth_id=instance('oauth-final.log');wiki_id=instance('legacy-wiki-oauth.log');history_id=instance('legacy-history-oauth.log')
native=report(native_id,'wiki-unicode-read-native');oauth=report(oauth_id,'wiki-unicode-read-portal');wiki=report(wiki_id,'wiki-portal');hist=report(history_id,'wiki-history-portal')
assert native['completed'] and len(native['checks'])==4
obs=native['observations'];assert len(obs['created'])==5 and len(obs['reads'])==5 and len(obs['histories'])==5
assert all(x['status']==200 for x in obs['reads']+obs['histories']) and obs['changedHistory']['data']['count']==2
assert [obs[k]['status'] for k in ['archived','disabled','revoked']]==[200,404,404]
assert not report('1794568273128','wiki-unicode-read-native')['completed']
assert oauth['completed'] and len(oauth['checks'])==6 and oauth['errors']==[] and oauth['realOAuth'] and oauth['mockedResponses'] is False and oauth['seededBusinessRows'] is False and oauth['newUi'] is False and oauth['nativeApiWritesByProduct']==[]
for key in ['readMember','actualPageEdit','noDoubleEncodedNativePaths','actualLifecycleChecks','realFixtureRevocationAfterRead200','actualRevocationAndLogout','preservedWikiAndRefs']:assert oauth['evidence'][key]
assert wiki['completed'] and len(wiki['checks'])==8 and wiki['errors']==[] and len(wiki['evidence']['audit'])==10
assert hist['completed'] and len(hist['checks'])==4 and hist['errors']==[] and hist['evidence']['productWikiWrites']==0
assert oauth['exactScopes']==wiki['exactScopes']==hist['exactScopes']==['write:user','write:repository','write:issue','read:organization']
for log,count,passed in [('red.log',17,2),('red-2.log',18,0),('specialized-1.log',51,51),('specialized-2.log',51,51),('specialized-frozen.log',51,51),('service-frozen.log',1203,1203)]:
 s=text(home/log);assert re.search('tests '+str(count)+r'\b',s) and re.search('pass '+str(passed)+r'\b',s) and re.search('fail '+str(count-passed)+r'\b',s),log
for log in ['types-1.log','types-2.log']:assert not text(home/log).strip()
assert '4 passed' in text(home/'browser.log') and 'built in' in text(home/'build-frozen.log') and 'tsc' in text(home/'build-frozen.log')
assert 'AssertionError' in text(home/'native-1.log') and json.loads(text(home/'cleanup.json'))['testListenersClosed']
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','implementation-notes.json','archive.py']:shutil.copyfile(home/name,out/name)
for old,new in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/old,out/new)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for id,name in [('1794568273128','native-initial-failed.json'),('1794568363250','native-discovery.json'),(native_id,'native-final.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{id}/wiki-unicode-read-native.json',out/name)
for log,name in [('oauth-first.log','oauth-first.json'),('oauth-final.log','oauth-final.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{instance(log)}/wiki-unicode-read-portal.json',out/name)
for id,name,filename in [(wiki_id,'legacy-wiki-oauth.json','wiki-portal.json'),(history_id,'legacy-history-oauth.json','wiki-history-portal.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{id}/{filename}',out/name)
for id,name in [(native_id,'native-harness.json'),(oauth_id,'oauth-harness.json'),(wiki_id,'legacy-wiki-harness.json'),(history_id,'legacy-history-harness.json')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{id}/report.json',out/name)
for id,name in [(wiki_id,'wiki-existing-reader-mobile.png'),(history_id,'wiki-history-existing-reader-mobile.png')]:shutil.copyfile(root/f'.runtime/phase2-isolated-{id}/{name}',out/name)
summary={'baseline':'29bb3b7','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-wiki-unicode-read-20261113','sourceFiles':598,'sourceUnchanged':True,'initialRed':{'tests':17,'pass':2,'fail':15},'strengthenedRed':{'tests':18,'pass':0,'fail':18},'newUnicodeReadTests':18,'allWikiSpecialized':{'pass':51,'fail':0},'service':{'pass':1203,'fail':0,'skipped':0,'cancelled':0},'typesAndBuild':'PASS','freshNativeGroups':4,'freshRealOAuthApiGroups':6,'legacyWikiRealOAuthGroups':8,'legacyHistoryRealOAuthGroups':4,'freshNativeInstance':'phase2-isolated-'+native_id,'freshOAuthInstance':'phase2-isolated-'+oauth_id,'legacyWikiOAuthInstance':'phase2-isolated-'+wiki_id,'legacyHistoryOAuthInstance':'phase2-isolated-'+history_id,'firstNativeFixtureFailed':True,'firstOAuthFailed':False,'newProductNativeApiWrites':0,'legacyWikiSuccessfulAuditRows':10,'legacyHistoryProductWikiWrites':0,'existingWorkbenchDemoBrowser':{'pass':4,'fail':0},'historyFiles':1392,'historyUnchanged':True,'fullBrowserRerun':False,'campusRerun':False,'unicodeWriteEnabled':False,'completeUnicodeNames':False,'completeUnicodeCasefold':False,'nfdNormalization':False,'atomicSnapshot':False,'abaProtected':False,'exactGrantFixIncluded':True,'oldWikiRevisionsNeedFreshRead':True,'newScopes':False,'newUi':False,'capabilitiesAdded':1,'capabilityCount':52,'currentBatchPushed':False,'currentBatchMerged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[];scanned=[]
for p in out.iterdir():
 if p.suffix=='.png':continue
 scanned.append(p.name)
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}']:
  if re.search(pattern,text(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'textFilesScanned':scanned,'binaryImagesExcludedFromTextScan':True,'scope':'credential patterns in text files, not a general secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary))
