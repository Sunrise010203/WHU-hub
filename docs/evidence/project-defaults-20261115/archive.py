from pathlib import Path
import json,hashlib,re,subprocess,shutil
root=Path.cwd();home=root/'.runtime/b-completion/project-defaults-20261115';out=root/'docs/evidence/project-defaults-20261115'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==723 and all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'history.json');assert len(history)==2933 and all(sha(root/r['file'])==r['sha256'] for r in history)
for name,total,passed in [('red.log',35,0),('first.log',35,0),('green.log',35,26),('green-corrected.log',35,35),('expanded.log',37,36),('budget-debug.log',1,0),('green-final.log',37,37),('service.log',2151,2151),('projects.log',747,747)]:
 for kind,n in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(n)+r'\b',read(home/name)),(name,kind)
assert all(not read(p).strip() for p in home.glob('types-*.log'))
assert 'built in' in read(home/'build.log') and '4 passed' in read(home/'browser.log')
specs=[('oauth','project-defaults-portal',7),('legacy-formulas','project-formulas-portal',6),('legacy-fields','project-custom-fields-portal',9),('legacy-multi','project-multi-select-portal',9),('legacy-iterations','project-iterations-portal',9),('legacy-recurring','project-recurring-portal',6),('legacy-membership','project-membership-portal',7),('legacy-saved','project-saved-views-portal',7)]
runs=[]
for name,report,n in specs:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);folder=root/'.runtime'/('phase2-isolated-'+instance);v=data(folder/(report+'.json'))
 assert v['completed'] and len(v['checks'])==n and not v.get('errors'),name
 runs.append({'name':name,'report':report,'instance':instance,'checks':n,'completed':True})
new=data(root/'.runtime'/('phase2-isolated-'+runs[0]['instance'])/'project-defaults-portal.json')
assert new['realOAuth'] and not new['mockedResponses'] and not new['seededBusinessRows'] and new['exactScopes']==['write:user','write:repository','write:issue','read:organization']
assert all(r['method']=='GET' for r in new['nativeRequests'])
for k in ['sevenTypedDefaults','realReadMember','actualPersistedInitialization','existingZeroTextSetPreserved','noReadFallback','readsNoSqlChange','noFormulaStorage','liveSavedQuery','explicitNoopAdvancesRevision','stableConfigLifecycle','configNotRetroactive','clearNoImplicitRefill','sqlCas','actualConfigConflict','actualFinalReadRevoke','actualPostcommitUnknownBothWrites','noUnknownRetry','dormantMembershipPreserved','flagOffAndRestartPreserved','strictHttp','refsPreserved']:assert new['evidence'][k],k
assert new['evidence']['productNativeWrites']==0 and not new['evidence']['nativeUnassignedFixtureCreated']
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==8
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','cleanup.ps1','cleanup.json','source-manifest.json','history.json','browser-current.json','fingerprint.mjs','update-docs.py']:shutil.copyfile(home/name,out/name)
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
summary={'date':'2026-11-15','baseline':'be939e8','planCommit':'f0da145','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-defaults-20261115','sourceFiles':723,'sourceUnchanged':True,'historyFiles':2933,'historyRawBytesUnchanged':True,'newTests':37,'services':2151,'allProjectsAndColumns':747,'typesAndBuild':'PASS','workbenchBrowser':4,'realOAuthRuns':runs,'newCapabilities':1,'capabilityCount':77,'newProductNativeWrites':0,'newScopes':False,'newDatabase':False,'newUi':False,'defaultInitialization':'EXPLICIT_SINGLE_CURRENT_MEMBER_MISSING_KEYS_ONLY','readTimeFallback':False,'automaticNewMemberInitialization':False,'requiredFields':'NOT_DELIVERED','formulaResultStorage':False,'newCandidatesFullMembership':True,'actualNativeUnplacedStateAcceptance':False,'noOverallDeadline':True,'noAtomicReadOrRevoke':True,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False,'findings':['Initial35 all failed due to absent routes. First attempted edit hit Python locale decoding error; second35 red unchanged behavior, not another product regression.','First implementation26/35: eight fixture calls used field schema from a cell result, and formula constant fixture incorrectly expected no derived values. Corrected test oracles, not product behavior.','Capacity fixture first36/37 and debug0/1: final legal max title still247961 bytes, below budget. Added a second valid shared label to reach actual bound; product caps unchanged.','A Projects run briefly overlapped service verification and was interrupted. Partial log and green overlapping service run preserved; final full service and Projects/type/build/workbench were rerun serially and passed.']}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'Text credential-pattern scan, not universal secrecy guarantee. No actual .env, generated secrets, business DB, session headers or credentials archived.'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archived files:',len(list(out.iterdir())))
