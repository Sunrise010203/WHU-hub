from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();batch=root/'.runtime/b-completion/project-membership-20261115';out=root/'docs/evidence/project-membership-20261115'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(batch/'source-manifest.json');assert source['testedSourceCommit']=='47e7fd4535d41f4265cc0231ccbc0fa6ccd7604a' and len(source['files'])==706
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(batch/'evidence/before.json');assert len(history)==2608 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(batch/'evidence/restored.json')=={'matched':True,'files':2608}
for name,total,passed in [('tests-red.log',25,0),('tests-first.log',25,24),('tests-second.log',30,30),('tests-expanded.log',302,302),('tests-review.log',45,45),('projects-final.log',521,521),('services-final.log',1925,1925)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(batch/name)),(name,kind,count)
for p in batch.glob('types-*.log'):assert not read(p).strip(),p
assert 'built in' in read(batch/'build-final.log') and '4 passed' in read(batch/'browser-final.log')
runs=[{'name':'native-first','instance':'1794684157590','report':'project-membership-native','checks':2,'completed':False,'frozenSource':False},{'name':'native-second','instance':'1794684257783','report':'project-membership-native','checks':4,'completed':True,'frozenSource':False},{'name':'oauth-first','instance':'1794684980517','report':'project-membership-portal','checks':7,'completed':True,'frozenSource':False}]
for name,report,groups in [('native-final','project-membership-native',4),('oauth-final','project-membership-portal',7),('legacy-fields','project-custom-fields-portal',9),('legacy-mixed','project-combined-filters-portal',7),('legacy-saved','project-saved-views-portal',7)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(batch/(name+'.log'))).group(1);runs.append({'name':name,'instance':instance,'report':report,'checks':groups,'completed':True,'frozenSource':True})
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(folder/(run['report']+'.json'));assert v['completed']==run['completed'] and len(v['checks'])==run['checks'],run
 if run['report']=='project-membership-portal':
  assert v['realOAuth'] and not v['mockedResponses'] and not v['seededBusinessRows'] and not v['errors'];assert all(r['method']=='GET' for r in v['nativeRequests']);assert v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert all(v['evidence'][key] for key in ['realReadMember','independentDirectoryOracle','multiProjectIsolation','scopeNotDelegated','fieldAndSavedScope','liveCustomValues','noCrossProjectValues','actualMembershipMutation','dormantValues','fixtureChangesNativeOrder','directoryMembershipConflict','fieldRevisionConflict','finalBothUnits','actualLateRevoke','actualPostcommitRevoke','refsPreserved','restartAndFlagOff']);assert v['evidence']['fixedResourceGets']==118 and v['evidence']['persistedDefinitions']==1
  assert v['evidence']['nativeUnassignedFixtureCreated'] is False and v['evidence']['unassignedBranchVerification']=='UNIT_FIXTURE_ONLY_NATIVE_ADD_AUTO_PLACES'
 if run['report']=='project-membership-native' and run['completed']:
  o=v['observations'];assert o['zeroColumn']['status']==404 and o['moveToZero']['status']==422 and not o['noTemplate']['unassigned'] and not o['afterZeroAttempt']['unassignedMember']
  assert o['refsPreserved'] and o['revokedStatus']==404
cleanup=data(batch/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==8
out.mkdir(exist_ok=False)
for p in batch.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','regression-findings.json']:shutil.copyfile(batch/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(batch/'evidence'/a,out/b)
shutil.copyfile(batch/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(folder/(run['report']+'.json'));shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
 if (folder/'report.json').exists():shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(folder/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'ec3d948','planCommit':'fab1386','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-membership-20261115','date':'2026-11-15','sourceFiles':706,'sourceUnchanged':True,'historyFiles':2608,'historyUnchanged':True,'newTests':45,'specializedAllProjectsAndColumnPermutation':521,'services':1925,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newProductNativeWrites':0,'newCapabilities':1,'capabilityCount':71,'newUi':False,'newScopes':False,'newDatabase':False,'completeRepositoryDirectoryRows':1000,'targetMembers':100,'directoryPageSize':20,'fixedResourceGetsFor22MembersIn23RowRepo':118,'worstFixedResourceGets':752,'authorizationExtra':True,'nativeUnassignedFixtureCreated':False,'unassignedBranchVerification':'UNIT_FIXTURE_ONLY_NATIVE_ADD_AUTO_PLACES','unassignedPlacementWrite':'NOT_DELIVERED','bothIssueAndPrUnitsRequired':True,'wholeUnfilteredAndFinalViewBudgetBytes':262144,'savedQueryBudgetBytes':8192,'postcommitFailure':'EXISTING_409_PROJECT_FIELD_WRITE_UNCERTAIN','nativeCAS':False,'overallDeadline':False,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
