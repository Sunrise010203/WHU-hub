from pathlib import Path
import json,hashlib,re,subprocess,shutil
root=Path.cwd();home=root/'.runtime/b-completion/project-recurring-20261115';out=root/'docs/evidence/project-recurring-20261115'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert len(source['files'])==718 and all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'history.json');assert len(history)==2831 and all(sha(root/r['file'])==r['sha256'] for r in history)
for name,total,passed in [('red.log',30,14),('green-initial.log',30,29),('green.log',30,30),('green-expanded.log',37,37),('service.log',2080,2080),('projects.log',676,676)]:
 for kind,n in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(n)+r'\b',read(home/name)),(name,kind)
assert all(not read(p).strip() for p in home.glob('types-*.log'))
assert 'built in' in read(home/'build.log') and '4 passed' in read(home/'browser.log')
runs=[]
for name,report,n in [('oauth','project-recurring-portal',6),('legacy-roadmap','project-roadmap-portal',7),('legacy-iterations','project-iterations-portal',9),('legacy-membership','project-membership-portal',7),('legacy-fields','project-custom-fields-portal',9),('legacy-mixed','project-combined-filters-portal',7),('legacy-saved','project-saved-views-portal',7),('legacy-multi','project-multi-select-portal',9)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1);folder=root/'.runtime'/('phase2-isolated-'+instance);v=data(folder/(report+'.json'))
 assert v['completed'] and len(v['checks'])==n and not v.get('errors'),name
 runs.append({'name':name,'report':report,'instance':instance,'checks':n,'completed':True})
new=data(root/'.runtime'/('phase2-isolated-'+runs[0]['instance'])/'project-recurring-portal.json')
assert new['realOAuth'] and not new['mockedResponses'] and not new['seededBusinessRows'] and new['exactScopes']==['write:user','write:repository','write:issue','read:organization']
assert all(r['method']=='GET' for r in new['nativeRequests'])
assert all(new['evidence'][k] for k in ['realReadMember','zeroAndFarAssignment','independentDayOracle','noPersistedEnumeration','calendarNoRevisionGrowth','savedLiveWindow','roadmapExactDates','immutableRuleAndStableIds','actualSchemaConflict','actualLateRevoke','dormantAssignment','calendarSchemaOnly','strictHttp','flagOffArchiveAndRestart','refsPreserved'])
assert new['evidence']['productNativeWrites']==0 and not new['evidence']['nativeUnassignedFixtureCreated']
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==8
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','cleanup.ps1','cleanup.json','source-manifest.json','history.json','browser-current.json','fingerprint.mjs']:shutil.copyfile(home/name,out/name)
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'));shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
summary={'baseline':'467a57f','planCommit':'3ed83aa','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-recurring-20261115','sourceFiles':718,'sourceUnchanged':True,'historyFiles':2831,'historyRawBytesUnchanged':True,'date':'2026-11-15','newTests':37,'services':2080,'allProjectsAndColumns':676,'typesAndBuild':'PASS','workbenchBrowser':4,'realOAuthRuns':runs,'newCapabilities':1,'capabilityCount':75,'newProductNativeWrites':0,'newScopes':False,'newDatabase':False,'newUi':False,'dateSemantics':'UTC_START_INCLUSIVE_END_EXCLUSIVE','automaticRecurrence':'IMMUTABLE_UTC_FIXED_DAYS_RULE_LAZY_PERIODS','periodIndexZeroBased':True,'periodQueryWindowMaxDays':366,'periodQueryMaxPeriods':366,'periodQueryRevisionGrowth':False,'manualIterationsUnchanged':True,'actualNativeUnplacedStateAcceptance':False,'noOverallDeadline':True,'noAtomicReadOrRevoke':True,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','burndown':'NOT_DELIVERED','pushed':False,'merged':False,'deployed':False,'productionEnabled':False,'initialTests':{'tests':30,'passed':14,'failed':16},'firstImplementationTests':{'tests':30,'passed':29,'failed':1},'failureFix':'Preserved PROJECT_RECURRING_DISABLED for saved apply before generic date-syntax gate; rules and budgets not relaxed.'}
(out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
findings=[]
for p in out.iterdir():
 for pattern in [r'gh[pousr]_[A-Za-z0-9]{20,}',r'github_pat_[A-Za-z0-9_]{20,}',r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',r'(?i)Bearer\s+[A-Za-z0-9._-]{24,}',r'(?i)(?:X-CSRF-Token|cookie):\s+[A-Za-z0-9_-]{20,}']:
  if re.search(pattern,read(p)):findings.append({'file':p.name,'pattern':pattern})
assert not findings,findings
(out/'credential-scan.json').write_text(json.dumps({'passed':True,'findings':findings,'scope':'Text credential-pattern scan, not a universal secrecy guarantee. No .env, business DB, generated OAuth secrets or session headers archived.'},indent=2),encoding='utf-8')
(out/'SHA256SUMS').write_bytes(''.join(sha(p)+'  '+p.name+'\n' for p in sorted(out.iterdir()) if p.name!='SHA256SUMS').encode())
print(json.dumps(summary));print('Archived files:',len(list(out.iterdir())))
