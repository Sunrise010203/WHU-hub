from pathlib import Path
import json,hashlib,re,shutil,subprocess
root=Path.cwd();home=root/'.runtime/b-completion/project-saved-views-20261115';out=root/'docs/evidence/project-saved-views-20261115'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):
 b=p.read_bytes();return b.decode('utf-16') if b.startswith((b'\xff\xfe',b'\xfe\xff')) else b.decode('utf-8-sig')
def data(p):return json.loads(read(p))
source=data(home/'source-manifest.json');assert source['testedSourceCommit']=='086ab81ff1ea296e31554733aaa31f4cb0e36517' and len(source['files'])==683
assert all(sha(root/r['file'])==r['sha256'] for r in source['files'])
history=data(home/'evidence/before.json');assert len(history)==2453 and all(sha(root/'docs/evidence'/r['file'])==r['sha256'] for r in history)
assert data(home/'evidence/restored.json')=={'matched':True,'files':2453}
for name,total,passed in [('tests-red.log',27,0),('tests-first.log',27,14),('tests-second.log',27,26),('tests-third.log',36,36),('tests-auth.log',48,48),('tests-review.log',55,55),('tests-security-fix.log',56,56),('specialized-final.log',328,328),('services-final.log',1732,1732)]:
 for kind,count in [('tests',total),('pass',passed),('fail',total-passed)]:assert re.search(r'\b'+kind+' '+str(count)+r'\b',read(home/name)),(name,kind,count)
for name in ['types-first.log','types-second.log','types-third.log','types-oauth-script.log','types-pre-freeze.log','types-final.log']:assert not read(home/name).strip(),name
assert 'built in' in read(home/'build-final.log') and '4 passed' in read(home/'browser-final.log')
runs=data(home/'initial-runs.json')
for name,report,groups in [('native-final','project-logic-native',3),('oauth-final','project-saved-views-portal',7),('legacy-logic','project-logic-portal',7),('legacy-view','project-view-portal',7)]:
 instance=re.search(r'phase2-isolated-(\d+)',read(home/(name+'.log'))).group(1)
 runs.append({'name':name,'instance':instance,'report':report,'completed':True,'checks':groups})
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(folder/(run['report']+'.json'));assert v['completed']==run['completed'] and len(v['checks'])==run['checks'],run
 if run['report']=='project-saved-views-portal' and run['completed']:
  assert v['realOAuth'] and not v['mockedResponses'] and not v['seededBusinessRows'] and not v['errors'];assert all(r['method']=='GET' for r in v['nativeRequests']);assert v['exactScopes']==['write:user','write:repository','write:issue','read:organization']
  assert all(v['evidence'][key] for key in ['personalIsolation','sharedReadOnly','freshApply','casAndReversibleArchive','archiveReadPolicy','finalUnmatchedUnits','actualPostcommitRevoke','restartPersistence','refsPreserved']);assert v['evidence']['definitionRows']==4 and len(v['evidence']['auditEvents'])==9
cleanup=data(home/'cleanup.json');assert cleanup['testListenersClosed'] and cleanup['currentBatchGiteaClosed'] and not cleanup['existingServicesStopped'] and len(cleanup['currentBatchInstances'])==7
out.mkdir(exist_ok=False)
for p in home.glob('*.log'):shutil.copyfile(p,out/p.name)
for name in ['archive.py','integrity.py','source-manifest.json','fingerprint.mjs','evidence.mjs','cleanup.json','initial-runs.json','regression-findings.json','verification-location-fix.json']:shutil.copyfile(home/name,out/name)
for a,b in [('before.json','history-before.json'),('restored.json','history-restored.json')]:shutil.copyfile(home/'evidence'/a,out/b)
shutil.copyfile(home/'evidence/browser/browser-tests.json',out/'browser-tests.json')
for run in runs:
 folder=root/'.runtime'/('phase2-isolated-'+run['instance']);v=data(folder/(run['report']+'.json'));shutil.copyfile(folder/(run['report']+'.json'),out/(run['name']+'.json'))
 if (folder/'report.json').exists():shutil.copyfile(folder/'report.json',out/(run['name']+'-harness.json'))
 for screenshot in v.get('screenshots',[]):shutil.copyfile(folder/screenshot,out/(run['name']+'-'+screenshot))
summary={'baseline':'1ed44f4','planCommit':'703e343','testedSourceCommit':source['testedSourceCommit'],'branch':'codex/b-project-saved-views-20261115','date':'2026-11-15','sourceFiles':683,'sourceUnchanged':True,'historyFiles':2453,'historyUnchanged':True,'newTests':56,'initialTests':27,'initialPasses':0,'initialFailures':27,'specializedAllProjectsAndColumnPermutation':328,'services':1732,'typesAndBuild':'PASS','workbenchBrowser':4,'runs':runs,'newProductRoutes':7,'newProductNativeWrites':0,'newCapabilities':1,'capabilityCount':68,'newUi':False,'newScopes':False,'savedViewDatabase':'ISOLATED_CONFIGURATION_ONLY','actualBusinessDatabaseModified':False,'personalVisibility':'CREATOR_ID_AND_LOGIN','sharedVisibility':'CURRENT_REPO_READ','sharedManagement':'CURRENT_REPO_WRITE','configurationRevisionCAS':True,'nativeCAS':False,'createIdempotency':False,'postcommitFailure':'409_SAVED_VIEW_WRITE_UNCERTAIN','delete':'REVERSIBLE_ARCHIVE_ONLY','automaticScopeMigration':False,'originBindingDoesNotDetectSameOriginReinstallation':True,'overallDeadline':False,'nonAuthorAcceptance':'PENDING','productionCapacityAcceptance':'PENDING','productionAcceptance':'PENDING','pushed':False,'merged':False,'deployed':False,'productionEnabled':False}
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
