from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();home=root/'.runtime/b-completion/project-combined-filters-20261115';out=root/'docs/evidence/project-combined-filters-20261115'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert source['testedSourceCommit']=='84797329e5b389b7037f17be82d82d787036b048' and len(source['files'])==701
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==2562 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2562}
for name,total,passed in [('tests-red.log',18,2),('tests-first.log',18,18),('tests-expanded.log',264,264),('tests-review.log',53,53),('projects-final.log',476,476),('services-final.log',1880,1880)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),(name,kind,count)
for p in home.glob('types-*.log'):assert not read(p).strip(),p
assert 'built in' in read(home/'build-final.log') and '4 passed' in read(home/'browser-final.log')
runs=[{'name':'oauth-first','instance':'1794683222837','report':'project-combined-filters-portal','checks':7,'frozenSource':False}]
for name,report,groups in [('native-final','project-custom-fields-native',3),('oauth-final','project-combined-filters-portal',7),('legacy-fields','project-custom-fields-portal',9),('legacy-saved','project-saved-views-portal',7),('legacy-logic','project-logic-portal',7)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);runs.append({'name':name,'instance':instance,'report':report,'checks':groups,'frozenSource':True})
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(folder/(run['report']+'.json'));assert v['completed'] and len(v['checks'])==run['checks'],run
 if run['report']=='project-combined-filters-portal':
  assert v['realOAuth'] and not v['mockedResponses'] and not v['seededBusinessRows'] and not v['errors'];assert all(r['method']=='GET' for r in v['nativeRequests']);assert v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert all(v['evidence'][key] for key in ['realReadMember','fourTypes','plainShape','independentMixedOracle','nestedAllTypes','oldConditionsAnd','noHiddenInvalidBranch','savedLiveCustomAndNative','fieldRevisionConflict','unmatchedNativeMutation','finalUnmatchedUnits','actualLateRevoke','logout','restartAndFlagOff','refsAndOrderPreserved']);assert v['evidence']['fixedResourceGets']==66 and v['evidence']['persistedDefinitions']==1
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==6
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','regression-findings.json']:shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(folder/(run['report']+'.json'));shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
 if (folder/'report.json').exists():shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(folder/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'d4db595','planCommit':'734656c','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-combined-filters-20261115','date':'2026-11-15','sourceFiles':701,'sourceUnchanged':True,'historyFiles':2562,'historyUnchanged':True,'newTests':53,'specializedAllProjectsAndColumnPermutation':476,'services':1880,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newProductNativeWrites':0,'newCapabilities':1,'capabilityCount':70,'newUi':False,'newScopes':False,'newDatabase':False,'combinedTreeGlobalLimits':{'utf8Bytes':4096,'depth':6,'nodes':50,'groupChildren':10},'currentReadOnly':True,'storedDefinitionOnlyNotCachedCards':True,'postcommitFailure':'EXISTING_409_SAVED_VIEW_WRITE_UNCERTAIN','wholeUnfilteredAndFinalViewBudgetBytes':262144,'savedQueryBudgetBytes':8192,'nativeCAS':False,'overallDeadline':False,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 if p.suffix=='.png':continue
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'text credential patterns only; binary screenshots excluded; not a universal secrecy guarantee'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archive files:',len(list(out.iterdir())))
