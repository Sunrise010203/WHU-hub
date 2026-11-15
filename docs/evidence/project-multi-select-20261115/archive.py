from pathlib import Path
import json,hashlib,re,shutil
root=Path.cwd();batch=root/'.runtime/b-completion/project-multi-select-20261115';out=root/'docs/evidence/project-multi-select-20261115'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(batch/'source-manifest.json');assert source['testedSourceCommit']=='a5d19df1c31b0c9f9e1752ab762d4eee18630e26' and len(source['files'])==708
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(batch/'evidence/before.json');assert len(history)==2662 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(batch/'evidence/restored.json')=={'matched':True,'files':2662}
for name,total,passed in [('tests-red.log',27,0),('tests-first.log',27,27),('tests-expanded.log',203,203),('tests-review.log',37,37),('projects-pre-freeze.log',558,558),('projects-final.log',558,558),('services-final.log',1962,1962)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(batch/name)),(name,kind,count)
for p in batch.glob('types-*.log'):
 if p.name=='types-first.log':assert 'TS2339' in read(p) and 'TS7053' in read(p)
 else:assert not read(p).strip(),p
assert 'built in' in read(batch/'build-final.log') and '4 passed' in read(batch/'browser-final.log')
assert data(batch/'default-off.log') == {'scope':'SUPPLEMENTARY_UNIT_FIXTURE_NOT_NATIVE_OR_OAUTH','flagOmitted':True,'status':503,'code':'PROJECT_MULTI_SELECT_DISABLED','revision':0}
runs=[]
for name,report,groups,frozen in [('oauth-first','project-multi-select-portal',9,False),('native-final','project-custom-fields-native',3,True),('oauth-final','project-multi-select-portal',9,True),('legacy-membership','project-membership-portal',7,True),('legacy-fields','project-custom-fields-portal',9,True),('legacy-mixed','project-combined-filters-portal',7,True),('legacy-saved','project-saved-views-portal',7,True)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(batch/(name+'.log'))).group(1);runs.append({'name':name,'instance':instance,'report':report,'checks':groups,'completed':True,'frozenSource':frozen})
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(folder/(run['report']+'.json'));assert v['completed'] and len(v['checks'])==run['checks'],run
 if run['report']=='project-multi-select-portal':
  assert v['realOAuth'] and not v['mockedResponses'] and not v['seededBusinessRows'] and not v['errors'];assert all(r['method']=='GET' for r in v['nativeRequests']);assert v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert all(v['evidence'][key] for key in ['realReadMember','multiSelectStored','canonicalSets','independentSetOracle','completeMembership','mixedLogicAndSort','optionLifecycle','noSilentDeletion','liveRankOrdering','liveSavedQueries','schemaCellCas','multiProjectIsolation','dormantSets','fixtureChangesNativeOrder','fieldRevisionConflict','actualMembershipConflict','finalBothUnits','actualLateRevoke','actualPostcommitRevoke','strictHttp','flagOffReadableDefinitions','flagOffFailsClosed','refsPreserved','restartLiveValues']);assert v['evidence']['fixedResourceGets']==118 and v['evidence']['persistedDefinitions']==1 and not v['evidence']['nativeUnassignedFixtureCreated']
cleanup=data(batch/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==7
out.mkdir(exist_ok=False)
for p in batch.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','regression-findings.json','default-off.ts']:shutil.copyfile(batch/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(batch/'evidence'/a,out/b)
shutil.copyfile(batch/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(folder/(run['report']+'.json'));shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
 if (folder/'report.json').exists():shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(folder/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'f1899fa','planCommit':'34e8f0a','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-multi-select-20261115','date':'2026-11-15','sourceFiles':708,'sourceUnchanged':True,'historyFiles':2662,'historyUnchanged':True,'newTests':37,'specializedAllProjectsAndColumnPermutation':558,'services':1962,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newProductNativeWrites':0,'newCapabilities':1,'capabilityCount':72,'newUi':False,'newScopes':False,'newDatabase':False,'selectOptionsMax':20,'selectionCardinalityMax':20,'selectionOrder':'UUID_LEXICOGRAPHIC_CANONICAL_SET','emptyArrayAndNull':'CLEAR_TO_ABSENT','predicateOps':['empty','eq','has_any','has_all'],'sort':'LEXICOGRAPHIC_NUMERIC_OPTION_RANK_VECTOR_EMPTY_LAST','fixedResourceGetsFor22MembersIn23RowRepo':118,'worstCompleteMemberFixedResourceGets':752,'authorizationExtra':True,'nativeUnassignedFixtureCreated':False,'unassignedPlacementWrite':'NOT_DELIVERED','wholeUnfilteredAndFinalViewBudgetBytes':262144,'savedQueryBudgetBytes':8192,'postcommitFailure':'EXISTING_409_PROJECT_FIELD_WRITE_UNCERTAIN','nativeCAS':False,'overallDeadline':False,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
